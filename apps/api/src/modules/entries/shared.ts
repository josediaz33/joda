import {
  Money,
  type AccountCurrency,
  type AccountState,
  type AccountType,
  type EntryError,
  type SupplierPaymentError,
} from "@joda/domain";
import type { TenantTx, TenantTxContext } from "../../db/withTenantTx.js";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import { bigintOverflow, type SqlRejection } from "../../middleware/sqlRejection.js";
import { rejectWith as rejectAccountError } from "../accounts/service.js";
import type { AccountRow } from "../accounts/repository.js";
import { findOpenSession, lockSession } from "../cashbox/repository.js";
import { sessionHasPermission } from "../sales/repository.js";
import { recordAuditEntry } from "../../db/audit.js";

// Piezas comunes de los egresos manuales (WP-T05, RN-TES-10) y de los pagos a proveedor (RN-TES-11):
// qué hace la API con un fallo del dominio o de la base, y cómo se toma la sesión de caja.

export interface EntriesContext extends TenantTxContext {
  readonly auditMeta: {
    readonly ip: string | null;
    readonly userAgent: string | null;
    readonly requestId: string | null;
  };
}

export function fail(
  code: string,
  status: number,
  message: string,
  details?: Record<string, unknown>,
): never {
  throw toTRPCError(appError(code, status, message, details));
}

/** Un saldo o un snapshot que desborda un bigint (22003) es una entrada inválida, no un 500. */
export const OVERFLOW: SqlRejection = bigintOverflow("VALIDATION_ENTRY_AMOUNT_TOO_LARGE");

/**
 * La base rechaza una fecha de registro que se aleja más de 5 minutos de su reloj (JT001): la API y la
 * base tienen la hora desfasada. Reintentar no sirve; es un error interno con su mensaje.
 */
export const CLOCK_SKEW: SqlRejection = {
  sqlState: "JT001",
  code: "INTERNAL_CLOCK_SKEW",
  status: 500,
  message:
    "El reloj del servidor de la API y el de la base difieren en más de 5 minutos: avisá al administrador (reintentar no sirve).",
};

/**
 * Una guarda de la base (23514) que rechaza lo que la API acababa de validar es una carrera: la
 * categoría se desactivó, la cuenta se archivó, otro pago agotó la orden o la caja se cerró mientras
 * se escribía. Se vuelve a intentar con el estado nuevo (la API lo vuelve a leer).
 */
export const CHANGED_MEANWHILE: SqlRejection = {
  sqlState: "23514",
  code: "CONFLICT_ENTRY_CHANGED",
  status: 409,
  message:
    "Algo cambió mientras se registraba (la cuenta, la categoría, la orden o la caja): volvé a intentar.",
};

/** Traduce un fallo de negocio del dominio a su error de API. */
export function rejectEntryError(error: EntryError | SupplierPaymentError): never {
  switch (error.code) {
    case "CASH_CLOSED":
      return fail(
        "CONFLICT_CASH_SESSION_CLOSED",
        409,
        "La caja está cerrada: abrila para registrar un movimiento de efectivo.",
      );
    case "DATE_IN_FUTURE":
      return fail(
        "VALIDATION_ENTRY_DATE_IN_FUTURE",
        400,
        "La fecha de un egreso o un pago no puede ser futura.",
      );
    case "CASH_DATE_NOT_ALLOWED":
      return fail(
        "VALIDATION_ENTRY_CASH_DATE",
        400,
        "Un movimiento de la caja ocurre en el momento: dejá la fecha vacía.",
      );
    case "AMOUNT_TOO_LARGE":
      return fail(
        "VALIDATION_ENTRY_AMOUNT_TOO_LARGE",
        400,
        "El importe, convertido a guaraníes, pasa el máximo de un egreso o un pago.",
      );
    case "FX_RATE_OUT_OF_RANGE":
      return fail(
        "VALIDATION_FX_RATE_OUT_OF_RANGE",
        400,
        "El tipo de cambio tiene que estar entre 1.000 y 1.000.000 guaraníes por dólar.",
      );
    case "ORDER_NOT_PAYABLE":
      return fail(
        "CONFLICT_ORDER_NOT_PAYABLE",
        409,
        "La orden de compra no admite pagos: tiene que estar aprobada y no cancelada.",
        { status: error.status },
      );
    case "EXCEEDS_REMAINING":
      return fail(
        "CONFLICT_PAYMENT_EXCEEDS_REMAINING",
        409,
        "El pago es mayor que lo que falta pagar de la orden.",
        { remainingMinor: error.remaining.minor.toString() },
      );
    case "ORDER_ACCOUNT_CURRENCY":
      return fail(
        "VALIDATION_ORDER_ACCOUNT_CURRENCY",
        400,
        "Una orden en guaraníes se paga desde una cuenta en guaraníes.",
      );
    default:
      return rejectAccountError(error);
  }
}

export function stateOf(row: AccountRow): AccountState {
  return {
    type: row.account_type as AccountType,
    isCashbox: row.is_cashbox,
    archived: row.archived_at !== null,
    balance: Money.of(row.account_balances!.balance_minor, row.currency as AccountCurrency),
  };
}

/**
 * Si la cuenta es la caja: exige el permiso de caja (403, ya vio la cuenta) y toma la sesión abierta
 * `FOR UPDATE` ANTES que la orden y la cuenta. `null` si no hay sesión abierta.
 */
export async function openSessionLocked(tx: TenantTx, tenantId: string): Promise<string | null> {
  if (!(await sessionHasPermission(tx, "accounting.cashbox:write"))) {
    fail("FORBIDDEN_INSUFFICIENT_PERMISSION", 403, "No tenés permiso para escribir en la caja.");
  }
  const open = await findOpenSession(tx, tenantId);
  if (open === null) return null;
  const locked = await lockSession(tx, tenantId, open.id);
  return locked?.status === "open" ? open.id : null;
}

export async function audit(
  tx: TenantTx,
  ctx: EntriesContext,
  action: string,
  entity: string,
  entityId: string,
  after: Record<string, string | null>,
) {
  await recordAuditEntry(tx, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    audience: ctx.audience,
    action,
    entity,
    entityId,
    before: null,
    after,
    ip: ctx.auditMeta.ip,
    userAgent: ctx.auditMeta.userAgent,
    requestId: ctx.auditMeta.requestId,
  });
}

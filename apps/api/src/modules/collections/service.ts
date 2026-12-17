import type { CollectionPaymentInput } from "@joda/contracts";
import {
  Money,
  planCollection,
  planCollectionRefund,
  type CollectionError,
  type CollectionMethod,
  type CollectionPlan,
  type CollectionProvider,
} from "@joda/domain";
import type { TenantTx } from "../../db/withTenantTx.js";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import {
  bigintOverflow,
  rejectingSqlStates,
  type SqlRejection,
} from "../../middleware/sqlRejection.js";
import * as repo from "./repository.js";

// Cobros y devoluciones a una cuenta — WP-T04 (docs/domain-rules.md RN-COB-01…09).
//
// Lo usan la confirmación del pago (`sales.order.confirm`), la seña (`sales.deposit.create`) y las
// dos devoluciones (`sales.order.refund`, `sales.deposit.refund`). Cada una arma el cobro con
// `prepareCollection` (decide, y toma la sesión de caja si es efectivo) y lo escribe con
// `writeCollection` en SU transacción: que el cobro y sus movimientos entren juntos lo garantiza la
// base (disparador diferido de 0060), no esta capa.
//
// CONCURRENCIA. Orden de bloqueo único: la fila del pedido o de la seña, la sesión de caja (si el
// medio es efectivo), el cobro, la cuenta y su saldo. `prepareCollection` toma la sesión ANTES de
// que el llamador escriba nada del cobro; las cuentas las toma la base al insertar cada movimiento
// (la entrada y la comisión son de la MISMA cuenta: no hay dos cuentas que ordenar). Un cierre de
// caja concurrente toma la misma sesión `FOR UPDATE`: o cierra antes (el cobro ve la caja cerrada y
// se rechaza) o espera a que el cobro termine (el arqueo lo incluye).
//
// El vendedor cobra sin leer saldos ni el ledger (`accounting.accounts.options` es sin saldos): nada
// acá devuelve un saldo.
//
// Sin asientos: contabilizar el cobro y la comisión es del motor de posteo (WP-H01).

function fail(
  code: string,
  status: number,
  message: string,
  details?: Record<string, unknown>,
): never {
  throw toTRPCError(appError(code, status, message, details));
}

const OVERFLOW = bigintOverflow("VALIDATION_COLLECTION_AMOUNT_TOO_LARGE");

/**
 * Una guarda de la base que pierde una carrera con quien cambia la comisión del medio o archiva la
 * cuenta entre que se leyeron y se escribió el cobro (23514): un conflicto claro, no el 409 genérico.
 */
const COLLECTION_CHANGED: SqlRejection = {
  sqlState: "23514",
  code: "CONFLICT_COLLECTION_CHANGED",
  status: 409,
  message:
    "La comisión del medio o la cuenta cambiaron mientras se cobraba: volvé a intentar el cobro.",
};

/**
 * La base rechaza una fecha de registro que se aleja más de 5 minutos de su reloj (SQLSTATE propio
 * JT001): la API y la base tienen la hora desfasada. Reintentar no sirve; hay que corregir el reloj
 * del servidor, y por eso es un error interno con su mensaje, no un conflicto del cobro.
 */
const CLOCK_SKEW: SqlRejection = {
  sqlState: "JT001",
  code: "INTERNAL_CLOCK_SKEW",
  status: 500,
  message:
    "El reloj del servidor de la API y el de la base difieren en más de 5 minutos: avisá al administrador (reintentar no sirve).",
};

/** Traduce un fallo de negocio del dominio a su error de API. */
export function rejectWith(error: CollectionError): never {
  switch (error.code) {
    case "AMOUNT_NOT_POSITIVE":
      return fail(
        "VALIDATION_COLLECTION_NOTHING_TO_COLLECT",
        400,
        "No hay importe para cobrar o devolver.",
      );
    case "AMOUNT_TOO_LARGE":
      return fail(
        "VALIDATION_COLLECTION_AMOUNT_TOO_LARGE",
        400,
        "El importe pasa el máximo que admite un cobro.",
      );
    case "CURRENCY_NOT_PYG":
      return fail(
        "VALIDATION_COLLECTION_CURRENCY",
        400,
        "Los cobros y devoluciones son en guaraníes: elegí una cuenta en guaraníes.",
      );
    case "FEE_RATE_INVALID":
      return fail(
        "CONFLICT_COLLECTION_FEE_RATE",
        409,
        "La comisión configurada para el medio no es válida: revisala antes de cobrar.",
      );
    case "PROVIDER_NOT_ALLOWED":
      return fail(
        "VALIDATION_COLLECTION_PROVIDER",
        400,
        "El QR es un cobro con tarjeta: no se combina con otro medio.",
      );
    case "CASH_ACCOUNT_MISMATCH":
      return fail(
        "VALIDATION_COLLECTION_ACCOUNT_METHOD",
        400,
        "El efectivo se cobra y se devuelve en la caja, y la caja solo mueve efectivo.",
      );
    case "CASH_CLOSED":
      return fail(
        "CONFLICT_CASH_SESSION_CLOSED",
        409,
        "La caja está cerrada: abrila para cobrar o devolver en efectivo.",
      );
    case "DATE_IN_FUTURE":
      return fail(
        "VALIDATION_COLLECTION_DATE_IN_FUTURE",
        400,
        "La fecha de un cobro no puede ser futura.",
      );
    case "CASH_DATE_NOT_ALLOWED":
      return fail(
        "VALIDATION_COLLECTION_CASH_DATE",
        400,
        "El efectivo se cobra en el momento: dejá la fecha vacía.",
      );
    case "REFUND_EXCEEDS_COLLECTED":
      return fail(
        "CONFLICT_REFUND_EXCEEDS_COLLECTED",
        409,
        "No se puede devolver más de lo cobrado.",
        { remainingPyg: error.remaining.minor.toString() },
      );
  }
}

/** La cuenta elegida, entre las que el que cobra puede ver (activas, sin tarjeta ni deuda). */
async function accountOf(tx: TenantTx, accountId: string) {
  const options = await repo.listCollectionAccounts(tx);
  const found = options.find((account) => account.account_id === accountId);
  if (!found) {
    fail("VALIDATION_ACCOUNT_NOT_FOUND", 400, "La cuenta elegida no existe o no recibe cobros.");
  }
  return { currency: found.currency, isCashbox: found.is_cashbox };
}

export interface PreparedCollection {
  readonly accountId: string;
  readonly plan: CollectionPlan;
}

/**
 * RN-COB-01…05 · decide el cobro: toma la sesión de caja si es efectivo (lo PRIMERO), lee la comisión
 * vigente y la cuenta, y deja la decisión en el dominio. No escribe nada.
 */
export async function prepareCollection(
  tx: TenantTx,
  input: {
    readonly payment: CollectionPaymentInput;
    readonly amountPyg: bigint;
    readonly now: Date;
  },
): Promise<PreparedCollection> {
  const { payment } = input;
  const openSessionId = payment.method === "cash" ? await repo.lockOpenCashSession(tx) : null;
  const rate = await repo.feeRateBp(tx, payment.method);
  if (rate === null) {
    fail("FORBIDDEN_INSUFFICIENT_PERMISSION", 403, "No tenés permiso para registrar cobros.");
  }
  const account = await accountOf(tx, payment.accountId);
  const planned = planCollection({
    amount: Money.pyg(input.amountPyg),
    method: payment.method as CollectionMethod,
    provider: (payment.provider ?? null) as CollectionProvider | null,
    feeRateBp: rate,
    account,
    openSessionId,
    capturedAtMs: payment.capturedAt === undefined ? null : Date.parse(payment.capturedAt),
    nowMs: input.now.getTime(),
  });
  if (!planned.ok) rejectWith(planned.error);
  return { accountId: payment.accountId, plan: planned.value };
}

/**
 * Escribe el cobro y sus movimientos: la entrada y, si el medio cobra comisión, la salida de la
 * comisión (la cuenta queda con el neto). Devuelve el id del cobro. `concept` nombra el origen.
 */
export async function writeCollection(
  tx: TenantTx,
  input: {
    readonly tenantId: string;
    readonly userId: string;
    readonly prepared: PreparedCollection;
    readonly saleOrderId: string | null;
    readonly concept: string;
    readonly now: Date;
  },
): Promise<string> {
  const { plan, accountId } = input.prepared;
  const capturedAt = new Date(plan.capturedAtMs);
  return rejectingSqlStates(async () => {
    const paymentId = await repo.insertPayment(tx, {
      tenantId: input.tenantId,
      saleOrderId: input.saleOrderId,
      method: plan.method,
      provider: plan.provider,
      amountPyg: plan.amount.minor,
      accountId,
      feeRateBp: plan.feeRateBp,
      feePyg: plan.fee.minor,
      capturedAt,
      createdAt: input.now,
    });
    const movement = {
      tenantId: input.tenantId,
      userId: input.userId,
      paymentId,
      accountId,
      sessionId: plan.sessionId,
      occurredAt: capturedAt,
      createdAt: input.now,
    };
    await repo.insertPaymentMovement(tx, {
      ...movement,
      component: "collection",
      amountPyg: plan.amount.minor,
      concept: input.concept,
    });
    // Con comisión en cero no hay movimiento de comisión: un importe de cero no entra al ledger.
    if (plan.fee.minor > 0n) {
      await repo.insertPaymentMovement(tx, {
        ...movement,
        component: "fee",
        amountPyg: plan.fee.minor,
        concept: `Comisión · ${input.concept}`,
      });
    }
    return paymentId;
  }, [OVERFLOW, COLLECTION_CHANGED, CLOCK_SKEW]);
}

export interface PreparedRefund {
  readonly paymentId: string;
  readonly accountId: string;
  readonly sessionId: string | null;
  readonly amountPyg: bigint;
  /** Con esta devolución el cobro queda devuelto por completo. */
  readonly completes: boolean;
}

/**
 * RN-COB-07 · decide la devolución de dinero de un cobro: la sesión de caja primero si es efectivo, la
 * cuenta de salida (por defecto la del cobro) y el dominio. `alreadyRefunded` es lo devuelto antes.
 * No escribe nada.
 */
export async function prepareRefund(
  tx: TenantTx,
  input: {
    readonly payment: repo.PaymentRow;
    readonly alreadyRefunded: bigint;
    readonly amountPyg: bigint;
    readonly accountId: string | undefined;
  },
): Promise<PreparedRefund> {
  const { payment } = input;
  const openSessionId = payment.method === "cash" ? await repo.lockOpenCashSession(tx) : null;
  const accountId = input.accountId ?? payment.account_id;
  const account = await accountOf(tx, accountId);
  const planned = planCollectionRefund({
    collected: Money.pyg(payment.amount_pyg),
    refunded: Money.pyg(input.alreadyRefunded),
    method: payment.method as CollectionMethod,
    amount: Money.pyg(input.amountPyg),
    account,
    openSessionId,
  });
  if (!planned.ok) rejectWith(planned.error);
  return {
    paymentId: payment.id,
    accountId,
    sessionId: planned.value.sessionId,
    amountPyg: planned.value.amount.minor,
    completes: input.alreadyRefunded + planned.value.amount.minor === payment.amount_pyg,
  };
}

/** Escribe la devolución: un egreso de la cuenta elegida y, si cierra el cobro, su paso a devuelto. */
export async function writeRefund(
  tx: TenantTx,
  input: {
    readonly tenantId: string;
    readonly userId: string;
    readonly prepared: PreparedRefund;
    readonly concept: string;
    readonly now: Date;
  },
): Promise<void> {
  const { prepared } = input;
  await rejectingSqlStates(
    () =>
      repo.insertPaymentMovement(tx, {
        tenantId: input.tenantId,
        userId: input.userId,
        paymentId: prepared.paymentId,
        component: "refund",
        accountId: prepared.accountId,
        sessionId: prepared.sessionId,
        amountPyg: prepared.amountPyg,
        concept: input.concept,
        occurredAt: input.now,
        createdAt: input.now,
      }),
    [OVERFLOW, CLOCK_SKEW],
  );
  if (prepared.completes) await repo.markPaymentRefunded(tx, prepared.paymentId);
}

import {
  DEFAULT_PAGE_SIZE,
  type ApplyCustomerDepositInput,
  type CreateCustomerDepositInput,
  type CustomerDepositDto,
  type RefundCustomerDepositInput,
} from "@joda/contracts";
import {
  applyDepositToOrder,
  depositAccountingEvent,
  Money,
  pendingOrderBalance,
  refundDeposit,
  remainingDepositLiability,
  unpostedReasonForRule,
  type Deposit,
  type DepositEventCode,
} from "@joda/domain";
import type { PrismaClient } from "@joda/db";
import { recordAuditEntry } from "../../db/audit.js";
import { decodeCursor, encodeCursor } from "../../db/cursor.js";
import { withIdempotentTx, type IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import * as collections from "../collections/service.js";
import * as collectionsRepo from "../collections/repository.js";
import { toCustomerDeposit } from "./depositMappers.js";
import * as depositRepo from "./depositRepository.js";
import * as orderRepo from "./repository.js";
import type { SalesContext, SalesServiceDeps } from "./service.js";

// Señas de clientes — WP-C20 (RF-VTA-07, RF-VTA-08, RN-SEN-01…04; ADR-013).
//
// La seña es un PASIVO (RN-SEN-01): acá no se genera ningún asiento ni se reconoce ingreso. Cada
// hecho (recibida, aplicada, devuelta) deja un evento en `unposted_events` con la regla de posteo
// que le toca (`deposit.received`, `deposit.applied`, `deposit.refunded`); el motor (WP-H01) lo
// convierte en asiento. El importe del evento es el mismo `bigint` que se escribe en la seña, en
// guaraníes enteros: ningún cálculo con `number`, ningún redondeo (`Money` y `money.ts`).
//
// ORDEN DE BLOQUEO (RN-RES-07: primero la entidad que decide el caso de uso): el PEDIDO, después la
// SEÑA. `confirm` y `refund` (C19, C21) bloquean el pedido y no tocan señas; `apply`, `unlink` y
// `create` con pedido bloquean el pedido primero; `refund` de una seña bloquea solo la seña. Ningún
// camino toma la seña y después el pedido.

const NOT_FOUND = appError("NOT_FOUND", 404, "No encontrado.");
const FORBIDDEN_ACTION = appError(
  "FORBIDDEN_INSUFFICIENT_PERMISSION",
  403,
  "No tenés permiso para realizar esta acción.",
);

function conflict(code: string, message: string, details?: Record<string, unknown>): never {
  throw toTRPCError(appError(code, 409, message, details));
}

function validation(code: string, message: string): never {
  throw toTRPCError(appError(code, 400, message));
}

function cursorId(cursor: string | undefined): string | undefined {
  if (!cursor) return undefined;
  const id = decodeCursor(cursor);
  if (!id) {
    throw toTRPCError(
      appError("VALIDATION_INVALID_CURSOR", 400, "El cursor de paginación no es válido."),
    );
  }
  return id;
}

function toDomainDeposit(row: depositRepo.DepositRow): Deposit {
  return {
    id: row.id,
    amountPyg: Money.pyg(row.amount_pyg),
    appliedPyg: Money.pyg(row.applied_pyg),
    refundedPyg: Money.pyg(row.refunded_pyg),
    expiresAt: row.expires_at,
  };
}

async function audit(
  tx: TenantTx,
  ctx: SalesContext,
  action: string,
  entityId: string,
  before: Record<string, string | number | boolean | null> | null,
  after: Record<string, string | number | boolean | null> | null,
) {
  await recordAuditEntry(tx, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    audience: ctx.audience,
    action,
    entity: "customer_deposits",
    entityId,
    before,
    after,
    ip: ctx.auditMeta.ip,
    userAgent: ctx.auditMeta.userAgent,
    requestId: ctx.auditMeta.requestId,
  });
}

function snapshot(row: depositRepo.DepositRow) {
  return {
    amountPyg: row.amount_pyg.toString(),
    appliedPyg: row.applied_pyg.toString(),
    refundedPyg: row.refunded_pyg.toString(),
    saleOrderId: row.sale_order_id,
  };
}

/**
 * Deja el hecho contable de la seña en la bandeja de eventos sin postear (RN-CTB-05), con el motivo
 * que corresponde a la regla de posteo (ausente, apagada o sin motor todavía). En la MISMA
 * transacción que el efecto: si el efecto se revierte, el evento también.
 */
async function recordDepositEvent(
  tx: TenantTx,
  ctx: SalesContext,
  deps: SalesServiceDeps,
  eventCode: DepositEventCode,
  deposit: { id: string; customerId: string },
  amount: bigint,
  saleOrderId: string | null,
) {
  const rule = await depositRepo.findPostingRule(tx, ctx.tenantId, eventCode);
  const event = depositAccountingEvent(eventCode, deposit, Money.pyg(amount), saleOrderId);
  await depositRepo.insertUnpostedEvent(tx, {
    tenantId: ctx.tenantId,
    eventCode: event.eventCode,
    sourceType: event.sourceType,
    sourceId: event.sourceId,
    payload: event.payload,
    reason: unpostedReasonForRule(rule === null ? null : { isEnabled: rule.is_enabled }),
    occurredAt: deps.clock.now(),
  });
}

/** La fecha comercial de Paraguay (no la de UTC): una seña que vence «hoy» sigue vigente hasta medianoche en Asunción. */
const ASUNCION_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Asuncion",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export async function listDeposits(
  db: PrismaClient,
  ctx: TenantTxContext,
  input: { cursor?: string; limit?: number; customerId?: string; saleOrderId?: string },
) {
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  const cursor = cursorId(input.cursor);
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await depositRepo.listDeposits(tx, {
      tenantId: ctx.tenantId,
      limit,
      ...(cursor !== undefined && { cursor }),
      ...(input.customerId !== undefined && { customerId: input.customerId }),
      ...(input.saleOrderId !== undefined && { saleOrderId: input.saleOrderId }),
    });
    const selected = rows.slice(0, limit);
    return {
      items: selected.map(toCustomerDeposit),
      nextCursor: rows.length > limit ? encodeCursor(selected.at(-1)!.id) : null,
    };
  });
}

export async function getDeposit(
  db: PrismaClient,
  ctx: TenantTxContext,
  id: string,
): Promise<CustomerDepositDto> {
  return withTenantTx(db, ctx, async (tx) => {
    const row = await depositRepo.findDeposit(tx, ctx.tenantId, id);
    if (!row) throw toTRPCError(NOT_FOUND);
    return toCustomerDeposit(row);
  });
}

/**
 * Registrar una seña recibida (RF-VTA-07). Queda como pasivo (RN-SEN-01). Con `saleOrderId` la
 * engancha a un pedido sin cobrar del MISMO cliente; lo bloquea antes (RN-RES-07) para que no
 * pase a otro estado entre que se lee y que se escribe.
 */
export async function createDeposit(
  db: PrismaClient,
  ctx: SalesContext,
  input: CreateCustomerDepositInput,
  deps: SalesServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<CustomerDepositDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => ({
    result: await createInTransaction(tx, ctx, input, deps),
    statusCode: 200,
  }));
  return result;
}

async function createInTransaction(
  tx: TenantTx,
  ctx: SalesContext,
  input: CreateCustomerDepositInput,
  deps: SalesServiceDeps,
): Promise<CustomerDepositDto> {
  const { tenantId } = ctx;
  const now = deps.clock.now();

  const customer = await depositRepo.findCustomer(tx, tenantId, input.customerId);
  if (!customer?.is_active) {
    validation("VALIDATION_CUSTOMER_UNAVAILABLE", "El cliente no está disponible.");
  }
  if (input.expiresAt != null && input.expiresAt < ASUNCION_DATE.format(now)) {
    validation("VALIDATION_DEPOSIT_EXPIRES_IN_PAST", "El vencimiento de la seña ya pasó.");
  }

  const saleOrderId = input.saleOrderId ?? null;
  if (saleOrderId !== null) {
    await orderRepo.lockOrder(tx, tenantId, saleOrderId);
    const order = await depositRepo.findOrderForDeposit(tx, tenantId, saleOrderId);
    if (!order) validation("VALIDATION_ORDER_UNAVAILABLE", "El pedido no está disponible.");
    if (order.customer_id !== input.customerId) {
      conflict(
        "CONFLICT_DEPOSIT_CUSTOMER_MISMATCH",
        "La seña y el pedido no son del mismo cliente.",
      );
    }
    if (order.status !== "draft" && order.status !== "awaiting_payment") {
      conflict(
        "CONFLICT_ORDER_NOT_OPEN_FOR_DEPOSIT",
        "Solo se engancha una seña a un pedido que todavía no se cobró.",
      );
    }
  }

  const amount = BigInt(input.amountPyg);
  // El dinero de la seña entra a una cuenta (WP-T04): el cobro y sus movimientos van primero, y la
  // seña lo referencia. La sesión de caja se toma antes de escribir si es efectivo.
  const collection =
    input.payment === undefined
      ? null
      : await collections.prepareCollection(tx, { payment: input.payment, amountPyg: amount, now });
  const paymentId =
    collection === null
      ? null
      : await collections.writeCollection(tx, {
          tenantId,
          userId: ctx.userId,
          prepared: collection,
          saleOrderId: null,
          concept: "Seña recibida",
          now,
        });
  const created = await depositRepo.insertDeposit(tx, {
    tenant_id: tenantId,
    payment_id: paymentId,
    customer_id: input.customerId,
    sale_order_id: saleOrderId,
    amount_pyg: amount,
    expires_at: input.expiresAt != null ? new Date(`${input.expiresAt}T00:00:00.000Z`) : null,
    notes: input.notes ?? null,
    created_by: ctx.userId,
    created_at: now,
  });
  await recordDepositEvent(
    tx,
    ctx,
    deps,
    "deposit.received",
    { id: created.id, customerId: created.customer_id },
    amount,
    saleOrderId,
  );
  await audit(tx, ctx, "sales.deposit.create", created.id, null, {
    ...snapshot(created),
    ...(collection !== null && {
      paymentId,
      paymentAccountId: collection.accountId,
      paymentMethod: collection.plan.method,
      feePyg: collection.plan.fee.minor.toString(),
    }),
  });
  return toCustomerDeposit(created);
}

/**
 * Aplicar (total o parcialmente) una seña a un pedido (RF-VTA-07, RN-SEN-03). Rechaza, sin
 * escribir nada: un pedido que no está esperando el pago; una seña de otro cliente (o un pedido
 * sin cliente); una seña enganchada a otro pedido; más de lo que le queda a la seña (RF-VTA-08,
 * RN-SEN-02) y más de lo que le falta cubrir al pedido. Una seña o un pedido de otro tenant no
 * existen para esta sesión: 404.
 */
export async function applyDeposit(
  db: PrismaClient,
  ctx: SalesContext,
  input: ApplyCustomerDepositInput,
  deps: SalesServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<CustomerDepositDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => ({
    result: await applyInTransaction(tx, ctx, input, deps),
    statusCode: 200,
  }));
  return result;
}

async function applyInTransaction(
  tx: TenantTx,
  ctx: SalesContext,
  input: ApplyCustomerDepositInput,
  deps: SalesServiceDeps,
): Promise<CustomerDepositDto> {
  const { tenantId } = ctx;
  // 1. El pedido primero, la seña después (RN-RES-07).
  await orderRepo.lockOrder(tx, tenantId, input.saleOrderId);
  const order = await depositRepo.findOrderForDeposit(tx, tenantId, input.saleOrderId);
  if (!order) throw toTRPCError(NOT_FOUND);
  if (!(await depositRepo.lockDeposit(tx, tenantId, input.depositId))) {
    throw toTRPCError(NOT_FOUND);
  }
  const before = await depositRepo.findDeposit(tx, tenantId, input.depositId);
  if (!before) throw toTRPCError(NOT_FOUND);

  // 2. Lo que no depende de importes.
  if (order.status !== "awaiting_payment") {
    conflict(
      "CONFLICT_ORDER_NOT_AWAITING_PAYMENT",
      "Solo se aplica una seña a un pedido que está esperando el pago.",
      { status: order.status },
    );
  }
  if (order.customer_id === null || order.customer_id !== before.customer_id) {
    conflict("CONFLICT_DEPOSIT_CUSTOMER_MISMATCH", "La seña y el pedido no son del mismo cliente.");
  }
  if (before.sale_order_id !== null && before.sale_order_id !== order.id) {
    conflict(
      "CONFLICT_DEPOSIT_LINKED_TO_OTHER_ORDER",
      "La seña está enganchada a otro pedido. Desvinculala antes de aplicarla a este.",
    );
  }

  // 3. Los importes, en el dominio: la seña no se aplica por más de lo que le queda (RN-SEN-02) ni
  // el pedido recibe más de lo que le falta (RN-SEN-03).
  const requested = Money.pyg(BigInt(input.amountPyg));
  const appliedToOrder = await depositRepo.sumAppliedToOrder(tx, tenantId, order.id);
  const pending = pendingOrderBalance(Money.pyg(order.total_pyg), Money.pyg(appliedToOrder));
  const decision = applyDepositToOrder(toDomainDeposit(before), order.id, requested, pending);
  if (!decision.ok) {
    if (decision.error.code === "ORDER_BALANCE_EXCEEDED") {
      conflict(
        "CONFLICT_DEPOSIT_EXCEEDS_ORDER_BALANCE",
        "La seña no puede cubrir más de lo que le falta al pedido.",
        { pendingPyg: decision.error.pendingPyg.minor.toString() },
      );
    }
    const available = remainingDepositLiability(toDomainDeposit(before));
    conflict(
      "CONFLICT_DEPOSIT_LIMIT_EXCEEDED",
      "La seña no alcanza: no se puede aplicar más de lo que queda sin aplicar ni devolver.",
      { availablePyg: available.minor.toString() },
    );
  }

  // 4. Escritura: la aplicación y el contador, en la misma transacción (la base exige que cuadren).
  const amount = decision.value.application.amountPyg.minor;
  await depositRepo.insertApplication(tx, {
    tenant_id: tenantId,
    deposit_id: before.id,
    sale_order_id: order.id,
    amount_pyg: amount,
    applied_at: deps.clock.now(),
    applied_by: ctx.userId,
  });
  if (!(await depositRepo.addApplied(tx, tenantId, before.id, amount))) {
    throw toTRPCError(FORBIDDEN_ACTION);
  }
  await recordDepositEvent(
    tx,
    ctx,
    deps,
    "deposit.applied",
    { id: before.id, customerId: before.customer_id },
    amount,
    order.id,
  );
  const after = await depositRepo.findDeposit(tx, tenantId, before.id);
  if (!after) throw new Error("seña actualizada no se pudo releer");
  await audit(tx, ctx, "sales.deposit.apply", before.id, snapshot(before), {
    ...snapshot(after),
    appliedToOrderId: order.id,
    applicationPyg: amount.toString(),
  });
  return toCustomerDeposit(after);
}

/**
 * Desvincular la seña del pedido al que estaba enganchada (WP-C17: con una enganchada, el
 * borrador no se borra). Solo de un pedido en `draft` o `cancelled`: de uno que avanzó no, la seña
 * es de esa venta.
 */
export async function unlinkDeposit(
  db: PrismaClient,
  ctx: SalesContext,
  id: string,
): Promise<CustomerDepositDto> {
  return withTenantTx(db, ctx, async (tx) => {
    const { tenantId } = ctx;
    // Para saber qué pedido bloquear hay que leer la seña antes; se vuelve a leer con los dos bloqueos.
    const peek = await depositRepo.findDeposit(tx, tenantId, id);
    if (!peek) throw toTRPCError(NOT_FOUND);
    if (peek.sale_order_id === null) {
      conflict("CONFLICT_DEPOSIT_NOT_LINKED", "La seña no está enganchada a ningún pedido.");
    }
    const orderId = peek.sale_order_id;
    await orderRepo.lockOrder(tx, tenantId, orderId);
    if (!(await depositRepo.lockDeposit(tx, tenantId, id))) throw toTRPCError(NOT_FOUND);
    const before = await depositRepo.findDeposit(tx, tenantId, id);
    if (!before) throw toTRPCError(NOT_FOUND);
    if (before.sale_order_id !== orderId) {
      conflict("CONFLICT_DEPOSIT_NOT_LINKED", "La seña ya no está enganchada a ese pedido.");
    }
    const order = await depositRepo.findOrderForDeposit(tx, tenantId, orderId);
    if (!order) throw toTRPCError(NOT_FOUND);
    // Un pedido cancelado no va a cobrarse: la seña enganchada no tiene otra salida (aplicarla
    // exige desvincularla antes) y soltarla no mueve dinero.
    if (order.status !== "draft" && order.status !== "cancelled") {
      conflict(
        "CONFLICT_ORDER_NOT_DRAFT",
        "Solo se desvincula una seña de un pedido en borrador o cancelado.",
        { status: order.status },
      );
    }
    if (!(await depositRepo.clearSaleOrder(tx, tenantId, id, orderId))) {
      throw toTRPCError(FORBIDDEN_ACTION);
    }
    const after = await depositRepo.findDeposit(tx, tenantId, id);
    if (!after) throw new Error("seña actualizada no se pudo releer");
    await audit(tx, ctx, "sales.deposit.unlink", id, snapshot(before), snapshot(after));
    return toCustomerDeposit(after);
  });
}

/**
 * Devolver al cliente parte o todo el pasivo de una seña (RF-VTA-08, `refunded_pyg`).
 *
 * DECISIÓN PROVISIONAL (WP-C20, pendiente de WP-B11): quién autoriza la devolución. Se exigen LOS DOS
 * permisos: `sales.order:refund` (lo declara el router) Y `accounting.deposit:write` (acá). La capa 1
 * (0030) acepta el UPDATE con `deposit:write`, así que lo decide esta capa; devolver plata es más
 * sensible que registrarla, y la opción más restrictiva es la intersección. Hoy coincide con
 * dueño y encargado; el vendedor, que tiene `deposit:write` y `sales.order:write` pero no
 * `sales.order:refund`, recibe 403 (mismo módulo `sales.order`, docs/api-conventions.md §9.2).
 */
export async function refundDepositAmount(
  db: PrismaClient,
  ctx: SalesContext,
  input: RefundCustomerDepositInput,
  deps: SalesServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<CustomerDepositDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => ({
    result: await refundInTransaction(tx, ctx, input, deps),
    statusCode: 200,
  }));
  return result;
}

async function refundInTransaction(
  tx: TenantTx,
  ctx: SalesContext,
  input: RefundCustomerDepositInput,
  deps: SalesServiceDeps,
): Promise<CustomerDepositDto> {
  const { tenantId } = ctx;
  // 403 limpio y antes de escribir: el router ya pidió `sales.order:refund`.
  if (!(await orderRepo.sessionHasPermission(tx, "accounting.deposit:write"))) {
    throw toTRPCError(FORBIDDEN_ACTION);
  }
  if (!(await depositRepo.lockDeposit(tx, tenantId, input.depositId))) {
    throw toTRPCError(NOT_FOUND);
  }
  const before = await depositRepo.findDeposit(tx, tenantId, input.depositId);
  if (!before) throw toTRPCError(NOT_FOUND);

  const decision = refundDeposit(toDomainDeposit(before), Money.pyg(BigInt(input.amountPyg)));
  if (!decision.ok) {
    conflict(
      "CONFLICT_DEPOSIT_REFUND_EXCEEDS_AVAILABLE",
      "No se puede devolver más de lo que queda de la seña sin aplicar ni devolver.",
      { availablePyg: decision.error.availablePyg.minor.toString() },
    );
  }
  const amount = decision.value.refund.amountPyg.minor;
  // La plata de una seña recibida en una cuenta sale de una cuenta (WP-T04); una seña anterior, sin
  // cobro, solo mueve el pasivo. La sesión de caja se toma antes de escribir si fue efectivo.
  const payment =
    before.payment_id === null
      ? null
      : await collectionsRepo.findPayment(tx, tenantId, before.payment_id);
  const moneyRefund =
    payment === null
      ? null
      : await collections.prepareRefund(tx, {
          payment,
          alreadyRefunded: before.refunded_pyg,
          amountPyg: amount,
          accountId: input.accountId,
        });
  if (!(await depositRepo.addRefunded(tx, tenantId, before.id, amount))) {
    throw toTRPCError(FORBIDDEN_ACTION);
  }
  if (moneyRefund !== null) {
    await collections.writeRefund(tx, {
      tenantId,
      userId: ctx.userId,
      prepared: moneyRefund,
      concept: "Devolución de seña",
      now: deps.clock.now(),
    });
  }
  await recordDepositEvent(
    tx,
    ctx,
    deps,
    "deposit.refunded",
    { id: before.id, customerId: before.customer_id },
    amount,
    before.sale_order_id,
  );
  const after = await depositRepo.findDeposit(tx, tenantId, before.id);
  if (!after) throw new Error("seña actualizada no se pudo releer");
  await audit(tx, ctx, "sales.deposit.refund", before.id, snapshot(before), {
    ...snapshot(after),
    refundPyg: amount.toString(),
    reason: input.reason,
    ...(moneyRefund !== null && { refundAccountId: moneyRefund.accountId }),
  });
  return toCustomerDeposit(after);
}

// Señas (RN-SEN-01…04; ADR-013; GLOSARIO.md "Seña / depósito";
// `customer_deposits`/`customer_deposit_applications`,
// packages/db/migrations/0006_sales.sql). Una seña es un PASIVO: acredita
// `2.1.02.001 Señas de clientes` mientras no se aplica a un pedido
// (RN-SEN-01). Convertirla en ingreso es un asiento contable de
// `accounting/posting.ts` (Bloque H) — no algo que este archivo calcule ni
// decida; acá solo vive cuánto pasivo queda y si una aplicación es válida.
import { InvalidDepositInputError } from "../shared/errors.js";
import { Money } from "../shared/money.js";
import { err, ok, type Result } from "../shared/result.js";

/** RN-SEN-01 · cuenta de pasivo que acredita la seña mientras no se aplica ni se devuelve. */
export const DEPOSIT_LIABILITY_ACCOUNT_CODE = "2.1.02.001";

export interface Deposit {
  readonly id: string;
  readonly amountPyg: Money;
  readonly appliedPyg: Money;
  readonly refundedPyg: Money;
  /** `customer_deposits.expires_at` es `date`, sin vencimiento si es `null`. */
  readonly expiresAt: Date | null;
}

/** RN-SEN-01 · lo que queda como pasivo sin aplicar ni devolver — nunca ingreso, sin importar cuánto se aplicó. */
export function remainingDepositLiability(deposit: Deposit): Money {
  return deposit.amountPyg.minus(deposit.appliedPyg).minus(deposit.refundedPyg);
}

export interface DepositApplication {
  readonly depositId: string;
  readonly saleOrderId: string;
  readonly amountPyg: Money;
}

/**
 * Objeto plano con `code` — mismo criterio que `FreightError`
 * (procurement/freight.ts): esto se devuelve dentro de un `Result`, nadie
 * lo lanza. Es justo el ejemplo que cita docs/domain-contracts.md §4 ("seña
 * sobre-aplicada") de un fallo que el negocio contempla.
 */
export type DepositApplicationError =
  | {
      readonly code: "DEPOSIT_LIMIT_EXCEEDED";
      readonly amountPyg: Money;
      readonly appliedPyg: Money;
      readonly refundedPyg: Money;
      readonly requestedPyg: Money;
    }
  | {
      /** Se pidió aplicar más de lo que le falta cubrir al pedido (total menos lo ya aplicado). */
      readonly code: "ORDER_BALANCE_EXCEEDED";
      readonly pendingPyg: Money;
      readonly requestedPyg: Money;
    };

/**
 * Lo que le falta cubrir a un pedido con señas: su total menos lo ya aplicado (RN-SEN-03: un
 * pedido puede recibir varias señas, cada aplicación es una fila propia). Nunca negativo: un
 * pedido que ya recibió más que su total (datos viejos o ETL) no tiene saldo, no uno negativo.
 */
export function pendingOrderBalance(totalPyg: Money, appliedToOrderPyg: Money): Money {
  const pending = totalPyg.minus(appliedToOrderPyg);
  return pending.isNegative() ? Money.zero("PYG") : pending;
}

/**
 * RN-SEN-02, RN-SEN-03 · aplica `requestedPyg` de `deposit` al pedido
 * `saleOrderId`. El límite `applied_pyg + refunded_pyg ≤ amount_pyg`
 * (RN-SEN-02) se revalida ACÁ, siempre — es un INVARIANTE, no una
 * precondición que el llamador ya garantiza (mismo `deposit.appliedPyg`
 * que se le pasa a esta función pudo quedar desactualizado entre que se
 * leyó y que se llamó). Cada aplicación es su propia fila (RN-SEN-03,
 * `customer_deposit_applications`): esta función no muta `deposit`, solo
 * devuelve el registro de la aplicación y el pasivo que queda, para que el
 * llamador decida qué persistir.
 *
 * `orderPendingPyg` (opcional) es lo que le falta cubrir al pedido
 * (`pendingOrderBalance`): si se pasa, aplicar más que eso devuelve
 * `ORDER_BALANCE_EXCEEDED` — una seña no cubre más que la venta que la recibe.
 *
 * **Ejemplo verificado (RN-SEN-03).** Seña de Gs. 500.000 aplicada íntegra
 * a un pedido: `remainingLiability` da 0 — el pasivo se agotó, tal como
 * describe el ejemplo de docs/domain-rules.md.
 */
export function applyDepositToOrder(
  deposit: Deposit,
  saleOrderId: string,
  requestedPyg: Money,
  orderPendingPyg?: Money,
): Result<{ application: DepositApplication; remainingLiability: Money }, DepositApplicationError> {
  if (requestedPyg.isNegative() || requestedPyg.isZero()) {
    throw new InvalidDepositInputError(
      `applyDepositToOrder requiere requestedPyg positivo, recibido ${requestedPyg.minor.toString()}.`,
    );
  }

  if (orderPendingPyg !== undefined && requestedPyg.compare(orderPendingPyg) > 0) {
    return err({ code: "ORDER_BALANCE_EXCEEDED", pendingPyg: orderPendingPyg, requestedPyg });
  }

  const projectedApplied = deposit.appliedPyg.plus(requestedPyg);
  const projectedCommitted = projectedApplied.plus(deposit.refundedPyg);

  if (projectedCommitted.compare(deposit.amountPyg) > 0) {
    return err({
      code: "DEPOSIT_LIMIT_EXCEEDED",
      amountPyg: deposit.amountPyg,
      appliedPyg: deposit.appliedPyg,
      refundedPyg: deposit.refundedPyg,
      requestedPyg,
    });
  }

  return ok({
    application: { depositId: deposit.id, saleOrderId, amountPyg: requestedPyg },
    remainingLiability: deposit.amountPyg.minus(projectedApplied).minus(deposit.refundedPyg),
  });
}

/**
 * RN-SEN-04 · una seña vencida con saldo sin aplicar NO se cancela sola:
 * aparece en un reporte para decisión humana (devolución, aplicación
 * forzada, reconocimiento como ingreso — una decisión de negocio y
 * contable, no del sistema). Esta función solo identifica el caso para ese
 * reporte; a propósito, este archivo no tiene ningún `cancelDeposit` ni
 * `autoApplyDeposit` "para prolijidad".
 */
export function isDepositAwaitingManualReview(deposit: Deposit, now: Date): boolean {
  if (deposit.expiresAt === null) return false;
  return (
    deposit.expiresAt.getTime() < now.getTime() && !remainingDepositLiability(deposit).isZero()
  );
}

export interface DepositRefund {
  readonly depositId: string;
  readonly amountPyg: Money;
}

export type DepositRefundError = {
  readonly code: "DEPOSIT_REFUND_EXCEEDS_AVAILABLE";
  readonly availablePyg: Money;
  readonly requestedPyg: Money;
};

/**
 * RN-SEN-02, RF-VTA-08 · devuelve `requestedPyg` de la seña al cliente: sube `refunded_pyg`. Solo
 * se devuelve lo que sigue siendo pasivo — lo recibido menos lo aplicado a pedidos y lo ya
 * devuelto —: lo aplicado ya es de una venta y se revierte con ella (caso borde 15), no se
 * devuelve por acá. Revalida el límite siempre, como `applyDepositToOrder`, porque el saldo que
 * recibe pudo quedar viejo.
 */
export function refundDeposit(
  deposit: Deposit,
  requestedPyg: Money,
): Result<{ refund: DepositRefund; remainingLiability: Money }, DepositRefundError> {
  if (requestedPyg.isNegative() || requestedPyg.isZero()) {
    throw new InvalidDepositInputError(
      `refundDeposit requiere requestedPyg positivo, recibido ${requestedPyg.minor.toString()}.`,
    );
  }
  const available = remainingDepositLiability(deposit);
  if (requestedPyg.compare(available) > 0) {
    return err({ code: "DEPOSIT_REFUND_EXCEEDS_AVAILABLE", availablePyg: available, requestedPyg });
  }
  return ok({
    refund: { depositId: deposit.id, amountPyg: requestedPyg },
    remainingLiability: available.minus(requestedPyg),
  });
}

/**
 * Los hechos de una seña que el motor de posteo convierte en asiento (RN-CTB-04; docs/domain-rules.md
 * RN-CTB-05). Los tres son plantillas de `posting_rules` (`deposit.received`, `deposit.applied`
 * sembradas, apagadas; `deposit.refunded` todavía sin regla): el asiento lo arma el motor (WP-H01)
 * desde `payload.amount_pyg`, no este archivo. Acá solo se dice qué pasó, con importes como
 * `string` (nunca `number` ni `bigint` en un `jsonb`).
 */
export type DepositEventCode = "deposit.received" | "deposit.applied" | "deposit.refunded";

export interface DepositAccountingEvent {
  readonly eventCode: DepositEventCode;
  readonly sourceType: "customer_deposit";
  readonly sourceId: string;
  readonly payload: {
    readonly amount_pyg: string;
    readonly deposit_id: string;
    readonly customer_id: string;
    readonly sale_order_id: string | null;
  };
}

export function depositAccountingEvent(
  eventCode: DepositEventCode,
  deposit: { readonly id: string; readonly customerId: string },
  amountPyg: Money,
  saleOrderId: string | null,
): DepositAccountingEvent {
  if (amountPyg.isNegative() || amountPyg.isZero()) {
    throw new InvalidDepositInputError(
      `depositAccountingEvent requiere un importe positivo, recibido ${amountPyg.minor.toString()}.`,
    );
  }
  return {
    eventCode,
    sourceType: "customer_deposit",
    sourceId: deposit.id,
    payload: {
      amount_pyg: amountPyg.minor.toString(),
      deposit_id: deposit.id,
      customer_id: deposit.customerId,
      sale_order_id: saleOrderId,
    },
  };
}

/** `unposted_events.reason` (docs/data-model.md; RN-CTB-05: un evento sin postear nunca se descarta en silencio). */
export type UnpostedReason = "rule_missing" | "rule_disabled" | "error";

/**
 * Por qué un evento de seña queda en la bandeja y no en un asiento. Sin regla: `rule_missing`;
 * con la regla apagada (se encienden de a una): `rule_disabled`. Con la regla encendida también
 * queda sin postear, porque el motor (WP-H01) todavía no existe: `error`, no un silencio. Cuando
 * el motor exista, solo llegan acá los que no pudo postear.
 */
export function unpostedReasonForRule(
  rule: { readonly isEnabled: boolean } | null,
): UnpostedReason {
  if (rule === null) return "rule_missing";
  return rule.isEnabled ? "error" : "rule_disabled";
}

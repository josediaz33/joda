import type { OrderPaymentsDto, SupplierPaymentDto } from "@joda/contracts";
import { PAYABLE_ORDER_STATUSES, summarizeOrderPayments } from "@joda/domain";
import type { OrderBalanceRow, PaymentRow } from "./repository.js";

/** Un pago de la orden; el que lo anuló sale de la propia lista (las anulaciones son filas de ella). */
export function toSupplierPayment(
  row: PaymentRow,
  reversedBy: ReadonlyMap<string, string>,
): SupplierPaymentDto {
  return {
    id: row.id,
    purchaseOrderId: row.purchase_order_id,
    kind: row.kind as SupplierPaymentDto["kind"],
    reversesPaymentId: row.reverses_payment_id,
    reversedByPaymentId: reversedBy.get(row.id) ?? null,
    accountId: row.account_id,
    currency: row.currency as SupplierPaymentDto["currency"],
    amountMinor: row.amount_minor.toString(),
    fxRateToPyg: row.fx_rate_to_pyg,
    amountPyg: row.amount_pyg.toString(),
    reference: row.reference,
    reason: row.reason,
    occurredAt: row.occurred_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
    cashSessionId: row.session_id,
  };
}

/** Lo que se debe, lo pagado y lo que falta de una orden, con sus pagos. */
export function toOrderPayments(
  orderId: string,
  balance: OrderBalanceRow,
  payments: readonly PaymentRow[],
): OrderPaymentsDto {
  const summary = summarizeOrderPayments(balance.due_minor, balance.paid_minor);
  const reversedBy = new Map(
    payments.flatMap((row) =>
      row.reverses_payment_id === null ? [] : [[row.reverses_payment_id, row.id] as const],
    ),
  );
  return {
    purchaseOrderId: orderId,
    currency: balance.currency as OrderPaymentsDto["currency"],
    orderStatus: balance.status,
    dueMinor: summary.dueMinor.toString(),
    paidMinor: summary.paidMinor.toString(),
    remainingMinor: summary.remainingMinor.toString(),
    status: summary.status,
    payable:
      (PAYABLE_ORDER_STATUSES as readonly string[]).includes(balance.status) &&
      summary.remainingMinor > 0n,
    payments: payments.map((row) => toSupplierPayment(row, reversedBy)),
  };
}

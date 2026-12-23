import type { AccountDto, AccountMovementDto, AccountOptionDto } from "@joda/contracts";
import { balanceDelta, Money, type AccountType } from "@joda/domain";
import { toCategoryRef } from "../cashbox/mappers.js";
import type { AccountMovementRow, AccountRow } from "./repository.js";

export interface ChartAccountLabel {
  readonly code: string;
  readonly name: string;
}

export function toAccount(row: AccountRow, chart: ChartAccountLabel | undefined): AccountDto {
  return {
    id: row.id,
    name: row.name,
    type: row.account_type as AccountDto["type"],
    currency: row.currency as AccountDto["currency"],
    isCashbox: row.is_cashbox,
    chartAccountId: row.chart_account_id,
    chartAccountCode: chart?.code ?? null,
    chartAccountName: chart?.name ?? null,
    // La fila de saldo existe siempre (la crea la base) y se lee con el mismo permiso que la cuenta.
    balanceMinor: row.account_balances!.balance_minor.toString(),
    archivedAt: row.archived_at === null ? null : row.archived_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

export function toAccountOption(row: {
  account_id: string;
  name: string;
  account_type: string;
  currency: string;
  is_cashbox: boolean;
}): AccountOptionDto {
  return {
    id: row.account_id,
    name: row.name,
    type: row.account_type as AccountOptionDto["type"],
    currency: row.currency as AccountOptionDto["currency"],
    isCashbox: row.is_cashbox,
  };
}

/** El pedido del cobro; de una seña, al que está enganchada o el último al que se aplicó. */
function saleOrderOf(row: AccountMovementRow): string | null {
  const payment = row.payments;
  if (!payment) return null;
  const deposit = payment.customer_deposits[0];
  return (
    payment.sale_order_id ??
    deposit?.sale_order_id ??
    deposit?.customer_deposit_applications[0]?.sale_order_id ??
    null
  );
}

export function toAccountMovement(
  row: AccountMovementRow,
  accountType: AccountType,
  reversedBy: string | undefined,
): AccountMovementDto {
  const direction = row.direction as AccountMovementDto["direction"];
  const currency = row.currency as AccountMovementDto["currency"];
  return {
    id: row.id,
    accountId: row.account_id,
    kind: row.kind as AccountMovementDto["kind"],
    direction,
    currency,
    amountMinor: row.amount_minor.toString(),
    balanceChangeMinor: balanceDelta(
      accountType,
      direction,
      Money.of(row.amount_minor, currency),
    ).minor.toString(),
    fxRateToPyg: row.fx_rate_to_pyg.toString(),
    amountPyg: row.amount_pyg.toString(),
    concept: row.concept,
    category: toCategoryRef(row.movement_categories),
    transferId: row.transfer_id,
    supplierPaymentId: row.supplier_payment_id,
    paymentId: row.payment_id,
    saleOrderId: saleOrderOf(row),
    purchaseOrderId: row.supplier_payments?.purchase_order_id ?? null,
    reference: row.reference,
    cashSessionId: row.session_id,
    reversesMovementId: row.reverses_movement_id,
    reversedByMovementId: reversedBy ?? null,
    occurredAt: row.occurred_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
  };
}

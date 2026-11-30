import type { CustomerDepositDto } from "@joda/contracts";
import type { DepositRow } from "./depositRepository.js";

/** `expires_at` es `date`: sin hora, y Prisma lo entrega a medianoche UTC. */
function toDateOnly(value: Date | null): string | null {
  return value === null ? null : value.toISOString().slice(0, 10);
}

export function toCustomerDeposit(row: DepositRow): CustomerDepositDto {
  return {
    id: row.id,
    customerId: row.customer_id,
    saleOrderId: row.sale_order_id,
    amountPyg: row.amount_pyg.toString(),
    appliedPyg: row.applied_pyg.toString(),
    refundedPyg: row.refunded_pyg.toString(),
    availablePyg: (row.amount_pyg - row.applied_pyg - row.refunded_pyg).toString(),
    expiresAt: toDateOnly(row.expires_at),
    notes: row.notes,
    createdAt: row.created_at.toISOString(),
    createdBy: row.created_by,
    applications: row.customer_deposit_applications.map((application) => ({
      id: application.id,
      saleOrderId: application.sale_order_id,
      amountPyg: application.amount_pyg.toString(),
      appliedAt: application.applied_at.toISOString(),
      appliedBy: application.applied_by,
    })),
  };
}

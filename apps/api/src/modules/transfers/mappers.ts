import type { TransferDto } from "@joda/contracts";
import type { LegRow } from "./repository.js";

/**
 * Las dos patas como una sola operación: la salida es el origen, la entrada el destino. El cambio
 * es el de la pata en dólares («1» si las dos son en guaraníes) y el valor en guaraníes es el mismo
 * en las dos (lo exige la base).
 */
export function toTransfer(
  legs: readonly LegRow[],
  links: { reversesTransferId: string | null; reversedByTransferId: string | null },
): TransferDto {
  const out = legs.find((leg) => leg.direction === "out")!;
  const incoming = legs.find((leg) => leg.direction === "in")!;
  const foreign = [out, incoming].find((leg) => leg.currency === "USD");
  return {
    id: out.transfer_id!,
    fromAccountId: out.account_id,
    toAccountId: incoming.account_id,
    fromAmountMinor: out.amount_minor.toString(),
    fromCurrency: out.currency as TransferDto["fromCurrency"],
    toAmountMinor: incoming.amount_minor.toString(),
    toCurrency: incoming.currency as TransferDto["toCurrency"],
    fxRateToPyg: foreign === undefined ? "1" : foreign.fx_rate_to_pyg.toString(),
    amountPyg: out.amount_pyg.toString(),
    concept: out.concept,
    occurredAt: out.occurred_at.toISOString(),
    createdAt: out.created_at.toISOString(),
    createdBy: out.created_by,
    cashSessionId: out.session_id ?? incoming.session_id,
    ...links,
  };
}

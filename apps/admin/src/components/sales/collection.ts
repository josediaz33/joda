import { collectionPaymentInput, type CollectionPaymentInput } from "@joda/contracts";
import { collectionFee, Money } from "@joda/domain";
import { occurredAtFor } from "../treasury/treasuryView";
import type { PaymentMethod } from "./quickSale";

// Cobro y seña a una cuenta (WP-T06b; docs/domain-rules.md RN-COB-01…05). Solo arma lo que se manda:
// el importe lo calcula el servidor y la comisión la fija la base. El QR es un cobro con tarjeta.

export type CollectionChoice = PaymentMethod | "qr";

export const COLLECTION_CHOICES: readonly { value: CollectionChoice; label: string }[] = [
  { value: "cash", label: "Efectivo" },
  { value: "card", label: "Tarjeta" },
  { value: "qr", label: "QR" },
  { value: "transfer_sipap", label: "Transferencia" },
  { value: "wallet", label: "Billetera" },
  { value: "other", label: "Otro" },
];

export function methodOf(choice: CollectionChoice): PaymentMethod {
  return choice === "qr" ? "card" : choice;
}

/**
 * El `payment` de un cobro, o `null` si falta la cuenta. La fecha de un día anterior queda al mediodía
 * de Asunción; hoy (y el efectivo, que ocurre en el momento) no la manda.
 */
export function buildCollectionPayment(input: {
  choice: CollectionChoice;
  accountId: string;
  day: string;
  today: string;
}): CollectionPaymentInput | null {
  const method = methodOf(input.choice);
  const capturedAt = method === "cash" ? undefined : occurredAtFor(input.day, input.today);
  const parsed = collectionPaymentInput.safeParse({
    accountId: input.accountId,
    method,
    ...(input.choice === "qr" && { provider: "qr" }),
    ...(capturedAt !== undefined && { capturedAt }),
  });
  return parsed.success ? parsed.data : null;
}

/** La comisión y lo que entra a la cuenta, con el redondeo del dominio (la base comprueba el mismo). */
export function netOfFee(amountPyg: string, rateBp: number): { fee: string; net: string } | null {
  const amount = BigInt(amountPyg);
  if (amount <= 0n) return null;
  const fee = collectionFee(Money.pyg(amount), rateBp).minor;
  return { fee: fee.toString(), net: (amount - fee).toString() };
}

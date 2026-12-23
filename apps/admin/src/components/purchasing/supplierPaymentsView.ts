import type { SupplierPaymentStatusDto } from "@joda/contracts";
import type { Currency } from "../treasury/treasuryView";

export const PAYMENT_STATUS_LABEL: Record<SupplierPaymentStatusDto, string> = {
  unpaid: "Sin pagar",
  partial: "Pago parcial",
  paid: "Pagada",
};

/** Lo que falta, como se escribe en el campo del importe: «150000» en guaraníes, «190,50» en dólares. */
export function amountText(minor: string, currency: Currency): string {
  if (currency === "PYG") return minor;
  const cents = minor.padStart(3, "0");
  return `${cents.slice(0, -2)},${cents.slice(-2)}`;
}

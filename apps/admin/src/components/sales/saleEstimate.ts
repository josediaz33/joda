import type { AdminVariant } from "@joda/contracts";
import { Money, Quantity, priceSaleOrder } from "@joda/domain";
import { parsePygText } from "./salesView";

// WP-E08d · El total del pedido en vivo, antes de crearlo. La cuenta es la de la API: `priceSaleOrder`
// de `packages/domain` (RN-VTA-01, RN-IVA-01…04), ejecutada en el navegador según
// `docs/frontend-spec.md` §8.8 — se reusa la función, nunca una copia. El servidor recalcula al crear y,
// si el `totalPyg` que se vio no coincide (un precio cambió entremedio), rechaza con
// `VALIDATION_TOTAL_MISMATCH`.

/** Lo que la pantalla sabe de una línea: la variante elegida (si hay) y la cantidad tal como se escribió. */
export interface EstimateLineInput {
  readonly variant: Pick<AdminVariant, "pricePyg" | "vatRate"> | undefined;
  readonly qty: string;
}

/** Los importes del pedido como string de guaraníes enteros, igual que los devuelve la API. */
export interface SaleOrderEstimateAmounts {
  readonly subtotalPyg: string;
  readonly discountPyg: string;
  readonly totalPyg: string;
  readonly vat10Pyg: string;
  readonly vat5Pyg: string;
  readonly exemptPyg: string;
}

export type SaleOrderEstimate =
  /** Falta elegir alguna variante o alguna cantidad no es un entero positivo: no hay total que mostrar. */
  | { readonly kind: "incomplete" }
  /** El descuento escrito no son guaraníes. */
  | { readonly kind: "invalid-discount" }
  /** El dominio rechaza el pedido tal como está (`priceSaleOrder`). */
  | { readonly kind: "rejected"; readonly code: "NEGATIVE_TOTAL" | "SUBTOTAL_TOO_LARGE" }
  | ({ readonly kind: "ready" } & SaleOrderEstimateAmounts);

/** Unidades de una línea como se escriben: entero positivo de hasta 6 dígitos (`wholeQuantity`). */
export const WHOLE_QTY = /^[1-9]\d{0,5}$/;
const PYG_DIGITS = /^\d+$/;

/**
 * El total estimado del pedido entero. Solo se calcula cuando TODAS las líneas están completas: un total
 * parcial no es el que se manda, y mostrarlo invitaría a confundirlo con el del pedido.
 */
export function estimateSaleOrder(
  lines: readonly EstimateLineInput[],
  discountText: string,
): SaleOrderEstimate {
  if (lines.length === 0) return { kind: "incomplete" };
  for (const line of lines) {
    if (!line.variant || !PYG_DIGITS.test(line.variant.pricePyg)) return { kind: "incomplete" };
    if (!WHOLE_QTY.test(line.qty.trim())) return { kind: "incomplete" };
  }
  const discount = discountText.trim() === "" ? "0" : parsePygText(discountText);
  if (discount === null) return { kind: "invalid-discount" };

  const priced = priceSaleOrder({
    lines: lines.map((line) => ({
      unitPrice: Money.pyg(BigInt(line.variant!.pricePyg)),
      qty: Quantity.units(Number(line.qty.trim())),
      vatRate: line.variant!.vatRate,
    })),
    discountPyg: Money.pyg(BigInt(discount)),
  });
  if (!priced.ok) return { kind: "rejected", code: priced.error.code };
  const order = priced.value;
  return {
    kind: "ready",
    subtotalPyg: order.subtotalPyg.minor.toString(),
    discountPyg: order.discountPyg.minor.toString(),
    totalPyg: order.totalPyg.minor.toString(),
    vat10Pyg: order.vat10Pyg.minor.toString(),
    vat5Pyg: order.vat5Pyg.minor.toString(),
    exemptPyg: order.exemptPyg.minor.toString(),
  };
}

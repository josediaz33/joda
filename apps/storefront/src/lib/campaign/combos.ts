// Combos de decants (WP-S12): lógica pura. «Por separado» y ahorro salen SIEMPRE del catálogo.
import { COMBO_SIZES_ML, type ComboConfig } from "../../config/combos";
import type { CartProduct } from "../cart/cart";
import type { Availability, Product, Variant } from "../catalog/types";

export type ComboSizeOption = {
  ml: number;
  /** Id de la línea de la bolsa. */
  id: string;
  pricePyg: string;
  separatePyg: string;
  savingPyg: string;
  availability: Availability;
};

export type ResolvedCombo = {
  id: string;
  name: string;
  image: string;
  items: string[];
  sizes: ComboSizeOption[];
};

export type SkippedCombo = { id: string; ml: number | null; detail: string };

export type ComboResolution = { shown: ResolvedCombo[]; skipped: SkippedCombo[] };

export const COMBO_IMAGE_SIZE = 640;

export const comboImage = (id: string) => `/images/combos/${id}.webp`;

/** El peor estado manda: con un perfume a consultar, el combo entero es a consultar. */
function worstAvailability(variants: readonly Variant[]): Availability {
  const states = variants.map((variant) => variant.availability);
  return states.includes("consult") ? "consult" : states.includes("low") ? "low" : "available";
}

export function resolveCombos(
  products: readonly Product[],
  combos: readonly ComboConfig[],
): ComboResolution {
  const resolution: ComboResolution = { shown: [], skipped: [] };
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  for (const combo of combos) {
    if (!combo.visible) {
      resolution.skipped.push({ id: combo.id, ml: null, detail: "oculto en la configuración" });
      continue;
    }
    const sizes: ComboSizeOption[] = [];
    for (const ml of COMBO_SIZES_ML) {
      const variants: Variant[] = [];
      const missing: string[] = [];
      for (const item of combo.items) {
        const product = bySlug.get(item.slug);
        const variant =
          product?.kind === "perfume"
            ? product.variants.find(
                // Un decant «Consultar precio» no tiene tamaño ni precio: no entra a un combo.
                (v) => v.format === "decant" && v.volumeMl === ml && v.pricePyg !== null,
              )
            : undefined;
        if (variant) variants.push(variant);
        else missing.push(item.label);
      }
      if (missing.length) {
        resolution.skipped.push({ id: combo.id, ml, detail: `falta ${missing.join(", ")}` });
        continue;
      }
      const pricePyg = combo.pricesPyg[ml];
      // Los formatos de combo tienen tamaño, así que nunca son un «Consultar precio».
      const separate = variants.reduce((sum, variant) => sum + BigInt(variant.pricePyg ?? "0"), 0n);
      if (!/^[1-9]\d*$/.test(pricePyg) || BigInt(pricePyg) >= separate) {
        resolution.skipped.push({ id: combo.id, ml, detail: "no es más barato que por separado" });
        continue;
      }
      sizes.push({
        ml,
        id: `combo-${combo.id}-${ml}`,
        pricePyg,
        separatePyg: String(separate),
        savingPyg: String(separate - BigInt(pricePyg)),
        availability: worstAvailability(variants),
      });
    }
    if (sizes.length) {
      resolution.shown.push({
        id: combo.id,
        name: combo.name,
        image: comboImage(combo.id),
        items: combo.items.map((item) => item.label),
        sizes,
      });
    }
  }
  return resolution;
}

/** La línea de la bolsa de un combo en un tamaño: con el detalle de lo que incluye. */
export function comboCartProduct(combo: ResolvedCombo, size: ComboSizeOption): CartProduct {
  return {
    id: size.id,
    name: `Combo ${combo.name}`,
    label: `${combo.items.length} decants de ${size.ml} ml`,
    pricePyg: size.pricePyg,
    availability: size.availability,
    detail: combo.items,
    image: combo.image,
  };
}

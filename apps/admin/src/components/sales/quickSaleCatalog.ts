import type { AdminProduct, AdminVariant, VariantType } from "@joda/contracts";
import { formatQuantity } from "@joda/ui/format/quantity";

// WP-E16 · Qué se puede vender en el mostrador y cómo se busca. La API de catálogo no tiene
// búsqueda: se filtra acá sobre el catálogo cargado.

export interface Sellable {
  readonly product: AdminProduct;
  readonly variant: AdminVariant;
}

const TYPE_LABEL: Readonly<Record<VariantType, string>> = {
  sealed: "Sellado",
  decant: "Decant",
  tester: "Tester",
  unit: "Unidad",
  supply: "Insumo",
  bulk: "Granel",
};

export function variantLabel(variant: AdminVariant): string {
  const type = TYPE_LABEL[variant.variantType];
  return variant.sizeMl ? `${type} ${formatQuantity(variant.sizeMl, "ml")}` : type;
}

/**
 * Solo lo que la venta rápida puede llevar hasta cobrado. Quedan fuera el granel y los insumos, el
 * decant para stock (409 al confirmar, RN-VTA-10), lo que obliga a elegir lote (RN-VTA-09) y lo que
 * no tiene precio. Un producto que no está activo se vende desde «Nuevo pedido».
 */
export function isQuickSellable({ product, variant }: Sellable): boolean {
  if (product.status !== "active") return false;
  if (variant.variantType === "bulk" || variant.variantType === "supply") return false;
  if (variant.variantType === "decant" && variant.productionMode !== "made_to_order") return false;
  if (variant.allocationPolicy === "manual") return false;
  if (variant.allocationPolicy === "serial" && !variant.isSerialized) return false;
  return /^[1-9]\d*$/.test(variant.pricePyg);
}

export function isDecantOnDemand(variant: AdminVariant): boolean {
  return variant.variantType === "decant" && variant.productionMode === "made_to_order";
}

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Todas las palabras escritas tienen que aparecer en el nombre, el SKU o el tipo y tamaño. */
export function searchSellable(
  products: readonly AdminProduct[],
  query: string,
): readonly Sellable[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return products.flatMap((product) =>
    product.variants
      .map((variant) => ({ product, variant }))
      .filter((item) => {
        if (!isQuickSellable(item)) return false;
        const haystack = fold(`${product.name} ${item.variant.sku} ${variantLabel(item.variant)}`);
        return words.every((word) => haystack.includes(word));
      }),
  );
}

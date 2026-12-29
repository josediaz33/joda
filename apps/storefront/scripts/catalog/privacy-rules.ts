// Reglas de privacidad del catálogo público, compartidas por las pruebas (WP-S01).

// Campos que jamás pueden aparecer en el catálogo público (WP-S01, ADR-027).
export const FORBIDDEN_KEYS = [
  "costPYG",
  "costUSD",
  "exchangeRateUsed",
  "stockSealed",
  "stockOpenML",
  "minStock",
  "notes",
  "supplierId",
  "supplier",
  "suppliers",
  "customer",
  "customers",
  "customerId",
  "imageIds",
  "categoryIds",
  "catalogVisible",
  "createdAt",
  "updatedAt",
  "sellingPricePYG",
  "price3ML",
  "price5ML",
  "price10ML",
  "price30ML",
  "sizeML",
  "concentration",
  "olfactiveFamily",
  // Ventas (WP-S11): de ellas solo sale el orden de «Los más vendidos».
  "saleItems",
  "sales",
  "saleId",
  "productId",
  "quantity",
  "unitsSold",
  "units",
  "unitPrice",
  "unitCost",
  "profit",
  "totalAmount",
  "customerName",
  "customerPhone",
];

// Lista blanca: las únicas claves que puede tener la salida, por nivel.
export const ALLOWED_KEYS = new Set([
  "products",
  "bestSellers",
  "perfumes",
  "decants",
  "watches",
  "id",
  "name",
  "slug",
  "brand",
  "image",
  "imageAlt",
  "bottleImage",
  "description",
  "kind",
  "family",
  "gender",
  "segment",
  "variants",
  "pricePyg",
  "availability",
  "format",
  "label",
  "volumeMl",
  "pricePerMlPyg",
  "src",
  "srcSet",
  "width",
  "height",
  "background",
  // Combos en el índice de la bolsa (WP-S12): nombres públicos de los perfumes que incluye.
  "detail",
]);

export function collectKeys(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((item) => collectKeys(item, into));
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      into.add(key);
      collectKeys(child, into);
    }
  }
  return into;
}

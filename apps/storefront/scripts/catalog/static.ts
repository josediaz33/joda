// Aplica los productos cargados a mano (`config/static-products.ts`, WP-S22) sobre los formatos que
// salieron del v2. Puro. Devuelve avisos para el comando del catálogo: qué línea ya se puede borrar,
// dónde la lista de ofertas le gana al v2 y qué no se agregó.
import type { StaticFormat, StaticProduct } from "../../src/config/static-products.ts";
import { pricePerMl } from "../../src/lib/catalog/price-per-ml.ts";
import type { Variant } from "../../src/lib/catalog/types.ts";

export type StaticNotices = {
  /** Líneas de `static-products.ts` que el v2 ya cubre: se pueden borrar. */
  deletable: string[];
  /** Formatos donde la lista de ofertas le gana a un precio distinto del v2. */
  overridden: string[];
  /** Decants sin precio que no se agregan porque el v2 oculta sus decants. */
  hidden: string[];
};

type Context = {
  slug: string;
  /** Todas las filas del v2 de la ficha, visibles o no. */
  rows: readonly Record<string, unknown>[];
};

const WORD = { sealed: "Sellado", tester: "Tester" } as const;

function applyConsult(variants: Map<string, Variant>, context: Context, notices: StaticNotices) {
  const { slug, rows } = context;
  if ([...variants.values()].some((variant) => variant.format === "decant")) {
    notices.deletable.push(`${slug} · decant: el v2 ya trae precio`);
    return;
  }
  const sources = rows.filter((row) => row.type === "decant_source");
  if (sources.length > 0 && sources.every((row) => row.catalogVisible === false)) {
    notices.hidden.push(`${slug} · decant: oculto en el v2`);
    return;
  }
  const id = `${slug}-decant`;
  variants.set(id, {
    id,
    format: "decant",
    label: "Decant",
    volumeMl: 0,
    pricePyg: null,
    pricePerMlPyg: null,
    availability: "consult",
  });
}

function applyPriced(
  variants: Map<string, Variant>,
  format: Exclude<StaticFormat, { format: "decant" }>,
  context: Context,
  notices: StaticNotices,
) {
  const { slug } = context;
  // Sin tamaño en la lista, vale el del v2 (sea cual sea): no se crea un segundo formato igual.
  const existing = [...variants.values()].find(
    (variant) =>
      variant.format === format.format &&
      (format.volumeMl === null || variant.volumeMl === format.volumeMl),
  );
  const where = `${slug} · ${format.format}`;
  if (existing && existing.pricePyg !== format.pricePyg) {
    notices.overridden.push(
      `${where}: la lista (${format.pricePyg}) le gana al v2 (${existing.pricePyg ?? "sin precio"})`,
    );
  } else if (existing && existing.availability !== "consult") {
    notices.deletable.push(`${where}: el v2 ya trae el mismo precio y stock`);
  }
  const volumeMl = existing?.volumeMl ?? format.volumeMl ?? 0;
  const word = WORD[format.format];
  const id = existing?.id ?? `${slug}-${format.format}${volumeMl ? `-${volumeMl}` : ""}`;
  variants.set(id, {
    id,
    format: format.format,
    label: format.label ?? existing?.label ?? (volumeMl ? `${word} ${volumeMl} ml` : word),
    volumeMl,
    pricePyg: format.pricePyg,
    pricePerMlPyg:
      volumeMl && !format.label ? String(pricePerMl(Number(format.pricePyg), volumeMl)) : null,
    availability: "available",
  });
}

/** Completa (nunca duplica) los formatos de una ficha con lo cargado a mano. */
export function applyStatic(
  variants: Map<string, Variant>,
  curated: StaticProduct,
  context: Context,
  notices: StaticNotices,
): void {
  for (const format of curated.formats) {
    if (format.format === "decant") applyConsult(variants, context, notices);
    else applyPriced(variants, format, context, notices);
  }
}

/** Marca y nombre sin concentración ni mililitros, para detectar un posible duplicado. */
export function looseKey(brand: string, name: string): string {
  return `${brand} ${name}`
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\b\d+\s*ml\b/g, " ")
    .replace(/\b(edp|edt|edc|extrait|eau|de|parfum|toilette|tester)\b/g, " ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

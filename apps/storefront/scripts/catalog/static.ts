// Aplica los productos cargados a mano (`config/static-products.ts`, WP-S22) sobre los formatos que
// salieron del v2. Puro. Devuelve avisos para el comando del catálogo: qué línea ya se puede borrar,
// dónde la lista de ofertas le gana al v2, qué no se agregó y qué hay que corregir en el v2.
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
  /** Lo que no se resuelve solo: conviene corregirlo en el v2 antes de tocar la línea. */
  attention: string[];
};

type Context = {
  slug: string;
  /** Todas las filas del v2 de la ficha, visibles o no. */
  rows: readonly Record<string, unknown>[];
  /** Concentración («EDP», «EDT»…) que publicaría el v2 sin la línea; vacía si no la dice. */
  concentration: string;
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

type Priced = Exclude<StaticFormat, { format: "decant" }>;
type Row = Record<string, unknown>;

const rowMl = (row: Row) => Number(row.sizeML);
const saysMl = (name: unknown, ml: number) =>
  new RegExp(`\\b${ml}\\s*ml\\b`, "i").test(String(name));
const sizes = (variants: readonly Variant[]) => variants.map((v) => `${v.volumeMl} ml`).join(" y ");

/**
 * El formato del v2 que es el mismo de la línea. `skip`: no se puede saber cuál es.
 * `renamed`: el v2 guarda otro tamaño que el que dice su propio nombre («105 ML» con 100 ml).
 */
function matchV2(
  same: readonly Variant[],
  format: Priced,
  rows: readonly Row[],
  where: string,
  notices: StaticNotices,
): { existing: Variant | undefined; renamed?: boolean } | "skip" {
  const ml = format.volumeMl;
  if (ml === null) {
    // Sin tamaño en la lista, vale el único del v2: no se crea un segundo formato igual.
    if (same.length <= 1) return { existing: same[0] };
    const priced = same.find((variant) => variant.pricePyg === format.pricePyg);
    if (priced) return { existing: priced };
    notices.attention.push(
      `${where}: el v2 trae varios tamaños (${sizes(same)}) y la lista no dice cuál: no se aplica; ponele el tamaño a la línea y a la oferta`,
    );
    return "skip";
  }
  const exact = same.find((variant) => variant.volumeMl === ml);
  if (exact) return { existing: exact };
  const renamed = same.find((variant) =>
    rows.some((row) => rowMl(row) === variant.volumeMl && saysMl(row.name, ml)),
  );
  if (renamed) {
    notices.attention.push(
      `${where}: el v2 guarda ${renamed.volumeMl} ml y su nombre dice ${ml} ml: se publica ${ml} ml; corregí el tamaño en el v2`,
    );
    return { existing: renamed, renamed: true };
  }
  if (same.length > 0) {
    notices.attention.push(
      `${where}: el v2 trae ${sizes(same)} y la lista ${ml} ml: salen los dos formatos; revisá el tamaño en el v2 o en la línea`,
    );
  }
  return { existing: undefined };
}

/** Si la ficha se vería igual sin la línea. */
function samePublished(v2: Variant, line: Variant): boolean {
  return (
    v2.label === line.label &&
    v2.volumeMl === line.volumeMl &&
    v2.pricePyg === line.pricePyg &&
    v2.pricePerMlPyg === line.pricePerMlPyg &&
    v2.availability === line.availability
  );
}

function applyPriced(
  variants: Map<string, Variant>,
  format: Priced,
  listConcentration: string | undefined,
  context: Context,
  notices: StaticNotices,
) {
  const { slug, concentration } = context;
  const where = `${slug} · ${format.format}`;
  const rows = context.rows.filter((row) => row.type === format.format);
  const same = [...variants.values()].filter((variant) => variant.format === format.format);
  const match = matchV2(same, format, rows, where, notices);
  if (match === "skip") return;
  const { existing, renamed = false } = match;
  const volumeMl = format.volumeMl ?? existing?.volumeMl ?? 0;

  // Todas las filas del v2 de este tamaño, se publiquen o no: un precio distinto sin stock también
  // importa.
  const others = rows
    .filter((row) =>
      existing || format.volumeMl !== null
        ? rowMl(row) === volumeMl || rowMl(row) === existing?.volumeMl
        : true,
    )
    .map((row) => row.sellingPricePYG)
    .filter((price) => typeof price === "number" && price > 0 && String(price) !== format.pricePyg);
  const kept = renamed ? undefined : existing;
  const word = WORD[format.format];
  const next: Variant = {
    id: kept?.id ?? `${slug}-${format.format}${volumeMl ? `-${volumeMl}` : ""}`,
    format: format.format,
    label: format.label ?? kept?.label ?? (volumeMl ? `${word} ${volumeMl} ml` : word),
    volumeMl,
    pricePyg: format.pricePyg,
    pricePerMlPyg:
      volumeMl && !format.label ? String(pricePerMl(Number(format.pricePyg), volumeMl)) : null,
    availability: "available",
  };

  if (others.length > 0) {
    notices.overridden.push(
      `${where}: la lista (${format.pricePyg}) le gana al v2 (${[...new Set(others)].join(", ")})`,
    );
  } else if (kept && samePublished(kept, next)) {
    // Borrable solo si al borrarla se publica lo mismo (también «Set» y «Últimas unidades»), y la
    // oferta puede exigir además la concentración.
    if (listConcentration && listConcentration !== concentration) {
      notices.attention.push(
        `${where}: precio y stock ya coinciden, pero el v2 dice ${concentration || "sin concentración"} y la lista ${listConcentration}: corregilo en el v2 antes de borrar la línea`,
      );
    } else {
      notices.deletable.push(`${where}: el v2 ya trae el mismo precio y stock`);
    }
  }

  if (existing && renamed) variants.delete(existing.id);
  variants.set(next.id, next);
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
    else applyPriced(variants, format, curated.concentration, context, notices);
  }
}

/** Marca y nombre sin concentración ni mililitros, para detectar un posible duplicado. */
export function looseKey(brand: string, name: string): string {
  return `${brand} ${name}`
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\b\d+\s*ml\b/g, " ")
    .replace(/\b(edp|edt|edc|extrait|eau|de|parfum|toilette|tester|sellado)\b/g, " ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

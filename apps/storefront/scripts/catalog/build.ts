// Generador del catálogo público (WP-S01, ADR-027). Función pura: recibe las
// tablas del snapshot del v2 y devuelve SOLO lo publicable. Cada objeto de la
// salida se arma campo por campo (lista blanca): nunca se copia ni se esparce
// (`...row`) una fila del snapshot, así que un campo nuevo del v2 (costos,
// proveedores, stock, notas) no puede llegar al sitio por descuido.
import type { CoverKind } from "../../src/config/covers.ts";
import { pricePerMl } from "../../src/lib/catalog/price-per-ml.ts";
import type { CoverResolution, NoCoverReason } from "../covers/resolve.ts";
import { NAME_OVERRIDES } from "../../src/config/name-overrides.ts";
import { PERFUME_CATEGORIES, type PerfumeCategories } from "../../src/config/perfume-categories.ts";
import type { StaticProduct, StaticProducts } from "../../src/config/static-products.ts";
import { applyStatic, looseKey, type StaticNotices } from "./static.ts";
import type {
  Availability,
  BestSellers,
  Catalog,
  Perfume,
  Product,
  Variant,
  Watch,
} from "../../src/lib/catalog/types.ts";

/** Tablas del snapshot que el generador lee; el resto (clientes, costos…) ni se toca. */
export type SnapshotTables = {
  products: unknown[];
  /** Solo los ids de las imágenes disponibles: los bytes los procesa `images.ts`. */
  imageIds: ReadonlySet<string>;
  /** Líneas de venta, ya recortadas a `saleId`, `productId`, `type` y `quantity`. */
  saleItems?: unknown[];
  /** Ventas vigentes (solo `id`): anular una venta en el v2 la borra. */
  sales?: unknown[];
};

/** Cuántos puestos de «Los más vendidos» se publican. */
export const BEST_SELLERS_LIMIT = 8;
/** Tipos de línea que son productos (los insumos, `supply`, no). */
const SOLD_TYPES = new Set(["sealed", "tester", "decant", "partial"]);
/** Lo que cuenta para «Perfumes» (WP-S19): el frasco entero, sellado o tester. */
const BOTTLE_TYPES = new Set(["sealed", "tester"]);

type Units = { all: Map<number, number>; decant: Map<number, number>; bottle: Map<number, number> };

/**
 * Unidades vendidas por id de producto del v2. No salen del generador: solo ordenan. Una línea sin
 * su venta (huérfana) no cuenta.
 */
function unitsSold(input: SnapshotTables): Units {
  const saleIds = new Set(
    (input.sales ?? []).flatMap((sale) => (isRow(sale) && int(sale.id) !== null ? [sale.id] : [])),
  );
  const units: Units = { all: new Map(), decant: new Map(), bottle: new Map() };
  for (const line of input.saleItems ?? []) {
    if (!isRow(line) || !saleIds.has(line.saleId)) continue;
    const productId = int(line.productId);
    const quantity = int(line.quantity);
    if (productId === null || quantity === null || quantity <= 0) continue;
    if (!SOLD_TYPES.has(text(line.type))) continue;
    units.all.set(productId, (units.all.get(productId) ?? 0) + quantity);
    if (line.type === "decant") {
      units.decant.set(productId, (units.decant.get(productId) ?? 0) + quantity);
    }
    if (BOTTLE_TYPES.has(text(line.type))) {
      units.bottle.set(productId, (units.bottle.get(productId) ?? 0) + quantity);
    }
  }
  return units;
}

/** Slugs ordenados por unidades (empate: por slug), sin los que no vendieron nada. */
function ranking(candidates: { slug: string; units: number }[]): string[] {
  return candidates
    .filter((candidate) => candidate.units > 0)
    .sort((a, b) => b.units - a.units || (a.slug < b.slug ? -1 : 1))
    .slice(0, BEST_SELLERS_LIMIT)
    .map((candidate) => candidate.slug);
}

export type CatalogReport = {
  emitted: number;
  perfumes: number;
  watches: number;
  withImage: number;
  withoutImage: number;
  variants: number;
  /** Perfumes con al menos un formato de decant. */
  decantPerfumes: number;
  /** De esos, cuántos dicen «Consultar precio». */
  consultDecants: number;
  /** Formatos sellados y testers publicados. */
  sealedFormats: number;
  testerFormats: number;
  /** Avisos de los productos cargados a mano (WP-S22). */
  static: StaticNotices & {
    /** Fichas que no están en el v2. */
    onlyStatic: string[];
    /** Fichas cargadas a mano que se parecen a otra ficha publicada. */
    possibleDuplicates: string[];
  };
  /** Fuentes de decant del v2 que no ofrecen decant, con el motivo. Solo nombres: nunca cantidades. */
  excludedDecants: { brand: string; name: string; reason: string }[];
  /** Perfumes sin foto porque su portada espera la aprobación de José. */
  pendingCovers: number;
  /**
   * Perfumes que se venden en frasco y en decant y no tienen foto del frasco solo (WP-S19): en
   * «Perfumes» salen con placeholder, nunca con la portada de decants.
   */
  withoutBottle: { brand: string; name: string }[];
  /** Perfumes emitidos con placeholder porque ninguna portada les sirve, con el motivo. */
  withoutCover: { brand: string; name: string; reason: NoCoverReason }[];
  /** Slugs de perfumes emitidos que faltan en la configuración de categorías. */
  unclassified: string[];
  /** Productos del snapshot que quedaron fuera, por motivo. */
  skipped: {
    /** Todas sus filas están marcadas como ocultas. */
    hidden: number;
    /** Sellados, testers o relojes sin marca de visibilidad y sin stock. */
    withoutStock: number;
    otherKind: number;
    perfumeWithoutFormats: number;
    watchWithoutPrice: number;
  };
  availability: Record<Availability, number>;
};

/** De dónde sale la foto: relojes, del snapshot del v2; perfumes, de su portada (WP-S10). */
export type ImageJob = { from: "snapshot"; id: string } | { from: "file"; path: string };

export type CoverFor = (slug: string, kind: CoverKind) => CoverResolution;

export type BuildResult = {
  catalog: Catalog;
  /** slug → foto que hay que procesar. */
  imageJobs: Map<string, ImageJob>;
  /** slug → foto del frasco solo, además de la portada (la que muestra «Perfumes»). */
  bottleJobs: Map<string, ImageJob>;
  report: CatalogReport;
};

/** Formatos de decant que vende JODA, en ml, con el campo del v2 que guarda su precio. */
const DECANT_FORMATS = [
  { ml: 3, field: "price3ML" },
  { ml: 5, field: "price5ML" },
  { ml: 10, field: "price10ML" },
] as const;

/** Con menos de este múltiplo del formato en existencia, el estado pasa a «Últimas unidades». */
const LOW_DECANT_FACTOR = 3;
/** Un solo frasco sellado = «Últimas unidades». */
const LOW_SEALED_UNITS = 1;

const CONCENTRATION_LABEL: Record<string, string> = {
  EDP: "Eau de Parfum",
  EDT: "Eau de Toilette",
  EDC: "Eau de Cologne",
  EXP: "Extrait de Parfum",
  PARFUM: "Parfum",
};

const FAMILY_LABEL: Record<string, string> = {
  floral: "Floral",
  woody: "Amaderada",
  oriental: "Oriental",
  fresh: "Fresca",
  citrus: "Cítrica",
  aromatic: "Aromática",
  gourmand: "Gourmand",
  chypre: "Chipre",
  fougere: "Fougère",
};

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null;

function text(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

/** Entero finito o `null`: cualquier otra cosa (NaN, decimal, texto) se descarta. */
function int(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

/**
 * `sizeML` llega a veces como texto en el v2: se acepta solo si es un entero positivo exacto
 * («100», no «100 ml», «100.5» ni « 100»). El resto de los números no admite texto.
 */
function sizeMl(value: unknown): number | null {
  if (typeof value !== "string") return int(value);
  return /^[1-9]\d*$/.test(value) ? int(Number(value)) : null;
}

function price(value: unknown): number | null {
  const n = int(value);
  return n !== null && n > 0 ? n : null;
}

/** Existencia numérica no negativa; lo inválido cuenta como cero (nunca suma de más). */
function stock(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Qué fila del v2 se publica (WP-S09): `catalogVisible` en `false` la oculta y en
 * `true` la muestra. Sin marca («automático»), las fuentes de decants se muestran
 * siempre (sin stock quedan «Consultar»); sellados, testers y relojes, solo con stock.
 */
export function isPublished(row: Record<string, unknown>): boolean {
  if (row.catalogVisible === false) return false;
  if (row.catalogVisible === true) return true;
  if (row.category !== "watch" && row.type === "decant_source") return true;
  return stock(row.stockSealed) > 0;
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export { pricePerMl };

export function slugify(value: string): string {
  return normalize(value)
    .replace(/&/g, " y ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

function sealedAvailability(units: number): Availability {
  if (units <= 0) return "consult";
  return units <= LOW_SEALED_UNITS ? "low" : "available";
}

function decantAvailability(totalMl: number, formatMl: number): Availability {
  if (totalMl < formatMl) return "consult";
  return totalMl < formatMl * LOW_DECANT_FACTOR ? "low" : "available";
}

/** Frase factual con los atributos públicos; sin ninguno, vacía (no se inventa texto comercial). */
function describe(concentration: string | undefined, family: string | undefined): string {
  if (concentration && family) return `${concentration} de familia ${family.toLowerCase()}.`;
  if (concentration) return `${concentration}.`;
  if (family) return `Perfume de familia ${family.toLowerCase()}.`;
  return "";
}

type Group = {
  key: string;
  kind: "perfume" | "watch";
  minId: number;
  rows: Row[];
  /** Filas propias de la ficha (sin las de las fichas unidas a ella): dan nombre y marca. */
  own: Row[];
  slug: string;
  curated?: StaticProduct;
};

/** Lo cargado a mano (WP-S22) y las fichas unidas (WP-S14); por defecto, nada. */
export type Curation = {
  products: StaticProducts;
  merged: Readonly<Record<string, string>>;
};

const NO_CURATION: Curation = { products: {}, merged: {} };

/** Fila sin id válido: va al final y se ordena por `rowKey`, nunca por su posición en el archivo. */
function rowId(row: Row): number {
  return int(row.id) ?? Number.MAX_SAFE_INTEGER;
}

/** Clave estable de una fila (tipo, tamaño, nombre y precios) para desempatar ids iguales o ausentes. */
function rowKey(row: Row): string {
  return JSON.stringify([
    text(row.type),
    sizeMl(row.sizeML),
    text(row.name),
    int(row.sellingPricePYG),
    int(row.price3ML),
    int(row.price5ML),
    int(row.price10ML),
  ]);
}

function compareRows(a: Row, b: Row): number {
  const ka = rowKey(a);
  const kb = rowKey(b);
  return rowId(a) - rowId(b) || (ka < kb ? -1 : ka > kb ? 1 : 0);
}

/** Si el grupo tiene una fuente de decants y no ofrece ninguno, anota por qué. */
function noteExcludedDecant(group: Group, report: CatalogReport): void {
  const sources = group.rows.filter(
    (row) => group.kind === "perfume" && row.type === "decant_source",
  );
  const first = sources[0];
  if (!first) return;
  const reason = sources.every((row) => row.catalogVisible === false)
    ? "oculto en el v2"
    : "sin precio de 3, 5 ni 10 ml";
  report.excludedDecants.push({ brand: text(first.brand), name: text(first.name), reason });
}

/**
 * Gemelos: cada línea cargada a mano contra TODAS las fichas publicadas, exista o no su ficha en el
 * v2 (dos fichas del mismo perfume se unen en `config/merged-slugs.ts`).
 */
function noteTwins(
  products: readonly Product[],
  curated: StaticProducts,
  report: CatalogReport,
): void {
  const published = products.flatMap((product) =>
    product.kind === "perfume"
      ? [{ slug: product.slug, key: looseKey(product.brand, product.name) }]
      : [],
  );
  const seen = new Set<string>();
  for (const own of published) {
    if (!Object.hasOwn(curated, own.slug)) continue;
    for (const other of published) {
      if (other.slug === own.slug || other.key !== own.key) continue;
      if (seen.has(`${other.slug}|${own.slug}`)) continue;
      seen.add(`${own.slug}|${other.slug}`);
      report.static.possibleDuplicates.push(`${own.slug} se parece a ${other.slug}`);
    }
  }
}

export function buildCatalog(
  input: SnapshotTables,
  classification: PerfumeCategories = PERFUME_CATEGORIES,
  coverFor: CoverFor = () => ({ status: "none", reason: "sin portada configurada" }),
  nameOverrides: Readonly<Record<string, string>> = NAME_OVERRIDES,
  curation: Curation = NO_CURATION,
): BuildResult {
  const report: CatalogReport = {
    emitted: 0,
    perfumes: 0,
    watches: 0,
    withImage: 0,
    withoutImage: 0,
    variants: 0,
    decantPerfumes: 0,
    consultDecants: 0,
    sealedFormats: 0,
    testerFormats: 0,
    static: {
      deletable: [],
      overridden: [],
      hidden: [],
      attention: [],
      onlyStatic: [],
      possibleDuplicates: [],
    },
    excludedDecants: [],
    pendingCovers: 0,
    withoutBottle: [],
    withoutCover: [],
    unclassified: [],
    skipped: {
      hidden: 0,
      withoutStock: 0,
      otherKind: 0,
      perfumeWithoutFormats: 0,
      watchWithoutPrice: 0,
    },
    availability: { available: 0, low: 0, consult: 0 },
  };

  // 1. Agrupar TODAS las filas por (tipo, marca, nombre): un perfume existe en
  //    el v2 como varias filas (sellado, tester, fuente de decants).
  const groups = new Map<string, Group>();
  input.products.forEach((raw) => {
    if (!isRow(raw)) return;
    const name = text(raw.name);
    const brand = text(raw.brand);
    if (!name || !brand) return;
    const category = raw.category;
    const kind =
      category === "watch"
        ? "watch"
        : category === undefined || category === "fragrance"
          ? "perfume"
          : null;
    if (kind === null) {
      if (isPublished(raw)) report.skipped.otherKind += 1;
      return;
    }
    const key = `${kind}|${normalize(brand)}|${normalize(name)}`;
    const id = rowId(raw);
    const group = groups.get(key) ?? { key, kind, minId: id, rows: [], own: [], slug: "" };
    group.minId = Math.min(group.minId, id);
    group.rows.push(raw);
    groups.set(key, group);
  });
  const ordered = [...groups.values()].sort(
    (a, b) => a.minId - b.minId || (a.key < b.key ? -1 : 1),
  );
  for (const group of ordered) {
    group.rows.sort(compareRows);
    group.own = [...group.rows];
  }

  // 2. Slugs estables. Se asignan sobre todos los grupos, visibles o no, en
  //    orden de id del v2: que un producto se oculte o se muestre no corre el
  //    sufijo de otro, y un producto nuevo (id mayor) nunca le quita su slug
  //    a uno existente. El slug cambia solo si cambia el nombre o la marca.
  const used = new Set<string>();
  for (const group of ordered) {
    const sample = group.rows[0] as Row;
    const base = slugify(`${text(sample.brand)} ${text(sample.name)}`) || "producto";
    let slug = base;
    for (let n = 2; used.has(slug); n += 1) slug = `${base}-${n}`;
    used.add(slug);
    group.slug = slug;
  }

  // 3. Fichas unidas (WP-S14): las filas de la que desaparece pasan a la que queda. Los slugs ya
  //    están asignados: unir no le cambia la dirección a nadie más.
  const bySlug = new Map(ordered.map((group) => [group.slug, group]));
  for (const [from, to] of Object.entries(curation.merged)) {
    const source = bySlug.get(from);
    if (!source || source.kind !== "perfume") continue;
    bySlug.delete(from);
    const target = bySlug.get(to);
    if (!target) {
      // La ficha que queda no está en el v2: la que hay toma su dirección.
      source.slug = to;
      bySlug.set(to, source);
      continue;
    }
    if (target.kind !== "perfume")
      throw new Error(`No se puede unir «${from}» a un reloj (${to}).`);
    target.rows.push(...source.rows);
    target.minId = Math.min(target.minId, source.minId);
  }

  // 4. Productos cargados a mano: completan la ficha del mismo slug; si no existe, la crean.
  for (const [slug, curated] of Object.entries(curation.products)) {
    const existing = bySlug.get(slug);
    if (existing) {
      if (existing.kind !== "perfume")
        throw new Error(`El producto estático «${slug}» es un reloj.`);
      existing.curated = curated;
      continue;
    }
    report.static.onlyStatic.push(slug);
    bySlug.set(slug, {
      key: `perfume|${slug}`,
      kind: "perfume",
      minId: Number.MAX_SAFE_INTEGER,
      rows: [],
      own: [],
      slug,
      curated,
    });
  }
  const groupList = [...bySlug.values()].sort(
    (a, b) => a.minId - b.minId || (a.key < b.key ? -1 : 1),
  );

  // 5. Emitir.
  const sold = unitsSold(input);
  const unitsOf = (group: Group, table: Map<number, number>) =>
    group.rows.reduce((sum, row) => sum + (table.get(rowId(row)) ?? 0), 0);
  const emitted: { group: Group; product: Product }[] = [];
  const imageJobs = new Map<string, ImageJob>();
  const bottleJobs = new Map<string, ImageJob>();
  const products: Product[] = [];
  for (const group of groupList) {
    const rows = group.rows.filter(isPublished);
    if (rows.length === 0 && !group.curated) {
      if (group.rows.every((row) => row.catalogVisible === false)) report.skipped.hidden += 1;
      else report.skipped.withoutStock += 1;
      noteExcludedDecant(group, report);
      continue;
    }
    const first: Row | undefined = group.own.find(isPublished) ?? group.own[0] ?? rows[0];
    const name = nameOverrides[group.slug] ?? (text(first?.name) || (group.curated?.name ?? ""));
    const brand = text(first?.brand) || (group.curated?.brand ?? "");

    const base = {
      id: group.slug,
      slug: group.slug,
      name,
      brand,
      image: null,
      imageAlt: `${name} de ${brand}`,
    };

    let product: Product | null = null;
    let job: ImageJob | null = null;
    if (group.kind === "watch") {
      const priced = rows.find((row) => price(row.sellingPricePYG) !== null);
      const pricePyg = priced ? price(priced.sellingPricePYG) : null;
      if (pricePyg === null) {
        report.skipped.watchWithoutPrice += 1;
        continue;
      }
      const units = rows.reduce((sum, row) => sum + stock(row.stockSealed), 0);
      const watch: Watch = {
        ...base,
        kind: "watch",
        description: "",
        pricePyg: String(pricePyg),
        availability: sealedAvailability(units),
      };
      report.availability[watch.availability] += 1;
      report.watches += 1;
      const imageId = rows
        .flatMap((row) => (Array.isArray(row.imageIds) ? row.imageIds : []))
        .find((id): id is string => typeof id === "string" && input.imageIds.has(id));
      if (imageId) job = { from: "snapshot", id: imageId };
      product = watch;
    } else {
      const variants = new Map<string, Variant>();
      // Existencia para decants: ml abiertos + frascos sellados × su tamaño.
      // Los testers no son fuente de decants.
      let totalMl = 0;
      for (const row of rows) {
        if (row.type === "tester") continue;
        const size = sizeMl(row.sizeML);
        totalMl +=
          stock(row.stockOpenML) + (size !== null && size > 0 ? stock(row.stockSealed) * size : 0);
      }
      for (const row of rows) {
        if (row.type === "decant_source") {
          for (const format of DECANT_FORMATS) {
            const pricePyg = price(row[format.field]);
            const id = `${group.slug}-decant-${format.ml}`;
            if (pricePyg === null || variants.has(id)) continue;
            variants.set(id, {
              id,
              format: "decant",
              label: `Decant ${format.ml} ml`,
              volumeMl: format.ml,
              pricePyg: String(pricePyg),
              pricePerMlPyg: String(pricePerMl(pricePyg, format.ml)),
              availability: decantAvailability(totalMl, format.ml),
            });
          }
        } else if (row.type === "sealed" || row.type === "tester") {
          const pricePyg = price(row.sellingPricePYG);
          const size = sizeMl(row.sizeML);
          if (pricePyg === null || size === null || size <= 0) continue;
          const id = `${group.slug}-${row.type}-${size}`;
          if (variants.has(id)) continue;
          const units = rows
            .filter((other) => other.type === row.type && sizeMl(other.sizeML) === size)
            .reduce((sum, other) => sum + stock(other.stockSealed), 0);
          variants.set(id, {
            id,
            format: row.type,
            label: `${row.type === "tester" ? "Tester" : "Sellado"} ${size} ml`,
            volumeMl: size,
            pricePyg: String(pricePyg),
            pricePerMlPyg: String(pricePerMl(pricePyg, size)),
            availability: sealedAvailability(units),
          });
        }
      }
      if (group.curated) {
        const context = {
          slug: group.slug,
          rows: group.rows,
          concentration: text(first?.concentration),
        };
        applyStatic(variants, group.curated, context, report.static);
      }
      const list = [...variants.values()].sort(
        (a, b) => a.volumeMl - b.volumeMl || (a.id < b.id ? -1 : 1),
      );
      const [head, ...rest] = list;
      if (list.every((variant) => variant.format !== "decant")) noteExcludedDecant(group, report);
      if (!head) {
        report.skipped.perfumeWithoutFormats += 1;
        continue;
      }
      const category = classification[group.slug];
      if (!category) report.unclassified.push(group.slug);
      const sellsDecants = list.some((variant) => variant.format === "decant");
      if (sellsDecants) report.decantPerfumes += 1;
      if (list.some((variant) => variant.pricePyg === null)) report.consultDecants += 1;
      report.sealedFormats += list.filter((variant) => variant.format === "sealed").length;
      report.testerFormats += list.filter((variant) => variant.format === "tester").length;
      // La foto del v2 no se usa en perfumes: solo portada propia, o placeholder (WP-S10).
      const cover = coverFor(group.slug, sellsDecants ? "decant" : "sealed");
      if (cover.status === "ready") job = { from: "file", path: cover.file };
      if (cover.status === "pending") report.pendingCovers += 1;
      if (cover.status === "none") report.withoutCover.push({ brand, name, reason: cover.reason });
      // «Perfumes» muestra el frasco solo: la portada de arriba puede traer decants o la caja.
      if (list.some((variant) => variant.format !== "decant")) {
        const bottle = coverFor(group.slug, "bottle");
        if (bottle.status === "ready")
          bottleJobs.set(group.slug, { from: "file", path: bottle.file });
        else if (sellsDecants) report.withoutBottle.push({ brand, name });
      }
      const concentration =
        CONCENTRATION_LABEL[group.curated?.concentration ?? text(first?.concentration)];
      const family = FAMILY_LABEL[text(first?.olfactiveFamily)];
      const perfume: Perfume = {
        ...base,
        kind: "perfume",
        family: [concentration, family].filter(Boolean).join(" · ") || "Perfume",
        description: describe(concentration, family),
        gender: category?.gender ?? null,
        segment: category?.segment ?? null,
        variants: [head, ...rest],
      };
      for (const variant of list) report.availability[variant.availability] += 1;
      report.variants += list.length;
      report.perfumes += 1;
      product = perfume;
    }

    if (job) {
      imageJobs.set(group.slug, job);
      report.withImage += 1;
    } else {
      report.withoutImage += 1;
    }
    products.push(product);
    emitted.push({ group, product });
    report.emitted += 1;
  }

  noteTwins(products, curation.products, report);

  // 6. Orden «nuestra selección» determinista: con foto primero, luego marca y nombre.
  products.sort((a, b) => {
    const photo = Number(imageJobs.has(b.slug)) - Number(imageJobs.has(a.slug));
    return (
      photo ||
      a.brand.localeCompare(b.brand, "es") ||
      a.name.localeCompare(b.name, "es") ||
      (a.slug < b.slug ? -1 : 1)
    );
  });

  report.excludedDecants.sort(
    (a, b) => a.brand.localeCompare(b.brand, "es") || a.name.localeCompare(b.name, "es"),
  );
  report.unclassified.sort();
  report.static.possibleDuplicates.sort();
  report.withoutCover.sort(
    (a, b) => a.brand.localeCompare(b.brand, "es") || a.name.localeCompare(b.name, "es"),
  );
  report.withoutBottle.sort(
    (a, b) => a.brand.localeCompare(b.brand, "es") || a.name.localeCompare(b.name, "es"),
  );

  // 7. Más vendidos: el grupo entero (sellado, tester y fuente de decants) es un producto.
  const rank = (table: Map<number, number>, accepts: (product: Product) => boolean): string[] =>
    ranking(
      emitted
        .filter(({ product }) => accepts(product))
        .map(({ group, product }) => ({ slug: product.slug, units: unitsOf(group, table) })),
    );
  const bestSellers: BestSellers = {
    // «Perfumes» es el frasco entero: solo ventas de sellados y testers (WP-S19).
    perfumes: rank(
      sold.bottle,
      (product) =>
        product.kind === "perfume" && product.variants.some((v) => v.format !== "decant"),
    ),
    decants: rank(
      sold.decant,
      (product) =>
        product.kind === "perfume" && product.variants.some((v) => v.format === "decant"),
    ),
    watches: rank(sold.all, (product) => product.kind === "watch"),
  };

  return { catalog: { products, bestSellers }, imageJobs, bottleJobs, report };
}

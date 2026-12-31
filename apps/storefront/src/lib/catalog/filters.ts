// Filtros, búsqueda y orden del catálogo del storefront de temporada (WP-S02).
// Funciones puras: la URL es la única fuente del estado (`parseFilters` /
// `serializeFilters`) y el catálogo serializado, la única fuente de datos.
// Los importes son strings enteros y se comparan con BigInt: nunca float.
import type { Gender, Perfume, Product, Segment, Variant } from "./types";

export const CATEGORIES = ["todos", "perfumes", "decants", "relojes", "favoritos"] as const;
export type CategoryFilter = (typeof CATEGORIES)[number];
export const SORT_ORDERS = ["seleccion", "menor", "mayor"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export const GENDER_LABEL: Record<Gender, string> = {
  masculino: "Masculino",
  femenino: "Femenino",
  unisex: "Unisex",
};
export const SEGMENT_LABEL: Record<Segment, string> = {
  disenador: "Diseñador",
  arabe: "Árabe",
  nicho: "Nicho",
};

/** Dentro de un grupo se suma (O); entre grupos se cruza (Y). Una lista vacía no filtra (WP-S29). */
export type CatalogFilters = {
  category: CategoryFilter;
  /** Texto de búsqueda tal como lo escribió la persona (se normaliza al comparar). */
  query: string;
  /** Géneros del perfume. Coincidencia exacta: «unisex» es su propia opción. */
  gender: readonly Gender[];
  /** Tipos (nicho, diseñador, árabe). */
  segment: readonly Segment[];
  /** Claves normalizadas de familia olfativa. */
  family: readonly string[];
  /** Claves normalizadas de marca. */
  brand: readonly string[];
  /** Id de `PRICE_RANGES` (uno solo); vacío = cualquier precio. */
  price: string;
  /** Tamaños en ml de un formato, de menor a mayor. */
  volume: readonly number[];
  /** «Solo ofertas»: solo lo que hoy tiene precio de oferta. */
  offersOnly: boolean;
  sort: SortOrder;
};

export const DEFAULT_FILTERS: CatalogFilters = {
  category: "todos",
  query: "",
  gender: [],
  segment: [],
  family: [],
  brand: [],
  price: "",
  volume: [],
  offersOnly: false,
  sort: "seleccion",
};

/** Lo que se quita con «Limpiar»: búsqueda y filtros, nunca la categoría ni el orden. */
export function clearedFilters(filters: CatalogFilters): CatalogFilters {
  return {
    ...DEFAULT_FILTERS,
    category: filters.category,
    sort: filters.sort,
  };
}

/** Rangos de precio en guaraníes (extremos incluidos; `max: null` = sin tope). */
export const PRICE_RANGES: readonly {
  id: string;
  label: string;
  min: bigint;
  max: bigint | null;
}[] = [
  { id: "hasta-50", label: "Hasta Gs. 50.000", min: 0n, max: 50_000n },
  { id: "50-150", label: "Gs. 50.000 a 150.000", min: 50_000n, max: 150_000n },
  { id: "150-300", label: "Gs. 150.000 a 300.000", min: 150_000n, max: 300_000n },
  { id: "300-500", label: "Gs. 300.000 a 500.000", min: 300_000n, max: 500_000n },
  { id: "mas-500", label: "Más de Gs. 500.000", min: 500_000n, max: null },
];

const MAX_QUERY = 80;

/** Minúsculas y sin acentos: «Cítrica», «citrica» y «CITRICA» son lo mismo. */
export function normalizeText(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();
}

function isCategory(value: string | null): value is CategoryFilter {
  return (CATEGORIES as readonly string[]).includes(value ?? "");
}
function isSort(value: string | null): value is SortOrder {
  return (SORT_ORDERS as readonly string[]).includes(value ?? "");
}

/** Las claves de la URL que existen, sin repetidas y en el orden de la configuración. */
function keysOf<K extends string>(labels: Record<K, string>, values: string[]): K[] {
  return (Object.keys(labels) as K[]).filter((key) => values.includes(key));
}

/** Texto libre de la URL normalizado, sin vacíos ni repetidos y en el orden en que llegó. */
function textsOf(values: string[]): string[] {
  return [...new Set(values.map(normalizeText).filter(Boolean))];
}

/**
 * Lee los filtros de la URL; todo valor inválido se descarta. Un grupo con varios valores repite el
 * parámetro (`genero=masculino&genero=femenino`), así que las URL de un solo valor no cambian.
 */
export function parseFilters(params: Pick<URLSearchParams, "get" | "getAll">): CatalogFilters {
  const category = params.get("categoria");
  const sort = params.get("orden");
  const price = params.get("precio");
  const volumes = params
    .getAll("volumen")
    .map(Number)
    .filter((ml) => Number.isInteger(ml) && ml > 0 && ml <= 1000);
  return {
    category: isCategory(category) ? category : DEFAULT_FILTERS.category,
    query: (params.get("q") ?? "").trim().slice(0, MAX_QUERY),
    gender: keysOf(GENDER_LABEL, params.getAll("genero")),
    segment: keysOf(SEGMENT_LABEL, params.getAll("tipo")),
    family: textsOf(params.getAll("familia")),
    brand: textsOf(params.getAll("marca")),
    price: PRICE_RANGES.some((range) => range.id === price) ? (price as string) : "",
    volume: [...new Set(volumes)].sort((a, b) => a - b),
    offersOnly: params.get("ofertas") === "1",
    sort: isSort(sort) ? sort : DEFAULT_FILTERS.sort,
  };
}

/** Query string (sin `?`) de los filtros; los valores por defecto no se escriben. */
export function serializeFilters(filters: CatalogFilters): string {
  const params = new URLSearchParams();
  if (filters.category !== "todos") params.set("categoria", filters.category);
  if (filters.query) params.set("q", filters.query);
  for (const gender of filters.gender) params.append("genero", gender);
  for (const segment of filters.segment) params.append("tipo", segment);
  for (const family of filters.family) params.append("familia", family);
  for (const brand of filters.brand) params.append("marca", brand);
  if (filters.price) params.set("precio", filters.price);
  for (const volume of filters.volume) params.append("volumen", String(volume));
  if (filters.offersOnly) params.set("ofertas", "1");
  if (filters.sort !== "seleccion") params.set("orden", filters.sort);
  return params.toString();
}

/** Cantidad de opciones elegidas en el panel (sin contar categoría, búsqueda ni orden). */
export function panelFilterCount(filters: CatalogFilters): number {
  const { gender, segment, family, brand, volume, price, offersOnly } = filters;
  const lists = [gender, segment, family, brand, volume].reduce(
    (sum, list) => sum + list.length,
    0,
  );
  return lists + Number(Boolean(price)) + Number(offersOnly);
}

/**
 * `frontend-spec.md` §6.3: precio, tamaño, ofertas y cualquier combinación de dos o más facetas no
 * se indexan. La canónica sigue siendo `/catalogo`.
 */
export function isNoindexView(filters: CatalogFilters): boolean {
  const facets =
    panelFilterCount(filters) +
    Number(filters.category !== "todos") +
    Number(Boolean(filters.query));
  return facets >= 2 || Boolean(filters.price) || filters.volume.length > 0 || filters.offersOnly;
}

/** Familia olfativa de un perfume: lo que sigue a «·» en `family` («Eau de Parfum · Floral»). */
export function familyLabel(product: Perfume): string | null {
  const [, family] = product.family.split("·");
  return family?.trim() || null;
}

export type FacetOption = { key: string; label: string; count: number };

function facet(entries: string[]): FacetOption[] {
  const byKey = new Map<string, Map<string, number>>();
  for (const label of entries) {
    const key = normalizeText(label);
    const spellings = byKey.get(key) ?? new Map<string, number>();
    spellings.set(label, (spellings.get(label) ?? 0) + 1);
    byKey.set(key, spellings);
  }
  return [...byKey.entries()]
    .map(([key, spellings]) => {
      // «Casio» y «CASIO» son la misma marca: se muestra la grafía más usada.
      const label =
        [...spellings.entries()].sort(
          (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"),
        )[0]?.[0] ?? key;
      return {
        key,
        label,
        count: [...spellings.values()].reduce((sum, n) => sum + n, 0),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
}

export function familyFacets(products: Product[]): FacetOption[] {
  return facet(
    products.flatMap((product) =>
      product.kind === "perfume" ? [familyLabel(product)].filter((f) => f !== null) : [],
    ),
  );
}

export function brandFacets(products: Product[]): FacetOption[] {
  return facet(products.map((product) => product.brand).filter(Boolean));
}

/** Compara dos precios; el «Consultar precio» (`null`) va al final en cualquier sentido. */
function comparePrice(a: string | null, b: string | null, direction: 1 | -1 = 1): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  const diff = BigInt(a) - BigInt(b);
  return (diff < 0n ? -1 : diff > 0n ? 1 : 0) * direction;
}

/** Formatos del perfume ordenados por precio ascendente (y tamaño ante un empate). */
export function sortedVariants(product: Perfume): Variant[] {
  return [...product.variants].sort(
    (a, b) =>
      comparePrice(a.pricePyg, b.pricePyg) || a.volumeMl - b.volumeMl || a.id.localeCompare(b.id),
  );
}

/** Sin precio no entra a ningún rango. */
function inRange(pricePyg: string | null, rangeId: string): boolean {
  const range = PRICE_RANGES.find((candidate) => candidate.id === rangeId);
  if (!range) return true;
  if (pricePyg === null) return false;
  const amount = BigInt(pricePyg);
  return amount >= range.min && (range.max === null || amount <= range.max);
}

/** Formato elegido por defecto: el más barato que no sea «Consultar disponibilidad». */
export function defaultVariant(options: Variant[]): Variant | undefined {
  return options.find((option) => option.availability !== "consult") ?? options[0];
}

/** Un producto de la lista ya filtrada, con los formatos que cumplen los filtros. */
export type CatalogEntry = {
  product: Product;
  /** Perfumes: formatos que cumplen los filtros, de menor a mayor precio. Relojes: vacío. */
  options: Variant[];
  /** Formato preseleccionado (perfumes) o `null` (relojes). */
  initial: Variant | null;
  /** Precio con el que se ordena y se muestra al cargar: el del formato preseleccionado. */
  pricePyg: string | null;
};

function optionsFor(product: Perfume, filters: CatalogFilters): Variant[] {
  return sortedVariants(product).filter((variant) => {
    if (filters.category === "decants" && variant.format !== "decant") return false;
    if (filters.category === "perfumes" && variant.format === "decant") return false;
    if (filters.volume.length > 0 && !filters.volume.includes(variant.volumeMl)) return false;
    if (filters.offersOnly && !variant.offer) return false;
    return !filters.price || inRange(variant.pricePyg, filters.price);
  });
}

export function searchText(product: Product): string {
  if (product.kind === "watch") return `${product.name} ${product.brand} reloj relojes relojeria`;
  const formats = new Set(product.variants.map((variant) => variant.format));
  const words = [
    "perfume perfumes fragancia fragancias",
    formats.has("decant") ? "decant decants" : "",
    formats.has("sealed") ? "sellado sellados frasco" : "",
    formats.has("tester") ? "tester testers" : "",
    ...product.variants.map((variant) =>
      variant.volumeMl > 0 ? `${variant.label} ${variant.volumeMl}ml` : variant.label,
    ),
  ];
  return `${product.name} ${product.brand} ${product.family} ${words.join(" ")}`;
}

function matchesQuery(product: Product, query: string): boolean {
  const terms = normalizeText(query).split(" ").filter(Boolean);
  if (!terms.length) return true;
  const text = normalizeText(searchText(product));
  return terms.every((term) => text.includes(term));
}

/** `true` si el grupo no filtra o el valor es uno de los elegidos. */
function among<T>(chosen: readonly T[], value: T | null): boolean {
  return chosen.length === 0 || (value !== null && chosen.includes(value));
}

function entryFor(product: Product, filters: CatalogFilters): CatalogEntry | null {
  if (!among(filters.brand, normalizeText(product.brand))) return null;
  if (!matchesQuery(product, filters.query)) return null;
  if (product.kind === "watch") {
    if (filters.category === "perfumes" || filters.category === "decants") return null;
    const perfumeOnly = [filters.gender, filters.segment, filters.family, filters.volume];
    if (perfumeOnly.some((chosen) => chosen.length > 0)) return null;
    if (filters.price && !inRange(product.pricePyg, filters.price)) return null;
    if (filters.offersOnly && !product.offer) return null;
    return { product, options: [], initial: null, pricePyg: product.pricePyg };
  }
  if (filters.category === "relojes") return null;
  if (!among(filters.gender, product.gender)) return null;
  if (!among(filters.segment, product.segment)) return null;
  if (!among(filters.family, normalizeText(familyLabel(product) ?? ""))) return null;
  const options = optionsFor(product, filters);
  const initial = defaultVariant(options);
  if (!initial) return null;
  const shown = filters.category === "perfumes" ? withBottlePhoto(product) : product;
  return { product: shown, options, initial, pricePyg: initial.pricePyg };
}

/**
 * «Perfumes» muestra el frasco solo (WP-S19). Sin esa foto, un sellado o tester conserva la suya y
 * quien vende decants queda con el placeholder: nunca los decants.
 */
function withBottlePhoto(product: Perfume): Perfume {
  if (product.bottleImage) return { ...product, image: product.bottleImage };
  if (!product.variants.some((variant) => variant.format === "decant")) return product;
  return { ...product, image: null };
}

/**
 * Productos que cumplen los filtros, ya ordenados. «Nuestra selección» pone primero
 * los que tienen foto y los perfumes antes que los relojes, respetando el orden del
 * catálogo; por precio, el empate también conserva ese orden.
 */
export function filterCatalog(
  products: Product[],
  filters: CatalogFilters,
  favorites: readonly string[] = [],
): CatalogEntry[] {
  const entries = products
    .filter((product) => filters.category !== "favoritos" || favorites.includes(product.id))
    .map((product, index) => ({ entry: entryFor(product, filters), index }))
    .filter((item): item is { entry: CatalogEntry; index: number } => item.entry !== null);
  const selection = (a: (typeof entries)[number], b: (typeof entries)[number]) =>
    Number(Boolean(b.entry.product.image)) - Number(Boolean(a.entry.product.image)) ||
    Number(a.entry.product.kind === "watch") - Number(b.entry.product.kind === "watch") ||
    a.index - b.index;
  entries.sort((a, b) => {
    if (filters.sort === "seleccion") return selection(a, b);
    const direction = filters.sort === "menor" ? 1 : -1;
    return comparePrice(a.entry.pricePyg, b.entry.pricePyg, direction) || a.index - b.index;
  });
  return entries.map((item) => item.entry);
}

/** Opciones de cada grupo del panel de filtros, con la cantidad de cada una. */
export type CatalogFacets = {
  genders: FacetOption[];
  segments: FacetOption[];
  families: FacetOption[];
  brands: FacetOption[];
  /** Tamaños, de menor a mayor; la clave son los ml. */
  volumes: FacetOption[];
  /** Rangos de precio con al menos un producto; la clave es el id de `PRICE_RANGES`. */
  priceRanges: FacetOption[];
  /** Productos en oferta con los demás filtros; 0 fuera de campaña. */
  offers: number;
};

/** Productos que cumplen todos los filtros salvo los indicados (el grupo que se está armando). */
function matching(
  products: Product[],
  filters: CatalogFilters,
  without: Partial<CatalogFilters>,
  favorites: readonly string[],
): CatalogEntry[] {
  return filterCatalog(products, { ...filters, ...without }, favorites);
}

/** Orden de las listas largas: las de más productos primero. */
export function byCount(options: FacetOption[]): FacetOption[] {
  return [...options].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "es"));
}

/** Marcas que se muestran antes de «Ver más» (WP-S20). */
export const TOP_BRANDS = 8;

/**
 * Las marcas a mostrar, las de más productos primero. Con texto buscado, todas las que coinciden;
 * sin él, las primeras `TOP_BRANDS` (más las elegidas, para poder quitarlas) o todas si se expandió.
 */
export function visibleBrands(
  brands: FacetOption[],
  { query, expanded, selected }: { query: string; expanded: boolean; selected: readonly string[] },
): FacetOption[] {
  const ranked = byCount(brands);
  const term = normalizeText(query);
  if (term) return ranked.filter((brand) => brand.key.includes(term));
  if (expanded) return ranked;
  return ranked.filter((brand, index) => index < TOP_BRANDS || selected.includes(brand.key));
}

/**
 * Lo que ofrece cada grupo, calculado sobre lo que dejan los DEMÁS filtros (categoría, búsqueda y el
 * resto del panel): la cantidad de una opción es la de productos que se ven con ella como única
 * elegida de su grupo. Con varias elegidas en el grupo la lista las suma. Solo se ofrecen opciones
 * con resultados; las elegidas se conservan aunque den cero, para poder quitarlas.
 */
export function catalogFacets(
  products: Product[],
  filters: CatalogFilters,
  favorites: readonly string[] = [],
): CatalogFacets {
  const keepSelected = (
    facets: FacetOption[],
    selected: readonly string[],
    all: () => FacetOption[],
  ) => {
    const missing = selected.filter((key) => !facets.some((option) => option.key === key));
    if (!missing.length) return facets;
    const known = all();
    return [
      ...facets,
      ...missing.map((key) => ({
        key,
        label: known.find((option) => option.key === key)?.label ?? key,
        count: 0,
      })),
    ].sort((a, b) => a.label.localeCompare(b.label, "es"));
  };

  /** Opciones fijas (género, tipo), en el orden de la configuración y solo con resultados. */
  const fixed = <K extends string>(
    labels: Record<K, string>,
    selected: readonly K[],
    keys: (K | null)[],
  ): FacetOption[] =>
    (Object.keys(labels) as K[])
      .map((key) => ({ key, label: labels[key], count: keys.filter((k) => k === key).length }))
      .filter((option) => option.count > 0 || selected.includes(option.key));
  const perfumesIn = (without: Partial<CatalogFilters>) =>
    matching(products, filters, without, favorites).flatMap((entry) =>
      entry.product.kind === "perfume" ? [entry.product] : [],
    );

  const forFamilies = matching(products, filters, { family: [] }, favorites);
  const forBrands = matching(products, filters, { brand: [] }, favorites);
  const forVolumes = matching(products, filters, { volume: [] }, favorites);

  // Un producto cuenta una vez por tamaño, aunque lo tenga en dos formatos.
  const sizes = forVolumes.flatMap((entry) => [
    ...new Set(entry.options.map((o) => o.volumeMl).filter((ml) => ml > 0)),
  ]);
  const volumes = new Set([...sizes, ...filters.volume]);

  return {
    genders: fixed(
      GENDER_LABEL,
      filters.gender,
      perfumesIn({ gender: [] }).map((product) => product.gender),
    ),
    segments: fixed(
      SEGMENT_LABEL,
      filters.segment,
      perfumesIn({ segment: [] }).map((product) => product.segment),
    ),
    families: keepSelected(
      familyFacets(forFamilies.map((entry) => entry.product)),
      filters.family,
      () => familyFacets(products),
    ),
    brands: keepSelected(brandFacets(forBrands.map((entry) => entry.product)), filters.brand, () =>
      brandFacets(products),
    ),
    volumes: [...volumes]
      .sort((a, b) => a - b)
      .map((ml) => ({
        key: String(ml),
        label: `${ml} ml`,
        count: sizes.filter((size) => size === ml).length,
      })),
    priceRanges: PRICE_RANGES.map(({ id, label }) => ({
      key: id,
      label,
      count: matching(products, filters, { price: id }, favorites).length,
    })).filter((range) => range.count > 0 || range.key === filters.price),
    offers: matching(products, filters, { offersOnly: true }, favorites).length,
  };
}

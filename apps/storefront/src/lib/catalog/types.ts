// Forma pública del catálogo del storefront de temporada (ADR-027).
// Solo lo que se puede mostrar: sin costos, proveedores ni stock exacto.
// Lo genera `pnpm storefront:catalog` (WP-S01) por lista blanca de campos;
// `scripts/catalog/privacy.test.ts` falla si aparece cualquier otro. En la
// Fase 2 (bloque G) la misma forma sale de los DTO públicos de @joda/contracts.

/**
 * Estado público de disponibilidad. Nunca la cantidad:
 * - `available`: Disponible.
 * - `low`: Últimas unidades.
 * - `consult`: Consultar disponibilidad (sin existencia registrada; el v2 no
 *   distingue «agotado» de «no cargado», así que no se afirma «Agotado»).
 */
export type Availability = "available" | "low" | "consult";

export type Variant = {
  /** Estable entre corridas: `<slug>-<formato>-<ml>`. */
  id: string;
  format: "decant" | "sealed" | "tester";
  label: string;
  volumeMl: number;
  /** Guaraníes enteros como string (nunca número). */
  pricePyg: string;
  /** Guaraníes por ml, entero como string; lo calcula el generador, no la UI. */
  pricePerMlPyg: string;
  availability: Availability;
};

/** Imagen principal con variantes webp responsivas generadas por el script. */
export type ProductImage = {
  src: string;
  srcSet: string;
  /** Dimensiones de `src`: reservan el espacio y evitan el salto de layout. */
  width: number;
  height: number;
  /**
   * Color `#rrggbb` del fondo liso de la foto, muestreado de su borde por el script del catálogo
   * (WP-S02b). Rellena el marco cuando la foto no es cuadrada. Ausente si el fondo no es liso.
   */
  background?: string;
};

export type Category = {
  id: string;
  name: string;
  /** Agrupa los filtros: género, familia, estilo u otro. */
  group: "gender" | "olfactive" | "style" | "other";
};

type BaseProduct = {
  /** Igual al slug: el id interno del v2 nunca sale del script. */
  id: string;
  slug: string;
  name: string;
  brand: string;
  /** Ids de `Catalog.categories`. */
  categories: string[];
  /** `null` muestra el placeholder neutro. */
  image: ProductImage | null;
  imageAlt: string;
  /** Texto factual armado con atributos públicos; vacío si no hay ninguno. */
  description: string;
};

export type Perfume = BaseProduct & {
  kind: "perfume";
  /** Concentración y familia olfativa, p. ej. «Eau de Parfum · Floral». */
  family: string;
  /** Siempre al menos un formato: sin formatos no hay ficha de perfume. */
  variants: [Variant, ...Variant[]];
};

export type Watch = BaseProduct & {
  kind: "watch";
  pricePyg: string;
  availability: Availability;
};

export type Product = Perfume | Watch;

/** Contenido de `.generated/catalog.json`. */
export type Catalog = {
  categories: Category[];
  products: Product[];
};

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

/**
 * Oferta vigente aplicada EN EL NAVEGADOR (WP-S12); el generador nunca la escribe. `pricePyg` pasa a
 * ser el de oferta y acá quedan el «antes» de la campaña y el de catálogo, que es el que guarda la bolsa.
 */
export type OfferTag = { beforePyg: string; catalogPyg: string };

export type Variant = {
  /** Estable entre corridas: `<slug>-<formato>-<ml>`. */
  id: string;
  format: "decant" | "sealed" | "tester";
  label: string;
  /** 0 = sin tamaño publicado (decant sin precio, set o lista sin ml). */
  volumeMl: number;
  /**
   * Guaraníes enteros como string (nunca número). `null` = «Consultar precio» (WP-S22): un decant
   * sin precio no entra a la bolsa, ni al orden o filtro por precio, ni al JSON-LD.
   */
  pricePyg: string | null;
  /** Guaraníes por ml, entero como string; lo calcula el generador, no la UI. `null` sin precio o sin tamaño. */
  pricePerMlPyg: string | null;
  availability: Availability;
  offer?: OfferTag;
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

/** Para quién es el perfume. Sale de `config/perfume-categories.ts`, nunca del v2. */
export type Gender = "masculino" | "femenino" | "unisex";

/** Tipo de casa: nicho, diseñador o árabe. Sale de la misma configuración. */
export type Segment = "nicho" | "disenador" | "arabe";

type BaseProduct = {
  /** Igual al slug: el id interno del v2 nunca sale del script. */
  id: string;
  slug: string;
  name: string;
  brand: string;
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
  /** `null`: perfume todavía sin clasificar (el generador lo avisa). */
  gender: Gender | null;
  segment: Segment | null;
  /** Siempre al menos un formato: sin formatos no hay ficha de perfume. */
  variants: [Variant, ...Variant[]];
  /**
   * Foto del frasco solo, sin decants ni caja (WP-S19). Es la que se muestra en «Perfumes»; `image`
   * es la portada de siempre (con decants, o la del sellado o tester).
   */
  bottleImage?: ProductImage;
};

export type Watch = BaseProduct & {
  kind: "watch";
  pricePyg: string;
  availability: Availability;
  offer?: OfferTag;
};

export type Product = Perfume | Watch;

/**
 * «Los más vendidos» (WP-S11): SOLO el orden, como lista de slugs del más al menos vendido. Las
 * unidades vendidas se usan en el generador para ordenar y no salen nunca.
 */
export type BestSellers = {
  perfumes: string[];
  decants: string[];
  watches: string[];
};

/** Contenido de `.generated/catalog.json`. */
export type Catalog = {
  products: Product[];
  bestSellers: BestSellers;
};

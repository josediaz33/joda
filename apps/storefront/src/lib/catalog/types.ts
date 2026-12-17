// Forma pública mínima del catálogo del storefront de temporada (ADR-027).
// Solo lo que se puede mostrar: sin costos, proveedores ni stock exacto.
// WP-S01 completa este contrato desde el snapshot del v2; en la Fase 2
// (bloque G) la misma forma sale de los DTO públicos de @joda/contracts.

export type Variant = {
  id: string;
  label: string;
  volumeMl: number;
  /** Guaraníes enteros como string (nunca número). */
  pricePyg: string;
  /** Guaraníes por ml, entero como string; lo calcula el generador, no la UI. */
  pricePerMlPyg: string;
  /** Disponibilidad booleana; nunca la cantidad. */
  available: boolean;
};

type BaseProduct = {
  id: string;
  slug: string;
  name: string;
  /** Ruta de la imagen principal; `null` muestra el placeholder neutro. */
  image: string | null;
  imageAlt: string;
  description: string;
};

export type Perfume = BaseProduct & {
  kind: "perfume";
  family: string;
  /** Siempre al menos un formato: sin formatos no hay ficha de perfume. */
  variants: [Variant, ...Variant[]];
};

export type Watch = BaseProduct & {
  kind: "watch";
  movement: string;
  diameter: string;
  pricePyg: string;
  available: boolean;
};

export type Product = Perfume | Watch;

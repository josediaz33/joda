import type { Product } from "./types";

/**
 * Fuente del catálogo del storefront. En la temporada (ADR-027) la implementa
 * un catálogo generado desde el snapshot del v2 (WP-S01, `SnapshotSource`);
 * en la Fase 2 (bloque G) la implementa `ApiSource`, que lee las vistas
 * públicas de la API. Las páginas y componentes solo conocen esta interfaz.
 */
export interface CatalogSource {
  listProducts(): Promise<Product[]>;
}

/** Fuente vacía de WP-S00: la tienda renderiza sin productos hasta que llegue S01. */
export const emptyCatalogSource: CatalogSource = {
  listProducts: async () => [],
};

export function getCatalogSource(): CatalogSource {
  return emptyCatalogSource;
}

import type { BestSellers, Product } from "./types";
import { SnapshotSource } from "./snapshot-source";

/**
 * Fuente del catálogo del storefront. En la temporada (ADR-027) la implementa
 * `SnapshotSource`, que lee el catálogo que generó `pnpm storefront:catalog`
 * desde el snapshot del v2 (WP-S01); en la Fase 2 (bloque G) la implementa
 * `ApiSource`, que lee las vistas públicas de la API. Las páginas y
 * componentes solo conocen esta interfaz: el cambio de fuente no las toca.
 */
export interface CatalogSource {
  listProducts(): Promise<Product[]>;
  /** Orden de los más vendidos (slugs), sin cantidades. */
  listBestSellers(): Promise<BestSellers>;
}

export function getCatalogSource(): CatalogSource {
  return new SnapshotSource();
}

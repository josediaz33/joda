import { productPath } from "@/lib/catalog/queries";
import type { Product } from "@/lib/catalog/types";

/** Páginas fijas indexables (el pedido y su confirmación son `noindex` y no van). */
export const STATIC_PATHS = [
  "/",
  "/catalogo",
  "/como-funcionan-los-decants",
  "/envios-y-pagos",
  "/cambios-y-devoluciones",
  "/contacto",
] as const;

/** Rutas del sitemap: las fijas y una ficha por producto del catálogo (nunca la ruta de relleno del CI). */
export function sitemapPaths(products: Product[]): string[] {
  return [...STATIC_PATHS, ...products.map(productPath)];
}

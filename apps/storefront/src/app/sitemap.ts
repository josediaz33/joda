import type { MetadataRoute } from "next";
import { getCatalogSource } from "@/lib/catalog/source";
import { sitemapPaths } from "@/lib/seo/paths";
import { absoluteUrl } from "@/lib/seo/site";

// `sitemap.xml` estático (ADR-027): lo escribe el build en `out/`. Solo páginas indexables: sin
// `/pedido` ni `/pedido/confirmacion` (noindex) y sin la ruta de relleno `catalogo-vacio` del CI,
// que no es un producto: las fichas salen del catálogo, no de `generateStaticParams`.
export const dynamic = "force-static";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const products = await getCatalogSource().listProducts();
  return sitemapPaths(products).map((path) => ({ url: absoluteUrl(path) }));
}

import { getCatalogSource } from "@/lib/catalog/source";
import { buildSearchIndex } from "@/lib/search/index-data";

// Archivo estático generado en el build (`out/buscador-index.json`), no un endpoint (ADR-027).
export const dynamic = "force-static";

export async function GET() {
  const source = getCatalogSource();
  const [products, bestSellers] = await Promise.all([
    source.listProducts(),
    source.listBestSellers(),
  ]);
  return Response.json(buildSearchIndex(products, bestSellers));
}

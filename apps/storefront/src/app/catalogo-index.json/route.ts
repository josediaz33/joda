import { buildCatalogIndex } from "@/lib/cart/catalog-index";
import { loadCampaign } from "@/lib/campaign/load";

// Archivo estático generado en el build (`out/catalogo-index.json`), no un
// endpoint: ADR-027 no admite rutas con servidor. Lo pide el navegador solo
// cuando hay un carrito guardado que verificar (WP-S03).
export const dynamic = "force-static";

export async function GET() {
  const { products, combos } = await loadCampaign();
  return Response.json(buildCatalogIndex(products, combos));
}

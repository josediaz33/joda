import type { Metadata } from "next";
import { CatalogBrowser } from "@/components/catalog-browser";
import { getCatalogSource } from "@/lib/catalog/source";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Catálogo de perfumes, decants y relojes | JODA Parfums",
  description:
    "Perfumes sellados, decants de 3 a 30 ml y relojes. Filtrá por aroma, marca y precio, y pedí por WhatsApp.",
  path: "/catalogo",
});

// Página 100 % estática (output: "export"): los filtros viven en la URL y se leen en el cliente
// (`components/location-search.tsx`), nunca con `searchParams` del servidor. El HTML trae la vista
// por defecto —las primeras tarjetas— y el resto, como lista de enlaces, en `<noscript>`.
export default async function CatalogPage() {
  const products = await getCatalogSource().listProducts();
  return (
    <main id="main">
      <CatalogBrowser products={products} />
    </main>
  );
}

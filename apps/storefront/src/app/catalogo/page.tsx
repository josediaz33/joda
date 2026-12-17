import type { Metadata } from "next";
import { Suspense } from "react";
import { CatalogBrowser } from "@/components/catalog-browser";
import { ProductTileGrid } from "@/components/product-tile";
import { getCatalogSource } from "@/lib/catalog/source";

export const metadata: Metadata = {
  title: "Catálogo de perfumes, decants y relojes | JODA Parfums",
  description:
    "Perfumes sellados, decants de 3 a 30 ml y relojes. Filtrá por aroma, marca y precio, y pedí por WhatsApp.",
};

// Página 100 % estática (output: "export"): los filtros viven en la URL y se
// leen en el cliente con `useSearchParams` dentro de un Suspense, nunca con
// `searchParams` del servidor. El `fallback` es el catálogo completo en HTML:
// es lo que ven los buscadores y quien llega sin JavaScript.
export default async function CatalogPage() {
  const products = await getCatalogSource().listProducts();
  return (
    <main id="main">
      <Suspense
        fallback={
          <section className="catalog-section section" aria-labelledby="collection-title">
            <div className="section-heading">
              <h1 id="collection-title">Toda la colección</h1>
            </div>
            <ProductTileGrid products={products} headingLevel="h2" />
          </section>
        }
      >
        <CatalogBrowser products={products} />
      </Suspense>
    </main>
  );
}

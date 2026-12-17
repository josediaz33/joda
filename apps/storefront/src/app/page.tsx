import { Suspense } from "react";
import { Hero, CategoryGallery } from "@/components/hero";
import { Catalog } from "@/components/catalog";
import { CatalogRoute } from "@/components/catalog-route";
import { DecantFeature } from "@/components/decant-feature";
import { Footer, Questions } from "@/components/footer";
import { getCatalogSource } from "@/lib/catalog/source";

// Página 100 % estática (output: "export"): los filtros de la URL se leen en
// el cliente, nunca con `searchParams` del servidor.
export default async function Home() {
  const products = await getCatalogSource().listProducts();
  return (
    <>
      <main id="main">
        <Hero />
        <CategoryGallery />
        <Suspense fallback={<Catalog products={products} />}>
          <CatalogRoute products={products} />
        </Suspense>
        <DecantFeature />
        <Questions />
      </main>
      <Footer />
    </>
  );
}

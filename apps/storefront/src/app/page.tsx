import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Hero, CategoryGallery } from "@/components/hero";
import { DecantFeature } from "@/components/decant-feature";
import { Questions } from "@/components/questions";
import { ProductTileGrid } from "@/components/product-tile";
import { featuredProducts } from "@/lib/catalog/queries";
import { getCatalogSource } from "@/lib/catalog/source";
import { HOME_DESCRIPTION, HOME_TITLE, pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata({
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  path: "/",
});

function Featured({
  id,
  title,
  href,
  products,
}: {
  id: string;
  title: string;
  href: string;
  products: Parameters<typeof ProductTileGrid>[0]["products"];
}) {
  if (!products.length) return null;
  return (
    <section className="featured section" aria-labelledby={id}>
      <div className="section-heading">
        <h2 id={id}>{title}</h2>
        <Link prefetch={false} href={href} className="text-link">
          Ver todos <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <ProductTileGrid products={products} />
    </section>
  );
}

// Inicio 100 % estático: los destacados salen del catálogo generado en el build.
export default async function Home() {
  const products = await getCatalogSource().listProducts();
  return (
    <main id="main">
      <Hero />
      <CategoryGallery />
      <Featured
        id="featured-perfumes"
        title="Perfumes para empezar"
        href="/catalogo?categoria=perfumes"
        products={featuredProducts(products, "perfume", 8)}
      />
      <Featured
        id="featured-watches"
        title="Relojes"
        href="/catalogo?categoria=relojes"
        products={featuredProducts(products, "watch", 4)}
      />
      <DecantFeature />
      <Questions />
    </main>
  );
}

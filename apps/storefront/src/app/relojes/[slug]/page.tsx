import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductPage } from "@/components/product-page";
import { findProduct } from "@/lib/catalog/queries";
import { getCatalogSource } from "@/lib/catalog/source";
import { EMPTY_CATALOG_SLUG } from "@/lib/catalog/queries";

// Export estático (ADR-027): una página por reloj del catálogo generado.
export const dynamicParams = false;

export async function generateStaticParams() {
  const products = await getCatalogSource().listProducts();
  const slugs = products.filter((product) => product.kind === "watch").map(({ slug }) => slug);
  // Con el catálogo vacío (CI) el export exige al menos una ruta: esta responde 404.
  return (slugs.length ? slugs : [EMPTY_CATALOG_SLUG]).map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const product = findProduct(await getCatalogSource().listProducts(), "watch", slug);
  if (!product) return {};
  return {
    title: `${product.name} de ${product.brand} | JODA Parfums`,
    description: product.description || `${product.name} de ${product.brand}, en JODA Parfums.`,
  };
}

export default async function WatchPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const products = await getCatalogSource().listProducts();
  const product = findProduct(products, "watch", slug);
  if (!product) notFound();
  return <ProductPage product={product} all={products} />;
}

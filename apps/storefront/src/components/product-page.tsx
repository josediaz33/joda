import { ViewTransition } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Product } from "@/lib/catalog/types";
import { familyLabel } from "@/lib/catalog/filters";
import { photoTransition, relatedProducts } from "@/lib/catalog/queries";
import { ProductImage } from "./product-image";
import { ProductTileGrid } from "./product-tile";
import { PerfumePurchase, WatchPurchase } from "./purchase-panel";
import { ProductJsonLd } from "./product-json-ld";

/** Ficha de producto (componente de servidor): se genera una página por producto. */
export function ProductPage({ product, all }: { product: Product; all: Product[] }) {
  const isPerfume = product.kind === "perfume";
  const section = isPerfume
    ? { label: "Perfumes", href: "/catalogo?categoria=perfumes" }
    : { label: "Relojes", href: "/catalogo?categoria=relojes" };
  const related = relatedProducts(all, product, 4);
  const family = isPerfume ? familyLabel(product) : null;
  return (
    <main id="main" className="product-page section">
      <ProductJsonLd product={product} />
      <nav className="breadcrumb" aria-label="Ruta de navegación">
        <ol>
          <li>
            <Link prefetch={false} href="/">
              Inicio
            </Link>
          </li>
          <li>
            <ChevronRight size={14} aria-hidden="true" />
            <Link prefetch={false} href={section.href}>
              {section.label}
            </Link>
          </li>
          <li aria-current="page">
            <ChevronRight size={14} aria-hidden="true" />
            {product.name}
          </li>
        </ol>
      </nav>
      <div className="product-detail">
        <div className="product-gallery">
          <ViewTransition name={photoTransition(product)} share="morph" default="none">
            <ProductImage product={product} eager sizes="(max-width: 900px) 100vw, 50vw" />
          </ViewTransition>
        </div>
        <div className="product-summary">
          <p className="product-brand">{product.brand}</p>
          <h1>{product.name}</h1>
          {isPerfume && <p className="product-meta">{product.family}</p>}
          {isPerfume ? <PerfumePurchase product={product} /> : <WatchPurchase product={product} />}
          {(product.description || family) && (
            <section className="product-about" aria-labelledby="about-title">
              <h2 id="about-title">Sobre este {isPerfume ? "perfume" : "reloj"}</h2>
              <p>{product.description || `Familia olfativa: ${family}.`}</p>
            </section>
          )}
        </div>
      </div>
      {related.length > 0 && (
        <section className="related" aria-labelledby="related-title">
          <h2 id="related-title">También te puede interesar</h2>
          <ProductTileGrid products={related} />
        </section>
      )}
    </main>
  );
}

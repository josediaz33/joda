import type { Metadata } from "next";
import { HeroSlider } from "@/components/home/hero-slider";
import { BestSellers, type BestSellerTab } from "@/components/home/best-sellers";
import {
  Closing,
  Community,
  DecantsGuide,
  ProductCovers,
  StyleCovers,
  TrustStrip,
  WatchesRow,
} from "@/components/home/sections";
import { Questions } from "@/components/questions";
import { BEST_SELLERS, HERO_SLIDES, HOME_WATCHES } from "@/config/home";
import { featuredProducts } from "@/lib/catalog/queries";
import { getCatalogSource } from "@/lib/catalog/source";
import type { Watch } from "@/lib/catalog/types";
import { hasEnded } from "@/lib/home/schedule";
import { HOME_DESCRIPTION, HOME_TITLE, pageMetadata } from "@/lib/seo/metadata";
import "./home.css";

export const metadata: Metadata = pageMetadata({
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  path: "/",
});

// Inicio 100 % estático, en el orden de la maqueta (joda-images/03-maqueta, WP-S11).
export default async function Home() {
  const source = getCatalogSource();
  const [products, bestSellers] = await Promise.all([
    source.listProducts(),
    source.listBestSellers(),
  ]);
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  const resolve = (slugs: readonly string[]) =>
    slugs.flatMap((slug) => {
      const product = bySlug.get(slug);
      return product ? [product] : [];
    });
  const tabs: BestSellerTab[] = BEST_SELLERS.tabs
    .map((tab) => ({ ...tab, products: resolve(bestSellers[tab.id]) }))
    .filter((tab) => tab.products.length > 0);

  const chosen = resolve(HOME_WATCHES.slugs);
  const watches = (chosen.length ? chosen : featuredProducts(products, "watch", 4)).filter(
    (product): product is Watch => product.kind === "watch",
  );

  const buildTime = Date.now();
  const hasWatches = products.some((product) => product.kind === "watch");
  const slides = HERO_SLIDES.filter(
    (slide) => !hasEnded(slide, buildTime) && (!slide.requiresWatches || hasWatches),
  );

  return (
    <main id="main" className="home">
      <h1 className="sr-only">Perfumes, decants y relojes en JODA Parfums</h1>
      {/* 01 · Slider y franja de confianza */}
      <div className="hero-wrap">
        <HeroSlider slides={slides} buildTime={buildTime} />
        <TrustStrip />
      </div>
      {/* 02 */}
      <ProductCovers />
      {/* 03 */}
      <StyleCovers />
      {/* 04 */}
      <BestSellers tabs={tabs} />
      {/* 05 · Oferta activa y 06 · Combos de decants: van acá (WP-S12). */}
      {/* 07 */}
      <WatchesRow watches={watches} />
      {/* 08 */}
      <DecantsGuide />
      {/* 09 · Se muestra solo con contenido real. */}
      <Community />
      {/* 10 */}
      <Questions />
      {/* 11 */}
      <Closing />
    </main>
  );
}

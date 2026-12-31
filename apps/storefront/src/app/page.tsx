import type { Metadata } from "next";
import { BestSellers, type BestSellerTab } from "@/components/best-sellers";
import { ComboRow } from "@/components/combo-row";
import { OfferCampaign, type OfferCardData } from "@/components/offer-campaign";
import { OffersEnded } from "@/components/offers-ended";
import { DecantFeature } from "@/components/decant-feature";
import { Hero, ProductCovers, StyleCovers } from "@/components/hero";
import { ProductRow } from "@/components/product-row";
import { Questions } from "@/components/questions";
import { RevealSections } from "@/components/reveal-sections";
import { WhatsappClosing } from "@/components/whatsapp-closing";
import { ACTIVE_CAMPAIGN } from "@/config/campaign";
import { BEST_SELLERS, HERO_SLIDES, HOME_WATCHES } from "@/config/home";
import { loadCampaign } from "@/lib/campaign/load";
import { offerImage, withDestinations } from "@/lib/campaign/sections";
import { featuredProducts } from "@/lib/catalog/queries";
import { getCatalogSource } from "@/lib/catalog/source";
import { hasEnded } from "@/lib/home/schedule";
import { HOME_DESCRIPTION, HOME_TITLE, pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata({
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  path: "/",
});

// Inicio 100 % estático, con las secciones en el orden de la maqueta (WP-S11).
export default async function Home() {
  const source = getCatalogSource();
  const [{ products, offers, combos }, bestSellers] = await Promise.all([
    loadCampaign(source),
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
  const watches = chosen.length ? chosen : featuredProducts(products, "watch", 4);

  const offerCards: OfferCardData[] = offers.flatMap((offer) => {
    const product = bySlug.get(offer.slug);
    const entry = ACTIVE_CAMPAIGN.offers.find((candidate) => candidate.key === offer.key);
    if (!product) return [];
    return [{ id: offer.id, product: { ...product, image: offerImage(entry) ?? product.image } }];
  });

  const buildTime = Date.now();
  const hasWatches = products.some((product) => product.kind === "watch");
  // Un botón sin sección a la que llevar (sin ofertas o sin combos) no se dibuja.
  const slides = HERO_SLIDES.filter(
    (slide) => !hasEnded(slide, buildTime) && (!slide.requiresWatches || hasWatches),
  ).map((slide) =>
    withDestinations(slide, { offers: offerCards.length > 0, combos: combos.length > 0 }),
  );

  return (
    <main id="main">
      {/* El h1 va fuera del slider: una diapositiva fuera de vista queda `inert`. */}
      <RevealSections />
      <h1 className="sr-only">Perfumes, decants y relojes en JODA Parfums</h1>
      {/* 01 · Slider y franja de confianza */}
      <Hero slides={slides} buildTime={buildTime} />
      {/* 02 */}
      <ProductCovers />
      {/* 03 */}
      <StyleCovers />
      {/* 04 */}
      <BestSellers tabs={tabs} />
      {/* 05 · Oferta activa (se va sola al vencer; terminada, solo la ve quien llega a `#ofertas`) */}
      {hasEnded(ACTIVE_CAMPAIGN.window, buildTime) ? (
        <OffersEnded ended={ACTIVE_CAMPAIGN.ended} />
      ) : (
        <OfferCampaign
          banner={ACTIVE_CAMPAIGN.banner}
          ended={ACTIVE_CAMPAIGN.ended}
          cards={offerCards}
        />
      )}
      {/* 06 · Combos de decants */}
      <ComboRow combos={combos} />
      {/* 07 */}
      {watches.length > 0 && (
        <section className="featured section" aria-labelledby="home-watches-title">
          <ProductRow
            titleId="home-watches-title"
            title={HOME_WATCHES.title}
            subtitle={HOME_WATCHES.subtitle}
            href={HOME_WATCHES.href}
            linkLabel="Ver relojes"
            products={watches}
          />
        </section>
      )}
      {/* 08 */}
      <DecantFeature />
      {/* 09 · Clientes e Instagram: no se muestra hasta tener contenido real. */}
      {/* 10 */}
      <Questions />
      {/* 11 */}
      <WhatsappClosing />
    </main>
  );
}

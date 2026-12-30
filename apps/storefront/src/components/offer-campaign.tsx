"use client";
// Sección 05 del inicio (WP-S12): la campaña de ofertas vigente y su fila de productos. Se va sola al
// vencer. El banner usa `.campaign` (foto a todo el ancho y texto encima) y las tarjetas, las del catálogo.
import { ArrowRight } from "lucide-react";
import { OFFER_BANNER_SIZE, type Campaign } from "@/config/campaign";
import { maxDiscountPercent, withOffer } from "@/lib/campaign/offers";
import type { Perfume, Product, Variant, Watch } from "@/lib/catalog/types";
import { Countdown } from "./countdown";
import { useOffers } from "./offers-provider";
import { PerfumeCard, WatchCard } from "./product-cards";
import { Rail } from "./product-row";

export type OfferCardData = { id: string; product: Product };

type Entry =
  | { id: string; product: Perfume; variant: Variant }
  | { id: string; product: Watch; variant: null };

export function OfferCampaign({
  banner,
  cards,
}: {
  banner: Campaign["banner"];
  /** En el orden de la lista de la campaña, con la foto de la oferta. */
  cards: OfferCardData[];
}) {
  const { active, offers, now, endsAt } = useOffers();
  if (!active) return null;
  const entries = cards.flatMap(({ id, product }): Entry[] => {
    const priced = withOffer(product, offers);
    if (priced.kind === "watch") {
      return priced.offer ? [{ id, product: priced, variant: null }] : [];
    }
    const variant = priced.variants.find((candidate) => candidate.id === id && candidate.offer);
    return variant ? [{ id, product: priced, variant }] : [];
  });
  if (!entries.length) return null;
  return (
    <section
      className="offer-section section"
      id="ofertas"
      aria-labelledby="offers-title"
      data-campaign-only=""
    >
      <div className="campaign offer-banner campaign-tone-light">
        <div className="campaign-copy">
          <span className="campaign-eyebrow">{banner.eyebrow}</span>
          <h2 id="offers-title">
            {banner.titlePrefix} <span>Hasta {maxDiscountPercent(offers.values())} % OFF</span>
          </h2>
          <p>{banner.copy}</p>
          {endsAt !== null && (
            <Countdown endsAt={endsAt} label={banner.countdownLabel} initialNow={now} />
          )}
          <div className="campaign-actions">
            <a className="button button-light" href="#ofertas-lista">
              {banner.button} <ArrowRight size={20} aria-hidden="true" />
            </a>
          </div>
        </div>
        <picture className="campaign-image">
          <source
            media="(max-width: 700px)"
            srcSet={banner.image.mobile}
            width={OFFER_BANNER_SIZE.mobile.width}
            height={OFFER_BANNER_SIZE.mobile.height}
          />
          {/* La foto es decorativa: el título y el texto van en HTML. */}
          <img
            src={banner.image.desktop}
            alt=""
            width={OFFER_BANNER_SIZE.desktop.width}
            height={OFFER_BANNER_SIZE.desktop.height}
            loading="lazy"
            decoding="async"
          />
        </picture>
      </div>
      <Rail titleId="offers-title" listId="ofertas-lista" railKey="ofertas">
        {entries.map((entry) => (
          <li key={entry.id} className="product-rank">
            {entry.variant ? (
              <PerfumeCard
                product={entry.product}
                options={[entry.variant]}
                initial={entry.variant}
              />
            ) : (
              <WatchCard product={entry.product} />
            )}
          </li>
        ))}
      </Rail>
    </section>
  );
}

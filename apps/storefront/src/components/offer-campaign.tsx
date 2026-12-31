"use client";
// Sección 05 del inicio (WP-S12, WP-S30): la campaña de ofertas vigente y su fila de productos. Al vencer
// se va sola y, si se la estaba mirando o se llegó por `#ofertas`, queda «Las ofertas terminaron». El
// banner usa `.campaign` (foto a todo el ancho y texto encima) y las tarjetas, las del catálogo.
import Link from "next/link";
import { OFFER_BANNER_SIZE, type Campaign } from "@/config/campaign";
import { maxDiscountPercent, withOffer } from "@/lib/campaign/offers";
import type { Perfume, Product, Variant, Watch } from "@/lib/catalog/types";
import { Countdown } from "./countdown";
import { OffersEnded } from "./offers-ended";
import { useOffers } from "./offers-provider";
import { PerfumeCard, WatchCard } from "./product-cards";
import { Rail } from "./product-row";
import { useEndedNotice } from "./use-ended-notice";

export type OfferCardData = { id: string; product: Product };

type Entry =
  | { id: string; product: Perfume; variant: Variant }
  | { id: string; product: Watch; variant: null };

export function OfferCampaign({
  banner,
  ended,
  cards,
}: {
  banner: Campaign["banner"];
  ended: Campaign["ended"];
  /** En el orden de la lista de la campaña, con la foto de la oferta. */
  cards: OfferCardData[];
}) {
  const { active, offers, now, endsAt } = useOffers();
  const showEnded = useEndedNotice(active, endsAt);
  if (!active) return showEnded ? <OffersEnded key="ended" ended={ended} shown /> : null;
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
          <h2 id="offers-title">
            {banner.title} <span>hasta {maxDiscountPercent(offers.values())}&nbsp;% menos</span>
          </h2>
          <p>{banner.copy}</p>
          {endsAt !== null && (
            <Countdown endsAt={endsAt} label={banner.countdownLabel} initialNow={now} />
          )}
          <div className="campaign-actions">
            <Link prefetch={false} className="button button-light" href="/catalogo?ofertas=1">
              {banner.button}
            </Link>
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
      <Rail titleId="offers-list-title" title={banner.listTitle} railKey="ofertas">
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

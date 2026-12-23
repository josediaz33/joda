"use client";
// Precio «desde» de la tarjeta de solo lectura: cliente para que la oferta venza sola (WP-S12).
import { formatPyg } from "@joda/ui/format/money";
import { startingPrice, startingVariant } from "@/lib/catalog/queries";
import { withOffer } from "@/lib/campaign/offers";
import type { Product } from "@/lib/catalog/types";
import { OfferBefore, OfferSaving } from "./offer-price";
import { useOffers } from "./offers-provider";

export function TilePrice({ product }: { product: Product }) {
  const { offers } = useOffers();
  const priced = withOffer(product, offers);
  const offer = priced.kind === "perfume" ? startingVariant(priced).offer : priced.offer;
  return (
    <p className="card-price" data-offer-price={offer ? "" : undefined}>
      <small>Desde</small>
      <OfferBefore offer={offer} />
      <strong>{formatPyg(startingPrice(priced))}</strong>
      <OfferSaving offer={offer} pricePyg={startingPrice(priced)} />
    </p>
  );
}

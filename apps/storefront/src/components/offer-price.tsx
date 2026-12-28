// Lo único que una oferta suma a la tarjeta y a la ficha (WP-S12): el precio anterior y el ahorro.
import { formatPyg } from "@joda/ui/format/money";
import { savingPyg } from "@/lib/campaign/offers";
import type { OfferTag } from "@/lib/catalog/types";

export function OfferBefore({ offer }: { offer: OfferTag | undefined }) {
  if (!offer) return null;
  return (
    <del className="offer-before">
      <span className="sr-only">Antes </span>
      {formatPyg(offer.beforePyg)}
    </del>
  );
}

export function OfferSaving({
  offer,
  pricePyg,
}: {
  offer: OfferTag | undefined;
  pricePyg: string;
}) {
  if (!offer) return null;
  return (
    <span className="offer-saving">Ahorrás {formatPyg(savingPyg(offer.beforePyg, pricePyg))}</span>
  );
}

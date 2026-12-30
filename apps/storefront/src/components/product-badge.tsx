// La única etiqueta que va sobre la foto de una tarjeta (WP-S25, DsEtiquetas): si hay oferta y
// puesto, gana la oferta. El puesto solo llega desde «Los más vendidos».
import { Flame } from "lucide-react";
import { discountPercent } from "@/lib/campaign/offers";
import type { OfferTag } from "@/lib/catalog/types";

/** Del 1 al 3 van en naranja con llama; del 4 en adelante, con borde. */
const TOP_RANKS = 3;

export function ProductBadge({
  offer,
  pricePyg,
  rank,
}: {
  offer?: OfferTag;
  /** Precio que se muestra: el porcentaje sale de este número y del «antes». */
  pricePyg: string | null;
  /** Puesto en «Los más vendidos», desde 1. */
  rank?: number;
}) {
  if (offer && pricePyg !== null)
    return (
      <span className="product-badge badge-sale" data-offer-price="">
        <span className="sr-only">Descuento </span>-{discountPercent(offer.beforePyg, pricePyg)}%
      </span>
    );
  if (rank === undefined) return null;
  const top = rank <= TOP_RANKS;
  return (
    <span className={`product-badge ${top ? "badge-top" : "badge-rank"}`}>
      {top && <Flame size={16} aria-hidden="true" />}
      <span className="sr-only">Puesto </span>#{rank}
      {rank === 1 && <span className="badge-extra"> más vendido</span>}
    </span>
  );
}

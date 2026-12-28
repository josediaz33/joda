"use client";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import type { ScheduleWindow } from "@/config/home";
import {
  NO_OFFERS,
  offerMap,
  withOffer,
  type OfferMap,
  type ResolvedOffer,
} from "@/lib/campaign/offers";
import type { Product } from "@/lib/catalog/types";
import { CAMPAIGN_HIDDEN_ID, isActive } from "@/lib/home/schedule";
import { useScheduleNow } from "./use-schedule-now";

export type CampaignData = {
  window: ScheduleWindow;
  navLabel: string;
  buildTime: number;
  offers: ResolvedOffer[];
  hasCombos: boolean;
};

type OffersState = {
  /** Hay ofertas y la campaña está vigente a esta hora. */
  active: boolean;
  /** Ofertas vigentes por id de formato; vacío fuera de la campaña. */
  offers: OfferMap;
  now: number;
  /** Fin de la campaña en milisegundos, o `null`. */
  endsAt: number | null;
  navLabel: string;
  hasCombos: boolean;
  /** Relee la hora (antes de armar el pedido) y devuelve las ofertas vigentes en ese instante. */
  refresh: () => OfferMap;
};

const OffersContext = createContext<OffersState>({
  active: false,
  offers: NO_OFFERS,
  now: 0,
  endsAt: null,
  navLabel: "",
  hasCombos: false,
  refresh: () => NO_OFFERS,
});

export const useOffers = () => useContext(OffersContext);

/** Los productos con el precio vigente en este momento. */
export function useOfferedProducts(products: Product[]): Product[] {
  const { offers } = useOffers();
  return useMemo(() => products.map((product) => withOffer(product, offers)), [products, offers]);
}

/** Fuente única del precio de oferta en el navegador (WP-S12): vigencia y vencimiento, acá. */
export function OffersProvider({ data, children }: { data: CampaignData; children: ReactNode }) {
  const { window: period, buildTime, navLabel, hasCombos } = data;
  const { now, live, refresh } = useScheduleNow([period], buildTime);
  const all = useMemo(() => offerMap(data.offers), [data.offers]);
  const active = all.size > 0 && isActive(period, now);
  const offers = active ? all : NO_OFFERS;

  // Con la hora real ya pintada, el estilo que puso el script del HTML estático sobra.
  useEffect(() => {
    if (live) document.getElementById(CAMPAIGN_HIDDEN_ID)?.remove();
  }, [live]);

  const value = useMemo<OffersState>(
    () => ({
      active,
      offers,
      now,
      endsAt: period.endsAt === null ? null : Date.parse(period.endsAt),
      navLabel,
      hasCombos,
      refresh: () => (isActive(period, refresh()) ? all : NO_OFFERS),
    }),
    [active, offers, now, period, navLabel, hasCombos, refresh, all],
  );
  return <OffersContext.Provider value={value}>{children}</OffersContext.Provider>;
}

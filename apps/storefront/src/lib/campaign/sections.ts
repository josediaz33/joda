// Piezas puras de las secciones 05 y 06 del inicio (WP-S12).
import type { OfferEntry } from "../../config/campaign";
import type { ActionLink, HeroSlide } from "../../config/home";
import type { ProductImage } from "../catalog/types";

export const OFFER_PHOTO_SIZE = 600;

export const offerPhoto = (key: string) => `/images/ofertas/${key}.webp`;

/** La foto de producto de la campaña (nunca la pieza de redes), o `null` para usar la del catálogo. */
export function offerImage(offer: OfferEntry | undefined): ProductImage | null {
  if (!offer?.photo) return null;
  const src = offerPhoto(offer.key);
  return {
    src,
    srcSet: `${src} ${OFFER_PHOTO_SIZE}w`,
    width: OFFER_PHOTO_SIZE,
    height: OFFER_PHOTO_SIZE,
  };
}

/** Deja sin destino los botones que llevan a una sección que no existe. */
export function withDestinations(
  slide: HeroSlide,
  sections: { offers: boolean; combos: boolean },
): HeroSlide {
  const link = (action: ActionLink): ActionLink =>
    (action.href === "/#ofertas" && !sections.offers) ||
    (action.href === "/#combos" && !sections.combos)
      ? { ...action, href: null }
      : action;
  return {
    ...slide,
    primary: link(slide.primary),
    ...(slide.secondary ? { secondary: link(slide.secondary) } : {}),
  };
}

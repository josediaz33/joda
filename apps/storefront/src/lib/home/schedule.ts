// Vigencia de una pieza programada (slide, campaña). Pura: el instante se pasa por parámetro. El
// sitio es estático, así que lo vencido se descarta al construir y otra vez en el navegador.
import type { ScheduleWindow } from "../../config/home";

/** `true` mientras `now` (milisegundos) esté dentro de la ventana, con los extremos incluidos. */
export function isActive(window: ScheduleWindow, now: number): boolean {
  if (window.startsAt !== null && now < Date.parse(window.startsAt)) return false;
  return window.endsAt === null || now <= Date.parse(window.endsAt);
}

/** Id del estilo que oculta diapositivas fuera de vigencia antes de hidratar. */
export const SLIDES_HIDDEN_ID = "slides-hidden";

/**
 * Script para el HTML estático: antes de hidratar, oculta las diapositivas que a la hora del
 * navegador todavía no empezaron o ya terminaron, y deja en `<html data-hero-tone>` el color de
 * texto de la primera que queda (el encabezado va encima, WP-S26). `null` si ninguna tiene fechas.
 */
export function hideInactiveScript(
  slides: readonly (ScheduleWindow & { id: string; tone?: "light" | "dark" })[],
): string | null {
  if (!slides.some((slide) => slide.startsAt !== null || slide.endsAt !== null)) return null;
  const windows = slides.map((slide) => [
    slide.id,
    slide.startsAt === null ? 0 : Date.parse(slide.startsAt),
    slide.endsAt === null ? 0 : Date.parse(slide.endsAt),
    slide.tone ?? "",
  ]);
  return `(function(w){var n=Date.now(),c="",t="";w.forEach(function(s){if((s[1]&&n<s[1])||(s[2]&&n>s[2]))c+=".campaign-slide-"+s[0]+"{display:none}";else t=t||s[3]});if(t)document.documentElement.setAttribute("data-hero-tone",t);if(c){var e=document.createElement("style");e.id="${SLIDES_HIDDEN_ID}";e.textContent=c;document.head.appendChild(e)}})(${JSON.stringify(windows)})`;
}

/** `true` si ya terminó: no hace falta ni mandarlo al navegador. */
export function hasEnded(window: ScheduleWindow, now: number): boolean {
  return window.endsAt !== null && now > Date.parse(window.endsAt);
}

/** Próximo instante en que alguna ventana cambia de estado, o `null` si ya no hay ninguno. */
export function nextBoundary(windows: readonly ScheduleWindow[], now: number): number | null {
  const boundaries = windows.flatMap((window) => [
    ...(window.startsAt === null ? [] : [Date.parse(window.startsAt)]),
    // El extremo está incluido: cambia un milisegundo después.
    ...(window.endsAt === null ? [] : [Date.parse(window.endsAt) + 1]),
  ]);
  const upcoming = boundaries.filter((instant) => instant > now);
  return upcoming.length ? Math.min(...upcoming) : null;
}

/** Id del estilo que oculta lo de una campaña fuera de vigencia antes de hidratar. */
export const CAMPAIGN_HIDDEN_ID = "campaign-hidden";

/**
 * Script para el HTML estático (WP-S12): si a la hora del navegador la campaña no está vigente, oculta
 * sus secciones (`data-campaign-only`) y los precios de oferta (`data-offer-price`) hasta que React
 * pinta el precio de catálogo. `null` sin fechas.
 */
export function hideCampaignScript(window: ScheduleWindow): string | null {
  const start = window.startsAt === null ? 0 : Date.parse(window.startsAt);
  const end = window.endsAt === null ? 0 : Date.parse(window.endsAt);
  if (!start && !end) return null;
  return `(function(s,e){var n=Date.now();if((s&&n<s)||(e&&n>e)){var c=document.createElement("style");c.id="${CAMPAIGN_HIDDEN_ID}";c.textContent="[data-campaign-only]{display:none!important}[data-offer-price]{visibility:hidden!important}";document.head.appendChild(c)}})(${start},${end})`;
}

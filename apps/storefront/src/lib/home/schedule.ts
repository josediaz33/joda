// Vigencia de una pieza programada (slide, campaña). Pura: el instante se pasa por parámetro. El
// sitio es estático, así que lo vencido se descarta al construir y otra vez en el navegador.
import type { ScheduleWindow } from "../../config/home";

/** `true` mientras `now` (milisegundos) esté dentro de la ventana, con los extremos incluidos. */
export function isActive(window: ScheduleWindow, now: number): boolean {
  if (window.startsAt !== null && now < Date.parse(window.startsAt)) return false;
  return window.endsAt === null || now <= Date.parse(window.endsAt);
}

/**
 * Script para el HTML estático: antes de hidratar, oculta las diapositivas que a la hora del
 * navegador todavía no empezaron o ya terminaron. `null` si ninguna tiene fechas.
 */
export function hideInactiveScript(
  slides: readonly (ScheduleWindow & { id: string })[],
): string | null {
  const windows = slides
    .filter((slide) => slide.startsAt !== null || slide.endsAt !== null)
    .map((slide) => [
      slide.id,
      slide.startsAt === null ? 0 : Date.parse(slide.startsAt),
      slide.endsAt === null ? 0 : Date.parse(slide.endsAt),
    ]);
  if (!windows.length) return null;
  return `(function(w){var n=Date.now(),c="";w.forEach(function(s){if((s[1]&&n<s[1])||(s[2]&&n>s[2]))c+=".campaign-slide-"+s[0]+"{display:none}"});if(c){var e=document.createElement("style");e.textContent=c;document.head.appendChild(e)}})(${JSON.stringify(windows)})`;
}

/** `true` si ya terminó: no hace falta ni mandarlo al navegador. */
export function hasEnded(window: ScheduleWindow, now: number): boolean {
  return window.endsAt !== null && now > Date.parse(window.endsAt);
}

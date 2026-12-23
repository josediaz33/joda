// Vigencia de una pieza programada (slide, campaña). Pura: el instante se pasa por parámetro. El
// sitio es estático, así que lo vencido se descarta al construir y otra vez en el navegador.
import type { ScheduleWindow } from "../../config/home";

/** `true` mientras `now` (milisegundos) esté dentro de la ventana, con los extremos incluidos. */
export function isActive(window: ScheduleWindow, now: number): boolean {
  if (window.startsAt !== null && now < Date.parse(window.startsAt)) return false;
  return window.endsAt === null || now <= Date.parse(window.endsAt);
}

/** `true` si ya terminó: no hace falta ni mandarlo al navegador. */
export function hasEnded(window: ScheduleWindow, now: number): boolean {
  return window.endsAt !== null && now > Date.parse(window.endsAt);
}

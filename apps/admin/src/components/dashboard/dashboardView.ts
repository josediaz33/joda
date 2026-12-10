import { formatCalendarDate } from "@joda/ui/format/date";

// Lo que el inicio calcula para mostrar (WP-E15). Nada de dinero se acumula acá: los totales llegan
// sumados de la API como texto.

/** «04/12» de una fecha calendario `2026-12-04` (ya es el día de Asunción: no se convierte). */
export function dayLabel(date: string): string {
  return formatCalendarDate(date).slice(0, 5);
}

/**
 * El largo de cada barra, de 0 a 100, contra el día que más vendió. La división es en `bigint`
 * (en milésimas): `number` entra recién para el ancho en pantalla. Una venta chica no desaparece.
 */
export function barWidths(totals: readonly string[]): number[] {
  const values = totals.map((total) => BigInt(total));
  const max = values.reduce((top, value) => (value > top ? value : top), 0n);
  return values.map((value) => (value <= 0n ? 0 : Math.max(Number((value * 1000n) / max) / 10, 1)));
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

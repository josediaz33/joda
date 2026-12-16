import { formatCalendarDate, formatInstantDate, formatInstantDateTime } from "./date";
import { formatDecimal, formatMoneyMinor, formatPyg, type ForeignCurrency } from "./money";
import { formatQuantity, type QuantityUom } from "./quantity";

// WP-E18. Las versiones «que nunca rompen la pantalla» de los formateadores: un dato que no es un
// importe, una fecha o una cantidad (o que no llegó) se ve «—» en vez de tirar la pantalla. Es la
// ÚNICA copia: las pantallas del admin no arman la suya. Presentan lo mismo que `formatX`.

const DASH = "—";

function orDash(value: string | number | null, format: (value: never) => string): string {
  if (value === null) return DASH;
  try {
    return format(value as never);
  } catch {
    return DASH;
  }
}

/** Un importe PYG de la API como «Gs. 1.450.000». */
export function pygOrDash(value: string): string {
  return orDash(value, formatPyg);
}

/** Un importe de cualquier moneda del sistema (unidades menores) como «USD 140,00». */
export function moneyOrDash(minor: string, currency: "PYG" | ForeignCurrency): string {
  return orDash(minor, (value: string) => formatMoneyMinor(value, currency));
}

/** Un decimal de la API («7300.25», un tipo de cambio) como «7.300,25». */
export function fxOrDash(value: string | null): string {
  return orDash(value, formatDecimal);
}

/** Una cantidad (número o string de la API) con su unidad: «5 unidades», «0,15 ml». */
export function quantityOrDash(value: string | number, uom: QuantityUom): string {
  return orDash(value, (raw: string | number) => formatQuantity(Number(raw), uom));
}

/** Un instante como fecha en Asunción; si el dato es una fecha calendario (sin hora), esa fecha. */
export function dateOrDash(value: string | null): string {
  if (value === null) return DASH;
  try {
    return formatInstantDate(value);
  } catch {
    return orDash(value, formatCalendarDate);
  }
}

/** Una fecha calendario (sin hora, como el vencimiento de una seña): no se convierte de zona. */
export function calendarDateOrDash(value: string | null): string {
  return orDash(value, formatCalendarDate);
}

/** Un instante con fecha y hora en Asunción. */
export function dateTimeOrDash(value: string | null): string {
  return orDash(value, formatInstantDateTime);
}

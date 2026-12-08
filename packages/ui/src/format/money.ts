const pygDigits = new Intl.NumberFormat("es-PY", {
  numberingSystem: "latn",
  useGrouping: false,
  maximumFractionDigits: 0,
});

/** Importe PYG en unidades enteras recibido como string desde la API. */
export function formatPyg(minor: string): string {
  if (!/^-?\d+$/.test(minor)) {
    throw new RangeError("El importe PYG debe ser un string de unidades enteras.");
  }

  const amount = BigInt(minor);
  const digits = pygDigits.format(amount < 0n ? -amount : amount);
  // El símbolo, el espacio y el separador de es-PY difieren entre versiones de ICU.
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${amount < 0n ? "-" : ""}Gs. ${grouped}`;
}

/** Monedas con dos decimales en su unidad menor (centavos): las de una compra en el exterior. */
export const FOREIGN_CURRENCIES = ["USD", "BRL", "ARS"] as const;
export type ForeignCurrency = (typeof FOREIGN_CURRENCIES)[number];

/**
 * Importe en unidades menores de cualquier moneda del sistema (`amount_minor`, string desde la API).
 * PYG no tiene decimales y se presenta como `formatPyg`; USD, BRL y ARS llevan dos (centavos):
 * "14000" en USD es "USD 140,00". Solo presenta: no convierte ni redondea.
 */
export function formatMoneyMinor(minor: string, currency: "PYG" | ForeignCurrency): string {
  if (currency === "PYG") return formatPyg(minor);
  if (!/^-?\d+$/.test(minor)) {
    throw new RangeError("El importe debe ser un string de unidades menores enteras.");
  }
  const negative = minor.startsWith("-");
  const digits = (negative ? minor.slice(1) : minor).replace(/^0+(?=\d)/, "").padStart(3, "0");
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negative ? "-" : ""}${currency} ${whole},${digits.slice(-2)}`;
}

/**
 * Un decimal de la API con punto («7300.25», un tipo de cambio) en es-PY: «7.300,25». Sin ceros de
 * más a la derecha. Solo presenta: no redondea ni convierte.
 */
export function formatDecimal(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) throw new RangeError("El decimal debe ser un string con punto decimal.");
  const whole = match[2]!.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fraction = (match[3] ?? "").replace(/0+$/, "");
  return `${match[1]}${whole}${fraction ? `,${fraction}` : ""}`;
}

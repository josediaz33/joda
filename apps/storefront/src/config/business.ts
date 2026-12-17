// Configuración de negocio de la tienda de temporada (ADR-027).
//
// Todo dato de negocio que no está decidido lleva el marcador `PENDING`
// (`[COMPLETAR: José]`): nunca se inventa. Mientras quede alguno la tienda
// funciona para desarrollar y revisar, pero NO se publica.
//
// PENDIENTE PARA WP-S04: el build de producción tiene que fallar si
// `findPendingMarkers(business)` devuelve algo (hoy solo lo expone; no corta
// nada). WP-S04 también completa estos valores con los datos reales de José.

export const PENDING = "[COMPLETAR: José]";

export type DeliveryZone = {
  /** Estable: es lo que valida el formulario. */
  id: string;
  label: string;
  /** Lo que se le dice a la clienta sobre el costo de envío de esta zona. */
  shippingNote: string;
};

export type BusinessConfig = {
  name: string;
  /** Número de WhatsApp en formato internacional, solo dígitos (p. ej. 5959XXXXXXXX). */
  whatsappNumber: string;
  deliveryZones: DeliveryZone[];
};

export const business: BusinessConfig = {
  name: "JODA Parfums",
  whatsappNumber: PENDING,
  deliveryZones: [
    {
      id: "zona-pendiente",
      label: `${PENDING} zonas de delivery`,
      shippingNote: `${PENDING} costo de envío`,
    },
  ],
};

/** Rutas («whatsappNumber», «deliveryZones.0.label») de los valores que siguen sin completar. */
export function findPendingMarkers(value: unknown, path = ""): string[] {
  if (typeof value === "string") return value.includes("[COMPLETAR") ? [path] : [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findPendingMarkers(item, `${path}.${index}`.replace(/^\./, "")),
    );
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) =>
      findPendingMarkers(item, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

/**
 * Número de WhatsApp listo para `wa.me` (solo dígitos, de 8 a 15) o `null` si
 * todavía es un marcador o no es un número: el botón del pedido avisa.
 */
export function whatsappDigits(
  config: Pick<BusinessConfig, "whatsappNumber"> = business,
): string | null {
  const digits = config.whatsappNumber.replace(/[\s+().-]/g, "");
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

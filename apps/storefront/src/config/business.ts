// Configuración de negocio de la tienda de temporada (ADR-027). ÚNICA fuente.
//
// Todo dato de negocio que no está decidido lleva el marcador `PENDING`
// (`[COMPLETAR: José]`) seguido de qué hay que escribir: nunca se inventa.
// Las páginas de contenido (`/envios-y-pagos`, `/cambios-y-devoluciones`,
// `/contacto`, `/como-funcionan-los-decants`) y el pedido leen de acá; no
// repiten ningún texto de negocio.
//
// Mientras quede un marcador la tienda funciona para desarrollar y revisar,
// pero NO se publica: el build de producción con `STOREFRONT_ENFORCE_BUSINESS=1`
// (lo activa `pnpm storefront:publish`, WP-S06) falla y lista los pendientes
// (`config/enforce.ts`). `pnpm storefront:business-check` los lista sin
// construir. La checklist para completarlos: docs/runbooks/storefront-textos-de-negocio.md.
//
// Cómo completar un valor: reemplazá TODO el texto (marcador incluido) por el
// dato real. Un texto largo puede llevar párrafos separados por una línea en
// blanco (`\n\n`). Un valor `""` oculta esa fila de la página (para algo que
// no aplica, p. ej. el alias si solo hay cuenta).

export const PENDING = "[COMPLETAR: José]";

/** Detecta el marcador sin distinguir mayúsculas ni espacios: `[completar: José]`, `[ COMPLETAR : José ]`. */
const PENDING_PATTERN = /\[\s*completar/i;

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
  /** Usuario de Instagram para mostrar, con arroba (p. ej. @joda.parfums). */
  instagramHandle: string;
  /** Enlace completo al perfil (https://www.instagram.com/<usuario>/). */
  instagramUrl: string;
  /** Dirección o punto de retiro. */
  address: string;
  /** Horarios de atención. */
  hours: string;
  deliveryZones: DeliveryZone[];
  shipping: {
    /** Qué zonas y localidades cubre el delivery y cuáles no. */
    coverage: string;
    /** Plazos de entrega (mismo día, 24-48 h, etc.). */
    deliveryTimes: string;
    /** Cómo se coordina el retiro (cuándo, con quién, qué llevar). */
    pickupInstructions: string;
  };
  payments: {
    /** Cuándo se paga y cuándo queda confirmado el pedido. */
    confirmation: string;
    transfer: {
      bank: string;
      holder: string;
      /** Número de cuenta. */
      account: string;
      /** CI o RUC del titular. */
      holderDocument: string;
      alias: string;
      /** Qué hacer tras transferir (enviar el comprobante, en cuánto tiempo). */
      instructions: string;
    };
    cash: {
      /** Condiciones del efectivo (cambio, monto máximo, si vale en retiro y en delivery). */
      terms: string;
    };
  };
  returns: {
    /** Plazo para pedir un cambio o una devolución. */
    deadline: string;
    /** Estado en que debe estar el producto. */
    conditions: string;
    sealedPerfumes: string;
    decants: string;
    watches: string;
    /** Garantía de los relojes (quién la da, cuánto dura, qué cubre). */
    warranty: string;
    /** Cómo se pide: por dónde, qué datos enviar, quién paga el envío. */
    howToRequest: string;
  };
  decants: {
    /** Higiene: cómo se limpian los atomizadores y se trasvasa. */
    hygiene: string;
    /** Origen: de dónde vienen los frascos que se fraccionan. */
    origin: string;
    /** Lote y trazabilidad que se informa a la clienta. */
    lot: string;
    /** Duración y conservación del decant una vez trasvasado. */
    duration: string;
  };
};

export const business: BusinessConfig = {
  name: "JODA Parfums",
  whatsappNumber: `${PENDING} número de WhatsApp en formato internacional, solo dígitos`,
  instagramHandle: `${PENDING} usuario de Instagram con arroba`,
  instagramUrl: `${PENDING} enlace completo al perfil de Instagram`,
  address: `${PENDING} dirección o punto de retiro en Encarnación`,
  hours: `${PENDING} días y horarios de atención`,
  deliveryZones: [
    {
      id: "zona-pendiente",
      label: `${PENDING} zonas de delivery`,
      shippingNote: `${PENDING} costo de envío`,
    },
  ],
  shipping: {
    coverage: `${PENDING} qué zonas cubre el delivery y cuáles no`,
    deliveryTimes: `${PENDING} plazos de entrega por zona`,
    pickupInstructions: `${PENDING} cómo se coordina el retiro: cuándo, con quién y qué llevar`,
  },
  payments: {
    confirmation: `${PENDING} cuándo se paga y cuándo queda confirmado el pedido`,
    transfer: {
      bank: `${PENDING} banco o billetera`,
      holder: `${PENDING} titular de la cuenta`,
      account: `${PENDING} número de cuenta`,
      holderDocument: `${PENDING} CI o RUC del titular`,
      alias: `${PENDING} alias de la cuenta`,
      instructions: `${PENDING} qué hace la clienta después de transferir (comprobante y plazo)`,
    },
    cash: {
      terms: `${PENDING} condiciones del efectivo: cambio, monto máximo y si vale en retiro y en delivery`,
    },
  },
  returns: {
    deadline: `${PENDING} plazo para pedir un cambio o una devolución`,
    conditions: `${PENDING} en qué estado debe estar el producto`,
    sealedPerfumes: `${PENDING} política para perfumes sellados`,
    decants: `${PENDING} política para decants`,
    watches: `${PENDING} política para relojes`,
    warranty: `${PENDING} garantía de los relojes: quién la da, cuánto dura y qué cubre`,
    howToRequest: `${PENDING} cómo se pide un cambio o devolución y quién paga el envío`,
  },
  decants: {
    hygiene: `${PENDING} higiene: cómo se limpian los atomizadores y cómo se trasvasa`,
    origin: `${PENDING} origen de los frascos que se fraccionan`,
    lot: `${PENDING} lote y trazabilidad que se informa a la clienta`,
    duration: `${PENDING} duración y conservación del decant una vez trasvasado`,
  },
};

/** Rutas («whatsappNumber», «deliveryZones.0.label») de los valores que siguen sin completar. */
export function findPendingMarkers(value: unknown, path = ""): string[] {
  if (typeof value === "string") return PENDING_PATTERN.test(value) ? [path] : [];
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

/** ¿El texto todavía es un marcador? (las páginas lo resaltan para la revisión). */
export function isPending(text: string): boolean {
  return PENDING_PATTERN.test(text);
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

/**
 * Enlace al perfil de Instagram o `null` si todavía es un marcador o no es un
 * `https://` del dominio de Instagram: nunca se arma un enlace con un valor
 * dudoso.
 */
export function instagramHref(
  config: Pick<BusinessConfig, "instagramUrl"> = business,
): string | null {
  try {
    const url = new URL(config.instagramUrl.trim());
    const host = url.hostname.toLowerCase();
    const isInstagram = host === "instagram.com" || host.endsWith(".instagram.com");
    return url.protocol === "https:" && isInstagram ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Texto de un valor de contacto para una página: oculto si es `""`. */
export function hasText(text: string): boolean {
  return text.trim().length > 0;
}

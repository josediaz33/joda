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
// no aplica, p. ej. las condiciones del efectivo).
//
// El repositorio es público: acá NO van números de cuenta, documentos ni alias
// (WP-S08). Esos datos se envían por WhatsApp y `config/enforce.ts` corta la
// publicación si algún texto vuelve a traer algo que lo parezca.

export const PENDING = "[COMPLETAR: José]";

/** Lo que la web y el pedido dicen en lugar de publicar los datos bancarios (WP-S08). */
export const TRANSFER_DATA_NOTICE =
  "Los datos para transferir se envían por WhatsApp al confirmar el pedido.";

/**
 * Afirmaciones sobre el producto que José autorizó a hacer (en minúsculas, con «100 %» separado).
 * Cualquier otra afirmación de las que vigila `unauthorizedClaims` (originalidad, porcentajes,
 * meses, años, «garantizamos») corta la publicación hasta que se agregue acá.
 * Autorizadas el 2026-12-18: «originales» y «100 % originales» (perfumes y decants).
 */
export const AUTHORIZED_CLAIMS: readonly string[] = ["originales", "100 % originales"];

const CLAIM_PATTERN = /(?:100\s*%\s*)?original(?:es)?|100\s*%|\bmeses\b|\baños\b|garantiz\w*/gi;

function normalizeClaim(claim: string): string {
  return claim
    .toLowerCase()
    .replace(/100\s*%/, "100 %")
    .replace(/\s+/g, " ")
    .trim();
}

/** Afirmaciones del texto que no están en `allowed` (por defecto `AUTHORIZED_CLAIMS`). */
export function unauthorizedClaims(
  text: string,
  allowed: readonly string[] = AUTHORIZED_CLAIMS,
): string[] {
  return (text.match(CLAIM_PATTERN) ?? []).map(normalizeClaim).filter((c) => !allowed.includes(c));
}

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
  whatsappNumber: "595984272863",
  instagramHandle: "@jodaparfumspy",
  instagramUrl: "https://www.instagram.com/jodaparfumspy/",
  address: "14 de Mayo C/ Carlos A. López, Edificio Emily",
  hours: "Lunes a viernes: 08:00 a 20:00 hs\nSábados: 08:00 a 17:00 hs\nDomingos: 08:00 a 12:00 hs",
  deliveryZones: [
    {
      id: "encarnacion",
      label: "Encarnación",
      shippingNote:
        "7.000 Gs. en el microcentro; en los alrededores varía entre 12.000 y 15.000 Gs., según la zona",
    },
    {
      id: "cambyreta",
      label: "Cambyretá",
      shippingNote: "entre 15.000 y 20.000 Gs., según la zona",
    },
    {
      id: "san-juan-del-parana",
      label: "San Juan del Paraná",
      shippingNote: "20.000 Gs., según la zona",
    },
  ],
  shipping: {
    coverage: "Hacemos delivery en Encarnación, Cambyretá y San Juan del Paraná.",
    deliveryTimes:
      "Los deliverys salen a partir de las 15:00 hs. El delivery se coordina por WhatsApp y, para la entrega, te contactan directamente los repartidores. Los costos pueden variar según la zona: pueden ser menores o mayores.",
    pickupInstructions:
      "El retiro se coordina por WhatsApp con el número de la tienda. Después te acercás a la dirección del local para retirar tu pedido.",
  },
  payments: {
    confirmation:
      "Si el pedido es para un envío fuera de las zonas de delivery, se paga el total antes de entregarlo a la transportadora.\n\nEn los deliveries se puede pagar en efectivo.\n\nLos perfumes que se piden sobre pedido requieren una seña.",
    transfer: {
      bank: "Banco Continental y Banco Familiar",
      holder: "Brígido José Díaz Morais",
      instructions:
        "Una vez hecha la transferencia, enviános el comprobante por WhatsApp el mismo día para que podamos procesar tu pedido.",
    },
    cash: {
      terms:
        "El efectivo vale solo para retirar en el local o para delivery en Encarnación y alrededores.",
    },
  },
  returns: {
    deadline:
      "Los plazos para pedir un cambio o una devolución son los que establece la legislación paraguaya vigente.",
    conditions: "El producto debe estar como nuevo. Todos nuestros perfumes son originales.",
    sealedPerfumes:
      "Si hubo una equivocación de nuestra parte, lo resolvemos. Si abriste el frasco y simplemente no te convenció el producto, no se devuelve. Las señas de los perfumes sobre pedido no se reembolsan.",
    decants:
      "Los decants se preparan al momento de tu pedido, por eso no se devuelven si ya fueron preparados y simplemente no te convencieron. Si hubo una equivocación de nuestra parte, lo resolvemos.",
    watches: "Se aplican las mismas condiciones generales: el producto debe estar como nuevo.",
    warranty:
      "La garantía la damos nosotros: todos los relojes tienen 1 año de garantía sobre el mecanismo y la pila.",
    howToRequest:
      "Escribinos por WhatsApp. Si el cambio o la devolución se debe a una equivocación de nuestra parte, el envío lo pagamos nosotros.",
  },
  decants: {
    hygiene:
      "Cada perfume tiene su propio atomizador y su propia jeringa, para que nunca se mezclen líquidos distintos.",
    origin: "Todos los decants se cargan desde frascos 100 % originales del perfume que pediste.",
    lot: "El batch del perfume figura siempre en su empaque. No se preparan lotes de decants: cada uno se arma en el momento de cada pedido.",
    duration:
      "No hay una duración específica para los decants: se preparan al instante de hacer tu pedido.",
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

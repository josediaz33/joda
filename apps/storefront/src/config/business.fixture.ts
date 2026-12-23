// Configuración de PRUEBA con todos los marcadores `[COMPLETAR: José]`. Los tests del mecanismo
// (marcadores, corte del build, páginas) usan esta y no `business.ts`, para no depender de los
// datos reales de JODA. Solo la importan archivos `*.test.*`.
import { PENDING, type BusinessConfig } from "./business";

export const pendingBusiness: BusinessConfig = {
  name: "JODA Parfums",
  whatsappNumber: `${PENDING} número de WhatsApp`,
  instagramHandle: `${PENDING} usuario de Instagram`,
  instagramUrl: `${PENDING} enlace de Instagram`,
  address: `${PENDING} dirección del local`,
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
    pickupInstructions: `${PENDING} cómo se coordina el retiro`,
  },
  payments: {
    confirmation: `${PENDING} cuándo queda confirmado el pedido`,
    transfer: {
      bank: `${PENDING} banco o billetera`,
      holder: `${PENDING} titular de la cuenta`,
      account: `${PENDING} número de cuenta`,
      holderDocument: `${PENDING} CI o RUC del titular`,
      alias: `${PENDING} alias de la cuenta`,
      instructions: `${PENDING} qué hace la clienta después de transferir`,
    },
    cash: { terms: `${PENDING} condiciones del efectivo` },
  },
  returns: {
    deadline: `${PENDING} plazo para pedir un cambio o una devolución`,
    conditions: `${PENDING} estado del producto`,
    sealedPerfumes: `${PENDING} política para perfumes sellados`,
    decants: `${PENDING} política para decants`,
    watches: `${PENDING} política para relojes`,
    warranty: `${PENDING} garantía de los relojes`,
    howToRequest: `${PENDING} cómo se pide un cambio o devolución`,
  },
  decants: {
    hygiene: `${PENDING} higiene de los atomizadores`,
    origin: `${PENDING} origen de los frascos`,
    lot: `${PENDING} lote y trazabilidad`,
    duration: `${PENDING} duración y conservación`,
  },
};

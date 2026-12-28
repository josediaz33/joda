// Preguntas frecuentes de la tienda de temporada (WP-S04, ADR-027). Solo
// afirman lo que el producto y el flujo del pedido ya establecen (decant vs.
// sellado, formatos, pedido por WhatsApp, sin cobro ni reserva en el sitio);
// lo que es política de José se resuelve con un enlace a la página que lo lee
// de `config/business.ts`, nunca con un texto copiado acá.

export type Faq = {
  id: string;
  question: string;
  answer: string;
  /** Página donde está el detalle. */
  link?: { href: string; label: string };
};

export const FAQS: readonly Faq[] = [
  {
    id: "decant-vs-sellado",
    question: "¿Cuál es la diferencia entre un decant y un sellado?",
    answer:
      "El sellado es el frasco completo. Un decant contiene una porción de la fragancia, trasvasada a un atomizador más pequeño. En cada ficha podés comparar los formatos.",
    link: { href: "/como-funcionan-los-decants", label: "Cómo funcionan los decants" },
  },
  {
    id: "comparar-formatos",
    question: "¿Cómo comparo los formatos?",
    answer:
      "Seleccioná los mililitros en la tarjeta. Vas a ver el precio total y el precio por mililitro juntos. Cada formato indica si está disponible, en últimas unidades o a consultar: en ese caso lo confirmamos por WhatsApp.",
  },
  {
    id: "hacer-pedido",
    question: "¿Cómo hago mi pedido?",
    answer:
      "Armás tu bolsa y, al finalizar, se abre WhatsApp con tu pedido listo para enviar. En el sitio no se cobra ni se reserva nada: lo confirmamos por mensaje.",
  },
  {
    id: "stock",
    question: "¿Se reserva el producto cuando armo mi bolsa?",
    answer:
      "No. La disponibilidad que ves es la del momento en que se publicó el catálogo. El producto queda tuyo cuando confirmamos el pedido por WhatsApp.",
  },
  {
    id: "pago-entrega",
    question: "¿Cómo pago y cómo recibo mi pedido?",
    answer:
      "Podés retirar o pedir delivery, y pagar por transferencia bancaria o en efectivo. Las zonas y los costos están en Envíos y pagos; los datos para transferir se envían por WhatsApp al confirmar el pedido.",
    link: { href: "/envios-y-pagos", label: "Envíos y pagos" },
  },
  {
    id: "cambios",
    question: "¿Puedo cambiar o devolver un producto?",
    answer: "Las condiciones y los plazos están en Cambios y devoluciones.",
    link: { href: "/cambios-y-devoluciones", label: "Cambios y devoluciones" },
  },
  {
    id: "contacto",
    question: "¿Cómo los contacto?",
    answer: "Por WhatsApp o Instagram. Los datos y los horarios están en Contacto.",
    link: { href: "/contacto", label: "Contacto" },
  },
];

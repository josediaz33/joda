// Preguntas frecuentes del inicio (WP-S11), en el orden y con los títulos de la maqueta. Las
// respuestas con políticas, plazos o costos salen de `config/business.ts`: acá no se copia ninguno.
import { TRANSFER_DATA_NOTICE, business, type BusinessConfig } from "@/config/business";

export type Faq = {
  id: string;
  question: string;
  /** Título corto para el celular, como en la maqueta. */
  shortQuestion?: string;
  /** Un párrafo por elemento. */
  answer: string[];
  /** Página donde está el detalle. */
  link?: { href: string; label: string };
};

/** Párrafos de un texto de negocio (separados por una línea en blanco). */
const paragraphs = (text: string) => text.split(/\n{2,}/).filter((part) => part.trim() !== "");

export function buildFaqs(config: BusinessConfig = business): Faq[] {
  const { shipping, payments, returns, decants } = config;
  return [
    {
      id: "hacer-pedido",
      question: "¿Cómo hago mi pedido?",
      answer: [
        "Armás tu bolsa y, al finalizar, se abre WhatsApp con tu pedido listo para enviar. En el sitio no se cobra ni se reserva nada: lo confirmamos por mensaje.",
      ],
    },
    {
      id: "decant",
      question: "¿Qué es un decant y cómo se prepara?",
      shortQuestion: "¿Qué es un decant?",
      answer: [
        "Un decant es una porción del perfume original, trasvasada del frasco a un atomizador más pequeño.",
        decants.hygiene,
        decants.origin,
      ],
      link: { href: "/como-funcionan-los-decants", label: "Cómo funcionan los decants" },
    },
    {
      id: "envios",
      question: "¿Hacen envíos? ¿Cuánto tardan?",
      shortQuestion: "¿Hacen envíos?",
      answer: [
        shipping.coverage,
        shipping.deliveryTimes,
        ...paragraphs(payments.confirmation).slice(0, 1),
      ],
      link: { href: "/envios-y-pagos", label: "Envíos y pagos" },
    },
    {
      id: "pagos",
      question: "¿Qué medios de pago aceptan?",
      answer: [
        "Podés pagar por transferencia bancaria o en efectivo.",
        ...paragraphs(payments.confirmation),
        payments.cash.terms,
        TRANSFER_DATA_NOTICE,
      ],
      link: { href: "/envios-y-pagos", label: "Envíos y pagos" },
    },
    {
      id: "cambios",
      question: "¿Puedo cambiar o devolver un producto?",
      shortQuestion: "¿Puedo cambiar o devolver?",
      answer: [returns.deadline, returns.conditions, returns.sealedPerfumes, returns.decants],
      link: { href: "/cambios-y-devoluciones", label: "Cambios y devoluciones" },
    },
  ];
}

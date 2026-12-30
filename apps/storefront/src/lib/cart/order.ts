// Pedido por WhatsApp (WP-S03, ADR-027): validación del formulario, armado del
// mensaje y del enlace `wa.me`. Nada de esto sale del navegador hacia un
// servidor: el pedido es el texto que la clienta envía ella misma por WhatsApp.
//
// La validación es LOCAL y mínima a propósito: los esquemas de `@joda/contracts` son los de la API
// (Fase 2, bloque G) y la tienda de temporada no tiene API.
import { formatPyg } from "@joda/ui/format/money";
import { TRANSFER_DATA_NOTICE } from "../../config/business";
import { cartTotal, lineTotal, type BagItem } from "./cart";

export const FULFILLMENTS = ["pickup", "delivery"] as const;
export const PAYMENTS = ["transfer", "cash"] as const;
export type Fulfillment = (typeof FULFILLMENTS)[number];
export type Payment = (typeof PAYMENTS)[number];

export const FULFILLMENT_LABEL: Record<Fulfillment, string> = {
  pickup: "Retiro",
  delivery: "Delivery",
};
export const PAYMENT_LABEL: Record<Payment, string> = {
  transfer: "Transferencia bancaria",
  cash: "Efectivo contra entrega",
};

export const NAME_MAX = 80;
export const NOTES_MAX = 500;

/**
 * Teléfono de Paraguay en formato internacional sin espacios (`+595…`), o
 * `null` si no lo parece. Acepta móviles `09xx` y fijos `0xx` con o sin `0`
 * inicial, y el prefijo `+595`/`595`/`00595`. Validación simple a propósito:
 * no verifica que la línea exista.
 */
export function normalizeParaguayPhone(input: string): string | null {
  const compact = input.replace(/[\s().-]/g, "");
  if (!/^\+?\d+$/.test(compact)) return null;
  let digits = compact.replace(/^\+/, "").replace(/^00(?=595)/, "");
  if (digits.startsWith("595")) digits = digits.slice(3);
  else if (digits.startsWith("0")) digits = digits.slice(1);
  // Móvil: 9 + 8 dígitos. Fijo: código de área (2 a 8) + 6 o 7 dígitos.
  if (!/^(9\d{8}|[2-8]\d{7,8})$/.test(digits)) return null;
  return `+595${digits}`;
}

export type OrderFormValues = {
  name: string;
  phone: string;
  fulfillment: Fulfillment | "";
  zone: string;
  payment: Payment | "";
  notes: string;
};

export const EMPTY_ORDER_FORM: OrderFormValues = {
  name: "",
  phone: "",
  fulfillment: "",
  zone: "",
  payment: "",
  notes: "",
};

export type OrderData = {
  name: string;
  phone: string;
  fulfillment: Fulfillment;
  /** Id de la zona (solo en delivery). */
  zone?: string;
  payment: Payment;
  notes: string;
};

export type OrderField = keyof OrderFormValues;
export type OrderErrors = Partial<Record<OrderField, string>>;

/** Orden en el que se recorren los campos para llevar el foco al primer error. */
export const FIELD_ORDER: readonly OrderField[] = [
  "name",
  "phone",
  "fulfillment",
  "zone",
  "payment",
  "notes",
];

/** Nombre sin espacios repetidos ni en los bordes. */
function cleanName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Notas con saltos de línea normalizados y sin espacios al final de cada línea. */
function cleanNotes(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const isFulfillment = (value: string): value is Fulfillment =>
  (FULFILLMENTS as readonly string[]).includes(value);
const isPayment = (value: string): value is Payment =>
  (PAYMENTS as readonly string[]).includes(value);

export type ParseResult =
  { ok: true; data: OrderData } | { ok: false; errors: OrderErrors; firstInvalid: OrderField };

/**
 * Validación a mano y no con Zod: el esquema es de seis campos y Zod sumaba unos 400 kB de
 * JavaScript a /pedido (WP-S05, presupuesto de rendimiento). Cuando el checkout sea real (bloque G)
 * este tramo se reemplaza por el esquema de `@joda/contracts`.
 */
export function parseOrderForm(values: OrderFormValues, zoneIds: readonly string[]): ParseResult {
  const errors: OrderErrors = {};
  const name = cleanName(values.name);
  if (name.length < 2) errors.name = "Escribí tu nombre y apellido.";
  else if (name.length > NAME_MAX) errors.name = `El nombre admite hasta ${NAME_MAX} caracteres.`;
  const phone = normalizeParaguayPhone(values.phone);
  if (!phone) {
    errors.phone =
      "Escribí un teléfono de Paraguay válido, por ejemplo 0981 123 456 o +595 981 123 456.";
  }
  const { fulfillment, payment } = values;
  if (!isFulfillment(fulfillment)) errors.fulfillment = "Elegí si retirás o querés delivery.";
  // La zona depende de la modalidad.
  if (fulfillment === "delivery" && !zoneIds.includes(values.zone)) {
    errors.zone = "Elegí tu zona de delivery.";
  }
  if (!isPayment(payment)) errors.payment = "Elegí cómo vas a pagar.";
  const notes = cleanNotes(values.notes);
  if (notes.length > NOTES_MAX) errors.notes = `Las notas admiten hasta ${NOTES_MAX} caracteres.`;

  const firstInvalid = FIELD_ORDER.find((field) => errors[field]);
  if (firstInvalid || !phone || !isFulfillment(fulfillment) || !isPayment(payment)) {
    return { ok: false, errors, firstInvalid: firstInvalid ?? "name" };
  }
  const data: OrderData = { name, phone, fulfillment, payment, notes };
  return { ok: true, data: fulfillment === "delivery" ? { ...data, zone: values.zone } : data };
}

export type OrderMessageInput = {
  businessName: string;
  items: readonly BagItem[];
  order: OrderData;
  /** Nombre de la zona elegida (solo en delivery). */
  zoneLabel?: string;
};

/**
 * Ayuda bajo la zona de delivery: «Costo de envío: <texto>. Lo confirmamos por WhatsApp.». El texto
 * lo escribe JODA en `business.ts` y puede terminar en punto (o espacios): se limpia para que no
 * quede «..» (WP-S02b).
 */
export function shippingCostHint(shippingNote: string): string {
  const note = shippingNote.trim().replace(/[.\s]+$/, "");
  return `Costo de envío: ${note}. Lo confirmamos por WhatsApp.`;
}

/**
 * Texto del pedido que la clienta envía por WhatsApp. Aclara que el total no
 * incluye el envío (delivery), que los formatos «a consultar» se confirman y
 * que el pedido no reserva stock hasta que JODA lo confirme.
 */
export function buildOrderMessage({
  businessName,
  items,
  order,
  zoneLabel,
}: OrderMessageInput): string {
  const lines: string[] = [`*Pedido para ${businessName}*`, "", "*Productos*"];
  let hasConsult = false;
  items.forEach((item, index) => {
    const consult = item.availability === "consult";
    hasConsult ||= consult;
    lines.push(
      `${index + 1}. ${item.name} · ${item.label}${consult ? " (a confirmar)" : ""}`,
      ...(item.detail ? [`   Incluye: ${item.detail.join(", ")}`] : []),
      `   ${item.quantity} × ${formatPyg(item.pricePyg)} = ${formatPyg(lineTotal(item).toString())}`,
    );
  });
  lines.push("", `*Total: ${formatPyg(cartTotal(items).toString())}*`);
  if (order.fulfillment === "delivery") {
    lines.push("El total no incluye el costo de envío; lo confirmamos por este chat.");
  }
  if (hasConsult) {
    lines.push("Los productos marcados «a confirmar» dependen de que confirmen su disponibilidad.");
  }
  lines.push("", "*Mis datos*", `Nombre: ${order.name}`, `Teléfono: ${order.phone}`);
  lines.push(
    order.fulfillment === "delivery"
      ? `Entrega: Delivery${zoneLabel ? ` · Zona: ${zoneLabel}` : ""}`
      : "Entrega: Retiro",
  );
  lines.push(
    `Pago: ${order.payment === "cash" && order.fulfillment === "pickup" ? "Efectivo al retirar" : PAYMENT_LABEL[order.payment]}`,
  );
  if (order.payment === "transfer") lines.push(TRANSFER_DATA_NOTICE);
  if (order.notes) lines.push("", "*Notas*", order.notes);
  lines.push(
    "",
    "Entiendo que el pedido se confirma por WhatsApp y que no hay stock reservado hasta que lo confirmen.",
  );
  return lines.join("\n");
}

/** Consulta del precio de un decant que la lista no tiene (WP-S22). */
export function consultPriceMessage(name: string, brand: string): string {
  return `Hola, quiero consultar el precio del decant de ${name} (${brand}).`;
}

/** Enlace `wa.me` con el mensaje codificado. */
export function buildWhatsappUrl(digits: string, message: string): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

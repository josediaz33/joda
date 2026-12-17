// Pedido por WhatsApp (WP-S03, ADR-027): validación del formulario, armado del
// mensaje y del enlace `wa.me`. Nada de esto sale del navegador hacia un
// servidor: el pedido es el texto que la clienta envía ella misma por WhatsApp.
//
// El esquema es LOCAL y mínimo a propósito: los esquemas de `@joda/contracts`
// son los de la API (Fase 2, bloque G) y la tienda de temporada no tiene API.
// Cuando el checkout sea real (G), este esquema se reemplaza por el de contracts.
import { z } from "zod";
import { formatPyg } from "@joda/ui/format/money";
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

function createOrderSchema() {
  return z
    .object({
      name: z
        .string()
        .transform((value) => value.replace(/\s+/g, " ").trim())
        .pipe(
          z
            .string()
            .min(2, "Escribí tu nombre y apellido.")
            .max(NAME_MAX, `El nombre admite hasta ${NAME_MAX} caracteres.`),
        ),
      phone: z.string().transform((value, context) => {
        const phone = normalizeParaguayPhone(value);
        if (!phone) {
          context.addIssue({
            code: "custom",
            message:
              "Escribí un teléfono de Paraguay válido, por ejemplo 0981 123 456 o +595 981 123 456.",
          });
          return z.NEVER;
        }
        return phone;
      }),
      fulfillment: z.enum(FULFILLMENTS, { error: "Elegí si retirás o querés delivery." }),
      zone: z.string(),
      payment: z.enum(PAYMENTS, { error: "Elegí cómo vas a pagar." }),
      notes: z
        .string()
        .transform((value) =>
          value
            .replace(/\r\n?/g, "\n")
            .replace(/[ \t]+\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim(),
        )
        .pipe(z.string().max(NOTES_MAX, `Las notas admiten hasta ${NOTES_MAX} caracteres.`)),
    })
    .strict();
}

export type ParseResult =
  { ok: true; data: OrderData } | { ok: false; errors: OrderErrors; firstInvalid: OrderField };

export function parseOrderForm(values: OrderFormValues, zoneIds: readonly string[]): ParseResult {
  const result = createOrderSchema().safeParse(values);
  // La zona depende de la modalidad. Se valida acá y no con un `superRefine` del
  // objeto: Zod no corre esos controles si otro campo ya falló, y el primer
  // error mostrado dependería de qué otro campo quedó mal.
  const zoneError =
    values.fulfillment === "delivery" && !zoneIds.includes(values.zone)
      ? "Elegí tu zona de delivery."
      : undefined;
  if (result.success && !zoneError) {
    const { zone, ...rest } = result.data;
    return { ok: true, data: rest.fulfillment === "delivery" ? { ...rest, zone } : rest };
  }
  const errors: OrderErrors = {};
  for (const issue of result.success ? [] : result.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && field in EMPTY_ORDER_FORM && !errors[field as OrderField]) {
      errors[field as OrderField] = issue.message;
    }
  }
  if (zoneError) errors.zone = zoneError;
  const firstInvalid = FIELD_ORDER.find((field) => errors[field]) ?? "name";
  return { ok: false, errors, firstInvalid };
}

export type OrderMessageInput = {
  businessName: string;
  items: readonly BagItem[];
  order: OrderData;
  /** Nombre de la zona elegida (solo en delivery). */
  zoneLabel?: string;
};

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
  if (order.notes) lines.push("", "*Notas*", order.notes);
  lines.push(
    "",
    "Entiendo que el pedido se confirma por WhatsApp y que no hay stock reservado hasta que lo confirmen.",
  );
  return lines.join("\n");
}

/** Enlace `wa.me` con el mensaje codificado. */
export function buildWhatsappUrl(digits: string, message: string): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

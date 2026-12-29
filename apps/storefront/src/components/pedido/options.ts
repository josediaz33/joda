// Textos de las tarjetas del pedido (WP-S21): salen de `config/business.ts` o de textos que la
// tienda ya decía. Acá no se inventan condiciones comerciales.
import { Banknote, Landmark, Store, Truck } from "lucide-react";
import { TRANSFER_DATA_NOTICE, business, hasText } from "@/config/business";
import {
  FULFILLMENTS,
  FULFILLMENT_LABEL,
  PAYMENTS,
  PAYMENT_LABEL,
  type Fulfillment,
  type Payment,
} from "@/lib/cart/order";
import type { Option } from "./fields";

const zoneNames = new Intl.ListFormat("es").format(business.deliveryZones.map((z) => z.label));

const FULFILLMENT_DESCRIPTION: Record<Fulfillment, string> = {
  pickup: "Lo coordinamos por WhatsApp y retirás en el local.",
  delivery: `En ${zoneNames}. El envío se cobra aparte.`,
};

const PAYMENT_DESCRIPTION: Record<Payment, string> = {
  transfer: TRANSFER_DATA_NOTICE,
  cash: hasText(business.payments.cash.terms)
    ? business.payments.cash.terms
    : "Coordinamos el pago por WhatsApp.",
};

/** El mismo nombre que lleva el mensaje: en efectivo y con retiro se paga al retirar. */
export function paymentTitle(payment: Payment, fulfillment: Fulfillment | ""): string {
  return payment === "cash" && fulfillment === "pickup"
    ? "Efectivo al retirar"
    : PAYMENT_LABEL[payment];
}

export const FULFILLMENT_OPTIONS: Option[] = FULFILLMENTS.map((value) => ({
  value,
  title: FULFILLMENT_LABEL[value],
  description: FULFILLMENT_DESCRIPTION[value],
  icon: value === "pickup" ? Store : Truck,
}));

export function paymentOptions(fulfillment: Fulfillment | ""): Option[] {
  return PAYMENTS.map((value) => ({
    value,
    title: paymentTitle(value, fulfillment),
    description: PAYMENT_DESCRIPTION[value],
    icon: value === "transfer" ? Landmark : Banknote,
  }));
}

import type { PermissionCode, SaleOrderDto } from "@joda/contracts";
import { formatCalendarDate, formatInstantDate, formatInstantDateTime } from "@joda/ui/format/date";
import { formatPyg } from "@joda/ui/format/money";

// Lo que el admin sabe decir de una venta sin tocar la API (WP-E08): etiquetas, qué acciones
// admite cada estado y qué permisos pide anular. La API vuelve a resolver todo esto; acá solo
// se decide qué se muestra y qué se ofrece (docs/security-spec.md, `Can` es solo presentación).

type OrderStatus = SaleOrderDto["status"];

export const STATUS_LABEL: Readonly<Record<OrderStatus, string>> = {
  draft: "Borrador",
  awaiting_payment: "Esperando el pago",
  paid: "Cobrada",
  preparing: "En preparación",
  ready: "Lista",
  shipped: "Enviada",
  delivered: "Entregada",
  cancelled: "Cancelada",
  refunded: "Anulada",
};

export const RESERVATION_REASON_LABEL: Readonly<
  Record<SaleOrderDto["reservations"][number]["reason"], string>
> = {
  checkout: "Compra en línea",
  order_pending_payment: "Pedido esperando el pago",
  deposit_hold: "Seña",
  decant_hold: "Fraccionamiento",
  manual_hold: "Reserva manual",
};

/** Los estados desde los que una venta cobrada se anula devolviendo el inventario (RN-VTA-03). */
const REFUNDABLE: ReadonlySet<OrderStatus> = new Set([
  "paid",
  "preparing",
  "ready",
  "shipped",
  "delivered",
]);

/**
 * Anular una venta exige `sales.order:refund` y, en el servicio, leer lo que revierte: stock,
 * asientos y señas (docs/wp/WP-E08.md). Por el seed solo `owner` y `manager` reúnen los cuatro.
 */
export const REFUND_PERMISSIONS: readonly PermissionCode[] = [
  "sales.order:refund",
  "inventory.stock:read",
  "accounting.journal:read",
  "accounting.deposit:read",
];

export function missingRefundPermissions(permissions: readonly string[]): PermissionCode[] {
  return REFUND_PERMISSIONS.filter((code) => !permissions.includes(code));
}

export interface OrderActions {
  /** Borrador → esperando el pago: reserva el stock (RN-RES). */
  readonly reserve: boolean;
  /** Esperando el pago → cobrada: consume el inventario. */
  readonly confirm: boolean;
  /** Borrador o esperando el pago → cancelada. */
  readonly cancel: boolean;
  /** Solo un borrador se borra; uno que avanzó se cancela. */
  readonly remove: boolean;
  /** Cobrada (y siguientes) → anulada, por reversión. */
  readonly refund: boolean;
}

export function orderActions(status: OrderStatus): OrderActions {
  return {
    reserve: status === "draft",
    confirm: status === "awaiting_payment",
    cancel: status === "draft" || status === "awaiting_payment",
    remove: status === "draft",
    refund: REFUNDABLE.has(status),
  };
}

export function isRefundable(status: OrderStatus): boolean {
  return REFUNDABLE.has(status);
}

/** Un importe de la API como «Gs. 1.450.000», o «—» si no es un importe (nunca rompe la pantalla). */
export function pygOrDash(value: string): string {
  try {
    return formatPyg(value);
  } catch {
    return "—";
  }
}

export function dateOrDash(value: string | null): string {
  if (value === null) return "—";
  try {
    return formatInstantDate(value);
  } catch {
    return "—";
  }
}

/** Una fecha calendario (sin hora, como el vencimiento de una seña): no se convierte de zona. */
export function calendarDateOrDash(value: string | null): string {
  if (value === null) return "—";
  try {
    return formatCalendarDate(value);
  } catch {
    return "—";
  }
}

export function dateTimeOrDash(value: string | null): string {
  if (value === null) return "—";
  try {
    return formatInstantDateTime(value);
  } catch {
    return "—";
  }
}

/** Una referencia corta para un id que la pantalla no puede nombrar mejor. */
export function shortId(id: string): string {
  return `#${id.slice(0, 8)}`;
}

/** Los guaraníes que escribió una persona («1.450.000», «1 450 000») como dígitos, o `null` si no son solo dígitos. */
export function parsePygText(text: string): string | null {
  const digits = text.replace(/[.\s]/g, "");
  return /^\d+$/.test(digits) ? digits : null;
}

/** Lo que se muestra cuando el pedido tiene cliente pero su nombre no llegó (la base no lo dejó leer). */
export const UNREADABLE_CUSTOMER_LABEL = "Cliente (sin datos visibles)";
/** Lo que se muestra cuando el pedido no tiene cliente: una venta de mostrador. */
export const COUNTER_SALE_LABEL = "Mostrador";

/**
 * Quién es el cliente del pedido (WP-E08c). Un `customerId` sin `customerName` NO es una venta de
 * mostrador: es un cliente cuyo nombre la base no dejó leer (si una política de `customers` por
 * permiso, WP-B25, se lo oculta a quien mira). Se dice así en vez de confundirlo con «Mostrador».
 */
export function customerText(order: Pick<SaleOrderDto, "customerId" | "customerName">): string {
  if (order.customerName !== null) return order.customerName;
  return order.customerId === null ? COUNTER_SALE_LABEL : UNREADABLE_CUSTOMER_LABEL;
}

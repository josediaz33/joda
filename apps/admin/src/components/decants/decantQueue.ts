import type {
  AdminDecantWorkOrder,
  DecantQueueGroup,
  DecantWorkOrderStatus,
} from "@joda/contracts";
import { Quantity } from "@joda/domain";

// Lógica pura de la cola de fraccionamiento (WP-E07, RF-FRA-06). Los mililitros se
// suman y se restan con `Quantity` (grilla de milésimas), nunca con `+` sobre `number`:
// 10 + 0,274 da 10,274000000000001 en coma flotante.

export const STATUS_LABEL: Record<DecantWorkOrderStatus, string> = {
  pending: "Pendiente",
  in_progress: "En curso",
  done: "Ejecutada",
  cancelled: "Cancelada",
};

/** Referencia corta de una orden para nombrarla en pantalla y en lectores de pantalla. */
export function orderRef(order: Pick<AdminDecantWorkOrder, "id">): string {
  return `#${order.id.slice(0, 8)}`;
}

/**
 * Cómo se nombra un frasco en pantalla. `inventory.lot.open` no le pone `lot_code` al granel y
 * la cola todavía no trae producto (WP-C13h): sin código se usa el id corto del lote, que al
 * menos distingue un frasco de otro.
 */
export function lotLabel(group: Pick<DecantQueueGroup, "sourceLotCode" | "sourceLotId">): string {
  return group.sourceLotCode ?? `#${group.sourceLotId.slice(0, 8)}`;
}

/** Lo que una orden compromete del granel: el líquido más la merma esperada (RN-FRA-02). */
export function orderCommittedMl(order: AdminDecantWorkOrder): Quantity {
  return Quantity.ml(order.mlExpected).plus(Quantity.ml(order.wasteExpected));
}

export interface GroupAvailability {
  readonly onHand: Quantity;
  readonly committed: Quantity;
  /** Saldo menos lo comprometido; negativo si la cola pide más de lo que hay (sin reservas, RN-FRA-01). */
  readonly available: Quantity;
}

export function groupAvailability(group: DecantQueueGroup): GroupAvailability {
  const onHand = Quantity.ml(group.onHandMl);
  const committed = Quantity.ml(group.committedMl);
  return { onHand, committed, available: onHand.minus(committed) };
}

export interface RequestedSize {
  readonly mlPerUnit: number;
  readonly qtyUnits: number;
}

/** Cuántos decants de cada tamaño pide la cola del frasco, del más chico al más grande. */
export function requestedBySize(group: DecantQueueGroup): RequestedSize[] {
  const bySize = new Map<number, number>();
  for (const order of group.orders) {
    const key = Quantity.ml(order.mlPerUnit).value;
    bySize.set(key, (bySize.get(key) ?? 0) + order.qtyUnits);
  }
  return [...bySize.entries()]
    .sort(([left], [right]) => left - right)
    .map(([mlPerUnit, qtyUnits]) => ({ mlPerUnit, qtyUnits }));
}

export function pendingOrders(group: DecantQueueGroup): AdminDecantWorkOrder[] {
  return group.orders.filter((order) => order.status === "pending");
}

export interface StartAllFailure {
  readonly order: AdminDecantWorkOrder;
  readonly cause: unknown;
}

export interface StartAllResult {
  readonly started: readonly AdminDecantWorkOrder[];
  readonly failed: readonly StartAllFailure[];
}

/**
 * Inicia las órdenes UNA POR UNA (`inventory.decant.start` inicia una por llamada).
 * No es atómico y no finge serlo: las que ya se iniciaron siguen iniciadas aunque una
 * posterior falle, y una falla no corta a las demás (son órdenes independientes). Quien
 * llama recibe cuáles se iniciaron y cuáles no, para reintentar solo las que faltan.
 */
export async function startOrders(
  orders: readonly AdminDecantWorkOrder[],
  start: (order: AdminDecantWorkOrder) => Promise<unknown>,
): Promise<StartAllResult> {
  const started: AdminDecantWorkOrder[] = [];
  const failed: StartAllFailure[] = [];
  for (const order of orders) {
    try {
      await start(order);
      started.push(order);
    } catch (cause) {
      failed.push({ order, cause });
    }
  }
  return { started, failed };
}

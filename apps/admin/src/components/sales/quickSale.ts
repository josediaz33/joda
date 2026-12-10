import { useSyncExternalStore } from "react";
import {
  confirmSaleOrderInput,
  createSaleOrderInput,
  transitionSaleOrderInput,
  type CreateSaleOrderInput,
  type SaleOrderDto,
} from "@joda/contracts";
import { api } from "../../api";
import { appCodeOf } from "../decants/decantErrors";
import { newIdempotencyKey } from "../inventory/idempotency";
import { isUncertainOutcome } from "../inventory/inventoryErrors";
import { isTotalMismatchError, saleErrorMessage } from "./salesErrors";

// WP-E16 · La secuencia de la venta rápida sobre la API de ventas que ya existe: crear el pedido,
// reservar (`awaiting_payment`) y confirmar el pago. No hay un procedimiento que haga los tres, así
// que cada paso puede fallar solo. Las reglas para no duplicar nada:
//
//   - El intento se guarda ANTES de la primera llamada (en `sessionStorage`, por usuario): recargar
//     o salir de la pantalla no lo pierde, y un segundo toque encuentra que ya hay uno.
//   - Un intento corre una sola vez a la vez, aunque la pantalla se desmonte y vuelva (`inflight`).
//   - `sales.order.create` no acepta `Idempotency-Key`: el pedido lleva una referencia única en sus
//     notas y, si no se sabe si llegó a crearse, se busca por ella antes de crear otro.
//   - Reservar y confirmar se deciden por el estado que el servidor dice que tiene el pedido.
//   - Confirmar reutiliza la MISMA `Idempotency-Key` en cada reintento (docs/api-conventions.md §5).

export const PAYMENT_METHODS = [
  { code: "cash", label: "Efectivo" },
  { code: "card", label: "Tarjeta" },
  { code: "transfer_sipap", label: "Transferencia" },
  { code: "wallet", label: "Billetera" },
  { code: "other", label: "Otro" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number]["code"];

export function paymentLabel(method: PaymentMethod): string {
  return PAYMENT_METHODS.find((item) => item.code === method)!.label;
}

/**
 * La API todavía no registra cobros (RN-VTA-14): el medio queda como nota de la transición a
 * «cobrada», a la vista en el historial del pedido. Los cobros a una cuenta son WP-T04.
 */
export function paymentNote(method: PaymentMethod): string {
  return `Venta rápida · medio de pago: ${paymentLabel(method)}`;
}

export type QuickSaleStep = "create" | "reserve" | "confirm";

export interface QuickSaleState {
  readonly input: CreateSaleOrderInput;
  readonly method: PaymentMethod;
  readonly confirmKey: string;
  readonly startedAt: string;
  readonly orderId: string | null;
  readonly orderCode: string | null;
  /** Se mandó a crear y no se sabe si llegó: antes de crear otro, se busca. */
  readonly createSent: boolean;
  readonly phase: "running" | "failed" | "paid";
  readonly step: QuickSaleStep;
  readonly failure: {
    readonly message: string;
    /** No se sabe si el paso llegó a hacerse. */
    readonly uncertain: boolean;
    readonly priceChanged: boolean;
  } | null;
  /** La nota con la que el servidor dejó el pedido cobrado. */
  readonly paidNote: string | null;
}

const STORAGE_PREFIX = "joda.admin.venta-rapida:";
const LOOKUP_MARGIN_MS = 24 * 60 * 60 * 1000;
const CHARGED = new Set<SaleOrderDto["status"]>([
  "paid",
  "preparing",
  "ready",
  "shipped",
  "delivered",
]);

const listeners = new Set<() => void>();
const memory = new Map<string, string>();
const inflight = new Map<string, Promise<void>>();
const parsedCache = new Map<string, { raw: string; state: QuickSaleState | null }>();

function readRaw(key: string): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_PREFIX + key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function writeQuickSale(key: string, state: QuickSaleState | null): void {
  const raw = state === null ? null : JSON.stringify(state);
  if (raw === null) memory.delete(key);
  else memory.set(key, raw);
  try {
    if (raw === null) window.sessionStorage.removeItem(STORAGE_PREFIX + key);
    else window.sessionStorage.setItem(STORAGE_PREFIX + key, raw);
  } catch {
    // Sin almacenamiento el intento vive lo que viva la pestaña.
  }
  listeners.forEach((listener) => listener());
}

function parse(raw: string): QuickSaleState | null {
  try {
    const state = JSON.parse(raw) as QuickSaleState;
    const input = createSaleOrderInput.safeParse(state.input);
    const known = PAYMENT_METHODS.some((item) => item.code === state.method);
    return input.success && known && typeof state.confirmKey === "string" ? state : null;
  } catch {
    return null;
  }
}

export function readQuickSale(key: string): QuickSaleState | null {
  const raw = readRaw(key);
  if (raw === null) return null;
  const cached = parsedCache.get(key);
  if (cached?.raw === raw) return cached.state;
  const state = parse(raw);
  parsedCache.set(key, { raw, state });
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useQuickSale(key: string): QuickSaleState | null {
  return useSyncExternalStore(subscribe, () => readQuickSale(key));
}

/**
 * ¿Hay una llamada en curso en esta pestaña? Un intento guardado en «running» sin ella quedó cortado
 * por una recarga.
 */
export function useQuickSaleRunning(key: string): boolean {
  return useSyncExternalStore(subscribe, () => inflight.has(key));
}

export function clearQuickSale(key: string): void {
  if (!inflight.has(key)) writeQuickSale(key, null);
}

/**
 * Empieza un intento. Devuelve `false` si ya hay uno guardado: es lo que hace que dos toques no
 * sean dos ventas. `reference` identifica el pedido en sus notas.
 */
export function beginQuickSale(
  key: string,
  order: Omit<CreateSaleOrderInput, "notes">,
  method: PaymentMethod,
  now: Date = new Date(),
): boolean {
  if (readQuickSale(key) !== null) return false;
  const reference = newIdempotencyKey().replaceAll("-", "").slice(0, 12);
  writeQuickSale(key, {
    input: createSaleOrderInput.parse({ ...order, notes: `Venta rápida · ref ${reference}` }),
    method,
    confirmKey: newIdempotencyKey(),
    startedAt: now.toISOString(),
    orderId: null,
    orderCode: null,
    createSent: false,
    phase: "running",
    step: "create",
    failure: null,
    paidNote: null,
  });
  return true;
}

/** Cambiar el medio cambia el cuerpo de la confirmación: lleva una clave nueva. */
export function changeQuickSaleMethod(key: string, method: PaymentMethod): void {
  const state = readQuickSale(key);
  if (!state || inflight.has(key) || state.method === method || state.failure?.uncertain) return;
  writeQuickSale(key, { ...state, method, confirmKey: newIdempotencyKey() });
}

/** El pedido de este intento, buscado por la referencia de sus notas (los más nuevos primero). */
async function findByReference(state: QuickSaleState): Promise<SaleOrderDto | null> {
  const oldest = Date.parse(state.startedAt) - LOOKUP_MARGIN_MS;
  let cursor: string | undefined;
  do {
    const page = await api.listSaleOrders({
      limit: 100,
      ...(state.input.customerId ? { customerId: state.input.customerId } : {}),
      ...(cursor ? { cursor } : {}),
    });
    const found = page.items.find((order) => order.notes === state.input.notes);
    if (found) return found;
    if (page.items.some((order) => Date.parse(order.createdAt) < oldest)) return null;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return null;
}

/** Un rechazo que asegura que la operación NO se hizo. */
function notApplied(cause: unknown): boolean {
  const code = appCodeOf(cause);
  if (code?.startsWith("FORBIDDEN") || code?.startsWith("UNAUTHENTICATED")) return true;
  return !isUncertainOutcome(cause);
}

const STEP_FALLBACK: Readonly<Record<QuickSaleStep, string>> = {
  create: "No se pudo crear el pedido.",
  reserve: "No se pudo reservar el stock del pedido.",
  confirm: "No se pudo confirmar el cobro.",
};

class OrderChanged extends Error {}

async function execute(key: string): Promise<void> {
  let state = readQuickSale(key);
  if (!state || state.phase === "paid") return;
  const save = (patch: Partial<QuickSaleState>) => {
    state = { ...state!, ...patch };
    writeQuickSale(key, state);
  };
  save({ phase: "running", failure: null, step: state.orderId ? state.step : "create" });
  try {
    let order: SaleOrderDto | null = null;
    if (state.orderId === null) {
      if (state.createSent) order = await findByReference(state);
      if (order === null) {
        save({ createSent: true });
        try {
          order = await api.createSaleOrder(state.input);
        } catch (cause) {
          if (notApplied(cause)) save({ createSent: false });
          throw cause;
        }
      }
      save({ orderId: order.id, orderCode: order.code });
    }
    order ??= await api.saleOrderById(state.orderId!);
    save({ orderCode: order.code });

    if (order.status === "cancelled" || order.status === "refunded") {
      throw new OrderChanged("El pedido fue cancelado o anulado desde otra pantalla.");
    }
    if (order.totalPyg !== state.input.totalPyg) {
      throw new OrderChanged(
        "El total del pedido no es el que confirmaste. Revisalo antes de cobrar.",
      );
    }
    if (order.status === "draft") {
      save({ step: "reserve" });
      order = await api.transitionSaleOrder(
        transitionSaleOrderInput.parse({ id: order.id, toStatus: "awaiting_payment" }),
      );
    }
    if (order.status === "awaiting_payment") {
      save({ step: "confirm" });
      order = await api.confirmSaleOrder(
        confirmSaleOrderInput.parse({ id: order.id, reason: paymentNote(state.method) }),
        state.confirmKey,
      );
    }
    const charge = order.transitions.filter((item) => item.toStatus === "paid").at(-1);
    save({ phase: "paid", paidNote: charge?.reason ?? null });
  } catch (cause) {
    save({
      phase: "failed",
      failure: {
        message:
          cause instanceof OrderChanged
            ? cause.message
            : saleErrorMessage(cause, STEP_FALLBACK[state.step], true),
        uncertain: !(cause instanceof OrderChanged) && !notApplied(cause),
        priceChanged: isTotalMismatchError(cause),
      },
    });
  }
}

function exclusive(key: string, work: () => Promise<void>): Promise<void> {
  const running = inflight.get(key);
  if (running) return running;
  // El trabajo arranca en la siguiente microtarea: `inflight` ya lo tiene cuando avisa a la pantalla.
  const promise = Promise.resolve()
    .then(work)
    .finally(() => {
      inflight.delete(key);
      listeners.forEach((listener) => listener());
    });
  inflight.set(key, promise);
  return promise;
}

/** Corre, o retoma desde donde quedó, el intento guardado. */
export function runQuickSale(key: string): Promise<void> {
  return exclusive(key, () => execute(key));
}

/**
 * Descarta el intento: si el pedido existe y no se cobró, lo cancela (suelta sus reservas). Si ya
 * está cobrado no se cancela nada y la pantalla lo muestra como venta hecha. Lanza si no pudo.
 */
export function abandonQuickSale(key: string): Promise<void> {
  return exclusive(key, async () => {
    const state = readQuickSale(key);
    if (!state) return;
    const order = state.orderId
      ? await api.saleOrderById(state.orderId)
      : state.createSent
        ? await findByReference(state)
        : null;
    if (order && CHARGED.has(order.status)) {
      writeQuickSale(key, {
        ...state,
        orderId: order.id,
        orderCode: order.code,
        phase: "paid",
        failure: null,
        paidNote:
          order.transitions.filter((item) => item.toStatus === "paid").at(-1)?.reason ?? null,
      });
      return;
    }
    if (order && (order.status === "draft" || order.status === "awaiting_payment")) {
      await api.transitionSaleOrder(
        transitionSaleOrderInput.parse({
          id: order.id,
          toStatus: "cancelled",
          reason: "Venta rápida descartada",
        }),
      );
    }
    writeQuickSale(key, null);
  });
}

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
//   - El intento se guarda ANTES de la primera llamada (en `localStorage`, por usuario): recargar,
//     cerrar la pestaña o abrir otra no lo pierde, y no se arma otra venta mientras exista. Solo se
//     guardan identificadores, importes y banderas: ni nombres ni mensajes del servidor.
//   - Un intento corre una sola vez a la vez, aunque la pantalla se desmonte y vuelva (`inflight`) y
//     aunque haya otra pestaña (Web Locks, disponible en todo origen seguro como el del admin).
//   - `sales.order.create` no acepta `Idempotency-Key`: el pedido lleva una referencia única en sus
//     notas y, si no se sabe si llegó a crearse, se busca por ella antes de crear otro.
//   - Reservar y confirmar se deciden por el estado que el servidor dice que tiene el pedido.
//   - Confirmar reutiliza la MISMA `Idempotency-Key` en cada reintento (docs/api-conventions.md §5).
//   - Guardar una venta nueva o quitar la que había cambia el «turno» del usuario. Un carrito armado
//     antes de un cambio hecho por OTRA pestaña ya no vale: puede ser la venta que allá se cobró.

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
 * El medio también queda como nota de la transición a «cobrada», a la vista en el historial del
 * pedido. Con una cuenta elegida (WP-T04) el cobro además entra a esa cuenta; sin cuenta (no hay
 * ninguna donde cobrar, o la venta es anterior a WP-T04) queda solo la nota.
 */
export function paymentNote(method: PaymentMethod): string {
  return `Venta rápida · medio de pago: ${paymentLabel(method)}`;
}

export type QuickSaleStep = "create" | "reserve" | "confirm";

export interface QuickSaleState {
  readonly input: CreateSaleOrderInput;
  readonly method: PaymentMethod;
  /** La cuenta donde entra el cobro (WP-T04); `null` si no hay una para el medio. */
  readonly accountId: string | null;
  readonly confirmKey: string;
  readonly startedAt: string;
  readonly orderId: string | null;
  readonly orderCode: string | null;
  /** Se mandó a crear y no se sabe si llegó: antes de crear otro, se busca. */
  readonly createSent: boolean;
  readonly phase: "running" | "failed" | "paid";
  readonly step: QuickSaleStep;
  readonly failure: {
    /** No se sabe si el paso llegó a hacerse. */
    readonly uncertain: boolean;
    readonly priceChanged: boolean;
  } | null;
  /** Al cobrar: la nota que dejó el servidor es la del medio elegido acá. */
  readonly paidWithMethod: boolean;
}

/** Resultado de pedir una operación sobre el intento. */
export type QuickSaleOutcome =
  | "ran"
  /** Ya hay una venta guardada: no se empieza otra. */
  | "exists"
  /** Otra pestaña movió una venta después de armado el carrito: no se cobra. */
  | "stale"
  /** Esta pestaña ya está operando el intento (un segundo toque). */
  | "busy-here"
  /** Otra pestaña lo está operando. */
  | "busy-elsewhere";

const STORAGE_PREFIX = "joda.admin.venta-rapida:";
const TURN_PREFIX = "joda.admin.venta-rapida.turno:";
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
/** Claves cuyo último guardado falló: valen solo en esta pestaña, y la pantalla lo avisa. */
const unsaved = new Set<string>();
const inflight = new Map<string, "work" | "edit">();
const parsedCache = new Map<string, { raw: string; state: QuickSaleState | null }>();
// Por venta (`confirmKey`) y solo en memoria: pueden traer datos personales o texto del servidor.
const messages = new Map<string, string>();
const customers = new Map<string, string>();
/** Los turnos que escribió ESTA pestaña: sus propios cambios no le vacían el carrito. */
const ownTurns = new Set<string>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

function readRaw(key: string): string | null {
  if (unsaved.has(key)) return memory.get(key) ?? null;
  try {
    return window.localStorage.getItem(STORAGE_PREFIX + key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export function readTurn(key: string): string | null {
  try {
    return window.localStorage.getItem(TURN_PREFIX + key);
  } catch {
    return null;
  }
}

function passTurn(key: string): void {
  const turn = newIdempotencyKey();
  ownTurns.add(turn);
  try {
    window.localStorage.setItem(TURN_PREFIX + key, turn);
  } catch {
    // Sin poder guardar tampoco hay otra pestaña que se entere (la pantalla ya lo avisa).
  }
}

/** ¿Otra pestaña guardó o quitó una venta desde que había el turno `since`? */
export function cartIsStale(key: string, since: string | null): boolean {
  const turn = readTurn(key);
  return turn !== since && (turn === null || !ownTurns.has(turn));
}

function writeQuickSale(key: string, state: QuickSaleState | null): void {
  if ((state === null) !== (readRaw(key) === null)) passTurn(key);
  const raw = state === null ? null : JSON.stringify(state);
  if (raw === null) memory.delete(key);
  else memory.set(key, raw);
  try {
    if (raw === null) window.localStorage.removeItem(STORAGE_PREFIX + key);
    else window.localStorage.setItem(STORAGE_PREFIX + key, raw);
    unsaved.delete(key);
  } catch {
    // El navegador no dejó guardar (cuota o almacenamiento bloqueado).
    unsaved.add(key);
  }
  notify();
}

function parse(raw: string): QuickSaleState | null {
  try {
    const state = JSON.parse(raw) as QuickSaleState;
    const input = createSaleOrderInput.safeParse(state.input);
    const known = PAYMENT_METHODS.some((item) => item.code === state.method);
    // Una venta guardada antes de WP-T04 no tiene cuenta: se cobra como siempre.
    return input.success && known && typeof state.confirmKey === "string"
      ? { ...state, accountId: state.accountId ?? null }
      : null;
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

export function quickSaleMessage(confirmKey: string): string | null {
  return messages.get(confirmKey) ?? null;
}

export function quickSaleCustomer(confirmKey: string): string {
  return customers.get(confirmKey) ?? "";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Lo que escribe OTRA pestaña llega por este evento.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useQuickSale(key: string): QuickSaleState | null {
  return useSyncExternalStore(subscribe, () => readQuickSale(key));
}

export function useQuickSaleTurn(key: string): string | null {
  return useSyncExternalStore(subscribe, () => readTurn(key));
}

/**
 * ¿Hay una llamada en curso en ESTA pestaña? Un intento guardado en «running» sin ella se cortó (se
 * cerró o recargó) o lo está corriendo otra pestaña.
 */
export function useQuickSaleRunning(key: string): boolean {
  return useSyncExternalStore(subscribe, () => inflight.get(key) === "work");
}

export function useQuickSaleUnsaved(key: string): boolean {
  return useSyncExternalStore(subscribe, () => unsaved.has(key));
}

/** Corre `work` solo si ni esta pestaña ni otra están operando el intento de `key`. */
function locked(
  key: string,
  kind: "work" | "edit",
  work: () => Promise<QuickSaleOutcome | void>,
): Promise<QuickSaleOutcome> {
  if (inflight.has(key)) return Promise.resolve("busy-here");
  inflight.set(key, kind);
  const run = async (): Promise<QuickSaleOutcome> => (await work()) ?? "ran";
  // El trabajo arranca en la siguiente microtarea: `inflight` ya está puesto cuando avisa.
  return Promise.resolve()
    .then(() => {
      const locks = navigator.locks as LockManager | undefined;
      if (!locks) return run();
      let outcome: QuickSaleOutcome = "busy-elsewhere";
      return locks
        .request(STORAGE_PREFIX + key, { ifAvailable: true }, async (lock) => {
          if (lock) outcome = await run();
        })
        .then(() => outcome);
    })
    .finally(() => {
      inflight.delete(key);
      notify();
    });
}

export function clearQuickSale(key: string): Promise<QuickSaleOutcome> {
  return locked(key, "edit", async () => writeQuickSale(key, null));
}

/**
 * Empieza una venta y la corre. Con una ya guardada (`exists`) o con un carrito que otra pestaña
 * dejó viejo (`stale`) no hace nada: así dos toques, o dos pestañas, no son dos ventas.
 */
export function startQuickSale(
  key: string,
  order: Omit<CreateSaleOrderInput, "notes">,
  method: PaymentMethod,
  cart?: { readonly turn: string | null; readonly customerName: string },
  accountId: string | null = null,
): Promise<QuickSaleOutcome> {
  return locked(key, "work", async () => {
    if (readQuickSale(key) !== null) return "exists";
    if (cart && cartIsStale(key, cart.turn)) return "stale";
    const reference = newIdempotencyKey().replaceAll("-", "").slice(0, 12);
    const confirmKey = newIdempotencyKey();
    if (cart) customers.set(confirmKey, cart.customerName);
    writeQuickSale(key, {
      input: createSaleOrderInput.parse({ ...order, notes: `Venta rápida · ref ${reference}` }),
      method,
      accountId,
      confirmKey,
      startedAt: new Date().toISOString(),
      orderId: null,
      orderCode: null,
      createSent: false,
      phase: "running",
      step: "create",
      failure: null,
      paidWithMethod: false,
    });
    await execute(key);
  });
}

/** Cambiar el medio o la cuenta cambia el cuerpo de la confirmación: lleva una clave nueva. */
export function changeQuickSaleMethod(
  key: string,
  method: PaymentMethod,
  accountId: string | null = null,
): Promise<QuickSaleOutcome> {
  return locked(key, "edit", async () => {
    const state = readQuickSale(key);
    if (
      !state ||
      (state.method === method && state.accountId === accountId) ||
      state.failure?.uncertain
    ) {
      return;
    }
    const confirmKey = newIdempotencyKey();
    // La venta es la misma: su cliente y su último mensaje pasan a la clave nueva.
    for (const kept of [customers, messages]) {
      const value = kept.get(state.confirmKey);
      if (value !== undefined) kept.set(confirmKey, value);
    }
    writeQuickSale(key, { ...state, method, accountId, confirmKey });
  });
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
  // La clave ya se usó con otro cuerpo: hubo un cobro enviado con ella. No es un rechazo claro.
  if (code === "CONFLICT_IDEMPOTENCY_KEY_REUSE") return false;
  if (code?.startsWith("FORBIDDEN") || code?.startsWith("UNAUTHENTICATED")) return true;
  return !isUncertainOutcome(cause);
}

const STEP_FALLBACK: Readonly<Record<QuickSaleStep, string>> = {
  create: "No se pudo crear el pedido.",
  reserve: "No se pudo reservar el stock del pedido.",
  confirm: "No se pudo confirmar el cobro.",
};

class OrderChanged extends Error {}

function paidByThisMethod(order: SaleOrderDto, method: PaymentMethod): boolean {
  const charge = order.transitions.filter((item) => item.toStatus === "paid").at(-1);
  return charge?.reason === paymentNote(method);
}

function failureMessage(cause: unknown, step: QuickSaleStep): string {
  if (cause instanceof OrderChanged) return cause.message;
  if (appCodeOf(cause) === "CONFLICT_IDEMPOTENCY_KEY_REUSE") {
    return "Este cobro ya se había enviado con otros datos. Reintentá: primero se revisa en qué quedó.";
  }
  // Crear no tiene `Idempotency-Key`: no se promete que repetir sea inocuo.
  if (step === "create" && !notApplied(cause)) {
    return `${STEP_FALLBACK.create} No sabemos si llegó: al reintentar se busca antes de crear otro, pero si dudás revisá Ventas.`;
  }
  return saleErrorMessage(cause, STEP_FALLBACK[step], true);
}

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
        confirmSaleOrderInput.parse({
          id: order.id,
          reason: paymentNote(state.method),
          ...(state.accountId !== null && {
            payment: { accountId: state.accountId, method: state.method },
          }),
        }),
        state.confirmKey,
      );
    }
    save({ phase: "paid", paidWithMethod: paidByThisMethod(order, state.method) });
  } catch (cause) {
    messages.set(state.confirmKey, failureMessage(cause, state.step));
    save({
      phase: "failed",
      failure: {
        uncertain: !(cause instanceof OrderChanged) && !notApplied(cause),
        priceChanged: isTotalMismatchError(cause),
      },
    });
  }
}

/** Retoma desde donde quedó el intento guardado. */
export function runQuickSale(key: string): Promise<QuickSaleOutcome> {
  return locked(key, "work", () => execute(key));
}

/**
 * Descarta el intento: si el pedido existe y no se cobró, lo cancela (suelta sus reservas). Si ya
 * está cobrado no se cancela nada y la pantalla lo muestra como venta hecha. Lanza si no pudo.
 */
export function abandonQuickSale(key: string): Promise<QuickSaleOutcome> {
  return locked(key, "work", async () => {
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
        paidWithMethod: paidByThisMethod(order, state.method),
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

/** Las cuentas donde entra un cobro con ese medio: el efectivo, a la caja; los demás medios, fuera de ella. */
export function accountsForMethod<
  Option extends { readonly currency: string; readonly isCashbox: boolean },
>(options: readonly Option[], method: PaymentMethod): Option[] {
  return options.filter(
    (option) => option.currency === "PYG" && option.isCashbox === (method === "cash"),
  );
}

import { SAMPLE_CUSTOMER } from "../../scripts/dev/lib/sampleData.mjs";
import { apiAs } from "./api";

type Api = Awaited<ReturnType<typeof apiAs>>;

/** Marca de los pedidos que arma el humo de ventas: `drainSmokeSales` los reconoce por ella. */
export const SMOKE_NOTE = "Humo e2e: venta de prueba";

/**
 * Marca del pedido de las señas (WP-E08c). Distinta de `SMOKE_NOTE` a propósito: `drainSmokeSales`
 * solo lo cancela si quedó en borrador; el que espera el pago no lo toca, porque un pedido con una
 * seña aplicada no se cancela ni se anula (RN-SEN, WP-C21b).
 */
export const DEPOSIT_SMOKE_NOTE = "Humo e2e: pedido de las señas (queda esperando el pago)";

interface SaleOrderPage {
  items: Array<{ id: string; notes: string | null }>;
  nextCursor: string | null;
}

async function listByStatus(owner: Api, status: string, notes: readonly string[] = [SMOKE_NOTE]) {
  const items: SaleOrderPage["items"] = [];
  let cursor: string | undefined;
  do {
    const page: SaleOrderPage = await owner.query("sales.order.list", {
      limit: 100,
      status,
      ...(cursor ? { cursor } : {}),
    });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items.filter((order) => order.notes !== null && notes.includes(order.notes));
}

/**
 * Deja las ventas del humo como estaban: cancela las que quedaron en borrador o esperando el pago
 * (liberan su reserva) y anula las cobradas (la mercadería vuelve al lote por reversión). Idempotente,
 * y barre también lo que dejó una corrida cortada. Devuelve cuántas tocó.
 */
export async function drainSmokeSales(): Promise<number> {
  const owner = await apiAs("owner");
  let touched = 0;
  // El pedido de las señas que quedó en borrador (una corrida cortada entre crearlo y pasarlo a
  // «esperando el pago») no tiene señas aplicadas: se cancela como los demás. El que ya espera el
  // pago no se toca (`ensureDepositSmokeOrder`).
  for (const [status, notes] of [
    ["draft", [SMOKE_NOTE, DEPOSIT_SMOKE_NOTE]],
    ["awaiting_payment", [SMOKE_NOTE]],
  ] as const) {
    for (const order of await listByStatus(owner, status, notes)) {
      await owner.mutation("sales.order.transition", { id: order.id, toStatus: "cancelled" });
      touched++;
    }
  }
  for (const order of await listByStatus(owner, "paid")) {
    await owner.mutation("sales.order.refund", {
      id: order.id,
      reason: "Humo e2e: limpieza de una venta de prueba que quedó cobrada",
    });
    touched++;
  }
  return touched;
}

/**
 * Cancela o anula las ventas que llevan exactamente estas notas: las de la venta rápida son únicas
 * por corrida (WP-E16) y el spec las junta mientras las crea.
 */
export async function drainSalesWithNotes(notes: readonly string[]): Promise<void> {
  if (notes.length === 0) return;
  const owner = await apiAs("owner");
  for (const status of ["draft", "awaiting_payment"] as const) {
    for (const order of await listByStatus(owner, status, notes)) {
      await owner.mutation("sales.order.transition", { id: order.id, toStatus: "cancelled" });
    }
  }
  for (const order of await listByStatus(owner, "paid", notes)) {
    await owner.mutation("sales.order.refund", {
      id: order.id,
      reason: "Humo e2e: limpieza de una venta rápida de prueba",
    });
  }
}

/** La cuenta de banco del humo (se crea una vez y se reutiliza): ahí entran sus cobros y sus señas. */
export const SMOKE_BANK = "Banco del humo e2e";

export async function ensureSmokeBank(): Promise<string> {
  const owner = await apiAs("owner");
  const { items }: { items: Array<{ id: string; name: string }> } = await owner.query(
    "accounting.accounts.list",
    { includeArchived: false },
  );
  const found = items.find((account) => account.name === SMOKE_BANK);
  if (found) return found.id;
  const created: { id: string } = await owner.mutation("accounting.accounts.create", {
    name: SMOKE_BANK,
    type: "bank",
    currency: "PYG",
  });
  return created.id;
}

/** El frasco de la muestra que lleva el pedido de las señas: ningún otro humo lo usa. */
const DEPOSIT_PRODUCT_NAME = "Baccarat Rouge 540 — Maison Francis Kurkdjian";
const DEPOSIT_VARIANT_SKU = "BR540-70";

/** El id del cliente de muestra (scripts/dev/lib/sampleData.mjs), buscándolo como lo haría la pantalla. */
export async function sampleCustomerId(client?: Api): Promise<string> {
  const api = client ?? (await apiAs("owner"));
  const { items }: { items: Array<{ id: string; docNumber: string | null }> } = await api.query(
    "sales.customer.search",
    { query: SAMPLE_CUSTOMER.docNumber },
  );
  const found = items.find((customer) => customer.docNumber === SAMPLE_CUSTOMER.docNumber);
  if (!found) throw new Error("Falta el cliente de muestra: corré pnpm dev:setup.");
  return found.id;
}

async function findVariantId(owner: Api, productName: string, sku: string): Promise<string> {
  let cursor: string | undefined;
  do {
    const page: {
      items: Array<{ name: string; variants: Array<{ id: string; sku: string }> }>;
      nextCursor: string | null;
    } = await owner.query("catalog.product.list", { limit: 100, ...(cursor ? { cursor } : {}) });
    const variant = page.items
      .find((product) => product.name === productName)
      ?.variants.find((item) => item.sku === sku);
    if (variant) return variant.id;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  throw new Error(`Falta la variante ${sku} de la muestra: corré pnpm dev:setup.`);
}

/**
 * El pedido del cliente de muestra sobre el que el humo registra, aplica y devuelve una seña.
 * Aplicar exige un pedido esperando el pago, y un pedido con una seña aplicada ya no se cancela ni
 * se anula: por eso es UNO solo y se reutiliza entre corridas (cada corrida le aplica Gs. 1.000 de
 * un total de Gs. 2.450.000). Su reserva vence a las 24 horas y el frasco vuelve al disponible; el
 * pedido queda esperando el pago. Si no existe, se arma por la API (la pantalla de pedido nuevo la
 * cubre el humo del vendedor).
 */
export async function ensureDepositSmokeOrder(): Promise<{ orderId: string; customerId: string }> {
  const owner = await apiAs("owner");
  const customerId = await sampleCustomerId(owner);
  let cursor: string | undefined;
  do {
    const page: SaleOrderPage = await owner.query("sales.order.list", {
      limit: 100,
      customerId,
      status: "awaiting_payment",
      ...(cursor ? { cursor } : {}),
    });
    const existing = page.items.find((order) => order.notes === DEPOSIT_SMOKE_NOTE);
    if (existing) return { orderId: existing.id, customerId };
    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  const variantId = await findVariantId(owner, DEPOSIT_PRODUCT_NAME, DEPOSIT_VARIANT_SKU);
  const channels: { items: Array<{ id: string; code: string }> } = await owner.query(
    "sales.channel.list",
    undefined,
  );
  const channel = channels.items.find((item) => item.code === "presencial");
  if (!channel) throw new Error("Falta el canal presencial: corré pnpm dev:setup.");
  const created: { id: string } = await owner.mutation("sales.order.create", {
    channelId: channel.id,
    customerId,
    notes: DEPOSIT_SMOKE_NOTE,
    lines: [{ variantId, qty: "1" }],
  });
  await owner.mutation("sales.order.transition", { id: created.id, toStatus: "awaiting_payment" });
  return { orderId: created.id, customerId };
}

/** El id de la seña del cliente que lleva estas notas (las del humo son únicas por corrida). */
export async function depositIdByNotes(customerId: string, notes: string): Promise<string> {
  const owner = await apiAs("owner");
  const page: { items: Array<{ id: string; notes: string | null }> } = await owner.query(
    "sales.deposit.list",
    { customerId, limit: 100 },
  );
  const found = page.items.find((deposit) => deposit.notes === notes);
  if (!found) throw new Error(`No aparece la seña «${notes}».`);
  return found.id;
}

/** Importe de la seña que arma el humo responsivo: la que se ve con sus botones, y que se devuelve entera al terminar. */
const RESPONSIVE_DEPOSIT_PYG = "5000";

/**
 * Una seña libre del cliente (Gs. 5.000, sin pedido), con saldo: es la que muestra los botones de
 * «Aplicar» y «Devolver» en el detalle de un pedido que espera el pago (WP-E17b). Hay que devolverla
 * con `refundResponsiveDeposit` al terminar: el ledger de señas es append-only, la deja en saldo cero.
 */
export async function createResponsiveDeposit(customerId: string): Promise<string> {
  const owner = await apiAs("owner");
  const notes = `Humo e2e: seña responsiva ${Date.now()}`;
  await owner.mutation("sales.deposit.create", {
    customerId,
    amountPyg: RESPONSIVE_DEPOSIT_PYG,
    notes,
  });
  return depositIdByNotes(customerId, notes);
}

/**
 * Devuelve entera la seña de `createResponsiveDeposit`. Si ya no tiene saldo (una limpieza repetida)
 * no hace nada; cualquier otro error de la devolución se propaga, no se esconde.
 */
export async function refundResponsiveDeposit(
  customerId: string,
  depositId: string,
): Promise<void> {
  const owner = await apiAs("owner");
  const page: { items: Array<{ id: string; availablePyg: string }> } = await owner.query(
    "sales.deposit.list",
    { customerId, limit: 100 },
  );
  const deposit = page.items.find((item) => item.id === depositId);
  if (!deposit) throw new Error(`No aparece la seña ${depositId} para devolverla.`);
  if (deposit.availablePyg === "0") return;
  await owner.mutation("sales.deposit.refund", {
    depositId,
    amountPyg: deposit.availablePyg,
    reason: "Humo e2e: devolución de la seña responsiva",
  });
}

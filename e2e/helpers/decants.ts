import { DECANT_FIXTURE_SALE_CODE } from "../../scripts/dev/lib/sampleData.mjs";
import { apiAs } from "./api";

type Api = Awaited<ReturnType<typeof apiAs>>;

interface QueueOrder {
  id: string;
  saleOrderId: string | null;
  status: "pending" | "in_progress";
}

/** El decant más chico de la muestra de Layton: lo que el humo fracciona (gasta ~5 ml; `restoreSmokeBulk` los repone). */
const DECANT_SKU = "LAYTON-DECANT-5";
const LAYTON_NAME = "Layton — Parfums de Marly";

/** La referencia corta con la que el admin nombra una orden (`#` y los 8 primeros caracteres del id). */
export function orderRef(orderId: string): string {
  return `#${orderId.slice(0, 8)}`;
}

/** Marca de los pedidos que arma el humo: `drainSmokeDecantOrders` los reconoce por ella. */
const SMOKE_SALE_NOTE = "Humo e2e: pedido de fraccionamiento";

interface SaleOrderPage {
  items: Array<{ id: string; code: string; channelId: string; notes: string | null }>;
  nextCursor: string | null;
}

async function listSales(owner: Api, status?: string): Promise<SaleOrderPage["items"]> {
  const items: SaleOrderPage["items"] = [];
  let cursor: string | undefined;
  do {
    const page: SaleOrderPage = await owner.query("sales.order.list", {
      limit: 100,
      ...(status ? { status } : {}),
      ...(cursor ? { cursor } : {}),
    });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}

/**
 * El canal del pedido borrador que `pnpm dev:setup` siembra (scripts/dev/lib/database.mjs):
 * crear un pedido pide un `channelId`, y el del borrador es el de `presencial`.
 */
async function fixtureChannelId(owner: Api): Promise<string> {
  const sale = (await listSales(owner, "draft")).find(
    (item) => item.code === DECANT_FIXTURE_SALE_CODE,
  );
  if (!sale) {
    throw new Error(
      `No existe el pedido ${DECANT_FIXTURE_SALE_CODE}: corré \`pnpm dev:setup\` (o \`pnpm dev:seed\`).`,
    );
  }
  return sale.channelId;
}

/**
 * Un pedido NUEVO en `awaiting_payment` con una línea del decant: el id del pedido y el de esa
 * línea. `plan` cuelga la orden de una línea de venta y el índice de B18 deja una orden activa
 * por línea (una ejecutada la ocupa para siempre): cada corrida necesita su propia línea.
 */
async function createSmokeSaleLine(
  owner: Api,
  variantId: string,
): Promise<{ saleOrderId: string; lineId: string }> {
  const draft: { id: string } = await owner.mutation("sales.order.create", {
    channelId: await fixtureChannelId(owner),
    notes: SMOKE_SALE_NOTE,
    lines: [{ variantId, qty: "1" }],
  });
  const placed: { lines: Array<{ id: string }> } = await owner.mutation("sales.order.transition", {
    id: draft.id,
    toStatus: "awaiting_payment",
  });
  const line = placed.lines[0];
  if (!line) throw new Error("El pedido del humo no tiene su línea.");
  return { saleOrderId: draft.id, lineId: line.id };
}

async function decantVariantId(owner: Api): Promise<string> {
  const found: { items: Array<{ id: string; name: string }> } = await owner.query(
    "catalog.product.list",
    { kind: "perfume", limit: 100 },
  );
  const layton = found.items.find((product) => product.name === LAYTON_NAME);
  if (!layton) throw new Error(`No existe «${LAYTON_NAME}» en el catálogo de muestra.`);
  const variants: Array<{ id: string; sku: string }> = await owner.query("catalog.variant.list", {
    productId: layton.id,
  });
  const variant = variants.find((item) => item.sku === DECANT_SKU);
  if (!variant) throw new Error(`No existe la variante ${DECANT_SKU} en el catálogo de muestra.`);
  return variant.id;
}

/** El saldo (ml) que llevaba el lote de origen cuando el humo lo usó por primera vez en esta corrida. */
const bulkBefore = new Map<string, number>();

async function lotOnHand(owner: Api, lotId: string): Promise<number> {
  const history: { lot: { onHand: number } } = await owner.query("inventory.lot.history", {
    lotId,
  });
  return history.lot.onHand;
}

/** El código estable de un error de la API (`TrpcCallError.code`, scripts/dev/lib/trpcClient.mjs). */
function appCodeOf(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  return typeof error.code === "string" ? error.code : null;
}

/**
 * Planifica por la API una orden de fraccionamiento de 1 decant de 5 ml de Layton, colgada
 * del pedido del humo, y devuelve su id y el lote de granel de origen.
 *
 * `inventory.decant.plan` recibe la línea de una venta en `awaiting_payment` o `paid` (WP-C19):
 * el humo arma un pedido nuevo por corrida (`createSmokeSaleLine`). **El pedido se cobra primero**
 * (`sales.order.confirm`) porque un decant ligado a una venta solo se ejecuta con el pedido `paid`
 * (RN-FRA-03, WP-C19g): al confirmar, la línea que ya tiene su orden no se duplica.
 */
export async function planSmokeDecantOrder(): Promise<{ orderId: string; sourceLotId: string }> {
  const owner = await apiAs("owner");
  let planned: { order: { id: string; sourceLotId: string } };
  try {
    const targetVariantId = await decantVariantId(owner);
    const sale = await createSmokeSaleLine(owner, targetVariantId);
    planned = await owner.mutation("inventory.decant.plan", {
      saleOrderLineId: sale.lineId,
      targetVariantId,
      qtyUnits: 1,
    });
    await owner.mutation("sales.order.confirm", { id: sale.saleOrderId });
  } catch (error) {
    // Por CÓDIGO: el texto lo escribe la API y puede cambiar.
    if (appCodeOf(error) === "CONFLICT_NO_BULK_AVAILABLE") {
      throw new Error(
        `${String(error)} Ningún frasco de la muestra alcanza: repetí el humo (el \`afterEach\` cierra la orden sobrante de una corrida cortada); si persiste, corré \`pnpm dev:setup\`.`,
      );
    }
    throw error;
  }
  const { id: orderId, sourceLotId } = planned.order;
  // `plan` no consume: este es el saldo de antes de ejecutar. `restoreSmokeBulk` repone la diferencia.
  if (!bulkBefore.has(sourceLotId)) {
    bulkBefore.set(sourceLotId, await lotOnHand(owner, sourceLotId));
  }
  return { orderId, sourceLotId };
}

/**
 * Deja la cola como estaba: ejecuta (merma real 0) las órdenes que el humo planificó y no
 * terminó, para que no queden reservando granel, y cancela los pedidos que quedaron sin cobrar
 * (no se pueden ejecutar). Idempotente, y barre también lo que dejó una corrida cortada.
 * Una orden que falla no corta el barrido: se juntan los errores y se lanza uno al final.
 */
export async function drainSmokeDecantOrders(): Promise<number> {
  const owner = await apiAs("owner");
  // Los pedidos del humo (también los de una corrida cortada), por su marca. Uno que quedó sin
  // cobrar (la corrida se cortó entre crearlo y confirmarlo) no ejecuta nada: se cancela, y con él
  // su orden (RN-EST-03). Los cobrados se vacían ejecutando sus órdenes.
  for (const sale of (await listSales(owner, "awaiting_payment")).filter(
    (item) => item.notes === SMOKE_SALE_NOTE,
  )) {
    await owner.mutation("sales.order.transition", { id: sale.id, toStatus: "cancelled" });
  }
  const smokeSaleIds = new Set(
    (await listSales(owner, "paid"))
      .filter((sale) => sale.notes === SMOKE_SALE_NOTE)
      .map((sale) => sale.id),
  );
  const queue: { groups: Array<{ orders: QueueOrder[] }> } = await owner.query(
    "inventory.decant.list",
    {},
  );
  let drained = 0;
  const failures: string[] = [];
  for (const group of queue.groups) {
    for (const order of group.orders) {
      if (order.saleOrderId === null || !smokeSaleIds.has(order.saleOrderId)) continue;
      try {
        if (order.status === "pending") {
          await owner.mutation("inventory.decant.start", { workOrderId: order.id });
        }
        await owner.mutation("inventory.decant.execute", { workOrderId: order.id, wasteActual: 0 });
        drained++;
      } catch (error) {
        failures.push(`${orderRef(order.id)}: ${String(error)}`);
      }
    }
  }
  if (failures.length > 0) {
    throw new Error(
      `No se pudieron cerrar ${failures.length} órdenes del humo: ${failures.join(" | ")}`,
    );
  }
  return drained;
}

/**
 * Repone el granel que el humo consumió (líquido y merma) con un ajuste positivo del ledger
 * (`inventory.adjustment.create`, un movimiento `adjustment` más: el ledger es append-only y el
 * saldo neto de la corrida queda en cero). Así el humo se puede repetir sin agotar el frasco.
 * Se llama DESPUÉS de `drainSmokeDecantOrders`.
 *
 * Limitaciones conocidas: leer el saldo y ajustar NO es atómico, así que dos humos a la vez o
 * alguien consumiendo ese lote a mano durante la corrida pueden hacer que se reponga de más (no
 * aplica a CI, que corre uno solo sobre una base nueva). Y el ajuste positivo queda con
 * `total_cost_pyg` NULL (correcto hoy: la capa de costo es de la salida, ADR-008): el motor de
 * posteo (WP-H) tendrá que contemplar esos movimientos con los datos locales del humo.
 */
export async function restoreSmokeBulk(): Promise<number> {
  const owner = await apiAs("owner");
  let restored = 0;
  for (const [lotId, before] of bulkBefore) {
    const consumed = Math.round((before - (await lotOnHand(owner, lotId))) * 1000) / 1000;
    if (consumed > 0) {
      await owner.mutation("inventory.adjustment.create", {
        lotId,
        qty: consumed,
        reason: "Humo e2e: reposición del granel consumido",
      });
      restored += consumed;
    }
  }
  bulkBefore.clear();
  return restored;
}

/**
 * Deja una venta COBRADA sin entrega (WP-E17b): la del pedido que arma `planSmokeDecantOrder` con
 * su orden de fraccionamiento cancelada. Es lo que lista «Cobradas sin entrega». Devuelve el código
 * de la venta. Se cierra con `refundSmokeUndeliveredSales`.
 */
export async function cancelSmokeDecantSale(orderId: string): Promise<string> {
  const owner = await apiAs("owner");
  await owner.mutation("inventory.decant.cancel", {
    workOrderId: orderId,
    reason: "Humo e2e: orden cancelada para ver la venta sin entrega",
  });
  const undelivered: { lines: Array<{ saleOrderId: string; saleCode: string }> } =
    await owner.query("inventory.decant.undeliveredSales", {});
  const paid = new Set(
    (await listSales(owner, "paid"))
      .filter((sale) => sale.notes === SMOKE_SALE_NOTE)
      .map((sale) => sale.id),
  );
  const line = undelivered.lines.find((item) => paid.has(item.saleOrderId));
  if (!line) throw new Error("La venta con su orden cancelada no aparece como sin entrega.");
  return line.saleCode;
}

/** Anula (reembolsa) las ventas sin entrega que armó el humo, como lo haría el dueño desde el pedido. */
export async function refundSmokeUndeliveredSales(): Promise<number> {
  const owner = await apiAs("owner");
  const undelivered: { lines: Array<{ saleOrderId: string }> } = await owner.query(
    "inventory.decant.undeliveredSales",
    {},
  );
  const stuck = new Set(undelivered.lines.map((line) => line.saleOrderId));
  let refunded = 0;
  for (const sale of (await listSales(owner, "paid")).filter(
    (item) => item.notes === SMOKE_SALE_NOTE && stuck.has(item.id),
  )) {
    await owner.mutation("sales.order.refund", {
      id: sale.id,
      reason: "Humo e2e: limpieza de una venta sin entrega",
    });
    refunded++;
  }
  return refunded;
}

import { DECANT_FIXTURE_SALE_CODE } from "../../scripts/dev/lib/sampleData.mjs";
import { apiAs } from "./api";

type Api = Awaited<ReturnType<typeof apiAs>>;

interface QueueOrder {
  id: string;
  saleOrderId: string | null;
  status: "pending" | "in_progress";
}

/** El decant más chico de la muestra de Layton: lo que el humo fracciona (gasta ~5 ml de un frasco de 125). */
const DECANT_SKU = "LAYTON-DECANT-5";
const LAYTON_NAME = "Layton — Parfums de Marly";

/** La referencia corta con la que el admin nombra una orden (`#` y los 8 primeros caracteres del id). */
export function orderRef(orderId: string): string {
  return `#${orderId.slice(0, 8)}`;
}

/** El pedido borrador que `pnpm dev:setup` siembra para colgarle órdenes del humo (scripts/dev/lib/database.mjs). */
async function fixtureSaleId(owner: Api): Promise<string> {
  let cursor: string | undefined;
  do {
    const page: {
      items: Array<{ id: string; code: string }>;
      nextCursor: string | null;
    } = await owner.query("sales.order.list", { limit: 100, ...(cursor ? { cursor } : {}) });
    const sale = page.items.find((item) => item.code === DECANT_FIXTURE_SALE_CODE);
    if (sale) return sale.id;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  throw new Error(
    `No existe el pedido ${DECANT_FIXTURE_SALE_CODE}: corré \`pnpm dev:setup\` (o \`pnpm dev:seed\`).`,
  );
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

/**
 * Planifica por la API una orden de fraccionamiento de 1 decant de 5 ml de Layton, colgada
 * del pedido del humo, y devuelve su id. Es el ÚNICO lugar del humo que llama a
 * `inventory.decant.plan`: si cambia su entrada (WP-C19 pasa a recibir la línea de venta),
 * se ajusta acá.
 */
export async function planSmokeDecantOrder(): Promise<string> {
  const owner = await apiAs("owner");
  try {
    const planned: { order: { id: string } } = await owner.mutation("inventory.decant.plan", {
      saleOrderId: await fixtureSaleId(owner),
      targetVariantId: await decantVariantId(owner),
      qtyUnits: 1,
    });
    return planned.order.id;
  } catch (error) {
    if (error instanceof Error && error.message.includes("granel")) {
      throw new Error(
        `${error.message} El frasco de Layton de la muestra se gastó con corridas anteriores: corré \`pnpm dev:setup\` para reponerlo.`,
      );
    }
    throw error;
  }
}

/**
 * Deja la cola como estaba: ejecuta (merma real 0) las órdenes que el humo planificó y no
 * terminó, para que no queden reservando granel. No hay cancelación todavía (WP-C13c); cuando
 * exista, esto pasa a cancelar. Idempotente, y barre también lo que dejó una corrida cortada.
 */
export async function drainSmokeDecantOrders(): Promise<number> {
  const owner = await apiAs("owner");
  const saleId = await fixtureSaleId(owner);
  const queue: { groups: Array<{ orders: QueueOrder[] }> } = await owner.query(
    "inventory.decant.list",
    {},
  );
  let drained = 0;
  for (const group of queue.groups) {
    for (const order of group.orders) {
      if (order.saleOrderId !== saleId) continue;
      if (order.status === "pending") {
        await owner.mutation("inventory.decant.start", { workOrderId: order.id });
      }
      await owner.mutation("inventory.decant.execute", { workOrderId: order.id, wasteActual: 0 });
      drained++;
    }
  }
  return drained;
}

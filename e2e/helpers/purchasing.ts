import { apiAs } from "./api";

// Compras del humo (WP-E09). Todo lo que un spec crea lleva el prefijo `E2E-` y un sufijo único por
// corrida, y se deshace o se cierra al terminar: así el humo se puede repetir sin que choquen códigos.
//
// LO QUE QUEDA EN LA BASE POR CORRIDA (nada de eso toca stock, caja ni asientos):
//   - una orden de compra CANCELADA (`E2E-OC-…`), con su historial: una orden con historial no se
//     borra (RN-EST-01);
//   - dos borradores de recepción CANCELADOS (`E2E-REC-…`) de la orden de muestra: el de la pantalla
//     del depósito y el de la vista previa del dueño;
//   - nada de sourcing: el escenario no convertido se borra.

/** Prefijo de lo que crea el humo de compras (órdenes, recepciones y escenarios). */
export const PURCHASING_PREFIX = "E2E-";

/** Un código único para esta corrida («E2E-OC-1733670000000»). */
export function uniqueCode(kind: "OC" | "REC" | "ESC"): string {
  return `${PURCHASING_PREFIX}${kind}-${Date.now()}`;
}

type Client = Awaited<ReturnType<typeof apiAs>>;

interface PurchaseOrder {
  id: string;
  code: string;
  status: string;
  supplierId: string;
  currency: string;
  lines: { id: string; variantId: string; uom: string; qtyPending?: string }[];
}

/** La orden sembrada y enviada (scripts/dev/lib/sampleData.mjs): proveedor y variantes de muestra. */
export const SAMPLE_ORDER_CODE = "OC-DEV-0001";

async function listAll<T>(client: Client, path: string, input: Record<string, unknown> = {}) {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page: { items: T[]; nextCursor: string | null } = await client.query(path, {
      ...input,
      limit: 200,
      ...(cursor && { cursor }),
    });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}

export async function sampleOrder(): Promise<PurchaseOrder> {
  const owner = await apiAs("owner");
  const orders = await listAll<PurchaseOrder>(owner, "market.purchaseOrder.list", {
    status: "sent",
  });
  const order = orders.find((candidate) => candidate.code === SAMPLE_ORDER_CODE);
  if (!order) {
    throw new Error(
      `No existe la orden ${SAMPLE_ORDER_CODE} enviada: corré \`pnpm dev:seed\` (o \`pnpm dev:setup\`).`,
    );
  }
  return order;
}

/** Una orden en borrador con la primera línea de la orden de muestra, a su mismo precio. */
export async function createDraftOrder(code: string): Promise<string> {
  const sample = await sampleOrder();
  const owner = await apiAs("owner");
  const line = sample.lines[0]!;
  const created: { id: string } = await owner.mutation("market.purchaseOrder.create", {
    supplierId: sample.supplierId,
    code,
    currency: sample.currency,
    lines: [{ variantId: line.variantId, qtyOrdered: "1", uom: line.uom, unitPriceMinor: "100" }],
  });
  return created.id;
}

/**
 * Deja cerradas las órdenes que el humo creó: un borrador sin historial se borra y uno que avanzó se
 * cancela (una orden con historial no se borra, RN-EST-01). Devuelve cuántas tocó.
 */
export async function closeSmokeOrders(): Promise<number> {
  const owner = await apiAs("owner");
  const orders = await listAll<PurchaseOrder>(owner, "market.purchaseOrder.list");
  let touched = 0;
  for (const order of orders) {
    if (!order.code.startsWith(PURCHASING_PREFIX)) continue;
    if (["cancelled", "received", "partially_received"].includes(order.status)) continue;
    if (order.status === "draft") {
      try {
        await owner.mutation("market.purchaseOrder.remove", { id: order.id });
        touched += 1;
        continue;
      } catch {
        // Con historial de aprobación: se cancela abajo.
      }
    }
    await owner.mutation("market.purchaseOrder.transition", {
      id: order.id,
      toStatus: "cancelled",
      reason: "Humo e2e: limpieza",
    });
    touched += 1;
  }
  return touched;
}

/** Cancela los borradores de recepción del humo: nunca se contabilizan, no entra nada al inventario. */
export async function cancelSmokeReceiptDrafts(): Promise<number> {
  const deposito = await apiAs("deposito");
  const drafts = await listAll<{ id: string; code: string }>(deposito, "market.receipt.drafts");
  let cancelled = 0;
  for (const draft of drafts) {
    if (!draft.code.startsWith(PURCHASING_PREFIX)) continue;
    await deposito.mutation("market.receipt.cancel", {
      id: draft.id,
      reason: "Humo e2e: limpieza",
    });
    cancelled += 1;
  }
  return cancelled;
}

/** Un borrador de recepción de una unidad de la primera línea de la orden de muestra, cargado por el depósito. */
export async function createSmokeReceiptDraft(code: string): Promise<string> {
  const deposito = await apiAs("deposito");
  const order: { lines: { id: string }[] } = await deposito.query(
    "market.receipt.receivableOrder",
    { code: SAMPLE_ORDER_CODE },
  );
  const draft: { id: string } = await deposito.mutation("market.receipt.createDraft", {
    orderCode: SAMPLE_ORDER_CODE,
    code,
    lines: [{ purchaseOrderLineId: order.lines[0]!.id, qtyReceived: "1" }],
  });
  return draft.id;
}

/** Borra los escenarios de sourcing del humo que no se convirtieron (un escenario es una simulación). */
export async function removeSmokeScenarios(): Promise<number> {
  const owner = await apiAs("owner");
  const scenarios = await listAll<{
    id: string;
    name: string;
    convertedToPurchaseOrderId: string | null;
  }>(owner, "market.sourcing.list");
  let removed = 0;
  for (const scenario of scenarios) {
    if (!scenario.name.startsWith(PURCHASING_PREFIX) || scenario.convertedToPurchaseOrderId)
      continue;
    await owner.mutation("market.sourcing.remove", { id: scenario.id });
    removed += 1;
  }
  return removed;
}

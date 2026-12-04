import { apiAs } from "./api";

/** Marca de los pedidos que arma el humo de ventas: `drainSmokeSales` los reconoce por ella. */
export const SMOKE_NOTE = "Humo e2e: venta de prueba";

interface SaleOrderPage {
  items: Array<{ id: string; notes: string | null }>;
  nextCursor: string | null;
}

async function listByStatus(owner: Awaited<ReturnType<typeof apiAs>>, status: string) {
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
  return items.filter((order) => order.notes === SMOKE_NOTE);
}

/**
 * Deja las ventas del humo como estaban: cancela las que quedaron en borrador o esperando el pago
 * (liberan su reserva) y anula las cobradas (la mercadería vuelve al lote por reversión). Idempotente,
 * y barre también lo que dejó una corrida cortada. Devuelve cuántas tocó.
 */
export async function drainSmokeSales(): Promise<number> {
  const owner = await apiAs("owner");
  let touched = 0;
  for (const status of ["draft", "awaiting_payment"]) {
    for (const order of await listByStatus(owner, status)) {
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

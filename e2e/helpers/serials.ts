import { apiAs } from "./api";

type Api = Awaited<ReturnType<typeof apiAs>>;

/**
 * El reloj de la muestra que SOLO el humo de inspección vende, anula e inspecciona
 * (scripts/dev/lib/sampleData.mjs, Casio F-91W). Los otros dos quedan para el resto del humo.
 */
export const INSPECTION_SERIAL = "F91W-DEV-0003";

/** Marca de los pedidos que arma este humo: `restoreInspectionFixture` los reconoce por ella. */
const INSPECTION_SALE_NOTE = "Humo e2e: venta del reloj a inspeccionar";

interface SerialUnit {
  id: string;
  variantId: string;
  status: string;
}

async function inspectionUnit(owner: Api): Promise<SerialUnit> {
  const found: { items: SerialUnit[] } = await owner.query("inventory.serial.list", {
    serialNumber: INSPECTION_SERIAL,
  });
  const unit = found.items[0];
  if (!unit) {
    throw new Error(
      `No existe el reloj ${INSPECTION_SERIAL}: corré \`pnpm dev:seed\` (o \`pnpm dev:setup\`) para sembrarlo.`,
    );
  }
  return unit;
}

async function presencialChannelId(owner: Api): Promise<string> {
  const channels: { items: Array<{ id: string; code: string; isActive: boolean }> } =
    await owner.query("sales.channel.list", undefined);
  const channel = channels.items.find((item) => item.code === "presencial" && item.isActive);
  if (!channel) throw new Error("No hay un canal «presencial» activo en la muestra.");
  return channel.id;
}

async function inspectionSales(owner: Api, status: string): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page: {
      items: Array<{ id: string; notes: string | null }>;
      nextCursor: string | null;
    } = await owner.query("sales.order.list", {
      limit: 100,
      status,
      ...(cursor ? { cursor } : {}),
    });
    ids.push(...page.items.filter((o) => o.notes === INSPECTION_SALE_NOTE).map((o) => o.id));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return ids;
}

/**
 * Deja el reloj del humo como lo sembró la muestra, venga de donde venga la corrida cortada:
 * cancela los pedidos del humo en borrador o esperando el pago (sueltan la reserva del reloj, que si
 * no la venta siguiente choca con `CONFLICT_SERIAL_UNIT_RESERVED`), anula los cobrados y libera a
 * `available` la unidad que quedó devuelta. Idempotente. Si una corrida la dejó en otro destino
 * (cuarentena, dañada…), no hay camino de la API para volverla: se avisa.
 */
export async function restoreInspectionFixture(): Promise<void> {
  const owner = await apiAs("owner");
  for (const status of ["draft", "awaiting_payment"]) {
    for (const id of await inspectionSales(owner, status)) {
      await owner.mutation("sales.order.transition", { id, toStatus: "cancelled" });
    }
  }
  for (const id of await inspectionSales(owner, "paid")) {
    await owner.mutation("sales.order.refund", {
      id,
      reason: "Humo e2e: limpieza de la venta del reloj a inspeccionar",
    });
  }
  const unit = await inspectionUnit(owner);
  if (unit.status === "returned") {
    await owner.mutation("inventory.serial.release", {
      serialUnitId: unit.id,
      destination: "available",
      reason: "Humo e2e: el reloj de prueba vuelve a la venta",
    });
  } else if (unit.status !== "available") {
    throw new Error(
      `El reloj ${INSPECTION_SERIAL} quedó «${unit.status}»: el humo de inspección lo necesita disponible. Corré \`pnpm dev:setup\` para volver a la muestra.`,
    );
  }
}

/**
 * Vende el reloj del humo y anula la venta por la API (eso no es el objeto del spec): queda
 * `returned`, esperando la inspección. Devuelve el código del pedido anulado.
 */
export async function returnInspectionWatch(): Promise<string> {
  const owner = await apiAs("owner");
  const unit = await inspectionUnit(owner);
  const draft: { id: string; code: string } = await owner.mutation("sales.order.create", {
    channelId: await presencialChannelId(owner),
    notes: INSPECTION_SALE_NOTE,
    lines: [{ variantId: unit.variantId, qty: "1", serialUnitId: unit.id }],
  });
  await owner.mutation("sales.order.transition", { id: draft.id, toStatus: "awaiting_payment" });
  await owner.mutation("sales.order.confirm", { id: draft.id });
  await owner.mutation("sales.order.refund", {
    id: draft.id,
    reason: "Humo e2e: anulación de la venta del reloj a inspeccionar",
  });
  return draft.code;
}

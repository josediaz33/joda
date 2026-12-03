import type { Prisma } from "@joda/db";
import type { TenantTx } from "../../db/withTenantTx.js";

// Acceso a datos del módulo fraccionamiento (WP-C13). Ver docs/api-conventions.md
// §1.1: "repository — consultas y escrituras, sin decisiones". Las capas de
// costo y la relectura de movimientos son del ledger y viven en
// modules/inventory/repository.ts; acá solo lo propio de las órdenes.

export type DecantWorkOrderRow = Prisma.decant_work_ordersGetPayload<Record<string, never>>;

const LOT_INCLUDE = { inventory_balances: true, product_variants: true } as const;

/** Un lote con su saldo y con el tipo/unidad/política de SU variante: lo que `LotSnapshot` necesita para distinguir un granel de un sellado (RN-FRA-07). */
export type LotWithVariantRow = Prisma.inventory_lotsGetPayload<{ include: typeof LOT_INCLUDE }>;

const QUEUE_INCLUDE = { inventory_lots: { include: { inventory_balances: true } } } as const;

export type QueueOrderRow = Prisma.decant_work_ordersGetPayload<{ include: typeof QUEUE_INCLUDE }>;

// ---------------------------------------------------------------------
// Lecturas de pertenencia (docs/api-conventions.md §8.4): bajo RLS, dentro de
// la misma transacción, antes de escribir con un id que viene del cliente.
// ---------------------------------------------------------------------
export interface SaleLineForPlan {
  readonly line_id: string;
  readonly sale_order_id: string;
  readonly variant_id: string;
  readonly qty: Prisma.Decimal;
  readonly order_status: string;
}

/**
 * La línea de venta a planificar con el estado de su pedido, y BLOQUEA la fila
 * del pedido (`FOR UPDATE`). La fila de la entidad que decide el caso de uso se
 * toma antes que las de stock (RN-RES-07): serializa `plan` contra cancelar el
 * pedido o confirmarlo, así el estado que se lee es el que sigue valiendo al
 * escribir. Bajo RLS: una línea de otro tenant, o inexistente, da `null`.
 */
export async function lockSaleOrderOfLine(
  tx: TenantTx,
  tenantId: string,
  lineId: string,
): Promise<SaleLineForPlan | null> {
  const rows = await tx.$queryRaw<SaleLineForPlan[]>`
    SELECT l.id AS line_id, l.sale_order_id, l.variant_id, l.qty, o.status::text AS order_status
      FROM app.sale_order_lines l
      JOIN app.sale_orders o ON o.id = l.sale_order_id AND o.tenant_id = l.tenant_id
     WHERE l.id = ${lineId}::uuid AND l.tenant_id = ${tenantId}::uuid
       FOR UPDATE OF o`;
  return rows[0] ?? null;
}

export interface TargetVariantRow {
  readonly id: string;
  readonly product_id: string;
  readonly variant_type: Prisma.product_variantsGetPayload<Record<string, never>>["variant_type"];
  readonly production_mode: Prisma.product_variantsGetPayload<
    Record<string, never>
  >["production_mode"];
  readonly source_variant_id: string | null;
  readonly size_ml: Prisma.Decimal | null;
}

export async function findTargetVariant(
  tx: TenantTx,
  variantId: string,
): Promise<TargetVariantRow | null> {
  return tx.product_variants.findFirst({
    where: { id: variantId },
    select: {
      id: true,
      product_id: true,
      variant_type: true,
      production_mode: true,
      source_variant_id: true,
      size_ml: true,
    },
  });
}

/** `perfume_details.waste_factor` del producto, o `null` si no es un perfume (RN-FRA-02). */
export async function findWasteFactor(tx: TenantTx, productId: string): Promise<number | null> {
  const details = await tx.perfume_details.findFirst({
    where: { product_id: productId },
    select: { waste_factor: true },
  });
  return details ? details.waste_factor.toNumber() : null;
}

// ---------------------------------------------------------------------
// BOM y lotes de insumos.
// ---------------------------------------------------------------------
export type BomComponentRow = Prisma.bom_componentsGetPayload<Record<string, never>>;

export async function listBomComponents(
  tx: TenantTx,
  parentVariantId: string,
): Promise<BomComponentRow[]> {
  return tx.bom_components.findMany({
    where: { parent_variant_id: parentVariantId },
    orderBy: { id: "asc" },
  });
}

export interface VariantLabelRow {
  readonly id: string;
  readonly sku: string;
  readonly uom: Prisma.product_variantsGetPayload<Record<string, never>>["uom"];
  readonly variant_type: Prisma.product_variantsGetPayload<Record<string, never>>["variant_type"];
  readonly allocation_policy: Prisma.product_variantsGetPayload<
    Record<string, never>
  >["allocation_policy"];
}

/**
 * SKU, política de asignación, tipo y unidad de las variantes de los insumos (y
 * del granel): la política decide de qué lote sale cada uno (RN-LOT-05); el tipo
 * y la unidad arman el snapshot del lote al planificar sin leer lotes.
 */
export async function listVariantLabels(
  tx: TenantTx,
  variantIds: string[],
): Promise<VariantLabelRow[]> {
  return tx.product_variants.findMany({
    where: { id: { in: variantIds } },
    select: { id: true, sku: true, uom: true, variant_type: true, allocation_policy: true },
  });
}

/** Lotes de insumo que todavía se pueden consumir: en `available` y con saldo. Los de cuarentena o dañados no son saldo vendible. */
export async function listSupplyLots(
  tx: TenantTx,
  variantIds: string[],
): Promise<LotWithVariantRow[]> {
  return tx.inventory_lots.findMany({
    where: {
      variant_id: { in: variantIds },
      status: "available",
      inventory_balances: { on_hand: { gt: 0 } },
    },
    include: LOT_INCLUDE,
    orderBy: { id: "asc" },
  });
}

// ---------------------------------------------------------------------
// Granel de origen.
// ---------------------------------------------------------------------
export async function findLotWithVariant(
  tx: TenantTx,
  lotId: string,
): Promise<LotWithVariantRow | null> {
  return tx.inventory_lots.findFirst({ where: { id: lotId }, include: LOT_INCLUDE });
}

/**
 * Los lotes de granel abiertos de una variante con saldo, el de apertura MÁS
 * ANTIGUA primero (`opened_at`, no `received_at`: se termina antes el frasco
 * que lleva más tiempo abierto, y por lo tanto evaporándose). El id desempata.
 */
export async function listOpenBulkLots(
  tx: TenantTx,
  bulkVariantId: string,
): Promise<LotWithVariantRow[]> {
  return tx.inventory_lots.findMany({
    where: {
      variant_id: bulkVariantId,
      status: "open_for_decant",
      inventory_balances: { on_hand: { gt: 0 } },
    },
    include: LOT_INCLUDE,
    orderBy: [{ opened_at: "asc" }, { id: "asc" }],
  });
}

/** Un lote candidato para planificar, tal como lo entrega `app.list_decant_plan_lots` (WP-B18): sin costos. */
export interface PlanLotRow {
  readonly lot_id: string;
  readonly available: Prisma.Decimal;
  readonly opened_at: Date | null;
}

/**
 * Los lotes candidatos de una variante para planificar un decant, SIN leer la
 * tabla de lotes: el vendedor planifica con `inventory.decant:plan` y no tiene
 * `inventory.stock:read` (H1 de WP-C13, decisión de José del 2026-10-07). La
 * función falla cerrado sin el permiso y devuelve solo `lot_id`, el saldo y la
 * apertura. El estado lo decide el tipo de la variante (granel → abierto para
 * fraccionar; el resto → disponible). El saldo es el físico: lo reservado por
 * otras órdenes lo descuenta quien llama.
 */
export async function listPlanLots(tx: TenantTx, variantId: string): Promise<PlanLotRow[]> {
  return tx.$queryRaw<PlanLotRow[]>`
    SELECT f.lot_id, f.available, f.opened_at
      FROM app.list_decant_plan_lots(${variantId}::uuid) f`;
}

export async function findLotsWithVariant(
  tx: TenantTx,
  lotIds: string[],
): Promise<LotWithVariantRow[]> {
  return tx.inventory_lots.findMany({ where: { id: { in: lotIds } }, include: LOT_INCLUDE });
}

// ---------------------------------------------------------------------
// Órdenes.
// ---------------------------------------------------------------------
/**
 * Bloquea la orden y la lee. Dos personas que inician (o ejecutan) la misma
 * orden se serializan acá: la segunda espera, lee el estado nuevo y el
 * dominio rechaza la transición.
 *
 * `FOR UPDATE` toma solo las filas que la política de UPDATE deja escribir (0046,
 * WP-B18c): con `inventory.decant:plan` y sin `execute`, una orden `done` o `cancelled`
 * no se puede bloquear. Esas dos son terminales (0045) y no cambian más, así que no hay
 * nada que serializar: se leen sin bloquear, para que cancelar una orden ya ejecutada
 * siga siendo un 409 y no un 404. Cualquier otra orden que no se pueda bloquear es
 * `null`: no existe, es de otro tenant o la sesión no la puede escribir.
 */
export async function findWorkOrderForUpdate(
  tx: TenantTx,
  workOrderId: string,
): Promise<DecantWorkOrderRow | null> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT w.id FROM app.decant_work_orders w WHERE w.id = ${workOrderId}::uuid FOR UPDATE OF w`;
  const row = await tx.decant_work_orders.findFirst({ where: { id: workOrderId } });
  if (locked.length === 0) {
    return row !== null && (row.status === "done" || row.status === "cancelled") ? row : null;
  }
  return row;
}

/**
 * El pedido de la línea de venta de una orden, leído SIN bloquear (RN-RES-07: la fila
 * del pedido se toma antes que la orden y que el stock, y para tomarla hay que saber
 * cuál es). La línea de una orden no cambia después de planificarla, así que la
 * lectura sin bloqueo es estable. `null` si la orden no existe, no se ve bajo RLS o
 * no nació de una línea de venta (una orden sin línea no tiene costo que completar).
 */
export async function peekSaleOrderIdOfWorkOrder(
  tx: TenantTx,
  tenantId: string,
  workOrderId: string,
): Promise<string | null> {
  const rows = await tx.$queryRaw<{ sale_order_id: string }[]>`
    SELECT l.sale_order_id
      FROM app.decant_work_orders w
      JOIN app.sale_order_lines l ON l.id = w.sale_order_line_id AND l.tenant_id = w.tenant_id
     WHERE w.id = ${workOrderId}::uuid AND w.tenant_id = ${tenantId}::uuid`;
  return rows[0]?.sale_order_id ?? null;
}

/**
 * Bloquea la fila del pedido (`FOR UPDATE`). Serializa la ejecución contra confirmar
 * o cancelar el mismo pedido, que arrancan por esa fila (RN-RES-07), y es lo primero
 * que toma la ejecución: antes que la orden de fraccionamiento y que el stock.
 * Devuelve el estado del pedido LEÍDO CON LA FILA TOMADA: nadie puede cambiarlo hasta que
 * termine la transacción, así que decidir con él (RN-FRA-03: solo se ejecuta con el pedido
 * `paid`) no tiene carrera con confirmar, cancelar o anular. `null` si RLS oculta el pedido.
 */
export async function lockSaleOrder(
  tx: TenantTx,
  tenantId: string,
  saleOrderId: string,
): Promise<string | null> {
  const rows = await tx.$queryRaw<{ status: string }[]>`
    SELECT o.status::text AS status FROM app.sale_orders o
     WHERE o.id = ${saleOrderId}::uuid AND o.tenant_id = ${tenantId}::uuid
       FOR UPDATE OF o`;
  return rows[0]?.status ?? null;
}

/**
 * Suma el COGS de una ejecución al de su línea de venta y al de su pedido (RN-FRA-04,
 * RN-COS-05). Se SUMA y no se pisa: la línea de un decant queda en cero al confirmar y
 * el pedido ya trae el costo de sus otras líneas. Una fila que no se actualiza
 * (línea ajena al pedido, otro tenant) es un error de integridad, no un caso de negocio.
 * El monto no sale de acá: quien lo lee es quien ejecuta (`inventory.stock:read`).
 */
export async function addCogsToSaleLineAndOrder(
  tx: TenantTx,
  tenantId: string,
  saleOrderId: string,
  saleOrderLineId: string,
  cogsPyg: bigint,
): Promise<void> {
  const lines = await tx.$executeRaw`
    UPDATE app.sale_order_lines
       SET cogs_pyg = cogs_pyg + ${cogsPyg}::bigint
     WHERE id = ${saleOrderLineId}::uuid
       AND sale_order_id = ${saleOrderId}::uuid
       AND tenant_id = ${tenantId}::uuid`;
  const orders = await tx.$executeRaw`
    UPDATE app.sale_orders
       SET cogs_pyg = cogs_pyg + ${cogsPyg}::bigint
     WHERE id = ${saleOrderId}::uuid AND tenant_id = ${tenantId}::uuid`;
  if (lines !== 1 || orders !== 1) {
    throw new Error(
      `no se pudo sumar el COGS de la ejecución a la línea ${saleOrderLineId} del pedido ${saleOrderId}`,
    );
  }
}

export interface InsertWorkOrderInput {
  readonly tenantId: string;
  readonly saleOrderId: string;
  readonly saleOrderLineId: string;
  readonly sourceLotId: string;
  readonly targetVariantId: string;
  readonly qtyUnits: number;
  readonly mlPerUnit: number;
  readonly mlExpected: number;
  readonly wasteExpected: number;
  readonly createdBy: string;
}

export async function insertWorkOrder(
  tx: TenantTx,
  input: InsertWorkOrderInput,
): Promise<DecantWorkOrderRow> {
  return tx.decant_work_orders.create({
    data: {
      tenant_id: input.tenantId,
      sale_order_id: input.saleOrderId,
      sale_order_line_id: input.saleOrderLineId,
      source_lot_id: input.sourceLotId,
      target_variant_id: input.targetVariantId,
      qty_units: input.qtyUnits,
      ml_per_unit: input.mlPerUnit,
      ml_expected: input.mlExpected,
      waste_expected: input.wasteExpected,
      created_by: input.createdBy,
    },
  });
}

export async function markWorkOrderInProgress(
  tx: TenantTx,
  workOrderId: string,
): Promise<DecantWorkOrderRow> {
  return tx.decant_work_orders.update({
    where: { id: workOrderId },
    data: { status: "in_progress" },
  });
}

export interface MarkWorkOrderDoneInput {
  readonly wasteActual: number;
  readonly executedBy: string;
  readonly executedAt: Date;
}

export async function markWorkOrderDone(
  tx: TenantTx,
  workOrderId: string,
  input: MarkWorkOrderDoneInput,
): Promise<DecantWorkOrderRow> {
  return tx.decant_work_orders.update({
    where: { id: workOrderId },
    data: {
      status: "done",
      waste_actual: input.wasteActual,
      executed_by: input.executedBy,
      executed_at: input.executedAt,
    },
  });
}

/** La cola (RF-FRA-06): las órdenes sin ejecutar, con el lote de origen y su saldo. El orden compuesto es fijo del lado del servidor. */
export async function listQueueOrders(
  tx: TenantTx,
  status: "pending" | "in_progress" | undefined,
): Promise<QueueOrderRow[]> {
  return tx.decant_work_orders.findMany({
    where: { status: status ?? { in: ["pending", "in_progress"] } },
    include: QUEUE_INCLUDE,
    orderBy: [{ created_at: "asc" }, { id: "asc" }],
  });
}

// ---------------------------------------------------------------------
// Ledger — solo los tres tipos de movimiento de una ejecución (RN-FRA-03).
// ---------------------------------------------------------------------
export interface InsertDecantMovementInput {
  readonly tenantId: string;
  readonly lotId: string;
  readonly variantId: string;
  readonly qty: number;
  readonly uom: "unit" | "ml";
  readonly movementType: "decant_consumption" | "waste" | "bom_consumption";
  readonly totalCostPyg: bigint;
  readonly workOrderId: string;
  readonly createdBy: string;
  readonly note: string | null;
}

export async function insertDecantMovement(
  tx: TenantTx,
  input: InsertDecantMovementInput,
): Promise<bigint> {
  const row = await tx.inventory_movements.create({
    data: {
      tenant_id: input.tenantId,
      lot_id: input.lotId,
      variant_id: input.variantId,
      qty: input.qty,
      uom: input.uom,
      movement_type: input.movementType,
      total_cost_pyg: input.totalCostPyg,
      reference_type: "decant_work_order",
      reference_id: input.workOrderId,
      created_by: input.createdBy,
      note: input.note,
    },
    select: { id: true },
  });
  return row.id;
}

// ---------------------------------------------------------------------
// Cancelación — WP-C13c.
// ---------------------------------------------------------------------
/**
 * Bloquea, por `id` ascendente, las órdenes no canceladas de un pedido y las lee TODAS.
 * Las toma quien cancela el pedido (que ya tiene la fila del pedido): con más de
 * una, el orden ascendente es el que evita interbloquear contra otra cancelación del
 * mismo pedido (RN-RES-07). Las `done` vienen también: quien llama decide qué hace con
 * ellas (una ejecutada no se cancela y traba el pedido). Bajo RLS: las de otro tenant no
 * aparecen.
 *
 * `FOR UPDATE` solo bloquea las filas que la política de UPDATE deja escribir (0046,
 * WP-B18c), que para quien no tiene `inventory.decant:plan` ni `execute` es ninguna, y para
 * quien solo tiene `plan` excluye las `done`. La lectura de después NO se hace por los
 * `id` bloqueados sino por el pedido: la política de SELECT es por tenant, y una
 * ejecutada (que traba el pedido) o una abierta de alguien sin permiso (que da 403) tienen
 * que verse aunque no se hayan podido bloquear. Si se leyera por los bloqueados, cancelar
 * la venta pasaría de largo, en silencio, con órdenes colgadas.
 */
export async function lockNonCancelledOrdersOfSale(
  tx: TenantTx,
  tenantId: string,
  saleOrderId: string,
): Promise<DecantWorkOrderRow[]> {
  await tx.$queryRaw`
    SELECT w.id FROM app.decant_work_orders w
     WHERE w.sale_order_id = ${saleOrderId}::uuid
       AND w.tenant_id = ${tenantId}::uuid
       AND w.status <> 'cancelled'
     ORDER BY w.id
       FOR UPDATE OF w`;
  return tx.decant_work_orders.findMany({
    where: { tenant_id: tenantId, sale_order_id: saleOrderId, status: { not: "cancelled" } },
    orderBy: { id: "asc" },
  });
}

/**
 * `pending`/`in_progress` → `cancelled`, con la orden ya bloqueada. SQL crudo y no
 * `update()`: el disparador de la base (0045) que rechaza cancelar una orden con
 * movimientos en el ledger levanta un SQLSTATE 23514 que con el cliente tipado Prisma
 * no deja leer, y con `$executeRaw` sí (P2010 con el código en `meta`).
 */
export async function markWorkOrderCancelled(
  tx: TenantTx,
  workOrderId: string,
): Promise<DecantWorkOrderRow> {
  const updated = await tx.$executeRaw`
    UPDATE app.decant_work_orders SET status = 'cancelled'
     WHERE id = ${workOrderId}::uuid AND status IN ('pending', 'in_progress')`;
  if (updated !== 1) {
    // La fila está bloqueada y su estado verificado: no se puede perder, salvo un bug.
    throw new Error(`la orden ${workOrderId} no se pudo cancelar (filas afectadas: ${updated})`);
  }
  const row = await tx.decant_work_orders.findFirst({ where: { id: workOrderId } });
  if (!row) throw new Error(`la orden ${workOrderId} cancelada no se pudo releer`);
  return row;
}

// ---------------------------------------------------------------------
// Fondo no recuperable al agotar un frasco — WP-C13e, RN-LOT-04.
// ---------------------------------------------------------------------
/** `perfume_details.unusable_residue_ml` del producto, o `null` si no es un perfume. */
export async function findUnusableResidueMl(
  tx: TenantTx,
  productId: string,
): Promise<number | null> {
  const details = await tx.perfume_details.findFirst({
    where: { product_id: productId },
    select: { unusable_residue_ml: true },
  });
  return details ? details.unusable_residue_ml.toNumber() : null;
}

/** `reference_type` de la merma del fondo: el lote, no la orden (RN-FRA-04: la orden solo referencia lo que es su COGS). */
export const LOT_DEPLETION_REFERENCE = "lot_depletion";

export interface InsertResidueWriteOffInput {
  readonly tenantId: string;
  readonly lotId: string;
  readonly variantId: string;
  /** Negativo (una salida), en ml. */
  readonly qty: number;
  readonly totalCostPyg: bigint;
  readonly createdBy: string;
  readonly note: string;
}

/** El movimiento `waste` del fondo del frasco: append-only, atado al lote (no a la orden que lo agotó). */
export async function insertResidueWriteOff(
  tx: TenantTx,
  input: InsertResidueWriteOffInput,
): Promise<bigint> {
  const row = await tx.inventory_movements.create({
    data: {
      tenant_id: input.tenantId,
      lot_id: input.lotId,
      variant_id: input.variantId,
      qty: input.qty,
      uom: "ml",
      movement_type: "waste",
      total_cost_pyg: input.totalCostPyg,
      reference_type: LOT_DEPLETION_REFERENCE,
      reference_id: input.lotId,
      created_by: input.createdBy,
      note: input.note,
    },
    select: { id: true },
  });
  return row.id;
}

/**
 * Cierra el frasco: `open_for_decant` → `depleted`. Condicionado al estado, no solo al id:
 * si alguien ya lo cambió (no hay camino conocido), no se pisa en silencio.
 */
export async function markBulkLotDepleted(tx: TenantTx, lotId: string): Promise<boolean> {
  const updated = await tx.inventory_lots.updateMany({
    where: { id: lotId, status: "open_for_decant" },
    data: { status: "depleted" },
  });
  return updated.count === 1;
}

// ---------------------------------------------------------------------
// Ventas cobradas sin entrega (WP-C13i, RN-EST-03, RN-FRA-03).
// ---------------------------------------------------------------------
export interface UndeliveredDecantSaleRow {
  readonly sale_order_id: string;
  readonly sale_code: string;
  readonly sale_order_line_id: string;
  readonly variant_id: string;
  readonly sku: string;
  readonly product_name: string | null;
  readonly qty: string;
  readonly uom: "unit" | "ml";
  readonly cancelled_orders: number;
  readonly last_cancelled_work_order_id: string | null;
}

/**
 * Las líneas de decant bajo pedido de una venta `paid` sin una orden activa
 * (`app.v_sales_paid_undelivered`, 0048). La vista corre con los permisos de quien consulta
 * y exige `inventory.decant:plan` por dentro: sin él o sin contexto, cero filas. Sin costos.
 * La venta más antigua primero: el código (`VTA-AAAA-NNNN`) es correlativo (año, y número como
 * ENTERO: `10000` va después de `9999`), así que ordena por antigüedad sin exponer la fecha de la
 * venta, que el depósito no ve (revisión de #137). Es el orden de CREACIÓN del borrador (el código se asigna al crear), no el de cobro. Un código de otro formato va al final.
 */
export async function listUndeliveredDecantSales(
  tx: TenantTx,
  tenantId: string,
): Promise<UndeliveredDecantSaleRow[]> {
  return tx.$queryRaw<UndeliveredDecantSaleRow[]>`
    SELECT v.sale_order_id, v.sale_code, v.sale_order_line_id,
           v.variant_id, v.sku::text AS sku, v.product_name, trim_scale(v.qty)::text AS qty,
           v.uom::text AS uom, v.cancelled_orders, v.last_cancelled_work_order_id
      FROM app.v_sales_paid_undelivered v
     WHERE v.tenant_id = ${tenantId}::uuid
     ORDER BY substring(v.sale_code from '^VTA-([0-9]{4})-') ASC NULLS LAST,
              NULLIF(substring(v.sale_code from '-([0-9]{1,9})$'), '')::bigint ASC NULLS LAST,
              v.sale_code ASC, v.line_position ASC, v.sale_order_line_id ASC`;
}

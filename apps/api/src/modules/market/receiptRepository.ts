import type { Prisma } from "@joda/db";
import type { PoStatus } from "@joda/domain";
import type { TenantTx } from "../../db/withTenantTx.js";

// Acceso a datos de las recepciones de compra (WP-C15). Sin decisiones: las toma el servicio con
// `packages/domain/src/procurement/receipt.ts`. SQL crudo parametrizado (nunca `$queryRawUnsafe`)
// donde hace falta un `FOR UPDATE`, un cast o conservar el SQLSTATE para `hasSqlState`.
const RECEIPT_INCLUDE = {
  goods_receipt_lines: { orderBy: { id: "asc" as const } },
} as const;

export type ReceiptRow = Prisma.goods_receiptsGetPayload<{ include: typeof RECEIPT_INCLUDE }>;

// ---------------------------------------------------------------------
// Lecturas
//
// La recepción NO incluye su orden: el depósito lee recepciones pero no órdenes (RLS de
// `purchase_orders`), y un `include` de una relación obligatoria que RLS oculta rompe la lectura.
// La moneda se pide aparte, solo para quien arma el DTO administrativo.
// ---------------------------------------------------------------------
export const findReceipt = (tx: TenantTx, tenantId: string, id: string) =>
  tx.goods_receipts.findFirst({ where: { id, tenant_id: tenantId }, include: RECEIPT_INCLUDE });

export const listReceipts = (
  tx: TenantTx,
  input: {
    tenantId: string;
    cursor?: string;
    limit: number;
    purchaseOrderId?: string;
    status?: Prisma.Enumreceipt_statusFilter["equals"];
  },
) =>
  tx.goods_receipts.findMany({
    where: {
      tenant_id: input.tenantId,
      purchase_order_id: input.purchaseOrderId,
      status: input.status,
    },
    orderBy: [{ received_at: "desc" }, { id: "desc" }],
    ...(input.cursor && { cursor: { id: input.cursor }, skip: 1 }),
    take: input.limit + 1,
    include: RECEIPT_INCLUDE,
  });

/** La moneda de cada orden. Bajo RLS: solo quien tiene `market.purchase_order:read` las ve. */
export const findOrderCurrencies = (tx: TenantTx, tenantId: string, ids: readonly string[]) =>
  tx.$queryRaw<{ id: string; currency: "PYG" | "USD" | "BRL" | "ARS" }[]>`
    SELECT po.id, po.currency FROM app.purchase_orders po
     WHERE po.tenant_id = ${tenantId}::uuid AND po.id = ANY(${[...ids]}::uuid[])`;

/** Una fila por línea de la orden que el depósito recibe, sin precios (`receivable_order_lines`, 0050). */
export interface ReceivableLineRow {
  readonly order_id: string;
  readonly order_code: string;
  readonly order_status: PoStatus;
  readonly line_id: string;
  readonly variant_id: string;
  readonly uom: "unit" | "ml";
  readonly qty_ordered: Prisma.Decimal;
  readonly qty_received: Prisma.Decimal;
  readonly line_position: number;
}

export const findReceivableOrderLines = (tx: TenantTx, code: string) =>
  tx.$queryRaw<ReceivableLineRow[]>`
    SELECT f.order_id, f.order_code, f.order_status, f.line_id, f.variant_id, f.uom,
           f.qty_ordered, f.qty_received, f.line_position
      FROM app.receivable_order_lines(${code}::text) f
     ORDER BY f.line_position, f.line_id`;

export interface VariantRow {
  readonly id: string;
  readonly uom: "unit" | "ml";
  readonly is_serialized: boolean;
}

export const findVariants = (tx: TenantTx, tenantId: string, ids: readonly string[]) =>
  tx.$queryRaw<VariantRow[]>`
    SELECT v.id, v.uom, v.is_serialized
      FROM app.product_variants v
     WHERE v.tenant_id = ${tenantId}::uuid AND v.id = ANY(${[...ids]}::uuid[])`;

// ---------------------------------------------------------------------
// Borrador
// ---------------------------------------------------------------------
export interface InsertReceiptInput {
  readonly id: string;
  readonly tenantId: string;
  readonly purchaseOrderId: string;
  readonly code: string;
  readonly receivedAt: Date;
  readonly receivedBy: string;
  readonly notes: string | null;
}

/** El tipo de cambio queda nulo: lo fija quien contabiliza (0050). */
export const insertReceipt = (tx: TenantTx, input: InsertReceiptInput) =>
  tx.$executeRaw`
    INSERT INTO app.goods_receipts
      (id, tenant_id, purchase_order_id, code, status, received_at, received_by, notes)
    VALUES
      (${input.id}::uuid, ${input.tenantId}::uuid, ${input.purchaseOrderId}::uuid, ${input.code},
       'draft', ${input.receivedAt.toISOString()}::timestamptz, ${input.receivedBy}::uuid,
       ${input.notes})`;

export interface InsertReceiptLineInput {
  readonly id: string;
  readonly tenantId: string;
  readonly receiptId: string;
  readonly purchaseOrderLineId: string;
  readonly variantId: string;
  readonly qtyReceived: string;
  readonly uom: "unit" | "ml";
  readonly batchCode: string | null;
  readonly expiryAt: string | null;
  readonly serialNumbers: readonly string[];
}

/** Sin precio (`unit_price_minor` = 0): el depósito no lo conoce; lo copia la contabilización de la línea de la orden. */
export const insertReceiptLine = (tx: TenantTx, input: InsertReceiptLineInput) =>
  tx.$executeRaw`
    INSERT INTO app.goods_receipt_lines
      (id, tenant_id, goods_receipt_id, purchase_order_line_id, variant_id, qty_received, uom,
       unit_price_minor, batch_code, expiry_at, serial_numbers)
    VALUES
      (${input.id}::uuid, ${input.tenantId}::uuid, ${input.receiptId}::uuid,
       ${input.purchaseOrderLineId}::uuid, ${input.variantId}::uuid, ${input.qtyReceived}::numeric,
       ${input.uom}::app.uom, 0, ${input.batchCode}, ${input.expiryAt}::date,
       ${[...input.serialNumbers]}::text[])`;

/** `FOR UPDATE` de la recepción: la entidad del caso de uso se toma antes que las de stock (RN-RES-07). */
export async function lockReceipt(
  tx: TenantTx,
  tenantId: string,
  id: string,
): Promise<{ status: "draft" | "posted" | "cancelled"; purchase_order_id: string } | null> {
  const rows = await tx.$queryRaw<
    { status: "draft" | "posted" | "cancelled"; purchase_order_id: string }[]
  >`
    SELECT r.status, r.purchase_order_id FROM app.goods_receipts r
     WHERE r.id = ${id}::uuid AND r.tenant_id = ${tenantId}::uuid
       FOR UPDATE OF r`;
  return rows[0] ?? null;
}

export const cancelReceipt = (tx: TenantTx, tenantId: string, id: string) =>
  tx.$executeRaw`
    UPDATE app.goods_receipts SET status = 'cancelled'
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid AND status = 'draft'`;

// ---------------------------------------------------------------------
// Contabilización
// ---------------------------------------------------------------------
export interface PostingOrderRow {
  readonly id: string;
  readonly status: PoStatus;
  readonly currency: "PYG" | "USD" | "BRL" | "ARS";
}

/**
 * La orden, con `FOR NO KEY UPDATE`, después de la recepción. Con RLS: exige `market.purchase_order:read`.
 * No `FOR UPDATE`: contabilizar solo actualiza columnas que no son clave, y `FOR UPDATE` choca con el
 * `KEY SHARE` que toma la FK de quien carga un borrador (que ya tiene las variantes). Con `FOR NO KEY
 * UPDATE` dos contabilizaciones de la misma orden se siguen excluyendo, y `transitionOrder` también.
 */
export async function lockPostingOrder(
  tx: TenantTx,
  tenantId: string,
  id: string,
): Promise<PostingOrderRow | null> {
  const rows = await tx.$queryRaw<PostingOrderRow[]>`
    SELECT po.id, po.status, po.currency FROM app.purchase_orders po
     WHERE po.id = ${id}::uuid AND po.tenant_id = ${tenantId}::uuid
       FOR NO KEY UPDATE OF po`;
  return rows[0] ?? null;
}

export interface PostingLineRow {
  readonly id: string;
  readonly purchase_order_line_id: string;
  readonly variant_id: string;
  readonly qty_received: Prisma.Decimal;
  readonly uom: "unit" | "ml";
  readonly batch_code: string | null;
  readonly expiry_at: Date | null;
  readonly serial_numbers: string[];
  readonly po_qty_ordered: Prisma.Decimal;
  readonly po_qty_received: Prisma.Decimal;
  readonly po_unit_price_minor: bigint;
  readonly po_uom: "unit" | "ml";
  readonly po_variant_id: string;
}

/**
 * Las líneas de la recepción con su línea de la orden, TOMANDO las de la orden (`FOR NO KEY
 * UPDATE OF pl`, por lo mismo que la orden) por posición e id. Van antes que las variantes: la orden y lo suyo son la entidad del caso
 * de uso.
 */
export const lockPostingLines = (tx: TenantTx, tenantId: string, receiptId: string) =>
  tx.$queryRaw<PostingLineRow[]>`
    SELECT rl.id, rl.purchase_order_line_id, rl.variant_id, rl.qty_received, rl.uom, rl.batch_code,
           rl.expiry_at, rl.serial_numbers,
           pl.qty_ordered AS po_qty_ordered, pl.qty_received AS po_qty_received,
           pl.unit_price_minor AS po_unit_price_minor, pl.uom AS po_uom,
           pl.variant_id AS po_variant_id
      FROM app.goods_receipt_lines rl
      JOIN app.purchase_order_lines pl ON pl.id = rl.purchase_order_line_id
     WHERE rl.goods_receipt_id = ${receiptId}::uuid AND rl.tenant_id = ${tenantId}::uuid
     ORDER BY pl.position, rl.id
       FOR NO KEY UPDATE OF pl`;

/** Todas las líneas de la orden después de sumar lo recibido, para decidir si queda `received`. */
export const listOrderLineQuantities = (tx: TenantTx, tenantId: string, orderId: string) =>
  tx.$queryRaw<{ qty_ordered: Prisma.Decimal; qty_received: Prisma.Decimal; uom: "unit" | "ml" }[]>`
    SELECT pl.qty_ordered, pl.qty_received, pl.uom FROM app.purchase_order_lines pl
      JOIN app.purchase_orders po ON po.id = pl.purchase_order_id
     WHERE po.id = ${orderId}::uuid AND po.tenant_id = ${tenantId}::uuid`;

/** Números de serie que ya existen en el tenant (RN-SER-01), para decir cuáles chocan. */
export async function findExistingSerials(
  tx: TenantTx,
  tenantId: string,
  serials: readonly string[],
): Promise<string[]> {
  if (serials.length === 0) return [];
  const rows = await tx.$queryRaw<{ serial_number: string }[]>`
    SELECT u.serial_number FROM app.serialized_units u
     WHERE u.tenant_id = ${tenantId}::uuid AND u.serial_number = ANY(${[...serials]}::text[])
     ORDER BY u.serial_number`;
  return rows.map((row) => row.serial_number);
}

export interface InsertReceiptLotInput {
  readonly id: string;
  readonly tenantId: string;
  readonly variantId: string;
  readonly lotCode: string;
  readonly batchCode: string | null;
  readonly qtyInitial: string;
  readonly uom: "unit" | "ml";
  readonly unitCostMinor: bigint;
  readonly currency: string;
  readonly fxRateToPyg: string;
  readonly landedCostPyg: bigint;
  readonly unitLandedCostPyg: bigint;
  readonly receiptLineId: string;
  readonly expiryAt: Date | null;
  readonly receivedAt: Date;
}

/**
 * El lote nace con su unidad de medida para siempre (RN-LOT-01) y con el costo puesto de la línea.
 * Sin `RETURNING`: quien contabiliza no necesita leer el lote para crearlo (la lectura exige
 * `inventory.stock:read`) y el id lo trae el servicio.
 */
export const insertReceiptLot = (tx: TenantTx, input: InsertReceiptLotInput) =>
  tx.$executeRaw`
    INSERT INTO app.inventory_lots
      (id, tenant_id, variant_id, lot_code, batch_code, qty_initial, uom, unit_cost_minor, currency,
       fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg, goods_receipt_line_id, expiry_at,
       received_at)
    VALUES
      (${input.id}::uuid, ${input.tenantId}::uuid, ${input.variantId}::uuid, ${input.lotCode},
       ${input.batchCode}, ${input.qtyInitial}::numeric, ${input.uom}::app.uom,
       ${input.unitCostMinor}::bigint, ${input.currency}::app.currency_code,
       ${input.fxRateToPyg}::numeric, ${input.landedCostPyg}::bigint,
       ${input.unitLandedCostPyg}::bigint, ${input.receiptLineId}::uuid,
       ${input.expiryAt ? input.expiryAt.toISOString().slice(0, 10) : null}::date,
       ${input.receivedAt.toISOString()}::timestamptz)`;

export interface InsertReceiptSerialsInput {
  readonly tenantId: string;
  readonly variantId: string;
  readonly lotId: string;
  readonly ids: readonly string[];
  readonly serialNumbers: readonly string[];
}

/** Una unidad por serial. `ON CONFLICT DO NOTHING`: el servicio compara las filas insertadas con las pedidas. */
export const insertReceiptSerials = (tx: TenantTx, input: InsertReceiptSerialsInput) =>
  tx.$executeRaw`
    INSERT INTO app.serialized_units (id, tenant_id, variant_id, lot_id, serial_number)
    SELECT u.id, ${input.tenantId}::uuid, ${input.variantId}::uuid, ${input.lotId}::uuid, u.serial
      FROM unnest(${[...input.ids]}::uuid[], ${[...input.serialNumbers]}::text[]) AS u(id, serial)
    ON CONFLICT DO NOTHING`;

export interface InsertReceiptMovementInput {
  readonly tenantId: string;
  readonly lotId: string;
  readonly variantId: string;
  readonly qty: string;
  readonly uom: "unit" | "ml";
  readonly totalCostPyg: bigint;
  readonly receiptId: string;
  readonly occurredAt: Date;
  readonly createdBy: string;
  readonly note: string;
}

/**
 * La entrada al ledger de una recepción: `purchase_receipt`, positiva, con el costo puesto de la
 * línea. Una entrada no consume capas de costo (`movement_cost_allocations` es de las salidas): su
 * capa es el propio lote, con `unit_landed_cost_pyg`.
 */
export const insertReceiptMovement = (tx: TenantTx, input: InsertReceiptMovementInput) =>
  tx.$executeRaw`
    INSERT INTO app.inventory_movements
      (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reference_type,
       reference_id, occurred_at, created_by, note)
    VALUES
      (${input.tenantId}::uuid, ${input.lotId}::uuid, ${input.variantId}::uuid,
       ${input.qty}::numeric, ${input.uom}::app.uom, 'purchase_receipt',
       ${input.totalCostPyg}::bigint, 'goods_receipt', ${input.receiptId}::uuid,
       ${input.occurredAt.toISOString()}::timestamptz, ${input.createdBy}::uuid, ${input.note})`;

export interface UpdateReceiptLinePostedInput {
  readonly id: string;
  readonly tenantId: string;
  readonly unitPriceMinor: bigint;
  readonly allocatedFreightPyg: bigint;
  readonly lotId: string;
}

export const updateReceiptLinePosted = (tx: TenantTx, input: UpdateReceiptLinePostedInput) =>
  tx.$executeRaw`
    UPDATE app.goods_receipt_lines
       SET unit_price_minor = ${input.unitPriceMinor}::bigint,
           allocated_freight_pyg = ${input.allocatedFreightPyg}::bigint,
           lot_id = ${input.lotId}::uuid
     WHERE id = ${input.id}::uuid AND tenant_id = ${input.tenantId}::uuid`;

export const addPurchaseOrderLineReceived = (
  tx: TenantTx,
  tenantId: string,
  lineId: string,
  qty: string,
) =>
  tx.$executeRaw`
    UPDATE app.purchase_order_lines SET qty_received = qty_received + ${qty}::numeric
     WHERE id = ${lineId}::uuid
       AND purchase_order_id IN (SELECT id FROM app.purchase_orders WHERE tenant_id = ${tenantId}::uuid)`;

export interface PostReceiptHeaderInput {
  readonly id: string;
  readonly tenantId: string;
  readonly fxRateToPyg: string;
  readonly freightMinor: bigint;
  readonly customsMinor: bigint;
  readonly otherCostsMinor: bigint;
  readonly freightMethod: "by_value" | "by_unit" | "manual";
  readonly postedAt: Date;
}

/** Lo último que se escribe: las líneas y los lotes se completan con la recepción todavía en borrador (0050). */
export const postReceiptHeader = (tx: TenantTx, input: PostReceiptHeaderInput) =>
  tx.$executeRaw`
    UPDATE app.goods_receipts
       SET status = 'posted', posted_at = ${input.postedAt.toISOString()}::timestamptz,
           fx_rate_to_pyg = ${input.fxRateToPyg}::numeric, freight_minor = ${input.freightMinor}::bigint,
           customs_minor = ${input.customsMinor}::bigint,
           other_costs_minor = ${input.otherCostsMinor}::bigint,
           freight_method = ${input.freightMethod}::app.freight_allocation_method
     WHERE id = ${input.id}::uuid AND tenant_id = ${input.tenantId}::uuid AND status = 'draft'`;

export const findPostingRule = (tx: TenantTx, tenantId: string, code: string) =>
  tx.posting_rules.findFirst({
    where: { tenant_id: tenantId, code },
    select: { is_enabled: true },
  });

export const insertUnpostedEvent = (
  tx: TenantTx,
  data: {
    tenantId: string;
    eventCode: string;
    sourceType: string;
    sourceId: string;
    payload: Prisma.InputJsonValue;
    reason: "rule_missing" | "rule_disabled" | "error";
    occurredAt: Date;
  },
) =>
  // `createMany` y no `create`: sin `RETURNING`. Desde 0053 (WP-B11g) la bandeja la lee solo
  // `accounting.journal:read` (trae costos), y quien escribe el hecho puede no tenerlo no la lee.
  tx.unposted_events.createMany({
    data: [
      {
        tenant_id: data.tenantId,
        event_code: data.eventCode,
        source_type: data.sourceType,
        source_id: data.sourceId,
        payload: data.payload,
        reason: data.reason,
        occurred_at: data.occurredAt,
      },
    ],
  });

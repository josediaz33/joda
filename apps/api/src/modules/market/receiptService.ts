import {
  DEFAULT_PAGE_SIZE,
  type CreateReceiptDraftInput,
  type GoodsReceiptDto,
  type PostReceiptInput,
  type ReceiptDraftDto,
  type ReceivableOrderDto,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import {
  checkReceiptQuantities,
  checkReceiptSerials,
  costReceipt,
  orderStatusAfterReceipt,
  Quantity,
  receiptAccountingEvent,
  transitionPurchaseOrder,
  unpostedReasonForRule,
  type Clock,
  type IdGenerator,
  type ReceiptCostLine,
  type ReceiptCostingError,
  type ReceiptQuantityError,
  type ReceiptSerialsError,
} from "@joda/domain";
import { recordAuditEntry } from "../../db/audit.js";
import { decodeCursor, encodeCursor } from "../../db/cursor.js";
import { lockVariantsThenLots, shareLockVariantsAscending } from "../../db/stockLocks.js";
import {
  withIdempotentTx,
  type IdempotencyRequest,
  type IdempotentEffectResult,
} from "../../db/withIdempotentTx.js";
import { withTenantTx, type TenantTx } from "../../db/withTenantTx.js";
import { appError, hasSqlState, toTRPCError } from "../../middleware/errorMapper.js";
import * as orderRepo from "./repository.js";
import { toGoodsReceipt, toReceiptDraft, toReceivableOrder } from "./receiptMappers.js";
import * as repo from "./receiptRepository.js";
import type { MarketContext } from "./service.js";

/** Lo que el servicio necesita del entorno y no puede leer solo (`.claude/rules/domain.md`). */
export interface ReceiptServiceDeps {
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
}

const NOT_FOUND = appError("NOT_FOUND", 404, "No encontrado.");
const INSUFFICIENT_PERMISSION = appError(
  "FORBIDDEN_INSUFFICIENT_PERMISSION",
  403,
  "No tenés permiso para realizar esta acción.",
);
const INVALID_CURSOR = appError(
  "VALIDATION_INVALID_CURSOR",
  400,
  "El cursor de paginación no es válido.",
);
const RECEIVABLE_STATUSES = ["sent", "partially_received"] as const;

function cursorId(cursor: string | undefined): string | undefined {
  if (!cursor) return undefined;
  const id = decodeCursor(cursor);
  if (!id) throw toTRPCError(INVALID_CURSOR);
  return id;
}

function toQuantity(uom: "unit" | "ml", value: number): Quantity {
  return uom === "unit" ? Quantity.units(value) : Quantity.ml(value);
}

/** Una cantidad en unidades es entera; la base no lo distingue de un ml hasta que `Quantity.units` explota. */
function isValidQuantityFor(uom: "unit" | "ml", value: string): boolean {
  return uom === "ml" || /^\d+$/.test(value);
}

async function audit(
  tx: TenantTx,
  ctx: MarketContext,
  action: string,
  entityId: string,
  before: Record<string, string | number | boolean | null> | null,
  after: Record<string, string | number | boolean | null> | null,
) {
  await recordAuditEntry(tx, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    audience: ctx.audience,
    action,
    entity: "goods_receipts",
    entityId,
    before,
    after,
    ip: ctx.auditMeta.ip,
    userAgent: ctx.auditMeta.userAgent,
    requestId: ctx.auditMeta.requestId,
  });
}

// ---------------------------------------------------------------------
// Errores del dominio → errores de la API, en español y sin texto de la base.
// ---------------------------------------------------------------------
function quantityError(error: ReceiptQuantityError) {
  switch (error.code) {
    case "DUPLICATE_LINE":
      return appError(
        "VALIDATION_RECEIPT_DUPLICATE_LINE",
        400,
        "Una línea de la orden aparece más de una vez en la recepción.",
        { lineId: error.lineId },
      );
    case "NON_POSITIVE_QUANTITY":
      return appError(
        "VALIDATION_RECEIPT_QUANTITY",
        400,
        "La cantidad recibida tiene que ser mayor que cero.",
        { lineId: error.lineId },
      );
    case "OVER_RECEIPT":
      return appError(
        "CONFLICT_RECEIPT_OVER_ORDERED",
        409,
        `No se puede recibir más de lo pedido: falta recibir ${error.pending.value} y se intentó recibir ${error.receiving.value}.`,
        {
          lineId: error.lineId,
          pending: String(error.pending.value),
          receiving: String(error.receiving.value),
        },
      );
  }
}

function serialsError(error: ReceiptSerialsError, lineId: string) {
  switch (error.code) {
    case "SERIALS_NOT_ALLOWED":
      return appError(
        "CONFLICT_VARIANT_NOT_SERIALIZED",
        409,
        "La variante de esta línea no es serializada: no lleva números de serie.",
        { lineId },
      );
    case "DUPLICATE_SERIAL":
      return appError(
        "VALIDATION_RECEIPT_DUPLICATE_SERIAL",
        400,
        `El número de serie ${error.serialNumber} está repetido en la línea.`,
        { lineId },
      );
    case "SERIAL_COUNT_MISMATCH":
      return appError(
        "CONFLICT_RECEIPT_SERIALS",
        409,
        `Cargá un número de serie por unidad: la línea recibe ${error.expected} y tiene ${error.actual}.`,
        { lineId, expected: error.expected, actual: error.actual },
      );
  }
}

function costingError(error: ReceiptCostingError) {
  switch (error.code) {
    case "ZERO_TOTAL_WEIGHT":
      return appError(
        "CONFLICT_RECEIPT_ALLOCATION",
        409,
        "Con ese método no hay sobre qué prorratear los gastos: todas las líneas valen cero.",
      );
    case "LINE_UOM_MISMATCH":
      return appError(
        "CONFLICT_RECEIPT_ALLOCATION",
        409,
        "No se puede prorratear por cantidad una recepción con líneas en unidades y en ml: usá otro método.",
        { lineId: error.lineId },
      );
    case "MANUAL_SUM_MISMATCH":
      return appError(
        "CONFLICT_RECEIPT_ALLOCATION",
        409,
        "Los gastos fijados por línea no suman el total de gastos de la recepción.",
        { expected: error.expected.minor.toString(), actual: error.actual.minor.toString() },
      );
    case "MISSING_MANUAL_AMOUNT":
      return appError(
        "VALIDATION_RECEIPT_MANUAL_EXPENSES",
        400,
        "Con el método manual hay que fijar los gastos de cada línea.",
        { lineId: error.lineId },
      );
    case "MISSING_VOLUME":
    case "EMPTY_LINES":
    case "LINE_CURRENCY_MISMATCH":
      return appError(
        "CONFLICT_RECEIPT_ALLOCATION",
        409,
        "No se pueden prorratear los gastos de esta recepción.",
      );
  }
}

// ---------------------------------------------------------------------
// Depósito: la orden que recibe y el borrador (sin precios).
// ---------------------------------------------------------------------
export async function getReceivableOrder(
  db: PrismaClient,
  ctx: MarketContext,
  code: string,
): Promise<ReceivableOrderDto> {
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await repo.findReceivableOrderLines(tx, code);
    if (rows.length === 0) throw toTRPCError(NOT_FOUND);
    return toReceivableOrder(rows);
  });
}

export async function createReceiptDraft(
  db: PrismaClient,
  ctx: MarketContext,
  deps: ReceiptServiceDeps,
  input: CreateReceiptDraftInput,
): Promise<ReceiptDraftDto> {
  return withTenantTx(db, ctx, async (tx) => {
    // El depósito no lee la orden (RLS): la ve por la función sin precios (0050).
    const orderRows = await repo.findReceivableOrderLines(tx, input.orderCode);
    if (orderRows.length === 0) throw toTRPCError(NOT_FOUND);
    const order = orderRows[0]!;
    // `receivable_order_lines` ya filtra a las órdenes enviadas o parcialmente recibidas: una de otro
    // estado no llega acá (404). El estado se vuelve a verificar al contabilizar, con la orden tomada.
    const orderLines = new Map(orderRows.map((row) => [row.line_id, row]));
    for (const line of input.lines) {
      const orderLine = orderLines.get(line.purchaseOrderLineId);
      if (!orderLine) {
        throw toTRPCError(
          appError(
            "VALIDATION_RECEIPT_LINE_NOT_IN_ORDER",
            400,
            "Una línea de la recepción no es de esta orden.",
            { lineId: line.purchaseOrderLineId },
          ),
        );
      }
      if (!isValidQuantityFor(orderLine.uom, line.qtyReceived)) {
        throw toTRPCError(
          appError(
            "VALIDATION_LINE_UOM",
            400,
            "Una cantidad en unidades tiene que ser un número entero.",
            { lineId: line.purchaseOrderLineId },
          ),
        );
      }
    }

    const quantities = checkReceiptQuantities(
      input.lines.map((line) => {
        const orderLine = orderLines.get(line.purchaseOrderLineId)!;
        return {
          lineId: line.purchaseOrderLineId,
          ordered: toQuantity(orderLine.uom, orderLine.qty_ordered.toNumber()),
          alreadyReceived: toQuantity(orderLine.uom, orderLine.qty_received.toNumber()),
          receiving: toQuantity(orderLine.uom, Number(line.qtyReceived)),
        };
      }),
    );
    if (!quantities.ok) throw toTRPCError(quantityError(quantities.error));

    const variants = new Map(
      (
        await repo.findVariants(tx, ctx.tenantId, [
          ...new Set(
            input.lines.map((line) => orderLines.get(line.purchaseOrderLineId)!.variant_id),
          ),
        ])
      ).map((variant) => [variant.id, variant]),
    );
    for (const line of input.lines) {
      const orderLine = orderLines.get(line.purchaseOrderLineId)!;
      const serials = checkReceiptSerials({
        variantIsSerialized: variants.get(orderLine.variant_id)?.is_serialized ?? false,
        qty: toQuantity(orderLine.uom, Number(line.qtyReceived)),
        serialNumbers: line.serialNumbers ?? [],
        stage: "draft",
      });
      if (!serials.ok) throw toTRPCError(serialsError(serials.error, line.purchaseOrderLineId));
    }

    // Las líneas referencian varias variantes y la FK toma KEY SHARE sobre cada una en el orden
    // de las filas: contra quien decide sobre stock (FOR UPDATE ascendente, RN-RES-07) eso puede
    // interbloquearse. Se toman antes, ascendentes.
    await shareLockVariantsAscending(
      tx,
      ctx.tenantId,
      input.lines.map((line) => orderLines.get(line.purchaseOrderLineId)!.variant_id),
    );

    const receiptId = deps.idGenerator.next();
    try {
      await repo.insertReceipt(tx, {
        id: receiptId,
        tenantId: ctx.tenantId,
        purchaseOrderId: order.order_id,
        code: input.code,
        receivedAt: deps.clock.now(),
        receivedBy: ctx.userId,
        notes: input.notes ?? null,
      });
    } catch (error) {
      if (hasSqlState(error, "23505")) {
        throw toTRPCError(
          appError("CONFLICT_RECEIPT_CODE_EXISTS", 409, "Ya existe una recepción con ese código."),
        );
      }
      throw error;
    }
    for (const line of input.lines) {
      const orderLine = orderLines.get(line.purchaseOrderLineId)!;
      await repo.insertReceiptLine(tx, {
        id: deps.idGenerator.next(),
        tenantId: ctx.tenantId,
        receiptId,
        purchaseOrderLineId: line.purchaseOrderLineId,
        variantId: orderLine.variant_id,
        qtyReceived: line.qtyReceived,
        uom: orderLine.uom,
        batchCode: line.batchCode ?? null,
        expiryAt: line.expiryAt ?? null,
        serialNumbers: line.serialNumbers ?? [],
      });
    }
    await audit(tx, ctx, "market.receipt.create", receiptId, null, {
      status: "draft",
      code: input.code,
      purchaseOrderId: order.order_id,
      lineCount: input.lines.length,
    });
    const row = await repo.findReceipt(tx, ctx.tenantId, receiptId);
    if (!row) throw new Error("recepción recién creada no se pudo releer");
    return toReceiptDraft(row);
  });
}

export async function listReceiptDrafts(
  db: PrismaClient,
  ctx: MarketContext,
  input: { cursor?: string; limit?: number },
) {
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  const cursor = cursorId(input.cursor);
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await repo.listReceipts(tx, {
      tenantId: ctx.tenantId,
      limit,
      status: "draft",
      ...(cursor !== undefined && { cursor }),
    });
    const selected = rows.slice(0, limit);
    return {
      items: selected.map(toReceiptDraft),
      nextCursor: rows.length > limit ? encodeCursor(selected.at(-1)!.id) : null,
    };
  });
}

export async function cancelReceiptDraft(
  db: PrismaClient,
  ctx: MarketContext,
  input: { id: string; reason?: string | null | undefined },
): Promise<ReceiptDraftDto> {
  return withTenantTx(db, ctx, async (tx) => {
    const locked = await repo.lockReceipt(tx, ctx.tenantId, input.id);
    if (!locked) throw toTRPCError(NOT_FOUND);
    if (locked.status !== "draft") {
      throw toTRPCError(
        appError(
          "CONFLICT_RECEIPT_NOT_DRAFT",
          409,
          "Solo se puede cancelar una recepción en borrador.",
          { status: locked.status },
        ),
      );
    }
    // RLS puede ocultar la fila al UPDATE aunque se haya leído: sin una fila afectada no hay efecto.
    if ((await repo.cancelReceipt(tx, ctx.tenantId, input.id)) !== 1) {
      throw toTRPCError(INSUFFICIENT_PERMISSION);
    }
    await audit(
      tx,
      ctx,
      "market.receipt.cancel",
      input.id,
      { status: "draft" },
      { status: "cancelled", reason: input.reason ?? null },
    );
    const row = await repo.findReceipt(tx, ctx.tenantId, input.id);
    if (!row) throw new Error("recepción cancelada no se pudo releer");
    return toReceiptDraft(row);
  });
}

// ---------------------------------------------------------------------
// Administrativo: lectura con costos.
// ---------------------------------------------------------------------
async function toAdminReceipts(
  tx: TenantTx,
  tenantId: string,
  rows: readonly repo.ReceiptRow[],
): Promise<GoodsReceiptDto[]> {
  const currencies = new Map(
    (
      await repo.findOrderCurrencies(tx, tenantId, [
        ...new Set(rows.map((row) => row.purchase_order_id)),
      ])
    ).map((order) => [order.id, order.currency]),
  );
  return rows.map((row) => {
    const currency = currencies.get(row.purchase_order_id);
    // Sin la orden visible (`market.purchase_order:read`) no se arma el DTO con costos.
    if (!currency) throw toTRPCError(NOT_FOUND);
    return toGoodsReceipt(row, currency);
  });
}

export async function getGoodsReceipt(
  db: PrismaClient,
  ctx: MarketContext,
  id: string,
): Promise<GoodsReceiptDto> {
  return withTenantTx(db, ctx, async (tx) => {
    const row = await repo.findReceipt(tx, ctx.tenantId, id);
    if (!row) throw toTRPCError(NOT_FOUND);
    return (await toAdminReceipts(tx, ctx.tenantId, [row]))[0]!;
  });
}

export async function listGoodsReceipts(
  db: PrismaClient,
  ctx: MarketContext,
  input: {
    cursor?: string;
    limit?: number;
    purchaseOrderId?: string;
    status?: "draft" | "posted" | "cancelled";
  },
) {
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  const cursor = cursorId(input.cursor);
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await repo.listReceipts(tx, {
      tenantId: ctx.tenantId,
      limit,
      ...(cursor !== undefined && { cursor }),
      ...(input.purchaseOrderId !== undefined && { purchaseOrderId: input.purchaseOrderId }),
      ...(input.status !== undefined && { status: input.status }),
    });
    const selected = rows.slice(0, limit);
    return {
      items: await toAdminReceipts(tx, ctx.tenantId, selected),
      nextCursor: rows.length > limit ? encodeCursor(selected.at(-1)!.id) : null,
    };
  });
}

// ---------------------------------------------------------------------
// Contabilizar (RF-MKT-05…07, RN-REC-01…04).
// ---------------------------------------------------------------------
/**
 * Contabiliza una recepción en borrador: reparte los gastos, crea un lote por línea con su costo
 * puesto, las unidades serializadas, la entrada al ledger, suma lo recibido a la orden y la mueve
 * de estado, todo en UNA transacción. Irreversible: acepta `Idempotency-Key` (§5).
 *
 * **Orden de bloqueo** (RN-RES-07): la recepción, la orden y sus líneas (la entidad del caso de
 * uso) y después las variantes por `id` ascendente en una sola sentencia. Los lotes nacen acá, así
 * que nadie más los tiene: no hay lotes que bloquear. Las unidades se registran DESPUÉS de crear su
 * lote, con la variante ya bloqueada (el disparador de 0047 toma `FOR SHARE` sobre ella).
 *
 * `canRead`: la contabilización exige `market.purchase_order:read` además de `:receive` (el
 * depósito carga el borrador y no ve precios, así que no contabiliza). Va por parámetro porque
 * `meta.permission` es uno solo (docs/api-conventions.md §9.3).
 */
export async function postReceipt(
  db: PrismaClient,
  ctx: MarketContext,
  deps: ReceiptServiceDeps,
  input: PostReceiptInput,
  canRead: boolean,
  idempotency: IdempotencyRequest | null,
): Promise<GoodsReceiptDto> {
  if (!canRead) throw toTRPCError(INSUFFICIENT_PERMISSION);

  const { result } = await withIdempotentTx(
    db,
    ctx,
    idempotency,
    async (tx): Promise<IdempotentEffectResult<GoodsReceiptDto>> => {
      const locked = await repo.lockReceipt(tx, ctx.tenantId, input.id);
      if (!locked) throw toTRPCError(NOT_FOUND);
      if (locked.status !== "draft") {
        throw toTRPCError(
          appError(
            "CONFLICT_RECEIPT_NOT_DRAFT",
            409,
            "La recepción ya fue contabilizada o cancelada.",
            { status: locked.status },
          ),
        );
      }
      const order = await repo.lockPostingOrder(tx, ctx.tenantId, locked.purchase_order_id);
      if (!order) throw toTRPCError(NOT_FOUND);
      if (!(RECEIVABLE_STATUSES as readonly string[]).includes(order.status)) {
        throw toTRPCError(
          appError(
            "CONFLICT_ORDER_NOT_RECEIVABLE",
            409,
            "La orden no está enviada: solo se recibe una orden enviada o parcialmente recibida.",
            { status: order.status },
          ),
        );
      }
      const lines = await repo.lockPostingLines(tx, ctx.tenantId, input.id);
      if (lines.length === 0) {
        throw toTRPCError(appError("CONFLICT_RECEIPT_EMPTY", 409, "La recepción no tiene líneas."));
      }

      // RN-RES-07: las variantes de todas las líneas, ascendentes y en una sola llamada.
      await lockVariantsThenLots(tx, ctx.tenantId, {
        variantIds: lines.map((line) => line.variant_id),
      });
      const variants = new Map(
        (
          await repo.findVariants(tx, ctx.tenantId, [...new Set(lines.map((l) => l.variant_id))])
        ).map((variant) => [variant.id, variant]),
      );

      // Cantidades: nunca más de lo pedido, contra lo recibido a ESTA hora (con la orden tomada).
      const quantities = checkReceiptQuantities(
        lines.map((line) => ({
          lineId: line.purchase_order_line_id,
          ordered: toQuantity(line.po_uom, line.po_qty_ordered.toNumber()),
          alreadyReceived: toQuantity(line.po_uom, line.po_qty_received.toNumber()),
          receiving: toQuantity(line.uom, line.qty_received.toNumber()),
        })),
      );
      if (!quantities.ok) throw toTRPCError(quantityError(quantities.error));

      // Seriales: uno por unidad en una variante serializada, ninguno en las demás.
      for (const line of lines) {
        // La API arma la línea con la variante de la orden; esto cubre una línea cargada por otro camino.
        if (line.variant_id !== line.po_variant_id) {
          throw toTRPCError(
            appError(
              "CONFLICT_RECEIPT_LINE_VARIANT",
              409,
              "La variante de una línea de la recepción no es la de la línea de la orden.",
              { lineId: line.id },
            ),
          );
        }
        if (line.uom !== line.po_uom) {
          throw toTRPCError(
            appError(
              "VALIDATION_LINE_UOM",
              400,
              "La unidad de una línea no coincide con la de la orden.",
              { lineId: line.id },
            ),
          );
        }
        const serials = checkReceiptSerials({
          variantIsSerialized: variants.get(line.variant_id)?.is_serialized ?? false,
          qty: toQuantity(line.uom, line.qty_received.toNumber()),
          serialNumbers: line.serial_numbers,
          stage: "post",
        });
        if (!serials.ok) throw toTRPCError(serialsError(serials.error, line.id));
      }
      const allSerials = lines.flatMap((line) => line.serial_numbers);
      if (new Set(allSerials).size !== allSerials.length) {
        throw toTRPCError(
          appError(
            "VALIDATION_RECEIPT_DUPLICATE_SERIAL",
            400,
            "Un número de serie está repetido entre las líneas de la recepción.",
          ),
        );
      }
      const existing = await repo.findExistingSerials(tx, ctx.tenantId, allSerials);
      if (existing.length > 0) throw toTRPCError(serialDuplicateError(existing));

      // Costeo (RN-REC-02): gastos de ESTA recepción, tipo de cambio real.
      const fxRateToPyg = Number(input.fxRateToPyg);
      if (order.currency === "PYG" && fxRateToPyg !== 1) {
        throw toTRPCError(
          appError(
            "VALIDATION_FX_FOR_PYG",
            400,
            "Una orden en guaraníes se recibe con tipo de cambio 1.",
          ),
        );
      }
      const method = input.freightMethod ?? "by_value";
      const manual = new Map(input.manualExpenses?.map((m) => [m.lineId, BigInt(m.amountMinor)]));
      if (input.manualExpenses !== undefined) {
        const known = new Set(lines.map((line) => line.id));
        if (method !== "manual" || input.manualExpenses.some((m) => !known.has(m.lineId))) {
          throw toTRPCError(
            appError(
              "VALIDATION_RECEIPT_MANUAL_EXPENSES",
              400,
              "Los gastos por línea solo se aceptan con el método manual y para líneas de la recepción.",
            ),
          );
        }
      }
      const costLines: ReceiptCostLine[] = lines.map((line) => ({
        id: line.id,
        qty: toQuantity(line.uom, line.qty_received.toNumber()),
        unitPriceMinor: line.po_unit_price_minor,
        ...(manual.has(line.id) && { manualAmountMinor: manual.get(line.id)! }),
      }));
      const freightMinor = BigInt(input.freightMinor ?? "0");
      const customsMinor = BigInt(input.customsMinor ?? "0");
      const otherCostsMinor = BigInt(input.otherCostsMinor ?? "0");
      const costing = costReceipt({
        currency: order.currency,
        fxRateToPyg,
        freightMinor,
        customsMinor,
        otherCostsMinor,
        method,
        lines: costLines,
      });
      if (!costing.ok) throw toTRPCError(costingError(costing.error));
      const costByLine = new Map(costing.value.lines.map((cost) => [cost.lineId, cost]));

      const receipt = await repo.findReceipt(tx, ctx.tenantId, input.id);
      if (!receipt) throw toTRPCError(NOT_FOUND);
      const now = deps.clock.now();

      // Escribir: lote → unidades → línea → movimiento → orden, línea por línea.
      for (const [index, line] of lines.entries()) {
        const cost = costByLine.get(line.id)!;
        const lotId = deps.idGenerator.next();
        const qty = line.qty_received.toFixed();
        await repo.insertReceiptLot(tx, {
          id: lotId,
          tenantId: ctx.tenantId,
          variantId: line.variant_id,
          lotCode: `${receipt.code}-${index + 1}`,
          batchCode: line.batch_code,
          qtyInitial: qty,
          uom: line.uom,
          unitCostMinor: line.po_unit_price_minor,
          currency: order.currency,
          fxRateToPyg: input.fxRateToPyg,
          landedCostPyg: cost.landedCostPyg.minor,
          unitLandedCostPyg: cost.unitLandedCostPyg.minor,
          receiptLineId: line.id,
          expiryAt: line.expiry_at,
          receivedAt: receipt.received_at,
        });
        if (line.serial_numbers.length > 0) {
          const inserted = await repo.insertReceiptSerials(tx, {
            tenantId: ctx.tenantId,
            variantId: line.variant_id,
            lotId,
            ids: line.serial_numbers.map(() => deps.idGenerator.next()),
            serialNumbers: line.serial_numbers,
          });
          // Una carrera contra otra carga del mismo número: lo impone UNIQUE (RN-SER-01).
          if (inserted !== line.serial_numbers.length) {
            throw toTRPCError(serialDuplicateError([]));
          }
        }
        await repo.updateReceiptLinePosted(tx, {
          id: line.id,
          tenantId: ctx.tenantId,
          unitPriceMinor: line.po_unit_price_minor,
          allocatedFreightPyg: cost.allocatedFreightPyg.minor,
          lotId,
        });
        await repo.insertReceiptMovement(tx, {
          tenantId: ctx.tenantId,
          lotId,
          variantId: line.variant_id,
          qty,
          uom: line.uom,
          totalCostPyg: cost.landedCostPyg.minor,
          receiptId: input.id,
          occurredAt: now,
          createdBy: ctx.userId,
          note: `Recepción ${receipt.code}`,
        });
        await repo.addPurchaseOrderLineReceived(tx, ctx.tenantId, line.purchase_order_line_id, qty);
      }
      if (
        (await repo.postReceiptHeader(tx, {
          id: input.id,
          tenantId: ctx.tenantId,
          fxRateToPyg: input.fxRateToPyg,
          freightMinor,
          customsMinor,
          otherCostsMinor,
          freightMethod: method,
          postedAt: now,
        })) !== 1
      ) {
        throw toTRPCError(INSUFFICIENT_PERMISSION);
      }

      // La orden: `received` si quedó completa, `partially_received` si falta algo (RN-EST-01).
      const orderLines = await repo.listOrderLineQuantities(tx, ctx.tenantId, order.id);
      const target = orderStatusAfterReceipt(
        orderLines.map((line) => ({
          ordered: toQuantity(line.uom, line.qty_ordered.toNumber()),
          received: toQuantity(line.uom, line.qty_received.toNumber()),
        })),
      );
      const transition = transitionPurchaseOrder(order.status, target);
      if (!transition.ok) {
        throw toTRPCError(
          appError(
            "CONFLICT_INVALID_TRANSITION",
            409,
            `La orden no puede pasar de ${transition.error.from} a ${transition.error.to}.`,
          ),
        );
      }
      const updated = await orderRepo.updateOrderStatus(tx, ctx.tenantId, order.id, {
        status: transition.value,
      });
      if (!updated) throw toTRPCError(INSUFFICIENT_PERMISSION);
      await orderRepo.insertTransition(tx, {
        tenant_id: ctx.tenantId,
        purchase_order_id: order.id,
        from_status: order.status,
        to_status: transition.value,
        actor_id: ctx.userId,
        reason: `Recepción ${receipt.code}`,
      });

      // El hecho contable queda en la bandeja hasta que haya motor de posteo (RN-CTB-05).
      const event = receiptAccountingEvent(
        { id: input.id, purchaseOrderId: order.id },
        costing.value,
      );
      const rule = await repo.findPostingRule(tx, ctx.tenantId, event.eventCode);
      await repo.insertUnpostedEvent(tx, {
        tenantId: ctx.tenantId,
        eventCode: event.eventCode,
        sourceType: event.sourceType,
        sourceId: event.sourceId,
        payload: event.payload,
        reason: unpostedReasonForRule(rule === null ? null : { isEnabled: rule.is_enabled }),
        occurredAt: now,
      });

      await audit(
        tx,
        ctx,
        "market.receipt.post",
        input.id,
        { status: "draft", orderStatus: order.status },
        {
          status: "posted",
          code: receipt.code,
          purchaseOrderId: order.id,
          orderStatus: transition.value,
          currency: order.currency,
          fxRateToPyg: input.fxRateToPyg,
          freightMethod: method,
          totalLandedCostPyg: costing.value.totalLandedCostPyg.minor.toString(),
          totalSupplierPricePyg: costing.value.totalSupplierPricePyg.minor.toString(),
          lineCount: lines.length,
        },
      );

      const posted = await repo.findReceipt(tx, ctx.tenantId, input.id);
      if (!posted) throw new Error("recepción contabilizada no se pudo releer");
      return { result: toGoodsReceipt(posted, order.currency), statusCode: 200 };
    },
  );
  return result;
}

function serialDuplicateError(serialNumbers: readonly string[]) {
  return appError(
    "CONFLICT_SERIAL_DUPLICATE",
    409,
    "Ya existe una unidad con alguno de esos números de serie.",
    serialNumbers.length > 0 ? { serialNumbers: [...serialNumbers] } : undefined,
  );
}

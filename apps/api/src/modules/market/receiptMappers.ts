import type { GoodsReceiptDto, ReceivableOrderDto, ReceiptDraftDto } from "@joda/contracts";
import type { ReceiptRow, ReceivableLineRow } from "./receiptRepository.js";

type ReceiptLineRow = ReceiptRow["goods_receipt_lines"][number];

function toDraftLine(line: ReceiptLineRow): ReceiptDraftDto["lines"][number] {
  return {
    id: line.id,
    purchaseOrderLineId: line.purchase_order_line_id,
    variantId: line.variant_id,
    qtyReceived: line.qty_received.toFixed(),
    uom: line.uom,
    batchCode: line.batch_code,
    expiryAt: line.expiry_at?.toISOString().slice(0, 10) ?? null,
    serialNumbers: line.serial_numbers,
  };
}

/** DTO del depósito: ni un precio, gasto ni tipo de cambio (WP-C15, RN-REC-01). */
export function toReceiptDraft(row: ReceiptRow): ReceiptDraftDto {
  return {
    id: row.id,
    purchaseOrderId: row.purchase_order_id,
    code: row.code,
    status: row.status,
    receivedAt: row.received_at.toISOString(),
    receivedBy: row.received_by,
    notes: row.notes,
    lines: row.goods_receipt_lines.map(toDraftLine),
  };
}

/** DTO administrativo: con los costos. Solo para quien tiene `market.purchase_order:read`. */
export function toGoodsReceipt(
  row: ReceiptRow,
  currency: GoodsReceiptDto["currency"],
): GoodsReceiptDto {
  return {
    id: row.id,
    purchaseOrderId: row.purchase_order_id,
    code: row.code,
    status: row.status,
    currency,
    fxRateToPyg: row.fx_rate_to_pyg?.toFixed() ?? null,
    freightMinor: row.freight_minor.toString(),
    customsMinor: row.customs_minor.toString(),
    otherCostsMinor: row.other_costs_minor.toString(),
    freightMethod: row.freight_method,
    receivedAt: row.received_at.toISOString(),
    receivedBy: row.received_by,
    postedAt: row.posted_at?.toISOString() ?? null,
    notes: row.notes,
    lines: row.goods_receipt_lines.map((line) => ({
      ...toDraftLine(line),
      unitPriceMinor: line.unit_price_minor.toString(),
      allocatedFreightPyg: line.allocated_freight_pyg.toString(),
      lotId: line.lot_id,
    })),
  };
}

/** La orden que recibe el depósito: solo cantidades, sin precios (`receivable_order_lines`, 0050). */
export function toReceivableOrder(rows: readonly ReceivableLineRow[]): ReceivableOrderDto {
  const first = rows[0]!;
  return {
    orderId: first.order_id,
    code: first.order_code,
    status: first.order_status,
    lines: rows.map((line) => ({
      id: line.line_id,
      variantId: line.variant_id,
      uom: line.uom,
      qtyOrdered: line.qty_ordered.toFixed(),
      qtyReceived: line.qty_received.toFixed(),
      qtyPending: line.qty_ordered.minus(line.qty_received).toFixed(),
      position: line.line_position,
    })),
  };
}

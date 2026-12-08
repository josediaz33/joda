import type { GoodsReceiptDto, PermissionCode, PurchaseOrderDto } from "@joda/contracts";
import {
  Money,
  Quantity,
  canTransitionPurchaseOrder,
  costReceipt,
  projectUnitMargin,
  type FreightError,
  type VatRate,
} from "@joda/domain";
import { formatMoneyMinor } from "@joda/ui/format/money";
import { formatQuantity } from "@joda/ui/format/quantity";

// Lo que el admin sabe decir de una compra sin tocar la API (WP-E09): etiquetas, qué transiciones
// ofrece cada estado según los permisos, y la vista previa del costo puesto de una recepción. La API
// vuelve a decidir todo esto; acá solo se elige qué se muestra (`Can` es solo presentación).

type PoStatus = PurchaseOrderDto["status"];

export const PO_STATUS_LABEL: Readonly<Record<PoStatus, string>> = {
  draft: "Borrador",
  pending_approval: "Esperando aprobación",
  approved: "Aprobada",
  sent: "Enviada al proveedor",
  partially_received: "Recibida en parte",
  received: "Recibida",
  cancelled: "Cancelada",
};

export const RECEIPT_STATUS_LABEL: Readonly<Record<GoodsReceiptDto["status"], string>> = {
  draft: "Borrador",
  posted: "Contabilizada",
  cancelled: "Cancelada",
};

export const FREIGHT_METHOD_LABEL: Readonly<Record<PurchaseOrderDto["freightMethod"], string>> = {
  by_value: "Por valor",
  by_unit: "Por cantidad",
  by_volume: "Por volumen",
  manual: "Manual",
};

/** Una transición que el admin ofrece como botón. `approved` va por `market.purchaseOrder.approve`. */
export interface PoAction {
  readonly to: "pending_approval" | "approved" | "draft" | "sent" | "cancelled";
  readonly label: string;
  readonly permission: PermissionCode;
  /** Pedir un motivo (cancelar, devolver a borrador): queda en el historial de la orden. */
  readonly needsReason: boolean;
}

const ACTIONS: readonly PoAction[] = [
  {
    to: "pending_approval",
    label: "Enviar a aprobación",
    permission: "market.purchase_order:write",
    needsReason: false,
  },
  {
    to: "approved",
    label: "Aprobar",
    permission: "market.purchase_order:approve",
    needsReason: false,
  },
  {
    to: "draft",
    label: "Devolver a borrador",
    permission: "market.purchase_order:write",
    needsReason: true,
  },
  {
    to: "sent",
    label: "Marcar como enviada",
    permission: "market.purchase_order:write",
    needsReason: false,
  },
  {
    to: "cancelled",
    label: "Cancelar orden",
    permission: "market.purchase_order:write",
    needsReason: true,
  },
];

/**
 * Las transiciones manuales que admite la orden según la máquina de estados del dominio
 * (`canTransitionPurchaseOrder`, RN-EST-01) y los permisos de la sesión. Recibir (`partially_received`,
 * `received`) no es un botón: lo hace contabilizar una recepción.
 */
export function purchaseOrderActions(
  status: PoStatus,
  permissions: readonly string[],
): readonly PoAction[] {
  return ACTIONS.filter(
    (action) =>
      canTransitionPurchaseOrder(status, action.to) && permissions.includes(action.permission),
  );
}

/** Convertir un escenario crea una orden: el servicio pide además estos permisos (WP-C16b). */
export const CONVERT_PERMISSIONS: readonly PermissionCode[] = [
  "market.sourcing:write",
  "market.purchase_order:write",
  "market.purchase_order:read",
  "market.supplier:read",
];

export function canConvertScenario(permissions: readonly string[]): boolean {
  return CONVERT_PERMISSIONS.every((code) => permissions.includes(code));
}

/** Contabilizar una recepción exige `:receive` y además leer los costos (`:read`, WP-C15). */
export function canPostReceipt(permissions: readonly string[]): boolean {
  return (
    permissions.includes("market.purchase_order:receive") &&
    permissions.includes("market.purchase_order:read")
  );
}

export function quantityOrDash(value: string | number, uom: "unit" | "ml"): string {
  try {
    return formatQuantity(Number(value), uom);
  } catch {
    return "—";
  }
}

export function moneyOrDash(minor: string, currency: PurchaseOrderDto["currency"]): string {
  try {
    return formatMoneyMinor(minor, currency);
  } catch {
    return "—";
  }
}

/** Un importe que escribió una persona en unidades mayores («140,50», «1.200») como unidades menores. */
export function parseMinorText(
  text: string,
  currency: PurchaseOrderDto["currency"],
): string | null {
  const trimmed = text.trim().replace(/\./g, "");
  if (trimmed === "") return null;
  if (currency === "PYG") return /^\d+$/.test(trimmed) ? String(BigInt(trimmed)) : null;
  const match = /^(\d+)(?:,(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  return String(BigInt(match[1]!) * 100n + BigInt((match[2] ?? "").padEnd(2, "0")));
}

/** Un tipo de cambio escrito con coma o punto decimal («7.300», «7300,5») como el string del contrato. */
export function parseFxText(text: string): string | null {
  const trimmed = text.trim();
  // Con coma decimal, los puntos son de miles; sin coma, un punto seguido de tres dígitos también.
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(trimmed)
      ? trimmed.replace(/\./g, "")
      : trimmed;
  return /^(?!0+(?:\.0+)?$)\d+(?:\.\d{1,8})?$/.test(normalized) ? normalized : null;
}

// ---------------------------------------------------------------------
// Vista previa del costo puesto de una recepción (frontend-spec.md §8.7).
// ---------------------------------------------------------------------

export type ReceiptMethod = "by_value" | "by_unit" | "manual";

export interface ReceiptPreviewInput {
  readonly currency: GoodsReceiptDto["currency"];
  readonly fxRateToPyg: string;
  readonly freightMinor: string;
  readonly customsMinor: string;
  readonly otherCostsMinor: string;
  readonly method: ReceiptMethod;
  readonly lines: readonly {
    readonly id: string;
    readonly qty: string;
    readonly uom: "unit" | "ml";
    readonly unitPriceMinor: string;
    /** Solo con el método manual. */
    readonly manualAmountMinor?: string | null;
    /** Precio de venta vigente de la variante y su IVA, si la sesión puede leer el catálogo. */
    readonly sale?: { readonly pricePyg: string; readonly vatRate: VatRate } | null;
  }[];
}

export interface ReceiptPreviewLine {
  readonly lineId: string;
  readonly allocatedFreightPyg: string;
  readonly unitLandedCostPyg: string;
  readonly profitPyg: string | null;
  readonly marginPct: number | null;
}

export type ReceiptPreview =
  | { readonly status: "incomplete"; readonly message: string }
  | { readonly status: "error"; readonly message: string }
  | {
      readonly status: "ok";
      readonly lines: readonly ReceiptPreviewLine[];
      readonly totalLandedCostPyg: string;
      readonly totalAllocatedFreightPyg: string;
    };

const ALLOCATION_MESSAGES: Record<FreightError["code"], string> = {
  EMPTY_LINES: "La recepción no tiene líneas.",
  ZERO_TOTAL_WEIGHT:
    "Con ese método no hay sobre qué prorratear los gastos: todas las líneas valen cero.",
  MISSING_VOLUME: "No se pueden prorratear los gastos con ese método.",
  MISSING_MANUAL_AMOUNT: "Con el método manual hay que fijar los gastos de cada línea.",
  LINE_CURRENCY_MISMATCH: "No se pueden prorratear los gastos con ese método.",
  LINE_UOM_MISMATCH:
    "No se puede prorratear por cantidad una recepción con líneas en unidades y en ml: usá otro método.",
  MANUAL_SUM_MISMATCH: "Los gastos fijados por línea no suman el total de gastos de la recepción.",
};

function toQuantity(uom: "unit" | "ml", value: string): Quantity {
  return uom === "unit" ? Quantity.units(Number(value)) : Quantity.ml(Number(value));
}

/**
 * RN-REC-02 · el mismo costeo que hace la API al contabilizar (`costReceipt` de packages/domain) y el
 * margen con la regla de RN-SRC-02 (`projectUnitMargin`), recalculados en el navegador mientras se
 * cargan el tipo de cambio y los gastos. Solo una vista previa: la API recalcula al confirmar.
 */
export function previewReceipt(input: ReceiptPreviewInput): ReceiptPreview {
  if (!/^(?!0+(?:\.0+)?$)\d+(?:\.\d{1,8})?$/.test(input.fxRateToPyg)) {
    return { status: "incomplete", message: "Cargá el tipo de cambio real de la recepción." };
  }
  const fxRateToPyg = Number(input.fxRateToPyg);
  if (input.currency === "PYG" && fxRateToPyg !== 1) {
    return { status: "error", message: "Una orden en guaraníes se recibe con tipo de cambio 1." };
  }
  if (input.method === "manual" && input.lines.some((line) => !line.manualAmountMinor)) {
    return {
      status: "incomplete",
      message: "Con el método manual hay que fijar los gastos de cada línea.",
    };
  }
  try {
    const costing = costReceipt({
      currency: input.currency,
      fxRateToPyg,
      freightMinor: BigInt(input.freightMinor || "0"),
      customsMinor: BigInt(input.customsMinor || "0"),
      otherCostsMinor: BigInt(input.otherCostsMinor || "0"),
      method: input.method,
      lines: input.lines.map((line) => ({
        id: line.id,
        qty: toQuantity(line.uom, line.qty),
        unitPriceMinor: BigInt(line.unitPriceMinor),
        ...(input.method === "manual" &&
          line.manualAmountMinor && { manualAmountMinor: BigInt(line.manualAmountMinor) }),
      })),
    });
    if (!costing.ok) return { status: "error", message: ALLOCATION_MESSAGES[costing.error.code] };

    const sales = new Map(input.lines.map((line) => [line.id, line.sale ?? null]));
    return {
      status: "ok",
      totalLandedCostPyg: costing.value.totalLandedCostPyg.minor.toString(),
      totalAllocatedFreightPyg: costing.value.totalAllocatedFreightPyg.minor.toString(),
      lines: costing.value.lines.map((cost) => {
        const sale = sales.get(cost.lineId);
        const margin =
          sale && BigInt(sale.pricePyg) > 0n
            ? projectUnitMargin({
                unitLandedPyg: cost.unitLandedCostPyg,
                grossPricePyg: Money.pyg(BigInt(sale.pricePyg)),
                vatRate: sale.vatRate,
              })
            : null;
        return {
          lineId: cost.lineId,
          allocatedFreightPyg: cost.allocatedFreightPyg.minor.toString(),
          unitLandedCostPyg: cost.unitLandedCostPyg.minor.toString(),
          profitPyg: margin ? margin.profitPyg.minor.toString() : null,
          marginPct: margin ? margin.marginPct : null,
        };
      }),
    };
  } catch {
    return { status: "error", message: "No se pudo calcular el costo puesto con esos datos." };
  }
}

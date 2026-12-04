// Recepción de compra (WP-C15; RF-MKT-04…07, RN-COS-01…03, RN-SER-02/03,
// docs/domain-rules.md RN-REC-01…04). Todo es cálculo y decisión pura: leer la
// orden, bloquear y escribir los lotes es de `apps/api`.
//
// Lo que NO decide, porque ya está en otra función y duplicarlo sería una
// segunda verdad: el reparto de los gastos entre líneas (`allocateFreight`,
// RN-COS-02) y la conversión a guaraníes (`computeLandedCost`,
// `computeUnitLandedCost`, RN-COS-01/03). Esta función las compone.
import { InvalidLandedCostInputError } from "../shared/errors.js";
import { Money, type Currency } from "../shared/money.js";
import type { Quantity } from "../shared/quantity.js";
import { err, ok, type Result } from "../shared/result.js";
import { allocateFreight, type FreightError, type FreightMethod } from "./freight.js";
import { computeLandedCost, computeUnitLandedCost } from "./landedCost.js";

// ---------------------------------------------------------------------
// Cantidades — «recepción mayor a lo pedido se rechaza» (RF-MKT-04).
// ---------------------------------------------------------------------
export interface ReceiptQuantityLine {
  /** `purchase_order_lines.id` de la línea que se recibe. */
  readonly lineId: string;
  readonly ordered: Quantity;
  /** Lo ya recibido por recepciones contabilizadas (`purchase_order_lines.qty_received`). */
  readonly alreadyReceived: Quantity;
  readonly receiving: Quantity;
}

export type ReceiptQuantityError =
  | { readonly code: "DUPLICATE_LINE"; readonly lineId: string }
  | { readonly code: "NON_POSITIVE_QUANTITY"; readonly lineId: string }
  | {
      readonly code: "OVER_RECEIPT";
      readonly lineId: string;
      readonly pending: Quantity;
      readonly receiving: Quantity;
    };

/**
 * RF-MKT-04 · cada línea de la orden se recibe como mucho una vez por recepción y nunca más de
 * lo que le falta (`pedido − recibido`). Una recepción parcial deja el resto pendiente; recibir
 * de más es un rechazo de negocio (un usuario puede cargarlo), no un bug.
 *
 * **Ejemplo.** Línea de 10 con 6 ya recibidas: recibir 4 se acepta y cierra la línea; recibir 5
 * se rechaza con `OVER_RECEIPT` y `pending` = 4.
 */
export function checkReceiptQuantities(
  lines: readonly ReceiptQuantityLine[],
): Result<true, ReceiptQuantityError> {
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line.lineId)) return err({ code: "DUPLICATE_LINE", lineId: line.lineId });
    seen.add(line.lineId);
    if (!(line.receiving.value > 0)) {
      return err({ code: "NON_POSITIVE_QUANTITY", lineId: line.lineId });
    }
    const pending = line.ordered.minus(line.alreadyReceived);
    if (line.receiving.compare(pending) > 0) {
      return err({
        code: "OVER_RECEIPT",
        lineId: line.lineId,
        pending,
        receiving: line.receiving,
      });
    }
  }
  return ok(true);
}

// ---------------------------------------------------------------------
// Seriales — una unidad por reloj recibido (RF-INV-10, RN-SER-02/03).
// ---------------------------------------------------------------------
export interface ReceiptSerialsInput {
  /** `product_variants.is_serialized` de la variante de la línea. */
  readonly variantIsSerialized: boolean;
  /** Lo que se recibe en la línea. */
  readonly qty: Quantity;
  readonly serialNumbers: readonly string[];
  /**
   * `draft`: el depósito va cargando los seriales a medida que desempaca, así que alcanza con
   * que no sobren. `post`: al contabilizar tiene que haber uno por unidad recibida.
   */
  readonly stage: "draft" | "post";
}

export type ReceiptSerialsError =
  | { readonly code: "SERIALS_NOT_ALLOWED" }
  | { readonly code: "DUPLICATE_SERIAL"; readonly serialNumber: string }
  | {
      readonly code: "SERIAL_COUNT_MISMATCH";
      readonly expected: number;
      readonly actual: number;
    };

/**
 * RN-SER-02 · solo una variante serializada lleva unidades con número de serie, y RN-SER-03 · no
 * más unidades que `qty_initial` del lote. Una recepción de una variante serializada se
 * contabiliza con exactamente un número de serie por unidad recibida; una variante que no lo es
 * y llega con seriales se rechaza. Los números no se repiten dentro de la línea (el
 * `UNIQUE (tenant_id, serial_number)` de RN-SER-01 lo impone la base contra el resto).
 *
 * **Ejemplo.** Tres relojes recibidos: al contabilizar se piden tres números distintos; en el
 * borrador alcanza con dos mientras el depósito sigue desempacando.
 */
export function checkReceiptSerials(input: ReceiptSerialsInput): Result<true, ReceiptSerialsError> {
  const count = input.serialNumbers.length;
  if (!input.variantIsSerialized) {
    return count === 0 ? ok(true) : err({ code: "SERIALS_NOT_ALLOWED" });
  }
  const unique = new Set<string>();
  for (const serialNumber of input.serialNumbers) {
    if (unique.has(serialNumber)) return err({ code: "DUPLICATE_SERIAL", serialNumber });
    unique.add(serialNumber);
  }
  // Una variante serializada se mide en unidades enteras (CHECK de product_variants).
  const expected = input.qty.value;
  const wrongCount = input.stage === "post" ? count !== expected : count > expected;
  if (wrongCount) return err({ code: "SERIAL_COUNT_MISMATCH", expected, actual: count });
  return ok(true);
}

// ---------------------------------------------------------------------
// Costeo — prorrateo de los gastos y costo puesto de cada lote (RF-MKT-05/06).
// ---------------------------------------------------------------------
export interface ReceiptCostLine {
  /** Id de la línea de la recepción: el mapa del resultado se indexa por él. */
  readonly id: string;
  readonly qty: Quantity;
  /** Precio unitario de la orden, en unidades menores de la moneda de la orden. */
  readonly unitPriceMinor: bigint;
  /** Solo para `by_volume`. */
  readonly volume?: number;
  /** Solo para `manual`: la parte de los gastos que el operador fijó para esta línea. */
  readonly manualAmountMinor?: bigint;
}

export interface ReceiptCostInput {
  /** Moneda de la orden, y de los tres gastos. */
  readonly currency: Currency;
  /** Tipo de cambio REAL de la recepción (RN-COS-01). Para una orden en guaraníes, exactamente 1. */
  readonly fxRateToPyg: number;
  readonly freightMinor: bigint;
  readonly customsMinor: bigint;
  readonly otherCostsMinor: bigint;
  readonly method: FreightMethod;
  readonly lines: readonly ReceiptCostLine[];
}

export interface ReceiptLineCost {
  readonly lineId: string;
  /** `qty × precio unitario`, en la moneda de la orden. */
  readonly linePrice: Money;
  /** La parte de flete + despacho + otros de esta línea, en la moneda de la orden. */
  readonly allocatedExpenses: Money;
  /** El precio de la línea convertido a guaraníes con el fx de la recepción. */
  readonly supplierPricePyg: Money;
  /** RN-COS-01 · `(precio + gastos) × fx`, convertido una sola vez. Es `landed_cost_pyg` del lote. */
  readonly landedCostPyg: Money;
  /** RN-COS-03 · `landedCostPyg / qty`. Es `unit_landed_cost_pyg` del lote. */
  readonly unitLandedCostPyg: Money;
  /**
   * Lo que los gastos suman al costo en guaraníes: `landedCostPyg − supplierPricePyg`. Es
   * `goods_receipt_lines.allocated_freight_pyg`. Se define por diferencia, no convirtiendo los
   * gastos aparte, para que `precio + gastos = costo puesto` cierre al guaraní (RN-REC-02).
   */
  readonly allocatedFreightPyg: Money;
}

export interface ReceiptCosting {
  readonly lines: readonly ReceiptLineCost[];
  readonly totalSupplierPricePyg: Money;
  readonly totalAllocatedFreightPyg: Money;
  readonly totalLandedCostPyg: Money;
}

export type ReceiptCostingError = FreightError;

function toPyg(amount: Money, fxRateToPyg: number): Money {
  // `computeLandedCost` solo convierte moneda extranjera; la orden en guaraníes ya está en ellos.
  if (amount.currency === "PYG") return amount;
  return computeLandedCost({ components: { supplierPrice: amount }, fxRateToPyg });
}

function sumPyg(amounts: readonly Money[]): Money {
  return amounts.reduce((sum, amount) => sum.plus(amount), Money.pyg(0n));
}

/**
 * RN-COS-01, RN-COS-02 y RN-COS-03 sobre una recepción: reparte flete + despacho + otros entre
 * las líneas con el método elegido (`allocateFreight`, mayor resto, sin caso especial por método)
 * y devuelve, por línea, lo que el lote guarda. La suma de las partes iguala el total de gastos
 * en la moneda de la orden, siempre. El redondeo a guaraníes ocurre una vez por línea, al
 * convertir `(precio + gastos)` (RN-DIN-04); aquí no hay otro redondeo.
 *
 * **Ejemplo (RN-COS-01).** Un frasco de USD 190,00 con USD 15,00 de flete y despacho, dólar a
 * 7.300: costo puesto Gs. 1.496.500; el precio solo es Gs. 1.387.000 y los gastos suman Gs. 109.500.
 *
 * Es un fallo del negocio (`Result`) que los pesos del método no alcancen para repartir
 * (`ZERO_TOTAL_WEIGHT`, `LINE_UOM_MISMATCH`, `MANUAL_SUM_MISMATCH`...). Un tipo de cambio
 * inválido o un importe negativo es un argumento fuera de rango: excepción.
 */
export function costReceipt(input: ReceiptCostInput): Result<ReceiptCosting, ReceiptCostingError> {
  if (input.lines.length === 0) return err({ code: "EMPTY_LINES" });
  if (input.currency === "PYG" && input.fxRateToPyg !== 1) {
    throw new InvalidLandedCostInputError(
      `costReceipt: una recepción en guaraníes usa tipo de cambio 1, recibido ${input.fxRateToPyg}.`,
    );
  }
  if (input.freightMinor < 0n || input.customsMinor < 0n || input.otherCostsMinor < 0n) {
    throw new InvalidLandedCostInputError(
      "costReceipt: los gastos de la recepción no son negativos.",
    );
  }

  const priced = input.lines.map((line) => ({
    line,
    price: Money.of(line.unitPriceMinor, input.currency).times(line.qty.value),
  }));
  const expenses = Money.of(
    input.freightMinor + input.customsMinor + input.otherCostsMinor,
    input.currency,
  );

  let shares: ReadonlyMap<string, Money>;
  if (expenses.isZero() && input.method !== "manual") {
    // Sin gastos no hay nada que repartir, y repartir cero entre líneas sin valor fallaría sin motivo.
    shares = new Map(priced.map(({ line }) => [line.id, expenses]));
  } else {
    const allocation = allocateFreight({
      freight: expenses,
      method: input.method,
      lines: priced.map(({ line, price }) => ({
        id: line.id,
        value: price,
        qty: line.qty,
        ...(line.volume !== undefined && { volume: line.volume }),
        ...(line.manualAmountMinor !== undefined && {
          manualAmount: Money.of(line.manualAmountMinor, input.currency),
        }),
      })),
    });
    if (!allocation.ok) return err(allocation.error);
    shares = allocation.value;
  }

  const lines = priced.map(({ line, price }): ReceiptLineCost => {
    const allocatedExpenses = shares.get(line.id)!;
    const supplierPricePyg = toPyg(price, input.fxRateToPyg);
    const landedCostPyg = toPyg(price.plus(allocatedExpenses), input.fxRateToPyg);
    return {
      lineId: line.id,
      linePrice: price,
      allocatedExpenses,
      supplierPricePyg,
      landedCostPyg,
      unitLandedCostPyg: computeUnitLandedCost(landedCostPyg, line.qty),
      allocatedFreightPyg: landedCostPyg.minus(supplierPricePyg),
    };
  });

  return ok({
    lines,
    totalSupplierPricePyg: sumPyg(lines.map((line) => line.supplierPricePyg)),
    totalAllocatedFreightPyg: sumPyg(lines.map((line) => line.allocatedFreightPyg)),
    totalLandedCostPyg: sumPyg(lines.map((line) => line.landedCostPyg)),
  });
}

// ---------------------------------------------------------------------
// Estado de la orden después de recibir (RN-EST-01).
// ---------------------------------------------------------------------
/**
 * Lo que la orden pasa a ser tras contabilizar una recepción: `received` si todas sus líneas
 * quedaron completas, `partially_received` si falta algo. La transición en sí la valida
 * `transitionPurchaseOrder`.
 */
export function orderStatusAfterReceipt(
  lines: readonly { readonly ordered: Quantity; readonly received: Quantity }[],
): "partially_received" | "received" {
  return lines.every((line) => line.received.compare(line.ordered) >= 0)
    ? "received"
    : "partially_received";
}

// ---------------------------------------------------------------------
// Evento contable de la recepción (RN-CTB-05, regla `receipt.posted`).
// ---------------------------------------------------------------------
export interface ReceiptAccountingEvent {
  readonly eventCode: "receipt.posted";
  readonly sourceType: "goods_receipt";
  readonly sourceId: string;
  readonly payload: {
    readonly landed_cost_pyg: string;
    readonly supplier_payable_pyg: string;
    readonly freight_paid_pyg: string;
    readonly goods_receipt_id: string;
    readonly purchase_order_id: string;
  };
}

/**
 * El hecho contable de contabilizar una recepción, con los tres importes que la regla
 * `receipt.posted` del seed nombra: el inventario que entra (costo puesto), lo que se le debe al
 * proveedor (el precio convertido) y los gastos pagados. Cuadra por construcción:
 * `landed_cost_pyg = supplier_payable_pyg + freight_paid_pyg`. Va como `string` (nunca `bigint`
 * en un `jsonb`).
 */
export function receiptAccountingEvent(
  receipt: { readonly id: string; readonly purchaseOrderId: string },
  costing: ReceiptCosting,
): ReceiptAccountingEvent {
  return {
    eventCode: "receipt.posted",
    sourceType: "goods_receipt",
    sourceId: receipt.id,
    payload: {
      landed_cost_pyg: costing.totalLandedCostPyg.minor.toString(),
      supplier_payable_pyg: costing.totalSupplierPricePyg.minor.toString(),
      freight_paid_pyg: costing.totalAllocatedFreightPyg.minor.toString(),
      goods_receipt_id: receipt.id,
      purchase_order_id: receipt.purchaseOrderId,
    },
  };
}

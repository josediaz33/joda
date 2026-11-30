import type { AdminLot, LotStatus, MovementType, SerialStatus } from "@joda/contracts";
import { Quantity } from "@joda/domain";
import { formatCalendarDate, formatInstantDate } from "@joda/ui/format/date";
import { formatQuantity, type QuantityUom } from "@joda/ui/format/quantity";

// Presentación pura del módulo inventario (WP-E06). Las cantidades se suman y se restan con
// `Quantity` (grilla de milésimas), nunca con `+` sobre `number`: 0,1 + 0,2 da 0,30000000000000004.

export const LOT_STATUS_LABEL: Readonly<Record<LotStatus, string>> = {
  available: "Disponible",
  open_for_decant: "Abierto para fraccionar",
  quarantine: "En cuarentena",
  damaged: "Dañado",
  depleted: "Agotado",
};

// Los once tipos de `inventory_movements.movement_type` (GLOSARIO.md, «Movimiento»).
export const MOVEMENT_LABEL: Readonly<Record<MovementType, string>> = {
  purchase_receipt: "Recepción de compra",
  sale: "Venta",
  return_in: "Devolución de cliente",
  return_out: "Devolución a proveedor",
  decant_consumption: "Consumo por fraccionamiento",
  decant_yield: "Resultado de fraccionamiento",
  bom_consumption: "Consumo de insumos",
  waste: "Merma",
  adjustment: "Ajuste",
  transfer_in: "Entrada por apertura o separación",
  transfer_out: "Salida por apertura o separación",
};

export const SERIAL_STATUS_LABEL: Readonly<Record<SerialStatus, string>> = {
  available: "Disponible",
  reserved: "Reservada",
  sold: "Vendida",
  quarantine: "En cuarentena",
  damaged: "Dañada",
  returned: "Devuelta",
  refurbished: "Reacondicionada",
};

/** Cómo se nombra un lote en pantalla: su código y, sin código, el id corto (el granel de una apertura no lo trae). */
export function lotRef(lot: Pick<AdminLot, "id" | "lotCode">): string {
  return lot.lotCode ?? `#${lot.id.slice(0, 8)}`;
}

/** Un lote en unidades es un frasco o artículo; uno en ml es granel (RN-LOT-01: la unidad no cambia nunca). */
export function lotKindLabel(uom: QuantityUom): string {
  return uom === "ml" ? "Granel (ml)" : "Por unidades";
}

/**
 * Formatea una cantidad sin romper la pantalla: `formatQuantity` lanza ante un valor que la unidad no
 * admite (unidades con decimales), y un dato raro de la API no debe vaciar la pantalla entera.
 */
export function safeQuantity(value: number, uom: QuantityUom): string {
  try {
    // `formatQuantity` pluraliza por el valor con signo («-1 unidades»): se formatea el valor absoluto
    // y el signo se antepone (WP-M27 corrige la raíz en packages/ui/format).
    return value < 0 ? `-${formatQuantity(-value, uom)}` : formatQuantity(value, uom);
  } catch {
    return "—";
  }
}

/** Cantidad con signo explícito para el ledger: `+5 unidades`, `-0,15 ml`. */
export function signedQuantity(value: number, uom: QuantityUom): string {
  const text = safeQuantity(value, uom);
  return value > 0 && text !== "—" ? `+${text}` : text;
}

export function dateOrDash(value: string | null): string {
  if (value === null) return "—";
  try {
    return formatInstantDate(value);
  } catch {
    try {
      return formatCalendarDate(value);
    } catch {
      return "—";
    }
  }
}

/** Un sellado abierto es terminal (RN-LOT-03): no admite movimientos. El granel hijo comparte el estado y sí se mueve. */
export function isTerminalSealedLot(lot: Pick<AdminLot, "status" | "uom">): boolean {
  return lot.status === "open_for_decant" && lot.uom === "unit";
}

/** Se ofrece abrir un lote en unidades, disponible y con al menos un frasco. La API rechaza lo demás (RN-LOT-02). */
export function isOpenable(lot: Pick<AdminLot, "status" | "uom" | "onHand">): boolean {
  return lot.status === "available" && lot.uom === "unit" && lot.onHand >= 1;
}

const NUMBER_PATTERN = /^[+-]?\d+([.,]\d+)?$/;

/** Interpreta el texto de la cantidad (la coma decimal vale) y la deja en la grilla de la unidad del lote. */
export function parseSignedQuantity(
  text: string,
  uom: QuantityUom,
): { ok: true; value: number } | { ok: false; message: string } {
  const normalized = text.trim().replace(",", ".");
  if (normalized === "") {
    return {
      ok: false,
      message: "Indicá la cantidad del ajuste: positiva para sumar, negativa para restar.",
    };
  }
  if (!NUMBER_PATTERN.test(text.trim())) {
    return {
      ok: false,
      message:
        uom === "ml"
          ? "Escribí un número en mililitros, por ejemplo -2,5."
          : "Escribí un número entero, por ejemplo -1.",
    };
  }
  const value = Number(normalized);
  if (value === 0) {
    return { ok: false, message: "La cantidad del ajuste no puede ser cero." };
  }
  if (uom === "unit" && !Number.isInteger(value)) {
    return {
      ok: false,
      message: "Este lote se mide en unidades enteras: la cantidad no puede tener decimales.",
    };
  }
  if (uom === "ml" && Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-9) {
    return { ok: false, message: "La cantidad admite hasta 3 decimales." };
  }
  return { ok: true, value };
}

/** El saldo del lote después de aplicar el ajuste, sin acumular error de coma flotante. */
export function balanceAfter(onHand: number, qty: number, uom: QuantityUom): number {
  const current = uom === "ml" ? Quantity.ml(onHand) : Quantity.units(onHand);
  const delta = uom === "ml" ? Quantity.ml(qty) : Quantity.units(qty);
  return current.plus(delta).value;
}

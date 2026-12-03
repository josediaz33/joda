// Alta de una unidad serializada (RN-SER-02, RN-SER-03; RF-INV-10). Un reloj
// de USD 800 no es "cantidad = 1": lleva número de serie, garantía y su
// propia trazabilidad de venta. Esta función decide si se puede REGISTRAR una
// unidad más contra un lote; no escribe nada.
//
// Lo que NO decide, porque lo impone la base y duplicarlo sería una segunda
// verdad:
//   · RN-SER-01, el número de serie único por tenant: `UNIQUE (tenant_id,
//     serial_number)`.
//   · RN-SER-04, que la unidad sea de la variante de su lote: la FK
//     compuesta `serialized_units_lot_id_fkey` (0029).
//
// RN-SER-03 tiene una carrera que esta función no puede cerrar sola: dos
// altas simultáneas ven "2 de 3" y registran la cuarta. `registeredCount` es
// una lectura, y solo vale si quien orquesta bloqueó el lote (`FOR UPDATE`)
// ANTES de contar. Esa es una propiedad de la API, no del cálculo.
import { InvalidSerializedUnitInputError } from "../shared/errors.js";
import { Quantity } from "../shared/quantity.js";
import type { LotStatus } from "./allocation.js";
import { err, ok, type Result } from "../shared/result.js";

export interface RegisterSerializedUnitInput {
  /** `product_variants.is_serialized` de la variante del lote. */
  readonly variantIsSerialized: boolean;
  /** `inventory_lots.qty_initial`, en `unit`: con cuántas unidades nació el lote. */
  readonly lotQtyInitial: Quantity;
  /**
   * Unidades serializadas ya registradas de este lote, de TODOS los estados:
   * las vendidas, en cuarentena o devueltas también cuentan. Una unidad
   * vendida sigue siendo una de las que el lote trajo.
   */
  readonly registeredCount: number;
}

export type SerializedUnitRegistrationError =
  | { readonly code: "VARIANT_NOT_SERIALIZED" }
  | {
      readonly code: "LOT_SERIAL_CAPACITY_EXCEEDED";
      readonly capacity: Quantity;
      readonly registered: number;
    };

export interface SerializedUnitRegistrationPlan {
  /** Unidades del lote que quedan sin registrar después de este alta. */
  readonly remainingAfter: Quantity;
}

/**
 * RN-SER-02 · solo una variante `is_serialized` lleva unidades con número de
 * serie. RN-SER-03 · las unidades registradas de un lote no superan su
 * `qty_initial`.
 *
 * **Ejemplo.** Lote de 3 relojes con 2 ya registrados: el tercer alta se
 * acepta y deja 0 sin registrar; un cuarto se rechaza con
 * `LOT_SERIAL_CAPACITY_EXCEEDED`.
 */
export function planSerializedUnitRegistration(
  input: RegisterSerializedUnitInput,
): Result<SerializedUnitRegistrationPlan, SerializedUnitRegistrationError> {
  if (!Number.isInteger(input.registeredCount) || input.registeredCount < 0) {
    throw new InvalidSerializedUnitInputError(
      `planSerializedUnitRegistration requiere registeredCount entero no negativo, recibido ${input.registeredCount}.`,
    );
  }

  // Antes que la cantidad: dar de alta un serial sobre un lote de granel (en
  // ml) es algo que un usuario puede pedir, y es un rechazo de negocio, no un
  // bug. Solo una variante serializada tiene un lote en unidades (el CHECK de
  // product_variants lo ata), así que de acá en más un lote en ml es un dato
  // corrupto.
  if (!input.variantIsSerialized) {
    return err({ code: "VARIANT_NOT_SERIALIZED" });
  }

  if (input.lotQtyInitial.uom !== "unit" || input.lotQtyInitial.value < 1) {
    throw new InvalidSerializedUnitInputError(
      `planSerializedUnitRegistration requiere lotQtyInitial en unidades y de al menos 1, recibido ${input.lotQtyInitial.value} ${input.lotQtyInitial.uom}.`,
    );
  }
  if (input.registeredCount >= input.lotQtyInitial.value) {
    return err({
      code: "LOT_SERIAL_CAPACITY_EXCEEDED",
      capacity: input.lotQtyInitial,
      registered: input.registeredCount,
    });
  }

  return ok({
    remainingAfter: Quantity.units(input.lotQtyInitial.value - input.registeredCount - 1),
  });
}

// ---------------------------------------------------------------------
// Inspección de una unidad devuelta (caso borde 14, RN-SER-05; WP-C21d).
// ---------------------------------------------------------------------

/** Mismos siete valores que `CREATE TYPE serial_status` (0001_foundation.sql). */
export type SerializedUnitStatus =
  "available" | "reserved" | "sold" | "quarantine" | "damaged" | "returned" | "refurbished";

/**
 * A dónde puede ir una unidad `returned` después de la inspección. `sold` y
 * `reserved` no son un resultado de inspección: la venta y la reserva tienen sus
 * propios caminos. Los mismos cuatro que la base deja salir de `returned` (0049).
 */
export type SerializedUnitReleaseDestination =
  "available" | "quarantine" | "damaged" | "refurbished";

export type SerializedUnitReleaseError =
  | { readonly code: "SERIAL_UNIT_NOT_RETURNED"; readonly status: SerializedUnitStatus }
  | { readonly code: "SERIAL_LOT_NOT_AVAILABLE"; readonly lotStatus: LotStatus | null };

export interface SerializedUnitRelease {
  readonly from: "returned";
  readonly to: SerializedUnitReleaseDestination;
  /**
   * `true` solo cuando la unidad vuelve a ser vendible (`available`): es lo que
   * hace que sume otra vez al disponible de su variante. Los otros tres destinos
   * la dejan fuera del disponible.
   */
  readonly sellable: boolean;
}

export interface ReleaseSerializedUnitInput {
  readonly status: SerializedUnitStatus;
  readonly destination: SerializedUnitReleaseDestination;
  /** `inventory_lots.status` del lote de la unidad; `null` si la unidad no tiene lote. */
  readonly lotStatus: LotStatus | null;
}

/**
 * RN-SER-05 · solo una unidad `returned` se libera. La decisión del destino la
 * toma quien inspecciona; esto verifica que la unidad esté esperando esa
 * decisión y que no vuelva a la venta dentro de un lote que no se vende.
 * Una unidad en cualquier otro estado (ya liberada, vendida, disponible) se
 * rechaza: liberar dos veces, o «liberar» una disponible, no es una operación
 * que el negocio contemple. Liberar a `available` exige que el lote de la unidad
 * esté `available` (decisión provisional de WP-C21d: un lote en cuarentena,
 * dañado o agotado no vende, y una unidad sin lote no se puede vender, RN-VTA-04);
 * los otros tres destinos no dependen del lote.
 *
 * **Ejemplo.** Un reloj anulado vuelve `returned`; el inspector lo encuentra
 * intacto y lo libera a `available`: vuelve a la venta. Si lo encuentra con el
 * cristal rayado, lo manda a `damaged` y sigue fuera del disponible.
 */
export function planSerializedUnitRelease(
  input: ReleaseSerializedUnitInput,
): Result<SerializedUnitRelease, SerializedUnitReleaseError> {
  if (input.status !== "returned") {
    return err({ code: "SERIAL_UNIT_NOT_RETURNED", status: input.status });
  }
  if (input.destination === "available" && input.lotStatus !== "available") {
    return err({ code: "SERIAL_LOT_NOT_AVAILABLE", lotStatus: input.lotStatus });
  }
  return ok({
    from: "returned",
    to: input.destination,
    sellable: input.destination === "available",
  });
}

import type { Prisma } from "@joda/db";
import type { TenantTx } from "../../db/withTenantTx.js";

// Acceso a datos del módulo inventario (WP-C10). Ver docs/api-conventions.md
// §1.1: "repository — consultas y escrituras, sin decisiones".
const LOT_INCLUDE = { inventory_balances: true } as const;

export type LotWithBalanceRow = Prisma.inventory_lotsGetPayload<{ include: typeof LOT_INCLUDE }>;
export type MovementRow = Prisma.inventory_movementsGetPayload<Record<string, never>>;
export type StockAvailabilityRow = Prisma.v_stock_availableGetPayload<Record<string, never>>;

export async function findStockAvailability(
  tx: TenantTx,
  variantId: string,
): Promise<StockAvailabilityRow | null> {
  return tx.v_stock_available.findFirst({ where: { variant_id: variantId } });
}

/**
 * `v_stock_available` no tiene fila para una variante sin ningún lote
 * todavía — el mismo `null` que da una variante inexistente o de otro
 * tenant (RLS filtra esta segunda, tenant_isolation estándar). Sin este
 * chequeo, `getStockAvailability` no podía distinguir "variante real, sin
 * stock" (0 legítimo) de "variantId con typo o ajeno" (debería ser 404,
 * docs/api-conventions.md §4.2: "recurso inexistente → NOT_FOUND") —
 * hallazgo de la revisión cruzada de WP-C10.
 */
export async function variantExists(tx: TenantTx, variantId: string): Promise<boolean> {
  const count = await tx.product_variants.count({ where: { id: variantId } });
  return count > 0;
}

export async function findLotWithBalance(
  tx: TenantTx,
  id: string,
): Promise<LotWithBalanceRow | null> {
  return tx.inventory_lots.findFirst({ where: { id }, include: LOT_INCLUDE });
}

export async function listMovementsByLot(tx: TenantTx, lotId: string): Promise<MovementRow[]> {
  return tx.inventory_movements.findMany({
    where: { lot_id: lotId },
    orderBy: [{ occurred_at: "asc" }, { id: "asc" }],
  });
}

export async function findMovementById(tx: TenantTx, id: bigint): Promise<MovementRow | null> {
  return tx.inventory_movements.findFirst({ where: { id } });
}

export interface LotForAdjustment {
  readonly id: string;
  readonly variantId: string;
  readonly uom: "unit" | "ml";
  readonly unitLandedCostPyg: bigint;
  readonly onHand: number;
}

interface LotForAdjustmentQueryRow {
  readonly id: string;
  readonly variant_id: string;
  readonly uom: "unit" | "ml";
  readonly unit_landed_cost_pyg: bigint;
  readonly on_hand: { toNumber(): number };
}

/**
 * Lee el lote de un ajuste con su saldo. **El bloqueo ya lo tomó el servicio**
 * con `lockLotWithItsVariant` (`db/stockLocks.ts`, RN-RES-07): primero la
 * variante y después el lote, y cualquier otra operación que toque el saldo de
 * ESTE lote queda serializada detrás de ellos, dentro de la misma transacción,
 * desde antes de decidir nada. Esta lectura va DESPUÉS, con una sentencia
 * nueva: en READ COMMITTED ve lo que dejó quien tenía el bloqueo antes. No
 * toma ningún bloqueo propio: bloquear acá el lote sin haber tomado la variante
 * es justo el orden que RN-RES-07 prohíbe.
 */
export async function findLotForAdjustment(
  tx: TenantTx,
  lotId: string,
): Promise<LotForAdjustment | null> {
  // `::uuid` explícito: Prisma envía el parámetro como `text`, y Postgres no
  // tiene un operador `uuid = text` implícito — sin el cast, falla con
  // "operator does not exist: uuid = text" (42883) en vez de encontrar la fila.
  const rows = await tx.$queryRaw<LotForAdjustmentQueryRow[]>`
    SELECT l.id, l.variant_id, l.uom, l.unit_landed_cost_pyg, b.on_hand
      FROM app.inventory_lots l
      JOIN app.inventory_balances b ON b.lot_id = l.id
     WHERE l.id = ${lotId}::uuid`;
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    variantId: row.variant_id,
    uom: row.uom,
    unitLandedCostPyg: row.unit_landed_cost_pyg,
    onHand: row.on_hand.toNumber(),
  };
}

export interface InsertAdjustmentMovementInput {
  readonly tenantId: string;
  readonly lotId: string;
  readonly variantId: string;
  readonly qty: number;
  readonly uom: "unit" | "ml";
  readonly totalCostPyg: bigint | null;
  readonly createdBy: string;
  readonly note: string;
  /** El alta de un lote sellado por ajuste cita el lote abierto que corrige (WP-C11b). */
  readonly referenceType?: string;
  readonly referenceId?: string;
}

/** Movimiento de ajuste (RF-INV-04) — el único `movement_type` que esta sesión escribe; goods_receipt/sale/decant/etc. llegan con sus propios WP. */
export async function insertAdjustmentMovement(
  tx: TenantTx,
  input: InsertAdjustmentMovementInput,
): Promise<bigint> {
  const row = await tx.inventory_movements.create({
    data: {
      tenant_id: input.tenantId,
      lot_id: input.lotId,
      variant_id: input.variantId,
      qty: input.qty,
      uom: input.uom,
      movement_type: "adjustment",
      total_cost_pyg: input.totalCostPyg,
      created_by: input.createdBy,
      note: input.note,
      reference_type: input.referenceType ?? null,
      reference_id: input.referenceId ?? null,
    },
    select: { id: true },
  });
  return row.id;
}

export interface InsertCostAllocationInput {
  readonly tenantId: string;
  readonly movementId: bigint;
  readonly lotId: string;
  readonly qty: number;
  readonly unitCostPyg: bigint;
  readonly totalCostPyg: bigint;
}

export async function insertCostAllocation(
  tx: TenantTx,
  input: InsertCostAllocationInput,
): Promise<void> {
  await tx.movement_cost_allocations.create({
    data: {
      tenant_id: input.tenantId,
      movement_id: input.movementId,
      lot_id: input.lotId,
      qty: input.qty,
      unit_cost_pyg: input.unitCostPyg,
      total_cost_pyg: input.totalCostPyg,
    },
  });
}

// ---------------------------------------------------------------------
// Venta — WP-C19 (RF-VTA-05, RF-VTA-06, RN-VTA-02, RN-COS-04, ADR-008).
// ---------------------------------------------------------------------

/** Un lote que la venta puede consumir, tal como lo entrega `app.list_sale_allocation_lots`. */
export interface SaleAllocationLotRow {
  readonly lot_id: string;
  readonly variant_id: string;
  readonly received_at: Date;
  readonly expiry_at: Date | null;
  readonly on_hand: Prisma.Decimal;
  readonly unit_landed_cost_pyg: bigint;
}

/**
 * Los lotes `available` con saldo de unas variantes, con su costo unitario, Y
 * LOS BLOQUEA (`FOR UPDATE`, una sentencia, `id` ascendente: la función los toma
 * adentro, 0042). Es el único camino por el que quien vende lee un lote: el
 * vendedor no tiene `inventory.stock:read` (`lots_read`), así que sin esta función
 * no vería ningún lote, ni podría bloquearlos. La llama el servicio DESPUÉS de
 * `lockVariantsThenLots` (RN-RES-07: las variantes primero).
 *
 * **El costo que devuelve es de la API, no de la respuesta:** lo usa el dominio
 * para armar las capas y no se copia a ningún DTO, mensaje de error ni auditoría.
 */
export async function listSaleAllocationLots(
  tx: TenantTx,
  variantIds: readonly string[],
): Promise<SaleAllocationLotRow[]> {
  return tx.$queryRaw<SaleAllocationLotRow[]>`
    SELECT f.lot_id, f.variant_id, f.received_at, f.expiry_at, f.on_hand, f.unit_landed_cost_pyg
      FROM app.list_sale_allocation_lots(${[...variantIds]}::uuid[]) f
     ORDER BY f.lot_id`;
}

export interface InsertSaleMovementInput {
  readonly tenantId: string;
  readonly lotId: string;
  readonly variantId: string;
  readonly serialUnitId: string | null;
  /** Lo que sale, positivo: el movimiento se registra con signo negativo. */
  readonly qty: number;
  readonly uom: "unit" | "ml";
  readonly unitCostPyg: bigint;
  readonly totalCostPyg: bigint;
  readonly saleOrderId: string;
  readonly occurredAt: Date;
  readonly createdBy: string;
  /** La línea del pedido de la que sale la mercadería (`sale_order_line_id`, 0042). */
  readonly saleOrderLineId: string;
  readonly note: string;
}

/**
 * Registra UNA salida por venta de un lote y su capa de costo (RN-COS-04: una
 * capa por lote tocado). Dos sentencias de SQL crudo, **sin `RETURNING`**:
 *
 *   · El vendedor registra el movimiento `sale` (`sales.order:write`, 0034) pero
 *     no lo lee: desde 0037 el SELECT de `inventory_movements` exige
 *     `inventory.stock:read`, y `INSERT … RETURNING` evalúa esa política sobre la
 *     fila nueva (42501). El `create` de Prisma emite `RETURNING`.
 *   · La capa necesita el id del movimiento: sale de `currval` de la secuencia
 *     de `inventory_movements.id`, NO de `lastval()` (dentro del INSERT de la capa
 *     devolvería la identidad de la capa; verificado en 0037).
 *   · El movimiento va en la transacción del llamador, **fuera de todo
 *     SAVEPOINT** (0039): su `xmin` tiene que ser el de la transacción para que
 *     `app.can_allocate_cost_to_movement` deje insertar la capa. Prisma no abre
 *     savepoints dentro de una transacción interactiva.
 *
 * `total_cost_pyg` del movimiento y de la capa son el mismo importe: la
 * restricción diferida de 0009 verifica `Σ capas = |total_cost_pyg|` al commit.
 */
export async function insertSaleMovementWithLayer(
  tx: TenantTx,
  input: InsertSaleMovementInput,
): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO app.inventory_movements
      (tenant_id, lot_id, variant_id, serial_unit_id, qty, uom, movement_type,
       total_cost_pyg, reference_type, reference_id, sale_order_line_id, occurred_at,
       created_by, note)
    VALUES
      (${input.tenantId}::uuid, ${input.lotId}::uuid, ${input.variantId}::uuid,
       ${input.serialUnitId}::uuid, ${-input.qty}::numeric, ${input.uom}::app.uom, 'sale',
       ${input.totalCostPyg}::bigint, 'sale_order', ${input.saleOrderId}::uuid,
       ${input.saleOrderLineId}::uuid,
       ${input.occurredAt.toISOString()}::timestamptz, ${input.createdBy}::uuid, ${input.note})`;
  await tx.$executeRaw`
    INSERT INTO app.movement_cost_allocations
      (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
    VALUES
      (${input.tenantId}::uuid,
       currval(pg_get_serial_sequence('app.inventory_movements', 'id')),
       ${input.lotId}::uuid, ${input.qty}::numeric, ${input.unitCostPyg}::bigint,
       ${input.totalCostPyg}::bigint)`;
}

export interface InsertSaleReversalsInput {
  readonly tenantId: string;
  /** Las salidas `sale` a revertir. */
  readonly movementIds: readonly bigint[];
  readonly occurredAt: Date;
  readonly createdBy: string;
  readonly note: string;
}

/**
 * Revierte salidas por venta (WP-C21, RN-VTA-03): por cada una, UN movimiento `return_in` espejo
 * (mismo lote, variante, unidad, pedido, línea y costo; cantidad opuesta; `reverses_movement_id`
 * apuntando a la salida) y COPIA de sus capas de costo, una por una. Una sola sentencia con CTE:
 * el ledger no se lee en un bucle ni se escribe movimiento por movimiento. Nada se edita: la
 * salida original queda intacta (`trg_movements_immutable`). La base impone que sea el espejo
 * exacto y que no se revierta dos veces (0043).
 *
 * Con `RETURNING`: quien anula (`sales.order:refund`) tiene `inventory.stock:read`, que el SELECT
 * de movimientos y de capas exige (0037), y el servicio lo comprueba antes. Es UNA sentencia, así
 * que no hay savepoint (0039): el movimiento y sus capas son de la misma transacción y
 * `app.can_allocate_cost_to_movement` (VOLATILE, 0039) ve el movimiento que acaba de insertar el
 * CTE. Devuelve cuántos movimientos y capas escribió; el servicio exige que sean los esperados.
 */
export async function insertSaleReversals(
  tx: TenantTx,
  input: InsertSaleReversalsInput,
): Promise<{ movements: number; layers: number }> {
  const rows = await tx.$queryRaw<{ movements: number; layers: number }[]>`
    WITH src AS (
      SELECT m.id, m.lot_id, m.variant_id, m.serial_unit_id, m.qty, m.uom, m.total_cost_pyg,
             m.reference_type, m.reference_id, m.sale_order_line_id
        FROM app.inventory_movements m
       WHERE m.tenant_id = ${input.tenantId}::uuid
         AND m.movement_type = 'sale'
         AND m.id = ANY(${[...input.movementIds]}::bigint[])
       ORDER BY m.id
    ), ins AS (
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, serial_unit_id, qty, uom, movement_type, total_cost_pyg,
         reference_type, reference_id, sale_order_line_id, reverses_movement_id, occurred_at,
         created_by, note)
      SELECT ${input.tenantId}::uuid, s.lot_id, s.variant_id, s.serial_unit_id, -s.qty, s.uom,
             'return_in', s.total_cost_pyg, s.reference_type, s.reference_id,
             s.sale_order_line_id, s.id, ${input.occurredAt.toISOString()}::timestamptz,
             ${input.createdBy}::uuid, ${input.note}
        FROM src s
       ORDER BY s.id
      RETURNING id, reverses_movement_id
    ), lay AS (
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      SELECT ${input.tenantId}::uuid, i.id, a.lot_id, a.qty, a.unit_cost_pyg, a.total_cost_pyg
        FROM ins i
        JOIN app.movement_cost_allocations a
          ON a.movement_id = i.reverses_movement_id AND a.tenant_id = ${input.tenantId}::uuid
      RETURNING id
    )
    SELECT (SELECT count(*) FROM ins)::int AS movements, (SELECT count(*) FROM lay)::int AS layers`;
  return rows[0] ?? { movements: 0, layers: 0 };
}

// ---------------------------------------------------------------------
// Apertura de frasco — WP-C11 (RN-LOT-02, ADR-009).
// ---------------------------------------------------------------------
const LOT_FOR_OPENING_INCLUDE = { inventory_balances: true, product_variants: true } as const;

/** El lote sellado a abrir, con su saldo y el tipo/producto de su variante. */
export type LotForOpeningRow = Prisma.inventory_lotsGetPayload<{
  include: typeof LOT_FOR_OPENING_INCLUDE;
}>;

/**
 * El sellado a abrir, con su saldo y su variante, SIN bloquear. El servicio
 * toma antes el bloqueo de la variante del sellado y la del granel, y después
 * el lote (`lockVariantsThenLots`, RN-RES-07), y recién entonces llama a esta
 * lectura: en READ COMMITTED cada sentencia toma un snapshot nuevo, así que ve
 * lo que dejó quien tenía el bloqueo antes. Los lotes que nacen en la apertura
 * son nuevos e invisibles para cualquier otra transacción: no se bloquean. Dos
 * aperturas del mismo lote se serializan por la variante: la segunda espera,
 * lee `open_for_decant` y el dominio la rechaza (caso borde 5).
 */
export async function findLotForOpening(
  tx: TenantTx,
  lotId: string,
): Promise<LotForOpeningRow | null> {
  return tx.inventory_lots.findFirst({
    where: { id: lotId },
    include: LOT_FOR_OPENING_INCLUDE,
  });
}

/**
 * Lo mínimo del lote a abrir, leído SIN bloquear: de qué variante es, de qué
 * producto y de qué tipo. Con eso el servicio sabe QUÉ variantes bloquear antes
 * que el lote (RN-RES-07); el lote se relee y se revalida ya bloqueado.
 */
export async function peekLotForOpening(tx: TenantTx, lotId: string) {
  return tx.inventory_lots.findFirst({
    where: { id: lotId },
    select: {
      variant_id: true,
      product_variants: { select: { product_id: true, variant_type: true } },
    },
  });
}

/** Las variantes de granel de un producto: el índice de 0028 garantiza a lo sumo una. */
export async function findBulkVariantIds(tx: TenantTx, productId: string): Promise<string[]> {
  const rows = await tx.product_variants.findMany({
    where: { product_id: productId, variant_type: "bulk" },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

/** `perfume_details.nominal_volume_ml` del producto, o `null` si no es un perfume. */
export async function findNominalVolumeMl(tx: TenantTx, productId: string): Promise<number | null> {
  const details = await tx.perfume_details.findFirst({
    where: { product_id: productId },
    select: { nominal_volume_ml: true },
  });
  return details ? details.nominal_volume_ml.toNumber() : null;
}

export interface InsertLotInput {
  readonly tenantId: string;
  readonly variantId: string;
  /** `null` en un lote sin padre: el alta por ajuste (WP-C11b) no deriva de otro lote. */
  readonly parentLotId: string | null;
  readonly status: "available" | "open_for_decant";
  readonly qtyInitial: number;
  readonly uom: "unit" | "ml";
  readonly unitCostMinor: bigint;
  readonly currency: string;
  readonly fxRateToPyg: Prisma.Decimal;
  readonly landedCostPyg: bigint;
  readonly unitLandedCostPyg: bigint;
  readonly batchCode: string | null;
  readonly manufacturedAt: Date | null;
  readonly expiryAt: Date | null;
  readonly openedAt: Date | null;
  readonly receivedAt: Date;
}

/**
 * Alta de un lote derivado de otro (`parent_lot_id`). El `id` lo genera el
 * dominio (`IdGenerator`): se pasa acá para que los movimientos, que ya
 * apuntan a él, no dependan de una segunda lectura. La fila de saldo nace en
 * cero con el lote (trigger `init_lot_balance`).
 */
export async function insertDerivedLot(
  tx: TenantTx,
  id: string,
  input: InsertLotInput,
): Promise<void> {
  await tx.inventory_lots.create({
    data: {
      id,
      tenant_id: input.tenantId,
      variant_id: input.variantId,
      parent_lot_id: input.parentLotId,
      status: input.status,
      qty_initial: input.qtyInitial,
      uom: input.uom,
      unit_cost_minor: input.unitCostMinor,
      currency: input.currency,
      fx_rate_to_pyg: input.fxRateToPyg,
      landed_cost_pyg: input.landedCostPyg,
      unit_landed_cost_pyg: input.unitLandedCostPyg,
      batch_code: input.batchCode,
      manufactured_at: input.manufacturedAt,
      expiry_at: input.expiryAt,
      opened_at: input.openedAt,
      received_at: input.receivedAt,
    },
  });
}

/** RN-LOT-02 paso 2: el sellado pasa a `open_for_decant`. Es terminal (RN-LOT-03, 0023). */
export async function markLotOpenForDecant(
  tx: TenantTx,
  lotId: string,
  openedAt: Date,
): Promise<void> {
  await tx.inventory_lots.update({
    where: { id: lotId },
    data: { status: "open_for_decant", opened_at: openedAt },
  });
}

export interface InsertTransferMovementInput {
  readonly tenantId: string;
  readonly lotId: string;
  readonly variantId: string;
  readonly qty: number;
  readonly uom: "unit" | "ml";
  readonly movementType: "transfer_in" | "transfer_out";
  readonly totalCostPyg: bigint;
  readonly referenceType: "lot_separation" | "lot_opening";
  readonly referenceId: string;
  readonly createdBy: string;
}

/** Movimiento de la separación o de la apertura de un frasco: solo `transfer_in`/`transfer_out`. */
export async function insertTransferMovement(
  tx: TenantTx,
  input: InsertTransferMovementInput,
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
      reference_type: input.referenceType,
      reference_id: input.referenceId,
      created_by: input.createdBy,
    },
    select: { id: true },
  });
  return row.id;
}

export async function findMovementsByIds(tx: TenantTx, ids: bigint[]): Promise<MovementRow[]> {
  return tx.inventory_movements.findMany({ where: { id: { in: ids } }, orderBy: { id: "asc" } });
}

// ---------------------------------------------------------------------
// Unidades serializadas — WP-C12 (RF-INV-10, RN-SER-01…04).
// ---------------------------------------------------------------------
export type SerializedUnitRow = Prisma.serialized_unitsGetPayload<Record<string, never>>;

const LOT_FOR_SERIALS_INCLUDE = { product_variants: true } as const;

/** El lote contra el que se registra una unidad, con la variante que dice si es serializada. */
export type LotForSerialsRow = Prisma.inventory_lotsGetPayload<{
  include: typeof LOT_FOR_SERIALS_INCLUDE;
}>;

/**
 * Lee el lote contra el que se registra una unidad. RN-SER-03 (las unidades
 * registradas no superan `qty_initial`) es una lectura seguida de una
 * escritura: dos altas simultáneas ven "2 de 3" y registran la cuarta. El
 * bloqueo (la variante y después el lote, `lockLotWithItsVariant`, RN-RES-07)
 * tiene que tomarse ANTES de contar, y solo lo cierra si todas las altas del
 * lote pasan por ahí. Un `CHECK` no lo puede impedir: cuenta filas de otra
 * tabla.
 */
export async function findLotForSerialRegistration(
  tx: TenantTx,
  lotId: string,
): Promise<LotForSerialsRow | null> {
  return tx.inventory_lots.findFirst({
    where: { id: lotId },
    include: LOT_FOR_SERIALS_INCLUDE,
  });
}

/** Unidades registradas del lote, de TODOS los estados: las vendidas también cuentan (RN-SER-03). */
export async function countSerializedUnitsOfLot(tx: TenantTx, lotId: string): Promise<number> {
  return tx.serialized_units.count({ where: { lot_id: lotId } });
}

/** Unidades registradas de la variante, de TODOS los estados: las vendidas también cuentan (RN-SER-03). */
export async function countSerializedUnitsOfVariant(
  tx: TenantTx,
  variantId: string,
): Promise<number> {
  return tx.serialized_units.count({ where: { variant_id: variantId } });
}

export interface InsertSerializedUnitInput {
  readonly id: string;
  readonly tenantId: string;
  readonly variantId: string;
  readonly lotId: string;
  readonly serialNumber: string;
  readonly warrantyUntil: Date | null;
  readonly notes: string | null;
}

/**
 * Inserta la unidad y dice si quedó creada. `ON CONFLICT DO NOTHING`: un número de
 * serie repetido en el tenant (RN-SER-01, `UNIQUE (tenant_id, serial_number)`) no
 * lanza, devuelve `false`. La unicidad la sigue imponiendo la base; esto solo evita
 * que el rechazo llegue como un error interno, y sin la carrera de "leer si existe y
 * después insertar".
 *
 * **Va por SQL crudo a propósito** (WP-B20): el trigger `trg_serial_unit_variant_flag`
 * (0047) rechaza una unidad en una variante que no es serializada con SQLSTATE 23514, y
 * con el cliente tipado (`createMany`) ese rechazo llega como un error sin código que el
 * mapeo convierte en 500. Con `$executeRaw` llega como P2010 con el SQLSTATE, que el
 * servicio reconoce con `hasSqlState` (docs/api-conventions.md §4.4).
 */
export async function insertSerializedUnit(
  tx: TenantTx,
  input: InsertSerializedUnitInput,
): Promise<boolean> {
  const warrantyUntil = input.warrantyUntil ? input.warrantyUntil.toISOString().slice(0, 10) : null;
  const inserted = await tx.$executeRaw`
    INSERT INTO app.serialized_units
      (id, tenant_id, variant_id, lot_id, serial_number, warranty_until, notes)
    VALUES (${input.id}::uuid, ${input.tenantId}::uuid, ${input.variantId}::uuid,
            ${input.lotId}::uuid, ${input.serialNumber}::text, ${warrantyUntil}::date,
            ${input.notes}::text)
    ON CONFLICT DO NOTHING`;
  return inserted === 1;
}

export async function findSerializedUnitById(
  tx: TenantTx,
  id: string,
): Promise<SerializedUnitRow | null> {
  return tx.serialized_units.findFirst({ where: { id } });
}

export interface ListSerializedUnitsFilter {
  readonly serialNumber: string | undefined;
  readonly lotId: string | undefined;
  readonly variantId: string | undefined;
  readonly status: SerializedUnitRow["status"] | undefined;
  readonly cursorId: string | undefined;
  readonly limit: number;
}

export async function listSerializedUnits(
  tx: TenantTx,
  filter: ListSerializedUnitsFilter,
): Promise<SerializedUnitRow[]> {
  return tx.serialized_units.findMany({
    where: {
      serial_number: filter.serialNumber,
      lot_id: filter.lotId,
      variant_id: filter.variantId,
      status: filter.status,
    },
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    ...(filter.cursorId && { cursor: { id: filter.cursorId }, skip: 1 }),
    take: filter.limit + 1,
  });
}

// Cola de inspección — WP-E08b. Solo se seleccionan columnas sin costo: ni el lote ni la variante
// se traen enteros (`unit_cost_minor`, `landed_cost_pyg`, `price_pyg` no salen de la base).
const RETURNED_UNIT_SELECT = {
  id: true,
  serial_number: true,
  variant_id: true,
  lot_id: true,
  inventory_lots: { select: { lot_code: true } },
  product_variants: { select: { sku: true, products: { select: { name: true } } } },
} as const;

export type ReturnedSerializedUnitRow = Prisma.serialized_unitsGetPayload<{
  select: typeof RETURNED_UNIT_SELECT;
}>;

/**
 * Las unidades `returned` del tenant, por fecha de ALTA de la unidad (`created_at` descendente, `id`
 * de desempate), no por fecha de devolución: es el mismo orden y el mismo cursor (un id) que
 * `listSerializedUnits`, estable entre páginas. Ordenar por el último `return_in` pediría un cursor
 * compuesto (fecha de devolución, id) y tratar aparte las unidades sin `return_in`; la pantalla muestra
 * la fecha de devolución en su columna, y la cola de un comercio de este tamaño entra en una página.
 */
export async function listReturnedSerializedUnits(
  tx: TenantTx,
  filter: { readonly cursorId: string | undefined; readonly limit: number },
): Promise<ReturnedSerializedUnitRow[]> {
  return tx.serialized_units.findMany({
    where: { status: "returned" },
    select: RETURNED_UNIT_SELECT,
    orderBy: [{ created_at: "desc" }, { id: "desc" }],
    ...(filter.cursorId && { cursor: { id: filter.cursorId }, skip: 1 }),
    take: filter.limit + 1,
  });
}

export interface UnitReturnOrigin {
  readonly serial_unit_id: string;
  readonly occurred_at: Date;
  readonly order_id: string | null;
  readonly order_code: string | null;
}

/**
 * Por cada unidad, su `return_in` más reciente y el pedido que anuló (la reversión copia
 * `reference_type = 'sale_order'` y `reference_id` de la salida, WP-C21). Sin costos: ni el del
 * movimiento ni los importes del pedido. Una unidad sin `return_in` no tiene fila.
 */
export async function findReturnOriginsOfUnits(
  tx: TenantTx,
  tenantId: string,
  serialUnitIds: readonly string[],
): Promise<UnitReturnOrigin[]> {
  if (serialUnitIds.length === 0) return [];
  return tx.$queryRaw<UnitReturnOrigin[]>`
    SELECT DISTINCT ON (m.serial_unit_id)
           m.serial_unit_id, m.occurred_at, o.id AS order_id, o.code AS order_code
      FROM app.inventory_movements m
      LEFT JOIN app.sale_orders o
        ON m.reference_type = 'sale_order'
       AND o.id = m.reference_id
       AND o.tenant_id = m.tenant_id
     WHERE m.tenant_id = ${tenantId}::uuid
       AND m.movement_type = 'return_in'
       AND m.serial_unit_id = ANY(${[...serialUnitIds]}::uuid[])
     ORDER BY m.serial_unit_id, m.occurred_at DESC, m.id DESC`;
}

/** Movimientos que mencionan la unidad, en orden de ocurrencia. */
export async function listMovementsBySerialUnit(
  tx: TenantTx,
  serialUnitId: string,
): Promise<MovementRow[]> {
  return tx.inventory_movements.findMany({
    where: { serial_unit_id: serialUnitId },
    orderBy: [{ occurred_at: "asc" }, { id: "asc" }],
  });
}

// ---------------------------------------------------------------------
// Inspección de una unidad devuelta — WP-C21d (caso borde 14, RN-SER-05).
// ---------------------------------------------------------------------

/**
 * Lote y variante de una unidad, leídos SIN bloquear: es lo primero que necesita quien solo
 * conoce la unidad para bloquear la variante y el lote ANTES que la fila de la unidad
 * (RN-RES-07). `null` si la unidad no existe en el tenant.
 */
export async function peekSerializedUnit(
  tx: TenantTx,
  tenantId: string,
  id: string,
): Promise<{ variant_id: string; lot_id: string | null } | null> {
  return tx.serialized_units.findFirst({
    where: { id, tenant_id: tenantId },
    select: { variant_id: true, lot_id: true },
  });
}

/**
 * Bloquea la fila de la unidad y devuelve su estado ACTUAL, ya con la variante y el lote
 * tomados: la unidad va después de ellos en el orden de bloqueo, igual que en la venta y la
 * anulación. `FOR UPDATE` espera a quien la tenga (otra liberación de la misma unidad): el
 * segundo ve el estado que dejó el primero.
 */
export async function lockSerializedUnit(
  tx: TenantTx,
  tenantId: string,
  id: string,
): Promise<{ id: string; status: SerializedUnitRow["status"]; lot_id: string | null } | null> {
  const rows = await tx.$queryRaw<
    { id: string; status: SerializedUnitRow["status"]; lot_id: string | null }[]
  >`
    SELECT u.id, u.status, u.lot_id
      FROM app.serialized_units u
     WHERE u.id = ${id}::uuid AND u.tenant_id = ${tenantId}::uuid
       FOR UPDATE OF u`;
  return rows[0] ?? null;
}

/** Estado del lote de la unidad, leído con el lote ya bloqueado. */
export async function findLotStatus(
  tx: TenantTx,
  tenantId: string,
  lotId: string,
): Promise<Prisma.inventory_lotsGetPayload<{ select: { status: true } }> | null> {
  return tx.inventory_lots.findFirst({
    where: { id: lotId, tenant_id: tenantId },
    select: { status: true },
  });
}

/**
 * `returned` → el destino de la inspección, solo si sigue `returned`: la guarda va en el
 * `WHERE`, no en una lectura previa. No toca el ledger: el saldo del lote ya incluye la
 * unidad desde la anulación (el `return_in`), y lo que cambia es si cuenta como disponible
 * (`v_stock_available`, 0049). Devuelve cuántas tomó.
 */
export async function releaseReturnedSerializedUnit(
  tx: TenantTx,
  tenantId: string,
  id: string,
  destination: "available" | "quarantine" | "damaged" | "refurbished",
): Promise<number> {
  return tx.$executeRaw`
    UPDATE app.serialized_units
       SET status = ${destination}::app.serial_status
     WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid AND status = 'returned'`;
}

// ---------------------------------------------------------------------
// Alta de un lote sellado por ajuste — WP-C11b (caso borde 22, RN-LOT-03).
// ---------------------------------------------------------------------
/**
 * Lo mínimo del lote abierto, leído SIN bloquear: de qué variante es y, con
 * sus hijos de granel, qué variantes y lotes bloquear antes de decidir
 * (RN-RES-07). El lote y su estado se releen ya bloqueados.
 */
export async function peekOpenedLotForRestoration(tx: TenantTx, lotId: string) {
  const lot = await tx.inventory_lots.findFirst({
    where: { id: lotId },
    select: { variant_id: true },
  });
  if (!lot) return null;
  const children = await tx.inventory_lots.findMany({
    where: { parent_lot_id: lotId, uom: "ml" },
    select: { id: true, variant_id: true },
  });
  return {
    variantId: lot.variant_id,
    childLotIds: children.map((child) => child.id),
    childVariantIds: children.map((child) => child.variant_id),
  };
}

const LOT_FOR_RESTORATION_INCLUDE = { product_variants: true, inventory_balances: true } as const;

export type LotForRestorationRow = Prisma.inventory_lotsGetPayload<{
  include: typeof LOT_FOR_RESTORATION_INCLUDE;
}>;

/** El lote abierto, con la variante de la que sale `is_serialized`. Se lee con las variantes y los lotes ya bloqueados. */
export async function findLotForRestoration(
  tx: TenantTx,
  lotId: string,
): Promise<LotForRestorationRow | null> {
  return tx.inventory_lots.findFirst({
    where: { id: lotId },
    include: LOT_FOR_RESTORATION_INCLUDE,
  });
}

export interface BulkChildrenState {
  /** Cuántos lotes de granel hijos tiene: una apertura siempre deja uno. */
  readonly lotCount: number;
  /** Saldo (ml) sumado de los lotes de granel hijos. */
  readonly onHand: number;
  /** Algún hijo tiene un movimiento que no es la entrada de la apertura ni un ajuste. */
  readonly wasUsed: boolean;
}

/**
 * Estado de los granel hijos del lote abierto: su saldo y si se usaron de
 * verdad. «Usar» es cualquier movimiento que no sea la entrada de la apertura
 * (`transfer_in`) ni un ajuste: un decant, una merma, una venta o una
 * devolución (`decant_consumption`, `waste`, `bom_consumption`, ...).
 */
export async function findBulkChildrenState(
  tx: TenantTx,
  openedLotId: string,
): Promise<BulkChildrenState> {
  const rows = await tx.$queryRaw<
    { lot_count: number; on_hand: { toNumber(): number }; was_used: boolean }[]
  >`
    SELECT count(*)::int AS lot_count,
           COALESCE(sum(b.on_hand), 0) AS on_hand,
           COALESCE(bool_or(EXISTS (
             SELECT 1 FROM app.inventory_movements m
              WHERE m.lot_id = l.id
                AND m.movement_type NOT IN ('transfer_in', 'adjustment'))), false) AS was_used
      FROM app.inventory_lots l
      JOIN app.inventory_balances b ON b.lot_id = l.id
     WHERE l.parent_lot_id = ${openedLotId}::uuid AND l.uom = 'ml'`;
  const row = rows[0];
  return {
    lotCount: row ? row.lot_count : 0,
    onHand: row ? row.on_hand.toNumber() : 0,
    wasUsed: row ? row.was_used : false,
  };
}

export const LOT_RESTORATION_REFERENCE_TYPE = "lot_restoration";

/** Frascos ya repuestos desde este lote abierto: la suma de los ajustes de alta que lo citan. */
export async function sumRestoredUnits(tx: TenantTx, openedLotId: string): Promise<number> {
  const rows = await tx.$queryRaw<{ restored: { toNumber(): number } }[]>`
    SELECT COALESCE(sum(m.qty), 0) AS restored
      FROM app.inventory_movements m
     WHERE m.movement_type = 'adjustment'
       AND m.reference_type = ${LOT_RESTORATION_REFERENCE_TYPE}
       AND m.reference_id = ${openedLotId}::uuid`;
  return rows[0] ? rows[0].restored.toNumber() : 0;
}

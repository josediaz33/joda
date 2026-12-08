import {
  DEFAULT_PAGE_SIZE,
  type AdminMovement,
  type AdminSerializedUnit,
  type CreateAdjustmentInput,
  type CreateSealedLotInput,
  type CreateSealedLotOutput,
  type CreateSerializedUnitInput,
  type ListSerializedUnitsInput,
  type ListReturnedSerializedUnitsInput,
  type ListReturnedSerializedUnitsOutput,
  type ListSerializedUnitsOutput,
  type LotHistory,
  type LotHistoryInput,
  type OpenLotInput,
  type OpenLotOutput,
  type ReleaseSerializedUnitInput,
  type SerializedUnitHistory,
  type SerializedUnitHistoryInput,
  type StockAvailability,
  type StockAvailabilityInput,
} from "@joda/contracts";
import {
  Money,
  Quantity,
  openLot as planLotOpening,
  planInventoryAdjustment,
  planSealedLotRestoration,
  planSerializedUnitRegistration,
  planSerializedUnitRelease,
  type Clock,
  type Currency,
  type IdGenerator,
  type LotOpening,
  type LotOpeningError,
  type LotOpeningMovement,
  type SealedLotRestorationError,
  type SerializedUnitRegistrationError,
  type SerializedUnitReleaseError,
} from "@joda/domain";
import type { PrismaClient } from "@joda/db";
import { recordAuditEntry } from "../../db/audit.js";
import { decodeCursor, encodeCursor } from "../../db/cursor.js";
import { lockLotWithItsVariant, lockVariantsThenLots } from "../../db/stockLocks.js";
import { withIdempotentTx } from "../../db/withIdempotentTx.js";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { buildIdempotencyRequest } from "../../middleware/idempotency.js";
import { appError, hasSqlState, toTRPCError } from "../../middleware/errorMapper.js";
import type { RequestContext } from "../../trpc/context.js";
import * as reservationsRepo from "../reservations/repository.js";
import {
  toAdminLot,
  toAdminMovement,
  toAdminReturnedSerializedUnit,
  toAdminSerializedUnit,
  toStockAvailability,
} from "./mappers.js";
import * as repo from "./repository.js";

const NOT_FOUND_ERROR = appError("NOT_FOUND", 404, "No encontrado.");

/** Mismo criterio que requireStaffContext de modules/catalog/router.ts — acá vive en el service porque createAdjustment necesita además ip/userAgent/requestId de RequestContext, no solo el trío de TenantTxContext. */
function requireStaffContext(ctx: RequestContext): TenantTxContext {
  if (ctx.audience === "staff" && ctx.userId && ctx.tenantId && ctx.sessionId) {
    return {
      userId: ctx.userId,
      tenantId: ctx.tenantId,
      audience: ctx.audience,
      sessionId: ctx.sessionId,
    };
  }
  throw toTRPCError(
    appError("UNAUTHENTICATED_SESSION_EXPIRED", 401, "Necesitás una sesión de personal."),
  );
}

// ---------------------------------------------------------------------
// Saldo — RF-INV-03.
// ---------------------------------------------------------------------
export async function getStockAvailability(
  db: PrismaClient,
  ctx: RequestContext,
  input: StockAvailabilityInput,
): Promise<StockAvailability> {
  const session = requireStaffContext(ctx);
  return withTenantTx(db, session, async (tx) => {
    if (!(await repo.variantExists(tx, input.variantId))) throw toTRPCError(NOT_FOUND_ERROR);
    const row = await repo.findStockAvailability(tx, input.variantId);
    return toStockAvailability(input.variantId, row);
  });
}

// ---------------------------------------------------------------------
// Historial de lote — RF-INV-05.
// ---------------------------------------------------------------------
export async function getLotHistory(
  db: PrismaClient,
  ctx: RequestContext,
  input: LotHistoryInput,
): Promise<LotHistory> {
  const session = requireStaffContext(ctx);
  return withTenantTx(db, session, async (tx) => {
    const lotRow = await repo.findLotWithBalance(tx, input.lotId);
    if (!lotRow) throw toTRPCError(NOT_FOUND_ERROR);

    const movementRows = await repo.listMovementsByLot(tx, input.lotId);
    return { lot: toAdminLot(lotRow), movements: movementRows.map(toAdminMovement) };
  });
}

// ---------------------------------------------------------------------
// Ajuste manual — RF-INV-04. ADR-007: corregir un error es INSERTAR un
// movimiento de ajuste, nunca editar el saldo ni un movimiento existente.
// ---------------------------------------------------------------------
const QTY_MUST_BE_INTEGER_ERROR = appError(
  "VALIDATION_QTY_MUST_BE_INTEGER",
  400,
  "Este lote se mide en unidades enteras; la cantidad del ajuste no puede tener decimales.",
);

function insufficientStockError(lotId: string, currentOnHand: number, qty: number) {
  return appError(
    "CONFLICT_INSUFFICIENT_STOCK",
    409,
    "El ajuste dejaría el saldo del lote en negativo.",
    { lotId, currentOnHand, qty },
  );
}

export async function createAdjustment(
  db: PrismaClient,
  ctx: RequestContext,
  input: CreateAdjustmentInput,
): Promise<AdminMovement> {
  const session = requireStaffContext(ctx);
  const idempotency = buildIdempotencyRequest(ctx.req, input);

  const { result } = await withIdempotentTx(db, session, idempotency, async (tx) => {
    // RN-RES-07: la variante del lote y después el lote, antes de leer el saldo.
    if (!(await lockLotWithItsVariant(tx, session.tenantId, input.lotId))) {
      throw toTRPCError(NOT_FOUND_ERROR);
    }
    const lot = await repo.findLotForAdjustment(tx, input.lotId);
    if (!lot) throw toTRPCError(NOT_FOUND_ERROR);

    if (lot.uom === "unit" && !Number.isInteger(input.qty)) {
      throw toTRPCError(QTY_MUST_BE_INTEGER_ERROR);
    }

    const delta = lot.uom === "unit" ? Quantity.units(input.qty) : Quantity.ml(input.qty);
    const currentOnHand = lot.uom === "unit" ? Quantity.units(lot.onHand) : Quantity.ml(lot.onHand);

    const plan = planInventoryAdjustment({
      lotId: lot.id,
      currentOnHand,
      delta,
      unitCost: Money.pyg(lot.unitLandedCostPyg),
    });

    if (!plan.ok) {
      throw toTRPCError(insufficientStockError(lot.id, lot.onHand, input.qty));
    }

    const movementId = await repo.insertAdjustmentMovement(tx, {
      tenantId: session.tenantId,
      lotId: lot.id,
      variantId: lot.variantId,
      qty: input.qty,
      uom: lot.uom,
      totalCostPyg: plan.value.totalCost?.minor ?? null,
      createdBy: session.userId,
      note: input.reason,
    });

    if (plan.value.costLayer) {
      await repo.insertCostAllocation(tx, {
        tenantId: session.tenantId,
        movementId,
        lotId: plan.value.costLayer.lotId,
        qty: plan.value.costLayer.qty.value,
        unitCostPyg: plan.value.costLayer.unitCost.minor,
        totalCostPyg: plan.value.costLayer.totalCost.minor,
      });
    }

    await recordAuditEntry(tx, {
      tenantId: session.tenantId,
      actorId: session.userId,
      audience: session.audience,
      action: "inventory.adjustment.create",
      entity: "inventory_movements",
      // `entity_id` es `uuid` (audit_log, packages/db/prisma/schema.prisma) —
      // inventory_movements.id es bigint identity, no representable ahí. El
      // id del movimiento va en `after` en vez de forzar un tipo que no le
      // corresponde.
      entityId: null,
      before: null,
      after: {
        movementId: movementId.toString(),
        lotId: lot.id,
        qty: String(input.qty),
        reason: input.reason,
      },
      ip: ctx.req.ip,
      userAgent: ctx.req.headers["user-agent"] ?? null,
      requestId: ctx.requestId,
    });

    const row = await repo.findMovementById(tx, movementId);
    if (!row)
      throw new Error(`movimiento ${movementId} no se pudo releer dentro de la misma transacción`);
    return { result: toAdminMovement(row), statusCode: 200 };
  });

  return result;
}

// ---------------------------------------------------------------------
// Apertura de frasco — RF-INV-08, RN-LOT-02, ADR-009 (WP-C11). Una
// CONVERSIÓN entre lotes, no un cambio de estado. El dominio decide qué se
// mueve (`openLot`, incluida la separación previa del caso borde 21); acá se
// lee, se bloquea y se persiste, todo en la misma transacción.
// ---------------------------------------------------------------------

/** Lo que el servicio de apertura necesita del entorno y no puede leer solo (.claude/rules/domain.md: reloj e ids entran por puerto). */
export interface InventoryServiceDeps {
  readonly clock: Clock;
  readonly idGenerator: IdGenerator;
}

const LOT_NOT_SEALED_ERROR = appError(
  "CONFLICT_LOT_NOT_SEALED",
  409,
  "Solo se puede abrir un lote de una variante sellada.",
);

const BULK_VARIANT_MISSING_ERROR = appError(
  "CONFLICT_BULK_VARIANT_MISSING",
  409,
  "El producto no tiene una variante de granel. Creala en el catálogo antes de abrir un frasco.",
);

const NOMINAL_VOLUME_MISSING_ERROR = appError(
  "CONFLICT_NOMINAL_VOLUME_MISSING",
  409,
  "El producto no tiene volumen nominal: no se puede calcular el granel del frasco.",
);

function openingError(error: LotOpeningError) {
  switch (error.code) {
    case "SEALED_LOT_NOT_OPENABLE":
      return appError(
        "CONFLICT_LOT_NOT_OPENABLE",
        409,
        "Este lote no se puede abrir: ya fue abierto o no está disponible.",
        { status: error.status },
      );
    case "SEALED_LOT_WITHOUT_STOCK":
      return appError("CONFLICT_INSUFFICIENT_STOCK", 409, "El lote no tiene frascos para abrir.", {
        onHand: error.onHand.value,
      });
    case "SEALED_LOT_RESERVED":
      return appError(
        "CONFLICT_LOT_RESERVED",
        409,
        "Este lote tiene una reserva vigente: es una promesa sobre ese frasco y abrirlo la rompería. Esperá a que se libere o abrí otro lote.",
      );
    case "SEALED_VARIANT_NOT_AVAILABLE":
      return appError(
        "CONFLICT_INSUFFICIENT_STOCK",
        409,
        "No hay frascos disponibles de esta variante: los que quedan están reservados.",
        { available: error.available.value },
      );
  }
}

/** RN-LOT-02 y caso borde 21: la apertura abre UNA unidad; si el lote tiene varias, separa primero esa unidad en su propio lote. */
export async function openLot(
  db: PrismaClient,
  deps: InventoryServiceDeps,
  ctx: RequestContext,
  input: OpenLotInput,
): Promise<OpenLotOutput> {
  const session = requireStaffContext(ctx);
  const idempotency = buildIdempotencyRequest(ctx.req, input);

  const { result } = await withIdempotentTx(db, session, idempotency, async (tx) => {
    // RN-RES-07 · el orden de bloqueo único. Quien solo conoce el lote lee su
    // variante SIN bloquear, bloquea las variantes —la del sellado y la del
    // granel que va a nacer: el `INSERT` del lote y de los movimientos del
    // granel espera a quien tiene esa variante— y después el lote, y revalida.
    const peek = await repo.peekLotForOpening(tx, input.lotId);
    if (!peek) throw toTRPCError(NOT_FOUND_ERROR);
    if (peek.product_variants.variant_type !== "sealed") throw toTRPCError(LOT_NOT_SEALED_ERROR);

    const productId = peek.product_variants.product_id;
    // A lo sumo una por producto: lo impone el índice único parcial de 0028.
    const [bulkVariantId] = await repo.findBulkVariantIds(tx, productId);
    if (bulkVariantId === undefined) throw toTRPCError(BULK_VARIANT_MISSING_ERROR);

    await lockVariantsThenLots(tx, session.tenantId, {
      variantIds: [peek.variant_id, bulkVariantId],
      lotIds: [input.lotId],
    });
    // Con las variantes y el lote bloqueados: dos aperturas del mismo lote (o de
    // lotes de la misma variante) se serializan, y la segunda ve `open_for_decant`
    // (caso borde 5) y el disponible que dejó la primera.
    const lot = await repo.findLotForOpening(tx, input.lotId);
    if (!lot) throw toTRPCError(NOT_FOUND_ERROR);
    if (lot.variant_id !== peek.variant_id) {
      throw new Error(`el lote ${lot.id} cambió de variante mientras se bloqueaba`);
    }
    const nominalVolumeMl = await repo.findNominalVolumeMl(tx, productId);
    if (nominalVolumeMl === null) throw toTRPCError(NOMINAL_VOLUME_MISSING_ERROR);

    // RN-RES-03, RN-LOT-02: disponible DESPUÉS de las reservas de la variante, y
    // sin una reserva viva atada a este lote (RN-RES-06). Se lee con la variante
    // bloqueada: nadie reserva ni abre otro frasco de ella entre esta lectura y
    // la escritura, que era el hueco que dejó anotado WP-C11.
    const availability = toStockAvailability(
      lot.variant_id,
      await repo.findStockAvailability(tx, lot.variant_id),
    );
    const lotHasLiveReservation = await reservationsRepo.hasLiveReservationOnLot(
      tx,
      session.tenantId,
      lot.id,
    );

    const plan = planLotOpening({
      sealedLot: {
        id: lot.id,
        status: lot.status,
        qtyInitial: Quantity.units(lot.qty_initial.toNumber()),
        onHand: Quantity.units(lot.inventory_balances?.on_hand.toNumber() ?? 0),
        unitLandedCostPyg: Money.pyg(lot.unit_landed_cost_pyg),
        // Informativo: el costo de la mercadería sale de los campos en guaraníes.
        unitCost: Money.of(lot.unit_cost_minor, lot.currency as Currency),
      },
      nominalVolumeMl,
      variantAvailable: Quantity.units(availability.available),
      lotHasLiveReservation,
      clock: deps.clock,
      idGenerator: deps.idGenerator,
    });
    if (!plan.ok) throw toTRPCError(openingError(plan.error));
    const opening = plan.value;

    const movementIds = await persistOpening(tx, session, lot, bulkVariantId, opening);

    await recordAuditEntry(tx, {
      tenantId: session.tenantId,
      actorId: session.userId,
      audience: session.audience,
      action: "inventory.lot.open",
      entity: "inventory_lots",
      entityId: opening.sealedLotId,
      before: { lotId: lot.id, status: lot.status },
      after: {
        sourceLotId: opening.separation ? lot.id : null,
        openedSealedLotId: opening.sealedLotId,
        bulkLotId: opening.bulkLot.id,
        bulkQtyMl: String(opening.bulkLot.qtyInitial.value),
        unitLandedCostPyg: opening.bulkLot.landedCostPyg.minor.toString(),
      },
      ip: ctx.req.ip,
      userAgent: ctx.req.headers["user-agent"] ?? null,
      requestId: ctx.requestId,
    });

    return { result: await buildOpenLotOutput(tx, lot.id, opening, movementIds), statusCode: 200 };
  });

  return result;
}

/**
 * Escribe la apertura en el orden de RN-LOT-02: la unidad SALE del lote
 * (con su capa de costo) antes de que el sellado cambie de estado — un
 * sellado abierto no admite movimientos (RN-LOT-03) — y el granel NACE antes
 * de recibir su entrada. Devuelve los ids de los movimientos, en ese orden.
 */
async function persistOpening(
  tx: TenantTx,
  session: TenantTxContext,
  lot: repo.LotForOpeningRow,
  bulkVariantId: string,
  opening: LotOpening,
): Promise<bigint[]> {
  const inherited = {
    tenantId: session.tenantId,
    fxRateToPyg: lot.fx_rate_to_pyg,
    batchCode: lot.batch_code,
    manufacturedAt: lot.manufactured_at,
    expiryAt: lot.expiry_at,
  };
  const movementIds: bigint[] = [];

  async function recordMovement(movement: LotOpeningMovement): Promise<void> {
    const isBulk = movement.lotId === opening.bulkLot.id;
    const movementId = await repo.insertTransferMovement(tx, {
      tenantId: session.tenantId,
      lotId: movement.lotId,
      variantId: isBulk ? bulkVariantId : lot.variant_id,
      qty: movement.qty.value,
      uom: movement.qty.uom,
      movementType: movement.movementType,
      totalCostPyg: movement.totalCost.minor,
      referenceType: movement.purpose === "separation" ? "lot_separation" : "lot_opening",
      referenceId:
        movement.purpose === "separation" && opening.separation
          ? opening.separation.unitLot.id
          : opening.sealedLotId,
      createdBy: session.userId,
    });
    movementIds.push(movementId);
    if (movement.costLayer) {
      await repo.insertCostAllocation(tx, {
        tenantId: session.tenantId,
        movementId,
        lotId: movement.costLayer.lotId,
        qty: movement.costLayer.qty.value,
        unitCostPyg: movement.costLayer.unitCost.minor,
        totalCostPyg: movement.costLayer.totalCost.minor,
      });
    }
  }

  if (opening.separation) {
    const { unitLot } = opening.separation;
    await repo.insertDerivedLot(tx, unitLot.id, {
      ...inherited,
      variantId: lot.variant_id,
      parentLotId: unitLot.parentLotId,
      status: "available",
      qtyInitial: unitLot.qtyInitial.value,
      uom: "unit",
      // Por frasco, como el lote original.
      unitCostMinor: unitLot.unitCost.minor,
      currency: unitLot.unitCost.currency,
      landedCostPyg: unitLot.landedCostPyg.minor,
      unitLandedCostPyg: unitLot.unitLandedCostPyg.minor,
      openedAt: null,
      // Conserva la antigüedad del lote original: FIFO no lo trata como más nuevo.
      receivedAt: lot.received_at,
    });
  }

  for (const movement of opening.movements.filter((m) => m.lotId !== opening.bulkLot.id)) {
    await recordMovement(movement);
  }

  await repo.markLotOpenForDecant(tx, opening.sealedLotId, opening.openedAt);
  await repo.insertDerivedLot(tx, opening.bulkLot.id, {
    ...inherited,
    variantId: bulkVariantId,
    parentLotId: opening.bulkLot.parentLotId,
    status: "open_for_decant",
    qtyInitial: opening.bulkLot.qtyInitial.value,
    uom: "ml",
    // POR ML, no por frasco: "costo por unidad de medida de este lote", como
    // unit_landed_cost_pyg. Informativo, nunca entra en un cálculo de costo.
    unitCostMinor: opening.bulkLot.unitCost.minor,
    currency: opening.bulkLot.unitCost.currency,
    landedCostPyg: opening.bulkLot.landedCostPyg.minor,
    unitLandedCostPyg: opening.bulkLot.unitLandedCostPyg.minor,
    openedAt: opening.openedAt,
    receivedAt: opening.openedAt,
  });

  for (const movement of opening.movements.filter((m) => m.lotId === opening.bulkLot.id)) {
    await recordMovement(movement);
  }

  return movementIds;
}

/** Relee lo escrito dentro de la misma transacción, con su saldo ya proyectado por los triggers. */
async function buildOpenLotOutput(
  tx: TenantTx,
  originalLotId: string,
  opening: LotOpening,
  movementIds: bigint[],
): Promise<OpenLotOutput> {
  const [sourceRow, openedRow, bulkRow] = await Promise.all([
    opening.separation ? repo.findLotWithBalance(tx, originalLotId) : Promise.resolve(null),
    repo.findLotWithBalance(tx, opening.sealedLotId),
    repo.findLotWithBalance(tx, opening.bulkLot.id),
  ]);
  if (!openedRow || !bulkRow || (opening.separation && !sourceRow)) {
    throw new Error(
      "los lotes de la apertura no se pudieron releer dentro de la misma transacción",
    );
  }
  const movementRows = await repo.findMovementsByIds(tx, movementIds);
  return {
    sourceLot: sourceRow ? toAdminLot(sourceRow) : null,
    openedSealedLot: toAdminLot(openedRow),
    bulkLot: toAdminLot(bulkRow),
    movements: movementRows.map(toAdminMovement),
  };
}

// ---------------------------------------------------------------------
// Alta de un lote sellado por ajuste — caso borde 22, RN-LOT-03 (WP-C11b).
// Corrige una apertura errónea: el sellado abierto es terminal y el ledger no
// se edita, así que el frasco que nunca se abrió vuelve como un lote NUEVO,
// con una entrada `adjustment` positiva y motivo. El costo se hereda del lote
// abierto, no se declara (`planSealedLotRestoration`).
// ---------------------------------------------------------------------
function restorationError(error: SealedLotRestorationError) {
  switch (error.code) {
    case "OPENED_LOT_NOT_OPENED":
      return appError(
        "CONFLICT_LOT_NOT_OPEN",
        409,
        "Este lote no está abierto: solo se repone el frasco de una apertura registrada por error.",
        { status: error.status },
      );
    case "OPENED_LOT_SERIALIZED":
      return appError(
        "CONFLICT_VARIANT_SERIALIZED",
        409,
        "La variante de este lote es serializada: sus unidades se dan de alta con su número de serie.",
      );
    case "OPENED_LOT_WITH_STOCK":
      return appError(
        "CONFLICT_LOT_NOT_OPEN",
        409,
        "Este lote todavía tiene frascos: una apertura los saca del lote, así que no es una apertura registrada por error.",
        { onHand: error.onHand.value },
      );
    case "BULK_MISSING":
      return appError(
        "CONFLICT_BULK_MISSING",
        409,
        "Este lote no tiene un granel que dar de baja: no hay una apertura que corregir.",
      );
    case "BULK_WAS_USED":
      return appError(
        "CONFLICT_BULK_USED",
        409,
        "El granel de este frasco ya se usó (decant, merma u otro movimiento): la apertura no fue un error y no se repone el sellado.",
      );
    case "BULK_NOT_WRITTEN_OFF":
      return appError(
        "CONFLICT_BULK_NOT_WRITTEN_OFF",
        409,
        "El granel de este frasco todavía tiene saldo. Primero dalo de baja con un ajuste negativo por todo su saldo.",
        { bulkOnHand: error.onHand.value },
      );
    case "RESTORATION_EXCEEDS_OPENED":
      return appError(
        "CONFLICT_RESTORATION_EXCEEDS_OPENED",
        409,
        "No se pueden reponer más frascos que los que se abrieron de este lote.",
        { opened: error.opened.value, alreadyRestored: error.alreadyRestored.value },
      );
  }
}

const READ_COSTS_REQUIRED_ERROR = appError(
  "FORBIDDEN_INSUFFICIENT_PERMISSION",
  403,
  "Reponer un lote devuelve su costo: además de ajustar inventario necesitás poder ver stock y costos.",
);

export async function createSealedLot(
  db: PrismaClient,
  deps: InventoryServiceDeps,
  ctx: RequestContext,
  input: CreateSealedLotInput,
): Promise<CreateSealedLotOutput> {
  const session = requireStaffContext(ctx);
  // La respuesta lleva el costo del lote y del movimiento, que se leen con
  // `inventory.stock:read` (security-spec §2.1): sin él no se opera, en vez de
  // escribir y no poder devolver nada (o devolver costos a quien no los ve).
  if (ctx.grantedPermissions?.has("inventory.stock:read") !== true) {
    throw toTRPCError(READ_COSTS_REQUIRED_ERROR);
  }
  const idempotency = buildIdempotencyRequest(ctx.req, input);

  const { result } = await withIdempotentTx(db, session, idempotency, async (tx) => {
    // RN-RES-07 · el orden de bloqueo único. Se lee SIN bloquear qué variantes y
    // qué lotes entran (el lote abierto y sus granel hijos), se bloquean las
    // variantes y después los lotes por id ascendente, y recién entonces se
    // decide. Un ajuste del granel (que bloquea su variante y su lote) o una
    // segunda alta del mismo lote esperan acá, y el saldo del granel y lo ya
    // repuesto se leen con lo que dejaron.
    const peek = await repo.peekOpenedLotForRestoration(tx, input.openedLotId);
    if (!peek) throw toTRPCError(NOT_FOUND_ERROR);
    await lockVariantsThenLots(tx, session.tenantId, {
      variantIds: [peek.variantId, ...peek.childVariantIds],
      lotIds: [input.openedLotId, ...peek.childLotIds],
    });

    const opened = await repo.findLotForRestoration(tx, input.openedLotId);
    if (!opened) throw toTRPCError(NOT_FOUND_ERROR);
    if (opened.variant_id !== peek.variantId) {
      throw new Error(`el lote ${opened.id} cambió de variante mientras se bloqueaba`);
    }
    // El sellado que se abrió mide frascos: un granel (ml) no es el lote de este alta.
    if (opened.uom !== "unit" || opened.product_variants.variant_type !== "sealed") {
      throw toTRPCError(
        appError(
          "CONFLICT_LOT_NOT_OPEN",
          409,
          "Este lote no es un sellado abierto: solo se repone el frasco de una apertura registrada por error.",
          { status: opened.status },
        ),
      );
    }

    const bulk = await repo.findBulkChildrenState(tx, opened.id);
    const alreadyRestored = await repo.sumRestoredUnits(tx, opened.id);

    const plan = planSealedLotRestoration({
      openedLot: {
        id: opened.id,
        status: opened.status,
        variantIsSerialized: opened.product_variants.is_serialized,
        onHand: Quantity.units(opened.inventory_balances?.on_hand.toNumber() ?? 0),
        qtyInitial: Quantity.units(opened.qty_initial.toNumber()),
        unitLandedCostPyg: Money.pyg(opened.unit_landed_cost_pyg),
        unitCost: Money.of(opened.unit_cost_minor, opened.currency as Currency),
      },
      bulkLotCount: bulk.lotCount,
      bulkOnHand: Quantity.ml(bulk.onHand),
      bulkWasUsed: bulk.wasUsed,
      alreadyRestored: Quantity.units(alreadyRestored),
      qty: Quantity.units(input.qty),
      idGenerator: deps.idGenerator,
    });
    if (!plan.ok) throw toTRPCError(restorationError(plan.error));
    const restoration = plan.value;

    await repo.insertDerivedLot(tx, restoration.lotId, {
      tenantId: session.tenantId,
      variantId: opened.variant_id,
      parentLotId: null,
      status: "available",
      qtyInitial: restoration.qtyInitial.value,
      uom: "unit",
      // El costo se COPIA del lote abierto, sin recalcular: los cuatro campos de
      // moneda extranjera (monto, moneda, tipo de cambio y guaraníes) son su snapshot.
      unitCostMinor: restoration.unitCost.minor,
      currency: restoration.unitCost.currency,
      fxRateToPyg: opened.fx_rate_to_pyg,
      landedCostPyg: restoration.landedCostPyg.minor,
      unitLandedCostPyg: restoration.unitLandedCostPyg.minor,
      batchCode: opened.batch_code,
      manufacturedAt: opened.manufactured_at,
      expiryAt: opened.expiry_at,
      openedAt: null,
      // Conserva la antigüedad del lote original: FIFO no lo trata como más nuevo.
      receivedAt: opened.received_at,
    });

    // Una entrada no consume capas de costo (`movement_cost_allocations` es de las
    // salidas): su capa es el propio lote. Lleva el costo incorporado.
    const movementId = await repo.insertAdjustmentMovement(tx, {
      tenantId: session.tenantId,
      lotId: restoration.lotId,
      variantId: opened.variant_id,
      qty: restoration.qtyInitial.value,
      uom: "unit",
      totalCostPyg: restoration.landedCostPyg.minor,
      createdBy: session.userId,
      note: input.reason,
      referenceType: repo.LOT_RESTORATION_REFERENCE_TYPE,
      referenceId: opened.id,
    });

    await recordAuditEntry(tx, {
      tenantId: session.tenantId,
      actorId: session.userId,
      audience: session.audience,
      action: "inventory.lot.create",
      entity: "inventory_lots",
      entityId: restoration.lotId,
      before: { openedLotId: opened.id, status: opened.status },
      after: {
        lotId: restoration.lotId,
        movementId: movementId.toString(),
        qty: String(restoration.qtyInitial.value),
        unitLandedCostPyg: restoration.unitLandedCostPyg.minor.toString(),
        reason: input.reason,
      },
      ip: ctx.req.ip,
      userAgent: ctx.req.headers["user-agent"] ?? null,
      requestId: ctx.requestId,
    });

    const [lotRow, movementRow] = await Promise.all([
      repo.findLotWithBalance(tx, restoration.lotId),
      repo.findMovementById(tx, movementId),
    ]);
    if (!lotRow || !movementRow) {
      throw new Error("el lote repuesto no se pudo releer dentro de la misma transacción");
    }
    return {
      result: { lot: toAdminLot(lotRow), movement: toAdminMovement(movementRow) },
      statusCode: 200,
    };
  });

  return result;
}

// ---------------------------------------------------------------------
// Unidades serializadas — RF-INV-10, RN-SER-01…04 (WP-C12). Alta,
// consulta y trazabilidad. El consumo al vender es WP-C19 (RN-VTA-04).
// ---------------------------------------------------------------------
const VARIANT_NOT_SERIALIZED_ERROR = appError(
  "CONFLICT_VARIANT_NOT_SERIALIZED",
  409,
  "La variante de este lote no es serializada: no lleva unidades con número de serie.",
);

const SERIAL_DUPLICATE_ERROR = appError(
  "CONFLICT_SERIAL_DUPLICATE",
  409,
  "Ya existe una unidad con ese número de serie.",
);

const INVALID_CURSOR_ERROR = appError(
  "VALIDATION_INVALID_CURSOR",
  400,
  "El cursor de paginación no es válido.",
);

function serialRegistrationError(error: SerializedUnitRegistrationError) {
  switch (error.code) {
    case "VARIANT_NOT_SERIALIZED":
      return VARIANT_NOT_SERIALIZED_ERROR;
    case "LOT_SERIAL_CAPACITY_EXCEEDED":
      return appError(
        "CONFLICT_LOT_SERIAL_CAPACITY",
        409,
        "El lote ya tiene registradas todas sus unidades.",
        { capacity: error.capacity.value, registered: error.registered },
      );
  }
}

/**
 * RN-SER-02 y RN-SER-03. La unidad es de la variante de su lote (RN-SER-04):
 * la deriva el servidor, no se acepta del cliente. El lote se bloquea ANTES
 * de contar las unidades registradas: sin eso, dos altas simultáneas ven "2
 * de 3" y registran la cuarta.
 */
export async function createSerializedUnit(
  db: PrismaClient,
  deps: InventoryServiceDeps,
  ctx: RequestContext,
  input: CreateSerializedUnitInput,
): Promise<AdminSerializedUnit> {
  const session = requireStaffContext(ctx);
  const idempotency = buildIdempotencyRequest(ctx.req, input);

  const { result } = await withIdempotentTx(db, session, idempotency, async (tx) => {
    // RN-RES-07: la variante del lote y después el lote, ANTES de contar.
    if (!(await lockLotWithItsVariant(tx, session.tenantId, input.lotId))) {
      throw toTRPCError(NOT_FOUND_ERROR);
    }
    const lot = await repo.findLotForSerialRegistration(tx, input.lotId);
    if (!lot) throw toTRPCError(NOT_FOUND_ERROR);

    const registeredCount = await repo.countSerializedUnitsOfLot(tx, lot.id);
    const plan = planSerializedUnitRegistration({
      variantIsSerialized: lot.product_variants.is_serialized,
      // Un lote en `ml` no tiene variante serializada (CHECK de product_variants):
      // llega acá solo para que el dominio lo rechace como VARIANT_NOT_SERIALIZED.
      lotQtyInitial:
        lot.uom === "unit"
          ? Quantity.units(lot.qty_initial.toNumber())
          : Quantity.ml(lot.qty_initial.toNumber()),
      registeredCount,
    });
    if (!plan.ok) throw toTRPCError(serialRegistrationError(plan.error));

    const id = deps.idGenerator.next();
    let created: boolean;
    try {
      created = await repo.insertSerializedUnit(tx, {
        id,
        tenantId: session.tenantId,
        variantId: lot.variant_id,
        lotId: lot.id,
        serialNumber: input.serialNumber,
        warrantyUntil: input.warrantyUntil
          ? new Date(`${input.warrantyUntil}T00:00:00.000Z`)
          : null,
        notes: input.notes ?? null,
      });
    } catch (error) {
      // WP-B20: la variante dejó de ser serializada después de que el servicio la leyó. La
      // última barrera es el trigger de 0047: mismo 409 que el rechazo del dominio.
      if (hasSqlState(error, "23514")) throw toTRPCError(VARIANT_NOT_SERIALIZED_ERROR);
      throw error;
    }
    if (!created) throw toTRPCError(SERIAL_DUPLICATE_ERROR);

    await recordAuditEntry(tx, {
      tenantId: session.tenantId,
      actorId: session.userId,
      audience: session.audience,
      action: "inventory.serial.create",
      entity: "serialized_units",
      entityId: id,
      before: null,
      after: {
        lotId: lot.id,
        variantId: lot.variant_id,
        serialNumber: input.serialNumber,
        warrantyUntil: input.warrantyUntil ?? null,
      },
      ip: ctx.req.ip,
      userAgent: ctx.req.headers["user-agent"] ?? null,
      requestId: ctx.requestId,
    });

    const row = await repo.findSerializedUnitById(tx, id);
    if (!row) throw new Error(`unidad ${id} no se pudo releer dentro de la misma transacción`);
    return { result: toAdminSerializedUnit(row), statusCode: 200 };
  });

  return result;
}

export async function listSerializedUnits(
  db: PrismaClient,
  ctx: RequestContext,
  input: ListSerializedUnitsInput,
): Promise<ListSerializedUnitsOutput> {
  const session = requireStaffContext(ctx);
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  let cursorId: string | undefined;
  if (input.cursor !== undefined) {
    const decoded = decodeCursor(input.cursor);
    if (decoded === null) throw toTRPCError(INVALID_CURSOR_ERROR);
    cursorId = decoded;
  }

  return withTenantTx(db, session, async (tx) => {
    const rows = await repo.listSerializedUnits(tx, {
      serialNumber: input.serialNumber,
      lotId: input.lotId,
      variantId: input.variantId,
      status: input.status,
      cursorId,
      limit,
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const lastRow = page.at(-1);
    return {
      items: page.map(toAdminSerializedUnit),
      nextCursor: hasMore && lastRow ? encodeCursor(lastRow.id) : null,
    };
  });
}

/**
 * Cola de inspección (WP-E08b, caso borde 14, RN-SER-05): las unidades `returned` del tenant, con
 * su lote y el pedido anulado que las devolvió. Solo lectura: liberar es `releaseSerializedUnit`.
 * Orden: por alta de la unidad, no por fecha de devolución (el porqué, en el repositorio).
 */
export async function listReturnedSerializedUnits(
  db: PrismaClient,
  ctx: RequestContext,
  input: ListReturnedSerializedUnitsInput,
): Promise<ListReturnedSerializedUnitsOutput> {
  const session = requireStaffContext(ctx);
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  let cursorId: string | undefined;
  if (input.cursor !== undefined) {
    const decoded = decodeCursor(input.cursor);
    if (decoded === null) throw toTRPCError(INVALID_CURSOR_ERROR);
    cursorId = decoded;
  }

  return withTenantTx(db, session, async (tx) => {
    const rows = await repo.listReturnedSerializedUnits(tx, { cursorId, limit });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const origins = await repo.findReturnOriginsOfUnits(
      tx,
      session.tenantId,
      page.map((row) => row.id),
    );
    const originByUnit = new Map(origins.map((origin) => [origin.serial_unit_id, origin]));
    const lastRow = page.at(-1);
    return {
      items: page.map((row) => toAdminReturnedSerializedUnit(row, originByUnit.get(row.id))),
      nextCursor: hasMore && lastRow ? encodeCursor(lastRow.id) : null,
    };
  });
}

/** Trazabilidad de una unidad: sus datos y todos los movimientos que la mencionan. */
export async function getSerializedUnitHistory(
  db: PrismaClient,
  ctx: RequestContext,
  input: SerializedUnitHistoryInput,
): Promise<SerializedUnitHistory> {
  const session = requireStaffContext(ctx);
  return withTenantTx(db, session, async (tx) => {
    const unit = await repo.findSerializedUnitById(tx, input.serialUnitId);
    if (!unit) throw toTRPCError(NOT_FOUND_ERROR);

    const movementRows = await repo.listMovementsBySerialUnit(tx, unit.id);
    return { unit: toAdminSerializedUnit(unit), movements: movementRows.map(toAdminMovement) };
  });
}

// ---------------------------------------------------------------------
// Inspección de una unidad devuelta — WP-C21d (caso borde 14, RN-SER-05).
// ---------------------------------------------------------------------
function serialReleaseError(error: SerializedUnitReleaseError) {
  switch (error.code) {
    case "SERIAL_UNIT_NOT_RETURNED":
      return appError(
        "CONFLICT_SERIAL_UNIT_NOT_RETURNED",
        409,
        "La unidad no está devuelta: solo una unidad devuelta se libera tras la inspección.",
        { status: error.status },
      );
    case "SERIAL_LOT_NOT_AVAILABLE":
      return appError(
        "CONFLICT_SERIAL_LOT_NOT_AVAILABLE",
        409,
        "El lote de la unidad no está disponible para la venta: la unidad no puede volver a la venta.",
        { lotStatus: error.lotStatus },
      );
  }
}

/**
 * Libera una unidad serializada `returned` tras la inspección (RN-SER-05): `available`
 * (vuelve a la venta), `quarantine`, `damaged` o `refurbished` (siguen fuera del disponible).
 * Es un cambio de ESTADO de la unidad, no un movimiento: el saldo del lote ya incluye al reloj
 * desde la anulación y `v_stock_available` decide si cuenta (0049), así que el ledger, el costo
 * y `v_balance_drift` no se tocan. Dar de baja contable una unidad dañada es otro paso (WP-C21f).
 *
 * Orden de bloqueo (RN-RES-07): la variante, el lote y al final la fila de la unidad; el estado
 * se relee ya con todo tomado, así que dos inspectores de la misma unidad se serializan y el
 * segundo recibe 409.
 */
export async function releaseSerializedUnit(
  db: PrismaClient,
  _deps: InventoryServiceDeps,
  ctx: RequestContext,
  input: ReleaseSerializedUnitInput,
): Promise<AdminSerializedUnit> {
  const session = requireStaffContext(ctx);
  const idempotency = buildIdempotencyRequest(ctx.req, input);

  const { result } = await withIdempotentTx(db, session, idempotency, async (tx) => {
    const peek = await repo.peekSerializedUnit(tx, session.tenantId, input.serialUnitId);
    if (!peek) throw toTRPCError(NOT_FOUND_ERROR);

    if (peek.lot_id) {
      if (!(await lockLotWithItsVariant(tx, session.tenantId, peek.lot_id))) {
        throw toTRPCError(NOT_FOUND_ERROR);
      }
    } else {
      await lockVariantsThenLots(tx, session.tenantId, { variantIds: [peek.variant_id] });
    }

    const unit = await repo.lockSerializedUnit(tx, session.tenantId, input.serialUnitId);
    if (!unit) throw toTRPCError(NOT_FOUND_ERROR);
    // Se bloqueó el lote que se leyó ANTES de tomar la unidad: si la unidad cambió de lote en el
    // medio, lo tomado no es el lote de la unidad. No pasa por la API (ningún procedimiento mueve una
    // unidad de lote): es un bug o SQL directo, y no se sigue con otro lote sin bloquear.
    if (unit.lot_id !== peek.lot_id) {
      throw new Error(`la unidad ${unit.id} cambió de lote mientras se bloqueaba`);
    }
    const lot = unit.lot_id ? await repo.findLotStatus(tx, session.tenantId, unit.lot_id) : null;

    const plan = planSerializedUnitRelease({
      status: unit.status,
      destination: input.destination,
      lotStatus: lot?.status ?? null,
    });
    if (!plan.ok) throw toTRPCError(serialReleaseError(plan.error));

    let released: number;
    try {
      released = await repo.releaseReturnedSerializedUnit(
        tx,
        session.tenantId,
        unit.id,
        plan.value.to,
      );
    } catch (error) {
      // La última barrera es el disparador de 0049: mismo 409 que el rechazo del dominio.
      if (hasSqlState(error, "23514")) {
        throw toTRPCError(
          serialReleaseError({ code: "SERIAL_UNIT_NOT_RETURNED", status: unit.status }),
        );
      }
      throw error;
    }
    // Defensiva: la unidad se leyó bajo su propio bloqueo; solo cambia por fuera de la API.
    if (released !== 1) {
      throw toTRPCError(
        serialReleaseError({ code: "SERIAL_UNIT_NOT_RETURNED", status: unit.status }),
      );
    }

    await recordAuditEntry(tx, {
      tenantId: session.tenantId,
      actorId: session.userId,
      audience: session.audience,
      action: "inventory.serial.release",
      entity: "serialized_units",
      entityId: unit.id,
      before: { status: "returned" },
      after: {
        status: plan.value.to,
        reason: input.reason,
        lotId: unit.lot_id,
        variantId: peek.variant_id,
        sellable: plan.value.sellable,
      },
      ip: ctx.req.ip,
      userAgent: ctx.req.headers["user-agent"] ?? null,
      requestId: ctx.requestId,
    });

    const row = await repo.findSerializedUnitById(tx, unit.id);
    if (!row) throw new Error(`unidad ${unit.id} no se pudo releer dentro de la misma transacción`);
    return { result: toAdminSerializedUnit(row), statusCode: 200 };
  });

  return result;
}

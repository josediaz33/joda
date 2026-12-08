import type {
  AdminDecantAvailability,
  AdminDecantWorkOrder,
  CancelDecantInput,
  CancelDecantOutput,
  DecantAvailabilityQuery,
  DecantBomLine,
  ExecuteDecantInput,
  ExecuteDecantOutput,
  ListDecantOrdersInput,
  ListDecantOrdersOutput,
  ListUndeliveredDecantSalesOutput,
  PlanDecantInput,
  PlanDecantOutput,
  StartDecantInput,
} from "@joda/contracts";
import {
  Money,
  Percentage,
  Quantity,
  availabilityState,
  computeTransferWaste,
  decantAvailabilityBreakdown,
  evaluateBulkLotDepletion,
  executeDecant,
  planDecant,
  computeDecantHoldExpiresAt,
  largestBulkAvailable,
  selectLotsByPolicy,
  transitionDecantWorkOrder,
  type BomAvailability,
  type BomLotSnapshot,
  type Clock,
  type DecantError,
  type DecantPlan,
  type DecantWoStatus,
  type LotSnapshot,
  type PlanBulkLot,
} from "@joda/domain";
import type { PrismaClient } from "@joda/db";
import { recordAuditEntry } from "../../db/audit.js";
import { lockVariantsThenLots, peekLotVariantId } from "../../db/stockLocks.js";
import { withIdempotentTx } from "../../db/withIdempotentTx.js";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import {
  appError,
  hasSqlState,
  isPrismaKnownError,
  toTRPCError,
  type ApiError,
} from "../../middleware/errorMapper.js";
import { buildIdempotencyRequest } from "../../middleware/idempotency.js";
import type { RequestContext } from "../../trpc/context.js";
import * as inventoryRepo from "../inventory/repository.js";
import { toAdminMovement } from "../inventory/mappers.js";
import * as reservationsRepo from "../reservations/repository.js";
import { DECANT_WORK_ORDER_REFERENCE, releaseReservationsOf } from "../reservations/service.js";
import {
  toAdminDecantWorkOrder,
  toAdminUndeliveredDecantSale,
  toDecantQueueGroups,
} from "./mappers.js";
import * as repo from "./repository.js";

// Fraccionamiento — WP-C13, RF-FRA-01…06, RN-FRA-01…07, RN-EST-03, ADR-010.
// El dominio decide (`planDecant`, `executeDecant`, la máquina de estados de
// la orden); acá se lee, se bloquea y se persiste, todo en la misma
// transacción. Planificar RESERVA (WP-C18b, RN-FRA-01/02, RN-RES-06): el
// granel, atado al lote elegido, y los insumos del BOM, por variante; ejecutar
// libera todo lo que la orden reservó, y consume lo de verdad contra el saldo.
// Tampoco abre frascos: abrir es irreversible (ADR-009) y es una decisión de
// una persona, no un efecto de planificar.

/** Lo que el servicio necesita del entorno y no puede leer solo (.claude/rules/domain.md: el reloj entra por puerto). */
export interface DecantServiceDeps {
  readonly clock: Clock;
}

const NOT_FOUND_ERROR = appError("NOT_FOUND", 404, "No encontrado.");

/** Mismo criterio que requireStaffContext de modules/inventory/service.ts. */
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
// Errores de negocio → ApiError (docs/api-conventions.md §4). Ningún mensaje
// de Postgres llega al usuario: lo que el dominio rechaza se traduce acá.
// ---------------------------------------------------------------------
function decantError(error: DecantError): ApiError {
  switch (error.code) {
    case "SOURCE_LOT_NOT_DECANTABLE":
      return appError(
        "CONFLICT_SOURCE_LOT_NOT_DECANTABLE",
        409,
        "El lote de origen no es granel abierto para fraccionar: solo se fracciona un lote de granel en estado «abierto para fraccionar».",
        { status: error.status },
      );
    case "INSUFFICIENT_BULK":
      return appError(
        "CONFLICT_INSUFFICIENT_BULK",
        409,
        "El granel del lote no alcanza para la orden completa (líquido más merma esperada).",
        { required: error.required.value, available: error.available.value },
      );
    case "INSUFFICIENT_BOM_COMPONENT":
      return appError(
        "CONFLICT_INSUFFICIENT_BOM_COMPONENT",
        409,
        "Falta stock de un insumo del BOM para esta orden.",
        {
          componentVariantId: error.componentId,
          required: error.required.value,
          available: error.available.value,
        },
      );
    case "INSUFFICIENT_BULK_FOR_ACTUAL":
      // Caso borde 2: la merma real superó lo reservado y el granel no alcanza.
      // La ejecución se revierte entera y la orden sigue `in_progress` (se
      // inició antes): queda para resolución manual, no se completa a la fuerza.
      return appError(
        "CONFLICT_INSUFFICIENT_BULK_FOR_ACTUAL",
        409,
        "La merma real no cabe en el granel del lote. No se ejecutó nada y la orden sigue en curso: hace falta resolverlo antes de ejecutarla.",
        { required: error.required.value, available: error.available.value },
      );
    case "MISSING_BOM_COMPONENT":
      // Caso borde 3: falta un insumo obligatorio. No se consume nada y la
      // orden sigue en curso hasta que haya stock; esta respuesta es la alerta.
      return appError(
        "CONFLICT_MISSING_BOM_COMPONENT",
        409,
        "Falta un insumo obligatorio del BOM. No se ejecutó nada y la orden sigue en curso hasta que haya stock.",
        {
          componentVariantId: error.componentId,
          required: error.required.value,
          available: error.available.value,
        },
      );
  }
}

const STATUS_LABEL: Record<DecantWoStatus, string> = {
  pending: "pendiente",
  in_progress: "en curso",
  done: "ejecutada",
  cancelled: "cancelada",
};

function invalidTransitionError(from: DecantWoStatus, to: DecantWoStatus): ApiError {
  if (from === "pending" && to === "done") {
    return appError(
      "CONFLICT_ORDER_NOT_STARTED",
      409,
      "La orden todavía no fue iniciada: iniciala antes de ejecutarla.",
      { status: from },
    );
  }
  if (from === "done" && to === "cancelled") {
    // RN-EST-03 y caso borde 13: lo ejecutado queda en el ledger y el líquido fraccionado no vuelve a granel.
    return appError(
      "CONFLICT_INVALID_TRANSITION",
      409,
      "La orden ya se ejecutó y no se cancela: sus movimientos están en el ledger y el líquido fraccionado no vuelve a granel.",
      { from, to },
    );
  }
  return appError(
    "CONFLICT_INVALID_TRANSITION",
    409,
    `La orden está ${STATUS_LABEL[from]} y no admite esta acción.`,
    { from, to },
  );
}

const VARIANT_NOT_DECANT_ERROR = appError(
  "CONFLICT_VARIANT_NOT_DECANT",
  409,
  "La variante no es un decant: solo se planifica el fraccionamiento de una variante fraccionada.",
);

const VARIANT_NOT_MADE_TO_ORDER_ERROR = appError(
  "CONFLICT_VARIANT_NOT_MADE_TO_ORDER",
  409,
  "La variante se produce para stock, no bajo pedido: producir decants por anticipado todavía no está disponible.",
);

const PRODUCT_NOT_PERFUME_ERROR = appError(
  "CONFLICT_PRODUCT_NOT_PERFUME",
  409,
  "El producto no tiene datos de perfume: no se puede calcular la merma esperada.",
);

const SOURCE_LOT_VARIANT_MISMATCH_ERROR = appError(
  "CONFLICT_SOURCE_LOT_VARIANT_MISMATCH",
  409,
  "El lote de origen no es del granel del que se sirve esta variante.",
);

const SALE_ORDER_NOT_PLANNABLE_ERROR = appError(
  "CONFLICT_SALE_ORDER_NOT_PLANNABLE",
  409,
  "Solo se planifica el fraccionamiento de una venta en espera de pago o ya cobrada.",
);

const DECANT_ORDER_ALREADY_PLANNED_ERROR = appError(
  "CONFLICT_DECANT_ORDER_ALREADY_PLANNED",
  409,
  "Esa línea de la venta ya tiene una orden de fraccionamiento activa. Cancelala para planificar otra.",
);

function saleOrderNotPaidError(saleStatus: string | null): ApiError {
  return appError(
    "CONFLICT_SALE_ORDER_NOT_PAID",
    409,
    "La venta de esta orden todavía no está cobrada: el decant se ejecuta con el pedido pagado. Confirmá el pago del pedido y ejecutá de nuevo.",
    { saleStatus },
  );
}

const DECANT_LINE_MISMATCH_ERROR = appError(
  "VALIDATION_DECANT_LINE_MISMATCH",
  400,
  "La variante y la cantidad de la orden tienen que ser las de la línea de la venta.",
);

function noBulkAvailableError(requiredMl: number, largestAvailableMl: number): ApiError {
  return appError(
    "CONFLICT_NO_BULK_AVAILABLE",
    409,
    "Ningún frasco abierto alcanza para la orden completa. Abrí un frasco nuevo desde su lote sellado e intentá de nuevo.",
    { requiredMl, largestAvailableMl },
  );
}

// ---------------------------------------------------------------------
// Armado de las entradas del dominio desde filas de base.
// ---------------------------------------------------------------------
function toQuantity(value: number, uom: "unit" | "ml"): Quantity {
  return uom === "unit" ? Quantity.units(value) : Quantity.ml(value);
}

/**
 * RN-FRA-07: el dominio distingue un granel de un sellado recién abierto por
 * `variantType` y `uom` (WP-A15), y los dos salen de la VARIANTE del lote,
 * nunca de lo que diga el cliente. Un snapshot armado sin ellos eludiría la
 * validación.
 */
function toLotSnapshot(row: repo.LotWithVariantRow, availableOverride?: Quantity): LotSnapshot {
  const uom = row.product_variants.uom;
  return {
    id: row.id,
    receivedAt: row.received_at,
    expiryAt: row.expiry_at,
    available:
      availableOverride ?? toQuantity(row.inventory_balances?.on_hand.toNumber() ?? 0, uom),
    unitCost: Money.pyg(row.unit_landed_cost_pyg),
    status: row.status,
    variantType: row.product_variants.variant_type,
    uom,
  };
}

/** Un insumo del BOM de la variante fraccionada, con lo que hace falta para elegirle lote. */
interface BomLine {
  readonly componentVariantId: string;
  readonly sku: string;
  readonly perUnit: Quantity;
  readonly isOptional: boolean;
  readonly allocationPolicy: repo.VariantLabelRow["allocation_policy"];
  /** `product_variants.uom` del insumo: sus lotes solo cuentan si se miden en la unidad que pide el BOM. */
  readonly variantUom: repo.VariantLabelRow["uom"];
}

interface BomContext {
  readonly lines: readonly BomLine[];
  /** Lotes de insumo consumibles (en `available`, con saldo), de todos los componentes. */
  readonly supplyLots: readonly repo.LotWithVariantRow[];
}

/**
 * Lee el BOM de la variante (componentes y etiquetas: dos consultas). Va ANTES
 * de bloquear —hace falta para saber QUÉ variantes bloquear (RN-RES-07)— y los
 * lotes se leen después, ya con las variantes bloqueadas (`loadSupplyLots`).
 */
async function loadBomLines(tx: TenantTx, variantId: string): Promise<readonly BomLine[]> {
  const components = await repo.listBomComponents(tx, variantId);
  if (components.length === 0) return [];

  const labels = await repo.listVariantLabels(
    tx,
    components.map((component) => component.component_variant_id),
  );
  const labelById = new Map(labels.map((label) => [label.id, label]));

  return components.map((component): BomLine => {
    const label = labelById.get(component.component_variant_id);
    if (!label) {
      throw new Error(`el insumo ${component.component_variant_id} del BOM no se pudo leer`);
    }
    const perUnit = component.qty_per_unit.toNumber();
    // Una cantidad con decimales sobre una unidad entera es un BOM mal cargado:
    // se dice qué insumo es, no se deja que el dominio la trate como un bug.
    if (component.uom === "unit" && !Number.isInteger(perUnit)) {
      throw toTRPCError(
        appError(
          "CONFLICT_BOM_QUANTITY_INVALID",
          409,
          `El insumo ${label.sku} se mide en unidades enteras y el BOM le pide ${perUnit}. Corregí el BOM en el catálogo.`,
          { componentVariantId: component.component_variant_id },
        ),
      );
    }
    return {
      componentVariantId: component.component_variant_id,
      sku: label.sku,
      perUnit: toQuantity(perUnit, component.uom),
      isOptional: component.is_optional,
      allocationPolicy: label.allocation_policy,
      variantUom: label.uom,
    };
  });
}

/** Los lotes de insumo consumibles de los componentes. Se lee con las variantes ya bloqueadas. */
async function loadSupplyLots(
  tx: TenantTx,
  lines: readonly BomLine[],
): Promise<readonly repo.LotWithVariantRow[]> {
  if (lines.length === 0) return [];
  return repo.listSupplyLots(
    tx,
    lines.map((line) => line.componentVariantId),
  );
}

/**
 * Bloquea las variantes que la operación toca y TODOS sus lotes, en el orden de
 * RN-RES-07 (`db/stockLocks.ts`): la del fraccionamiento (la orden guarda su
 * `target_variant_id` y los movimientos y reservas apuntan a las otras), la del
 * granel y las de los insumos del BOM. Después de esto el BOM se relee: si
 * cambió mientras se bloqueaba (un componente nuevo no quedó bloqueado) se
 * rechaza, y quien reintenta lo bloquea completo; tomar ahora la variante que
 * falta rompería el orden ascendente.
 *
 * `reservedVariantIds` son las variantes de lo que la orden ya tiene reservado
 * (la ejecución lo libera entero, también lo de un componente que salió del
 * BOM): entran en el MISMO bloqueo, ascendente y en una sola sentencia. Si se
 * dejaran para `releaseReservationsOf`, esa variante se tomaría al final, con
 * lotes y variantes de id mayor ya en la mano, y se cruzaría con quien la tiene
 * y pide una de esas (40P01).
 */
async function lockDecantVariants(
  tx: TenantTx,
  tenantId: string,
  targetVariantId: string,
  sourceVariantId: string,
  lines: readonly BomLine[],
  reservedVariantIds: readonly string[] = [],
): Promise<void> {
  await lockVariantsThenLots(tx, tenantId, {
    variantIds: [
      targetVariantId,
      sourceVariantId,
      ...lines.map((line) => line.componentVariantId),
      ...reservedVariantIds,
    ],
    allLotsOfVariants: true,
  });
  const relocked = await loadBomLines(tx, targetVariantId);
  const before = new Set(lines.map((line) => line.componentVariantId));
  if (
    relocked.length !== lines.length ||
    relocked.some((line) => !before.has(line.componentVariantId))
  ) {
    throw toTRPCError(
      appError(
        "CONFLICT_BOM_CHANGED",
        409,
        "El BOM del decant cambió mientras se procesaba la operación. Reintentá.",
      ),
    );
  }
}

/** Los lotes de un componente que se miden en la misma unidad que pide el BOM, como snapshot. */
function supplySnapshotsOf(line: BomLine, lots: readonly repo.LotWithVariantRow[]): LotSnapshot[] {
  return lots
    .filter(
      (lot) =>
        lot.variant_id === line.componentVariantId && lot.product_variants.uom === line.perUnit.uom,
    )
    .map((lot) => toLotSnapshot(lot));
}

/**
 * Lo disponible de cada insumo del BOM, SIN leer la tabla de lotes (una llamada a
 * `app.list_decant_plan_lots` por componente, como fijó WP-B18): la suma de sus lotes
 * `available` con saldo, y nunca más que el disponible de la variante (que además
 * descuenta las reservas sin lote, que son las de un insumo). Un insumo medido en otra
 * unidad que la del BOM no aporta nada. La usan `plan` (RN-FRA-02) y la disponibilidad
 * bajo pedido (RN-FRA-06): las dos tienen que mirar los insumos con el mismo criterio.
 */
async function loadBomAvailability(
  tx: TenantTx,
  lines: readonly BomLine[],
  variantAvailable: (variantId: string, uom: "unit" | "ml") => Quantity,
): Promise<BomAvailability[]> {
  const bomAvailability: BomAvailability[] = [];
  for (const line of lines) {
    const supplyLots =
      line.variantUom === line.perUnit.uom
        ? await repo.listPlanLots(tx, line.componentVariantId)
        : [];
    const inLots = supplyLots.reduce(
      (sum, lot) => sum.plus(toQuantity(lot.available.toNumber(), line.perUnit.uom)),
      Quantity.zero(line.perUnit.uom),
    );
    const inVariant = variantAvailable(line.componentVariantId, line.perUnit.uom);
    bomAvailability.push({
      componentId: line.componentVariantId,
      available: inLots.compare(inVariant) <= 0 ? inLots : inVariant,
      perUnit: line.perUnit,
    });
  }
  return bomAvailability;
}

// ---------------------------------------------------------------------
// Planificación — RF-FRA-01, RN-FRA-02. El compromiso: crea la orden
// `pending` con la merma ESPERADA y no consume nada (RN-FRA-01).
// ---------------------------------------------------------------------
export interface PlannedWorkOrder {
  readonly order: repo.DecantWorkOrderRow;
  readonly plan: DecantPlan;
  readonly bom: readonly DecantBomLine[];
}

/**
 * Un lote candidato para planificar, SIN costo: lo que `planDecant` lee (estado,
 * tipo y unidad de la variante, cuánto hay) y su identidad. Lo arma quien
 * planifica con las tres columnas de `app.list_decant_plan_lots` (el vendedor no
 * lee lotes) o, si un administrador eligió el frasco, desde la fila del lote.
 */
interface PlanLotCandidate {
  readonly id: string;
  readonly variantId: string;
  /**
   * Lo que queda libre del lote: el saldo menos lo que otras órdenes reservaron atado
   * a él. `app.list_decant_plan_lots` ya lo entrega descontado (0041); un lote que se
   * lee de la tabla (`sourceLotId`) se descuenta al armar el candidato.
   */
  readonly free: Quantity;
  readonly status: PlanBulkLot["status"];
  readonly variantType: PlanBulkLot["variantType"];
  readonly uom: PlanBulkLot["uom"];
}

/** El estado que `app.list_decant_plan_lots` da por tipo de variante (0039): el granel abierto, el resto disponible. */
function planLotStatus(variantType: repo.VariantLabelRow["variant_type"]): PlanBulkLot["status"] {
  return variantType === "bulk" ? "open_for_decant" : "available";
}

/**
 * Las variantes que planificar (y ejecutar) el fraccionamiento de una variante
 * decant toca: la propia, la del granel de la que se sirve y las de los insumos
 * del BOM. Quien necesita bloquearlas junto con otras variantes (la confirmación
 * de una venta con líneas de decant) las toma TODAS en una sola llamada a
 * `lockVariantsThenLots`, ascendentes (RN-RES-07): tomarlas después, ya con
 * variantes de id mayor en la mano, rompe el orden y se interbloquea.
 */
export async function listDecantVariantIds(
  tx: TenantTx,
  targetVariantId: string,
): Promise<string[]> {
  const variant = await repo.findTargetVariant(tx, targetVariantId);
  if (!variant) return [targetVariantId];
  const components = await repo.listBomComponents(tx, targetVariantId);
  return [
    targetVariantId,
    ...(variant.source_variant_id === null ? [] : [variant.source_variant_id]),
    ...components.map((component) => component.component_variant_id),
  ];
}

/**
 * La orden NACE de una línea de la venta (WP-C19, RN-FRA-01): la confirmación
 * la llama DENTRO de su transacción, o `inventory.decant.plan` por separado, así
 * que la orden y su venta se confirman o se revierten juntas. Por eso recibe el
 * `tx` en vez de abrir uno, y lanza `TRPCError` ante lo que rechaza (rollback del
 * llamador).
 *
 * **Valida la venta** (decisión de José, 2026-10-07): la línea existe en el tenant
 * (bajo RLS: las FK no evalúan RLS, docs/api-conventions.md §8.4), su pedido está
 * en `awaiting_payment` o `paid` (la «confirmación de la venta» de RN-FRA-01), y la
 * variante y la cantidad de la orden son las de la línea. Toma el bloqueo del
 * pedido antes que el de stock. **Una orden activa por línea** lo impone la base
 * (`decant_wo_one_active_per_line`, 0039): un segundo intento responde 409.
 *
 * **Lee los lotes sin `inventory.stock:read`** (H1 de WP-C13): el granel y cada
 * insumo vienen de `app.list_decant_plan_lots`, que no devuelve costos. Un
 * `sourceLotId` explícito sí se lee del lote, bajo RLS: quien no lee lotes recibe
 * 404, como siempre.
 *
 * **Reserva** (WP-C18b, RN-FRA-01/02, RN-RES-06): en la misma transacción que
 * crea la orden, el granel (`mlToReserve`) atado al lote elegido y cada insumo
 * del BOM por variante, con `reason = decant_hold`. Planifica contra el
 * DISPONIBLE, no contra el saldo: lo que otra orden ya reservó no se vuelve a
 * ofrecer, así que dos órdenes no comprometen el mismo granel. Antes de leer
 * toma el bloqueo de las variantes que toca y de sus lotes, en el orden único
 * (RN-RES-07). Dura hasta ejecutar o cancelar la orden (`computeDecantHoldExpiresAt`).
 */
export async function createPlannedWorkOrder(
  tx: TenantTx,
  session: TenantTxContext,
  input: PlanDecantInput,
  deps: DecantServiceDeps,
): Promise<PlannedWorkOrder> {
  // Primero la fila de la entidad que decide el caso de uso: el pedido (RN-RES-07).
  const saleLine = await repo.lockSaleOrderOfLine(tx, session.tenantId, input.saleOrderLineId);
  if (!saleLine) throw toTRPCError(NOT_FOUND_ERROR);
  if (saleLine.order_status !== "awaiting_payment" && saleLine.order_status !== "paid") {
    throw toTRPCError(SALE_ORDER_NOT_PLANNABLE_ERROR);
  }
  if (saleLine.variant_id !== input.targetVariantId || saleLine.qty.toNumber() !== input.qtyUnits) {
    throw toTRPCError(DECANT_LINE_MISMATCH_ERROR);
  }

  const variant = await repo.findTargetVariant(tx, input.targetVariantId);
  if (!variant) throw toTRPCError(NOT_FOUND_ERROR);
  if (variant.variant_type !== "decant") throw toTRPCError(VARIANT_NOT_DECANT_ERROR);
  const sourceVariantId = variant.source_variant_id;
  if (variant.production_mode !== "made_to_order" || sourceVariantId === null) {
    throw toTRPCError(VARIANT_NOT_MADE_TO_ORDER_ERROR);
  }
  if (variant.size_ml === null) {
    // El CHECK de product_variants lo impide: un decant siempre lleva volumen.
    throw new Error(`la variante decant ${variant.id} no tiene size_ml`);
  }
  const mlPerUnit = variant.size_ml.toNumber();

  const wasteFactor = await repo.findWasteFactor(tx, variant.product_id);
  if (wasteFactor === null) throw toTRPCError(PRODUCT_NOT_PERFUME_ERROR);

  const lines = await loadBomLines(tx, variant.id);
  // RN-RES-07: las variantes (decant, granel e insumos) y sus lotes, ANTES de leer el
  // saldo y las reservas. Desde acá nadie reserva, abre ni consume sobre ellas. Quien
  // no lee lotes (el vendedor) no bloquea ninguno: lo que lo protege es la variante,
  // que todo camino que decide sobre stock toma primero.
  await lockDecantVariants(tx, session.tenantId, variant.id, sourceVariantId, lines);

  // El disponible por variante (saldo − reservas vivas, RN-RES-03): las reservas
  // sin lote (las de un insumo) no se descuentan lote por lote, se descuentan
  // del total de la variante.
  const stock = await reservationsRepo.findVariantsStock(tx, [
    sourceVariantId,
    ...lines.map((line) => line.componentVariantId),
  ]);
  const variantAvailable = (variantId: string, uom: "unit" | "ml"): Quantity =>
    toQuantity(stock.get(variantId)?.available ?? 0, uom);
  const smaller = (a: Quantity, b: Quantity): Quantity => (a.compare(b) <= 0 ? a : b);

  // Los insumos: lo que hay en sus lotes disponibles, sin leer la tabla de lotes.
  const bomAvailability = await loadBomAvailability(tx, lines, variantAvailable);

  // El granel lo elige el servidor salvo que el admin pida uno: el abierto de
  // apertura más antigua que alcance para la orden COMPLETA. Si ninguno
  // alcanza solo se rechaza; nunca se abre un frasco desde acá (irreversible).
  let candidates: PlanLotCandidate[];
  if (input.sourceLotId !== undefined) {
    const lot = await repo.findLotWithVariant(tx, input.sourceLotId);
    if (!lot) throw toTRPCError(NOT_FOUND_ERROR);
    if (lot.variant_id !== sourceVariantId) throw toTRPCError(SOURCE_LOT_VARIANT_MISMATCH_ERROR);
    const reservedOnLot = await reservationsRepo.sumLiveReservedByLot(tx, session.tenantId, [
      lot.id,
    ]);
    const freeOnLot = toQuantity(lot.inventory_balances?.on_hand.toNumber() ?? 0, "ml").minus(
      Quantity.ml(reservedOnLot.get(lot.id) ?? 0),
    );
    candidates = [
      {
        id: lot.id,
        variantId: lot.variant_id,
        free: freeOnLot.isNegative() ? Quantity.zero("ml") : freeOnLot,
        status: lot.status,
        variantType: lot.product_variants.variant_type,
        uom: lot.product_variants.uom,
      },
    ];
  } else {
    const [sourceKind] = await repo.listVariantLabels(tx, [sourceVariantId]);
    if (!sourceKind) throw toTRPCError(NOT_FOUND_ERROR);
    candidates = (await repo.listPlanLots(tx, sourceVariantId)).map((lot) => ({
      id: lot.lot_id,
      variantId: sourceVariantId,
      free: toQuantity(lot.available.toNumber(), sourceKind.uom),
      status: planLotStatus(sourceKind.variant_type),
      variantType: sourceKind.variant_type,
      uom: sourceKind.uom,
    }));
  }
  // Lo libre de cada lote candidato, y nunca más que el disponible de la variante (que
  // además descuenta las reservas sin lote del granel).
  const bulkVariantAvailable = variantAvailable(sourceVariantId, "ml");
  const freeOf = (lot: PlanLotCandidate): Quantity => smaller(lot.free, bulkVariantAvailable);

  let chosen: { lot: PlanLotCandidate; plan: DecantPlan } | undefined;
  let lastShortage: DecantError | undefined;
  let largestAvailableMl = 0;
  for (const lot of candidates) {
    const planned = planDecant({
      unitsRequested: input.qtyUnits,
      mlPerUnit,
      wasteFactor: Percentage.of(wasteFactor),
      bulkLot: {
        available: freeOf(lot),
        status: lot.status,
        variantType: lot.variantType,
        uom: lot.uom,
      },
      bomAvailability,
    });
    if (planned.ok) {
      chosen = { lot, plan: planned.value };
      break;
    }
    // Un lote que no alcanza no es el fin: el siguiente puede alcanzar. Todo lo
    // demás (insumo sin stock, lote que no es granel) no depende del lote.
    if (planned.error.code !== "INSUFFICIENT_BULK") throw toTRPCError(decantError(planned.error));
    lastShortage = planned.error;
    largestAvailableMl = Math.max(largestAvailableMl, planned.error.available.value);
  }

  if (!chosen) {
    if (input.sourceLotId !== undefined && lastShortage) {
      throw toTRPCError(decantError(lastShortage));
    }
    const mlExpected = Quantity.ml(input.qtyUnits * mlPerUnit);
    const mlToReserve = mlExpected.plus(
      computeTransferWaste(mlExpected, Percentage.of(wasteFactor)),
    );
    throw toTRPCError(noBulkAvailableError(mlToReserve.value, largestAvailableMl));
  }

  const { lot, plan } = chosen;
  let order: repo.DecantWorkOrderRow;
  try {
    order = await repo.insertWorkOrder(tx, {
      tenantId: session.tenantId,
      saleOrderId: saleLine.sale_order_id,
      saleOrderLineId: saleLine.line_id,
      sourceLotId: lot.id,
      targetVariantId: variant.id,
      qtyUnits: input.qtyUnits,
      mlPerUnit,
      mlExpected: plan.mlExpected.value,
      wasteExpected: plan.wasteExpected.value,
      createdBy: session.userId,
    });
  } catch (error) {
    // El índice único parcial de 0039 (una orden activa por línea): dos llamadas, con
    // claves de idempotencia distintas o sin clave, planificaron la misma línea. El
    // bloqueo de las variantes las serializa, así que la segunda lo encuentra acá.
    if (isPrismaKnownError(error) && error.code === "P2002") {
      throw toTRPCError(DECANT_ORDER_ALREADY_PLANNED_ERROR);
    }
    throw error;
  }

  // RN-FRA-01/02: el compromiso. El granel va atado al lote elegido; los insumos,
  // por variante (RN-RES-06). Una cantidad en cero (un insumo opcional que el BOM
  // define en cero) no se reserva: la tabla exige `qty > 0`.
  const holdExpiresAt = new Date(computeDecantHoldExpiresAt(deps.clock.now()));
  await reservationsRepo.insertReservations(tx, [
    {
      tenantId: session.tenantId,
      variantId: lot.variantId,
      lotId: lot.id,
      serialUnitId: null,
      qty: plan.mlToReserve.value,
      reason: "decant_hold",
      referenceType: DECANT_WORK_ORDER_REFERENCE,
      referenceId: order.id,
      expiresAt: holdExpiresAt,
      createdBy: session.userId,
    },
    ...lines.flatMap((line, index) => {
      const qty = plan.bomToReserve[index]!.qty.value;
      return qty > 0
        ? [
            {
              tenantId: session.tenantId,
              variantId: line.componentVariantId,
              lotId: null,
              serialUnitId: null,
              qty,
              reason: "decant_hold" as const,
              referenceType: DECANT_WORK_ORDER_REFERENCE,
              referenceId: order.id,
              expiresAt: holdExpiresAt,
              createdBy: session.userId,
            },
          ]
        : [];
    }),
  ]);

  const bomLines = lines.map((line, index): DecantBomLine => ({
    componentVariantId: line.componentVariantId,
    qty: plan.bomToReserve[index]!.qty.value,
    uom: line.perUnit.uom,
    isOptional: line.isOptional,
  }));
  return { order, plan, bom: bomLines };
}

export async function planWorkOrder(
  db: PrismaClient,
  deps: DecantServiceDeps,
  ctx: RequestContext,
  input: PlanDecantInput,
): Promise<PlanDecantOutput> {
  const session = requireStaffContext(ctx);
  const idempotency = buildIdempotencyRequest(ctx.req, input);

  const { result } = await withIdempotentTx(db, session, idempotency, async (tx) => {
    const planned = await createPlannedWorkOrder(tx, session, input, deps);

    await recordAuditEntry(tx, {
      tenantId: session.tenantId,
      actorId: session.userId,
      audience: session.audience,
      action: "inventory.decant.plan",
      entity: "decant_work_orders",
      entityId: planned.order.id,
      before: null,
      after: {
        saleOrderId: planned.order.sale_order_id,
        saleOrderLineId: input.saleOrderLineId,
        targetVariantId: input.targetVariantId,
        sourceLotId: planned.order.source_lot_id,
        qtyUnits: input.qtyUnits,
        mlExpected: String(planned.plan.mlExpected.value),
        wasteExpected: String(planned.plan.wasteExpected.value),
      },
      ip: ctx.req.ip,
      userAgent: ctx.req.headers["user-agent"] ?? null,
      requestId: ctx.requestId,
    });

    return {
      result: {
        order: toAdminDecantWorkOrder(planned.order),
        mlToReserve: planned.plan.mlToReserve.value,
        bom: [...planned.bom],
      },
      statusCode: 200,
    };
  });

  return result;
}

// ---------------------------------------------------------------------
// Inicio — RN-EST-03, pending → in_progress. Es un paso aparte de la
// ejecución a propósito: evita que dos personas tomen la misma orden y deja
// la orden `in_progress` si la ejecución falla (caso borde 2) sin tener que
// escribir estado en el camino del error.
// ---------------------------------------------------------------------
export async function startWorkOrder(
  db: PrismaClient,
  ctx: RequestContext,
  input: StartDecantInput,
): Promise<AdminDecantWorkOrder> {
  const session = requireStaffContext(ctx);
  const idempotency = buildIdempotencyRequest(ctx.req, input);

  const { result } = await withIdempotentTx(db, session, idempotency, async (tx) => {
    const order = await repo.findWorkOrderForUpdate(tx, input.workOrderId);
    if (!order) throw toTRPCError(NOT_FOUND_ERROR);

    const transition = transitionDecantWorkOrder(order.status, "in_progress");
    if (!transition.ok) throw toTRPCError(invalidTransitionError(order.status, "in_progress"));

    const started = await repo.markWorkOrderInProgress(tx, order.id);

    await recordAuditEntry(tx, {
      tenantId: session.tenantId,
      actorId: session.userId,
      audience: session.audience,
      action: "inventory.decant.start",
      entity: "decant_work_orders",
      entityId: order.id,
      before: { status: order.status },
      after: { status: started.status },
      ip: ctx.req.ip,
      userAgent: ctx.req.headers["user-agent"] ?? null,
      requestId: ctx.requestId,
    });

    return { result: toAdminDecantWorkOrder(started), statusCode: 200 };
  });

  return result;
}

// ---------------------------------------------------------------------
// Cancelación — RN-EST-03, RN-FRA-03 (WP-C13c). La salida de una orden que no se
// puede ejecutar (caso borde 2: el granel no alcanza) y el efecto de cancelar su
// venta. Desde `pending` e `in_progress`; una `done` NO se cancela: sus movimientos
// ya están en el ledger (append-only) y el líquido fraccionado no vuelve a granel
// (caso borde 13). Cancelar suelta TODO lo que la orden reservó al planificar
// (granel e insumos) y no escribe un solo movimiento: una orden que no se ejecutó
// no consumió nada (la ejecución es atómica), y una que tuviera movimientos la
// rechaza la base (0045), que acá es un 409.
// ---------------------------------------------------------------------
const ORDER_HAS_MOVEMENTS_ERROR = appError(
  "CONFLICT_DECANT_ORDER_HAS_MOVEMENTS",
  409,
  "La orden ya tiene movimientos en el ledger y no se cancela: el consumo ya ocurrió.",
);

/** Lo que el registro de auditoría necesita saber de la petición que originó la cancelación. */
export interface DecantAuditMeta {
  readonly ip: string | null;
  readonly userAgent: string | null;
  readonly requestId: string | null;
}

export interface CancelledWorkOrder {
  readonly order: repo.DecantWorkOrderRow;
  readonly reservationsReleased: number;
}

/**
 * Cancela órdenes que el llamador YA bloqueó (`FOR UPDATE`, por `id` ascendente) y,
 * si nacieron de una venta, después de bloquear el pedido de esa venta (RN-RES-07:
 * el pedido, la orden, las variantes). Valida cada transición con el dominio ANTES de
 * escribir nada. Después, las variantes de TODAS las reservas que van a soltarse se
 * bloquean en UNA llamada, ascendentes: soltar las de cada orden por separado
 * tomaría las variantes de la segunda con las de id mayor de la primera ya en la mano
 * (`releaseReservationsOf` las vuelve a pedir: inocuo si ya las tiene). No toma lotes:
 * cancelar no escribe movimientos ni toca saldos.
 *
 * Quien no puede liberar las reservas recibe 403 (`releaseReservationsOf`) y nada
 * cambia: la política de la tabla pide `inventory.decant:plan` o `:execute` para las
 * `decant_hold`.
 */
export async function cancelLockedWorkOrders(
  tx: TenantTx,
  session: TenantTxContext,
  orders: readonly repo.DecantWorkOrderRow[],
  deps: DecantServiceDeps,
  options: {
    readonly reason: string;
    /** `manual` (`inventory.decant.cancel`) o `sale_cancelled` (el pedido de la orden se cancela). */
    readonly cause: "manual" | "sale_cancelled";
    readonly meta: DecantAuditMeta;
    /**
     * Variantes que quien llama va a bloquear después de esto (las reservas de su propio
     * pedido): entran en el MISMO bloqueo ascendente. Tomarlas en una segunda llamada, con las
     * de las órdenes ya en la mano, rompe el orden y se interbloquea contra otra cancelación.
     */
    readonly alsoLockVariantIds?: readonly string[];
    /**
     * El estado del pedido de la orden (leído con su fila tomada) cuando se cancela UNA orden a
     * mano: queda en la auditoría, porque cancelar la de una venta `paid` deja la línea sin
     * cumplir (WP-C13i). Sin él (cancelar la venta), no se anota.
     */
    readonly saleOrderStatus?: string | null;
  },
): Promise<CancelledWorkOrder[]> {
  for (const order of orders) {
    const transition = transitionDecantWorkOrder(order.status, "cancelled");
    if (!transition.ok) throw toTRPCError(invalidTransitionError(order.status, "cancelled"));
  }

  // Consultas en un bucle (una por orden): son pocas (una orden por línea de venta) y entran en la
  // medición de timeouts de WP-C19f.
  const reservedVariantIds: string[] = [...(options.alsoLockVariantIds ?? [])];
  for (const order of orders) {
    reservedVariantIds.push(
      ...(await reservationsRepo.listOpenReservationVariantIds(
        tx,
        session.tenantId,
        DECANT_WORK_ORDER_REFERENCE,
        order.id,
      )),
    );
  }
  if (reservedVariantIds.length > 0) {
    await lockVariantsThenLots(tx, session.tenantId, { variantIds: reservedVariantIds });
  }

  const cancelled: CancelledWorkOrder[] = [];
  for (const order of orders) {
    const reservationsReleased = await releaseReservationsOf(
      tx,
      session,
      DECANT_WORK_ORDER_REFERENCE,
      order.id,
      deps,
    );
    let updated: repo.DecantWorkOrderRow;
    try {
      updated = await repo.markWorkOrderCancelled(tx, order.id);
    } catch (error) {
      if (hasSqlState(error, "23514")) throw toTRPCError(ORDER_HAS_MOVEMENTS_ERROR);
      throw error;
    }

    await recordAuditEntry(tx, {
      tenantId: session.tenantId,
      actorId: session.userId,
      audience: session.audience,
      action: "inventory.decant.cancel",
      entity: "decant_work_orders",
      entityId: order.id,
      before: { status: order.status },
      after: {
        status: updated.status,
        reason: options.reason,
        cause: options.cause,
        saleOrderId: order.sale_order_id,
        saleOrderLineId: order.sale_order_line_id,
        ...(options.saleOrderStatus != null && { saleOrderStatus: options.saleOrderStatus }),
        reservationsReleased,
      },
      ip: options.meta.ip,
      userAgent: options.meta.userAgent,
      requestId: options.meta.requestId,
    });
    cancelled.push({ order: updated, reservationsReleased });
  }
  return cancelled;
}

/**
 * Una orden que nació de una línea de venta tiene que poder leer su pedido: si no
 * (una política lo oculta, un dato roto), seguir sería actuar sobre la orden sin el
 * bloqueo del pedido y sin ver a quién se le suma el costo. Guarda DEFENSIVA, sin
 * camino conocido que la dispare; falla cerrado en vez de seguir en silencio.
 */
function assertSaleOrderReadable(order: repo.DecantWorkOrderRow, saleOrderId: string | null): void {
  if (order.sale_order_line_id !== null && saleOrderId === null) {
    throw new Error(
      `la orden ${order.id} tiene la línea de venta ${order.sale_order_line_id} y no se pudo leer su pedido`,
    );
  }
}

export async function cancelWorkOrder(
  db: PrismaClient,
  deps: DecantServiceDeps,
  ctx: RequestContext,
  input: CancelDecantInput,
): Promise<CancelDecantOutput> {
  const session = requireStaffContext(ctx);
  const idempotency = buildIdempotencyRequest(ctx.req, input);

  const { result } = await withIdempotentTx(db, session, idempotency, async (tx) => {
    // RN-RES-07 · el pedido de la línea (si la orden nació de una venta) va ANTES que la
    // orden: confirmar, cancelar o anular ese pedido arrancan por su fila. Se lee a qué
    // pedido pertenece sin bloquear (no cambia después de planificar) y se bloquea.
    const saleOrderId = await repo.peekSaleOrderIdOfWorkOrder(
      tx,
      session.tenantId,
      input.workOrderId,
    );
    const saleOrderStatus =
      saleOrderId === null ? null : await repo.lockSaleOrder(tx, session.tenantId, saleOrderId);

    const order = await repo.findWorkOrderForUpdate(tx, input.workOrderId);
    if (!order) throw toTRPCError(NOT_FOUND_ERROR);
    assertSaleOrderReadable(order, saleOrderId);

    const [cancelled] = await cancelLockedWorkOrders(tx, session, [order], deps, {
      reason: input.reason,
      cause: "manual",
      saleOrderStatus,
      meta: {
        ip: ctx.req.ip,
        userAgent: ctx.req.headers["user-agent"] ?? null,
        requestId: ctx.requestId,
      },
    });
    if (!cancelled) throw new Error(`la orden ${order.id} no se canceló`);

    return {
      result: {
        order: toAdminDecantWorkOrder(cancelled.order),
        reservationsReleased: cancelled.reservationsReleased,
      },
      statusCode: 200,
    };
  });

  return result;
}

/**
 * Cancelar una VENTA cancela sus órdenes de fraccionamiento abiertas (WP-C13c; antes la
 * cancelación se rechazaba mientras hubiera una). El llamador ya tiene la fila del pedido
 * bloqueada. Una orden ejecutada (`done`) NO se cancela y traba el pedido: 409
 * `CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS`. Desde WP-C19g solo puede venir de una orden ejecutada antes de la regla (ejecutar exige el pedido `paid`, que no se cancela).
 * Devuelve cuántas órdenes canceló.
 */
export async function cancelOpenWorkOrdersOfSale(
  tx: TenantTx,
  session: TenantTxContext,
  saleOrderId: string,
  deps: DecantServiceDeps,
  options: {
    readonly meta: DecantAuditMeta;
    /** El motivo con el que se canceló la venta (queda en la auditoría de cada orden). */
    readonly reason: string;
    /** Si la sesión tiene `inventory.decant:plan`: sin él, con órdenes por cancelar, 403 y nada cambia. */
    readonly canCancelOrders: boolean;
    /** Las variantes de las reservas del propio pedido, para el mismo bloqueo (ver `cancelLockedWorkOrders`). */
    readonly alsoLockVariantIds: readonly string[];
  },
): Promise<number> {
  const orders = await repo.lockNonCancelledOrdersOfSale(tx, session.tenantId, saleOrderId);
  if (orders.some((order) => order.status === "done")) {
    throw toTRPCError(
      appError(
        "CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS",
        409,
        "No se puede cancelar el pedido porque tiene órdenes de fraccionamiento ya ejecutadas.",
      ),
    );
  }
  if (orders.length === 0) return 0;
  if (!options.canCancelOrders) {
    throw toTRPCError(
      appError(
        "FORBIDDEN_INSUFFICIENT_PERMISSION",
        403,
        "No tenés permiso para cancelar las órdenes de fraccionamiento de este pedido.",
      ),
    );
  }
  const cancelled = await cancelLockedWorkOrders(tx, session, orders, deps, {
    reason: options.reason,
    cause: "sale_cancelled",
    meta: options.meta,
    alsoLockVariantIds: options.alsoLockVariantIds,
  });
  return cancelled.length;
}

// ---------------------------------------------------------------------
// Ejecución — RF-FRA-02/03/04/05, RN-FRA-03/04. Alguien llena el vial: con la
// merma REAL se consume, en UNA transacción, el líquido del granel, la merma y
// cada insumo del BOM. Todo o nada: ante cualquier rechazo del dominio se
// lanza y la transacción entera se revierte, con la orden aún `in_progress`.
// ---------------------------------------------------------------------

/**
 * Elige el lote del que sale un insumo. Un insumo se consume de UN lote
 * (`BomLotSnapshot`): el primero, según la política de la variante (RN-LOT-05),
 * que cubre toda la cantidad. Partirlo entre lotes no está en el dominio
 * (`BomLotSnapshot` es uno por componente): es WP-C13f, con `allocateFromLots`.
 *
 * Si ningún lote lo cubre solo pero la SUMA de los lotes sí alcanza, no es un
 * faltante: se rechaza con un mensaje que dice que la cantidad está repartida,
 * y se rechaza TAMBIÉN si el insumo es opcional. Omitirlo sería dar por
 * "faltante" un insumo que está en stock y dejar el COGS sin su costo.
 * Solo si el total tampoco alcanza el dominio decide (caso borde 3 o 4).
 */
function chooseSupplyLot(
  line: BomLine,
  required: Quantity,
  lots: readonly repo.LotWithVariantRow[],
): BomLotSnapshot {
  const snapshots = selectLotsByPolicy(supplySnapshotsOf(line, lots), line.allocationPolicy);
  const covering = snapshots.find((lot) => lot.available.compare(required) >= 0);
  if (!covering) {
    const total = snapshots.reduce(
      (sum, lot) => sum.plus(lot.available),
      Quantity.zero(required.uom),
    );
    if (total.compare(required) >= 0) {
      throw toTRPCError(
        appError(
          "CONFLICT_BOM_COMPONENT_SPLIT_ACROSS_LOTS",
          409,
          `El insumo ${line.sku} alcanza en total (${total.value}) pero está repartido entre ${snapshots.length} lotes y ninguno cubre solo los ${required.value} que pide la orden. Por ahora un insumo sale de un solo lote: la orden sigue en curso hasta que un lote lo cubra.`,
          {
            componentVariantId: line.componentVariantId,
            required: required.value,
            available: total.value,
            lots: snapshots.length,
          },
        ),
      );
    }
  }
  const best =
    covering ??
    snapshots.reduce<LotSnapshot | undefined>(
      (max, lot) => (max === undefined || lot.available.value > max.available.value ? lot : max),
      undefined,
    );

  if (best) {
    return {
      componentId: line.componentVariantId,
      lotId: best.id,
      available: best.available,
      unitCost: best.unitCost,
      isOptional: line.isOptional,
    };
  }
  // Sin ningún lote consumible el dominio necesita igual el `isOptional` para
  // distinguir el caso borde 4 (opcional: se ejecuta sin él) del 3 (obligatorio:
  // se rechaza), y `BomLotSnapshot` exige un `lotId`. Va el id de la VARIANTE
  // como relleno: no apunta a ningún lote y no se lee nunca, porque sin saldo el
  // dominio no emite movimiento sobre él (`lotById.get` lo rechazaría si
  // alguna vez lo hiciera).
  return {
    componentId: line.componentVariantId,
    lotId: line.componentVariantId,
    available: Quantity.zero(line.perUnit.uom),
    unitCost: Money.pyg(0n),
    isOptional: line.isOptional,
  };
}

/**
 * RN-LOT-04 · WP-C13e · al terminar de ejecutar, si lo que queda del granel llegó al fondo no
 * recuperable del producto, el residuo se da de baja COMPLETO como `waste` con su capa de costo
 * (el costo real del lote, no una aproximación) y el lote se cierra (`depleted`). El dominio decide
 * (`evaluateBulkLotDepletion`); acá solo se escribe, en la misma transacción y sobre el lote que
 * la ejecución ya bloqueó: no toma ningún bloqueo nuevo, así que no cambia el orden de RN-RES-07.
 *
 * Va DESPUÉS de soltar las reservas de la orden: la suya ya no cuenta, y una reserva viva de OTRA
 * orden atada a este frasco lo deja abierto (se le prometió ese granel). El costo de la merma NO se
 * suma al COGS de la venta: RN-FRA-04 lo define como líquido + merma real + insumos, y el fondo es
 * una pérdida del frasco, no del decant. Sin referencia a la orden, por lo mismo: el COGS de una
 * orden es la suma de los movimientos que la referencian.
 */
async function closeBulkLotIfAtResidue(
  tx: TenantTx,
  session: TenantTxContext,
  bulk: repo.LotWithVariantRow,
  workOrderId: string,
): Promise<DepletionResult> {
  const unusableResidue = await repo.findUnusableResidueMl(tx, bulk.product_variants.product_id);
  // Sin `perfume_details` no hay umbral. `plan` ya rechaza un producto que no es perfume
  // (PRODUCT_NOT_PERFUME), así que es un dato roto y no un caso de negocio: sin dato no se
  // inventa uno y el frasco queda como estaba.
  if (unusableResidue === null) return { depleted: false, writeOffMovementId: null };

  // El saldo de DESPUÉS de los movimientos de esta ejecución, leído de la proyección del ledger.
  const [fresh] = await repo.findLotsWithVariant(tx, [bulk.id]);
  if (!fresh?.inventory_balances) {
    // El lote se bloqueó y se movió en esta misma transacción: sin saldo no hay con qué decidir, y
    // tomarlo por 0 cerraría el frasco sin movimiento. Se revierte todo.
    // Defensa sin prueba (WP-C13m): inalcanzable, porque el trigger `app.init_lot_balance`
    // (migración 0009, función redefinida en 0018) crea la fila de `inventory_balances` al dar de
    // alta el lote, y una prueba unitaria exigiría simular Prisma, que .claude/rules/testing.md
    // prohíbe.
    throw new Error(
      `no se pudo releer el saldo del granel ${bulk.id} al ejecutar la orden ${workOrderId}`,
    );
  }
  const remaining = Quantity.ml(fresh.inventory_balances.on_hand.toNumber());
  const decision = evaluateBulkLotDepletion({
    lotId: bulk.id,
    remaining,
    unusableResidueMl: Quantity.ml(unusableResidue),
    unitCost: Money.pyg(bulk.unit_landed_cost_pyg),
    hasLiveReservation: await reservationsRepo.hasLiveReservationOnLot(
      tx,
      session.tenantId,
      bulk.id,
    ),
  });
  if (decision.kind === "open") return { depleted: false, writeOffMovementId: null };

  let writeOffMovementId: bigint | null = null;
  if (decision.writeOff !== null) {
    const writeOff = decision.writeOff;
    writeOffMovementId = await repo.insertResidueWriteOff(tx, {
      tenantId: session.tenantId,
      lotId: bulk.id,
      variantId: bulk.variant_id,
      qty: writeOff.qty.value,
      totalCostPyg: writeOff.totalCost.minor,
      createdBy: session.userId,
      note: `Fondo no recuperable (RN-LOT-04): frasco agotado al ejecutar la orden ${workOrderId}.`,
    });
    // RN-COS: toda salida registra su capa de costo, también la merma del fondo.
    await inventoryRepo.insertCostAllocation(tx, {
      tenantId: session.tenantId,
      movementId: writeOffMovementId,
      lotId: bulk.id,
      qty: Math.abs(writeOff.qty.value),
      unitCostPyg: bulk.unit_landed_cost_pyg,
      totalCostPyg: writeOff.totalCost.minor,
    });
  }
  if (!(await repo.markBulkLotDepleted(tx, bulk.id))) {
    throw new Error(
      `el granel ${bulk.id} dejó de estar abierto en medio de la ejecución de la orden ${workOrderId}`,
    );
  }
  return { depleted: true, writeOffMovementId };
}

interface DepletionResult {
  readonly depleted: boolean;
  /** El `waste` del fondo; `null` si el frasco no se cerró o quedó en cero (sin nada que dar de baja). */
  readonly writeOffMovementId: bigint | null;
}

export async function executeWorkOrder(
  db: PrismaClient,
  deps: DecantServiceDeps,
  ctx: RequestContext,
  input: ExecuteDecantInput,
): Promise<ExecuteDecantOutput> {
  const session = requireStaffContext(ctx);
  const idempotency = buildIdempotencyRequest(ctx.req, input);

  const { result } = await withIdempotentTx(db, session, idempotency, async (tx) => {
    // RN-RES-07 · la fila del pedido de la línea (si la orden nació de una venta) va
    // ANTES que la de la orden y que el stock: confirmar o cancelar ese pedido arranca
    // por su fila, y ejecutar escribe el costo de su línea. Con otro orden hay
    // interbloqueo. Se lee a qué pedido pertenece sin bloquear, y se bloquea.
    const saleOrderId = await repo.peekSaleOrderIdOfWorkOrder(
      tx,
      session.tenantId,
      input.workOrderId,
    );
    const saleStatus =
      saleOrderId !== null ? await repo.lockSaleOrder(tx, session.tenantId, saleOrderId) : null;

    // La orden se bloquea después: dos ejecuciones de la misma orden se
    // serializan acá, y la segunda lee `done` y el dominio la rechaza.
    const order = await repo.findWorkOrderForUpdate(tx, input.workOrderId);
    if (!order) throw toTRPCError(NOT_FOUND_ERROR);

    // Guarda DEFENSIVA (no hay camino conocido que la dispare): una orden con línea de venta
    // cuyo pedido no se pudo leer jamás se ejecuta sin sumar su costo a la venta. Ejecutar
    // en silencio dejaría el COGS del pedido corto y sin rastro.
    assertSaleOrderReadable(order, saleOrderId);

    const transition = transitionDecantWorkOrder(order.status, "done");
    if (!transition.ok) throw toTRPCError(invalidTransitionError(order.status, "done"));

    const variant = await repo.findTargetVariant(tx, order.target_variant_id);
    if (!variant) {
      throw new Error(`la variante ${order.target_variant_id} de la orden ${order.id} no existe`);
    }

    // Se ejecuta con el BOM de HOY: la orden guarda la cantidad de unidades y
    // los ml, no una copia del BOM del momento de planificar. Lo que se reservó al
    // planificar se libera entero más abajo, así que si el BOM cambió la diferencia
    // (un insumo que ya no se consume, uno nuevo que nadie reservó) no queda colgada.
    const lines = await loadBomLines(tx, variant.id);

    // RN-RES-07 · el orden de bloqueo único. Quien solo conoce el lote lee su
    // variante SIN bloquear (el granel de origen), bloquea las variantes —la del
    // fraccionamiento, la del granel y las de los insumos— y todos sus lotes
    // (UNA sentencia por nivel, ascendente de `id`), y recién después lee el saldo.
    // Un lote que RLS oculta (`lots_read` pide `inventory.stock:read`) es la cara de
    // un permiso insuficiente: 404, no un 500.
    const sourceVariantId = await peekLotVariantId(tx, order.source_lot_id);
    if (sourceVariantId === null) throw toTRPCError(NOT_FOUND_ERROR);
    // RN-FRA-03 (decisión de José, 2026-12-02): un decant ligado a una venta solo se ejecuta
    // con el pedido cobrado. El estado se leyó con la fila del pedido tomada (arriba), así que
    // confirmar o cancelar a la vez no abre una carrera. Una orden sin línea (para stock) no
    // mira ninguna venta. VA DESPUÉS de la visibilidad del lote: quien no lee lotes
    // (`inventory.stock:read`) recibe 404 como siempre y no se entera del estado de la venta.
    // Todavía no se tomó ninguna variante ni lote: el 409 no deja rastro ni altera el orden de bloqueo.
    if (saleOrderId !== null && saleStatus !== "paid") {
      throw toTRPCError(saleOrderNotPaidError(saleStatus));
    }
    // Las variantes de lo que la orden reservó al planificar se leen ANTES de bloquear y
    // entran en el mismo bloqueo: si el BOM cambió, una puede no estar en `lines`, y
    // `releaseReservationsOf` (más abajo) la tomaría tarde, rompiendo el orden ascendente.
    // La lectura es estable sin bloquear nada: la fila de la orden ya está tomada (nadie
    // más la ejecuta ni la cancela) y las reservas de una orden solo nacen al planificarla;
    // después solo se liberan, así que el conjunto puede achicarse, nunca crecer.
    const reservedVariantIds = await reservationsRepo.listOpenReservationVariantIds(
      tx,
      session.tenantId,
      DECANT_WORK_ORDER_REFERENCE,
      order.id,
    );
    await lockDecantVariants(
      tx,
      session.tenantId,
      variant.id,
      sourceVariantId,
      lines,
      reservedVariantIds,
    );

    // Se bloquean TODOS los lotes de cada insumo, no solo el que se va a consumir,
    // a propósito: cuál se consume se decide con el saldo ya bloqueado, y bloquear
    // solo el elegido obligaría a leer, elegir, bloquear y volver a verificar. El
    // costo es que una ejecución espera a cualquier otra que toque un lote de esos
    // insumos. Los insumos no se venden (solo los consumen fraccionamientos y
    // ajustes), así que la contención es entre ejecuciones, que de todos modos son
    // manuales. Si se mide y importa, se acota; hoy no está medido.
    const bom: BomContext = { lines, supplyLots: await loadSupplyLots(tx, lines) };
    const lotIdsToRead = [...new Set([order.source_lot_id, ...bom.supplyLots.map((l) => l.id)])];
    // Se relee todo con una sentencia nueva —el saldo que cuenta es el de DESPUÉS
    // del bloqueo— y solo de los lotes bloqueados: lo que aparezca después no se toca.
    const lockedLots = await repo.findLotsWithVariant(tx, lotIdsToRead);
    const bulkRow = lockedLots.find((lot) => lot.id === order.source_lot_id);
    if (!bulkRow) {
      // La FK impide que el lote no exista: si no se lee, RLS lo oculta
      // (`lots_read` pide `inventory.stock:read`). Es la cara de un permiso
      // insuficiente, y esa es un 404 (docs/api-conventions.md §4.3), no un 500.
      throw toTRPCError(NOT_FOUND_ERROR);
    }
    const supplyRows = lockedLots.filter((lot) => lot.id !== order.source_lot_id);

    const mlExpected = Quantity.ml(order.ml_expected.toNumber());
    const wasteExpected = Quantity.ml(order.waste_expected.toNumber());
    const plan: DecantPlan = {
      mlExpected,
      wasteExpected,
      mlToReserve: mlExpected.plus(wasteExpected),
      bomToReserve: bom.lines.map((line) => ({
        componentId: line.componentVariantId,
        qty: line.perUnit.times(order.qty_units),
      })),
    };
    const bomLots = bom.lines.map((line, index) =>
      chooseSupplyLot(line, plan.bomToReserve[index]!.qty, supplyRows),
    );

    const executed = executeDecant({
      plan,
      wasteActual: Quantity.ml(input.wasteActual),
      bulkLot: toLotSnapshot(bulkRow),
      bomLots,
    });
    if (!executed.ok) throw toTRPCError(decantError(executed.error));
    const execution = executed.value;

    // Caso borde 4: lo que se ejecutó sin un insumo opcional queda dicho en el
    // movimiento del líquido. La orden no tiene columna de nota; el ledger es
    // lo que se consulta al revisar un fraccionamiento.
    const skippedSkus = bom.lines
      .filter((line) => execution.skippedOptionalComponents.includes(line.componentVariantId))
      .map((line) => line.sku);
    const skippedNote =
      skippedSkus.length > 0
        ? `Ejecutada sin el insumo opcional faltante: ${skippedSkus.join(", ")}.`
        : null;

    const lotById = new Map(lockedLots.map((lot) => [lot.id, lot]));
    const movementIds: bigint[] = [];
    // Lo que quedó en las capas de costo: es lo que se suma a la venta (Σ capas = COGS).
    let allocatedCogs = 0n;
    for (const movement of execution.movements) {
      // Una merma real de 0 es válida (RF-FRA-05 exige declararla, no que sea
      // positiva), pero no hay nada que descontar: el ledger no admite
      // `qty = 0` (CHECK de inventory_movements) ni una capa de costo en cero.
      if (movement.qty.value === 0) continue;

      const lot = lotById.get(movement.lotId);
      if (!lot)
        throw new Error(`el dominio devolvió un movimiento sobre el lote ${movement.lotId}`);

      const movementId = await repo.insertDecantMovement(tx, {
        tenantId: session.tenantId,
        lotId: lot.id,
        variantId: lot.variant_id,
        qty: movement.qty.value,
        uom: movement.qty.uom,
        movementType: movement.movementType,
        totalCostPyg: movement.totalCost.minor,
        workOrderId: order.id,
        createdBy: session.userId,
        note: movement.movementType === "decant_consumption" ? skippedNote : null,
      });
      movementIds.push(movementId);

      // RN-COS: toda salida registra su capa de costo, o el COGS no cierra
      // contra contabilidad. El costo por unidad es el del lote de origen
      // (por ml en el granel); el total es el que calculó el dominio.
      await inventoryRepo.insertCostAllocation(tx, {
        tenantId: session.tenantId,
        movementId,
        lotId: lot.id,
        qty: Math.abs(movement.qty.value),
        unitCostPyg: lot.unit_landed_cost_pyg,
        totalCostPyg: movement.totalCost.minor,
      });
      allocatedCogs += movement.totalCost.minor;
    }
    if (allocatedCogs !== execution.cogs.minor) {
      throw new Error(
        `las capas de la orden ${order.id} suman ${allocatedCogs} y el COGS del dominio es ${execution.cogs.minor}`,
      );
    }

    // RN-FRA-04 · el costo de un decant bajo pedido se asienta ahora (la confirmación
    // dejó su línea en cero, RN-VTA-07): se suma al de la línea y al del pedido en la
    // misma transacción. Una orden sin línea de venta no tiene a quién sumárselo (la guarda
    // de arriba ya rechazó la que tiene línea y no pedido: `saleOrderId` no es null acá si hay línea).
    if (saleOrderId !== null && order.sale_order_line_id !== null) {
      await repo.addCogsToSaleLineAndOrder(
        tx,
        session.tenantId,
        saleOrderId,
        order.sale_order_line_id,
        allocatedCogs,
      );
    }

    const done = await repo.markWorkOrderDone(tx, order.id, {
      wasteActual: input.wasteActual,
      executedBy: session.userId,
      executedAt: deps.clock.now(),
    });
    // RN-FRA-03: "liberar la reserva". Los movimientos de arriba son el consumo de
    // verdad; la promesa que los respaldaba (granel e insumos) se suelta entera.
    const reservationsReleased = await releaseReservationsOf(
      tx,
      session,
      DECANT_WORK_ORDER_REFERENCE,
      order.id,
      deps,
    );

    const depletion = await closeBulkLotIfAtResidue(tx, session, bulkRow, order.id);

    await recordAuditEntry(tx, {
      tenantId: session.tenantId,
      actorId: session.userId,
      audience: session.audience,
      action: "inventory.decant.execute",
      entity: "decant_work_orders",
      entityId: order.id,
      before: { status: order.status, wasteExpected: String(order.waste_expected) },
      after: {
        status: done.status,
        wasteActual: String(input.wasteActual),
        cogsPyg: execution.cogs.minor.toString(),
        saleOrderId,
        saleOrderLineId: order.sale_order_line_id,
        movementIds: movementIds.map((id) => id.toString()),
        reservationsReleased,
        skippedOptionalComponentIds: [...execution.skippedOptionalComponents],
        bulkLotDepleted: depletion.depleted,
        residueWriteOffMovementId: depletion.writeOffMovementId?.toString() ?? null,
      },
      ip: ctx.req.ip,
      userAgent: ctx.req.headers["user-agent"] ?? null,
      requestId: ctx.requestId,
    });
    if (depletion.depleted) {
      // El cierre de un frasco es un cambio de estado de un lote: se audita aparte, sobre el lote.
      await recordAuditEntry(tx, {
        tenantId: session.tenantId,
        actorId: session.userId,
        audience: session.audience,
        action: "inventory.lot.deplete",
        entity: "inventory_lots",
        entityId: bulkRow.id,
        before: { status: bulkRow.status },
        after: {
          status: "depleted",
          cause: "unusable_residue",
          workOrderId: order.id,
          residueWriteOffMovementId: depletion.writeOffMovementId?.toString() ?? null,
        },
        ip: ctx.req.ip,
        userAgent: ctx.req.headers["user-agent"] ?? null,
        requestId: ctx.requestId,
      });
    }

    const movementRows = await inventoryRepo.findMovementsByIds(tx, movementIds);
    const residueRows =
      depletion.writeOffMovementId === null
        ? []
        : await inventoryRepo.findMovementsByIds(tx, [depletion.writeOffMovementId]);
    return {
      result: {
        order: toAdminDecantWorkOrder(done),
        movements: movementRows.map(toAdminMovement),
        cogs: execution.cogs.minor.toString(),
        costBreakdown: {
          liquid: execution.costBreakdown.liquid.minor.toString(),
          waste: execution.costBreakdown.waste.minor.toString(),
          supplies: execution.costBreakdown.supplies.minor.toString(),
        },
        skippedOptionalComponentIds: [...execution.skippedOptionalComponents],
        bulkLotDepleted: depletion.depleted,
        residueWriteOff: residueRows[0] ? toAdminMovement(residueRows[0]) : null,
      },
      statusCode: 200,
    };
  });

  return result;
}

// ---------------------------------------------------------------------
// Cola — RF-FRA-06.
// ---------------------------------------------------------------------
export async function listDecantOrders(
  db: PrismaClient,
  ctx: RequestContext,
  input: ListDecantOrdersInput,
): Promise<ListDecantOrdersOutput> {
  const session = requireStaffContext(ctx);
  return withTenantTx(db, session, async (tx) => ({
    groups: toDecantQueueGroups(await repo.listQueueOrders(tx, input.status)),
  }));
}

// ---------------------------------------------------------------------
// Ventas cobradas sin entrega — WP-C13i (RN-EST-03, RN-FRA-03).
// ---------------------------------------------------------------------
/**
 * Las líneas de decant bajo pedido de una venta `paid` que quedaron sin orden activa: lo
 * que queda tras cancelar la orden de una venta cobrada (decisión de José, 2026-12-02), hasta
 * que la línea se replanifique (`inventory.decant.plan`) o la venta se anule
 * (`sales.order.refund`). Solo lee y no bloquea nada. La vista (0048) filtra por tenant, por
 * `inventory.decant:plan` y por el estado `paid`, y no trae costos: el vendedor, que planifica
 * y no tiene `inventory.stock:read`, la puede leer.
 */
export async function listUndeliveredDecantSales(
  db: PrismaClient,
  ctx: RequestContext,
): Promise<ListUndeliveredDecantSalesOutput> {
  const session = requireStaffContext(ctx);
  return withTenantTx(db, session, async (tx) => ({
    lines: (await repo.listUndeliveredDecantSales(tx, session.tenantId)).map(
      toAdminUndeliveredDecantSale,
    ),
  }));
}

// ---------------------------------------------------------------------
// Disponibilidad bajo pedido — RF-FRA-08, RN-FRA-06 (WP-C13d).
// ---------------------------------------------------------------------
/**
 * Cuántos decants de esta variante se pueden prometer HOY en UNA orden (RN-FRA-06):
 * `mín(por_líquido, por_insumos)`. Solo lee y no bloquea nada: es una estimación para
 * decidir qué ofrecer, no un compromiso. Lo que compromete es `plan`, que vuelve a
 * mirar con las variantes y los lotes bloqueados (RN-RES-07) y puede rechazar lo que acá
 * se vio disponible si otra orden se adelantó.
 *
 * **«Granel disponible»** (decisión de WP-C13d, `docs/decisiones-provisionales.md`): el
 * frasco abierto con más libre, no la suma de los abiertos, porque `plan` exige que UN
 * frasco alcance solo (`largestBulkAvailable`). Lo libre de un frasco es su saldo menos
 * lo que otras órdenes reservaron atado a él (`app.list_decant_plan_lots`, que no
 * devuelve costos), y nunca más que el disponible de la variante. Los insumos cuentan solo
 * los lotes `available`, con el mismo criterio que `plan` (`loadBomAvailability`).
 *
 * Lo lee quien vende y fracciona (`inventory.decant:plan`): la respuesta no trae costos.
 */
export async function getDecantAvailability(
  db: PrismaClient,
  ctx: RequestContext,
  input: DecantAvailabilityQuery,
): Promise<AdminDecantAvailability> {
  const session = requireStaffContext(ctx);
  return withTenantTx(db, session, async (tx) => {
    const variant = await repo.findTargetVariant(tx, input.variantId);
    if (!variant) throw toTRPCError(NOT_FOUND_ERROR);
    if (variant.variant_type !== "decant") throw toTRPCError(VARIANT_NOT_DECANT_ERROR);
    const sourceVariantId = variant.source_variant_id;
    if (variant.production_mode !== "made_to_order" || sourceVariantId === null) {
      throw toTRPCError(VARIANT_NOT_MADE_TO_ORDER_ERROR);
    }
    if (variant.size_ml === null) {
      // El CHECK de product_variants lo impide: un decant siempre lleva volumen.
      throw new Error(`la variante decant ${variant.id} no tiene size_ml`);
    }
    const wasteFactor = await repo.findWasteFactor(tx, variant.product_id);
    if (wasteFactor === null) throw toTRPCError(PRODUCT_NOT_PERFUME_ERROR);

    const lines = await loadBomLines(tx, variant.id);
    const stock = await reservationsRepo.findVariantsStock(tx, [
      sourceVariantId,
      ...lines.map((line) => line.componentVariantId),
    ]);
    const variantAvailable = (variantId: string, uom: "unit" | "ml"): Quantity =>
      toQuantity(stock.get(variantId)?.available ?? 0, uom);

    const [sourceKind] = await repo.listVariantLabels(tx, [sourceVariantId]);
    if (!sourceKind) throw toTRPCError(NOT_FOUND_ERROR);
    // Un origen que no es granel en ml no tiene frascos que fraccionar (RN-FRA-07: `plan`
    // lo rechazaría): no hay líquido que prometer, y no se mezclan unidades.
    const freePerLot =
      sourceKind.variant_type === "bulk" && sourceKind.uom === "ml"
        ? (await repo.listPlanLots(tx, sourceVariantId)).map((lot) =>
            Quantity.ml(lot.available.toNumber()),
          )
        : [];
    const bulkAvailable = largestBulkAvailable(freePerLot, variantAvailable(sourceVariantId, "ml"));

    const bomAvailability = await loadBomAvailability(tx, lines, variantAvailable);
    const breakdown = decantAvailabilityBreakdown({
      bulkAvailable,
      mlPerUnit: variant.size_ml.toNumber(),
      wasteFactor: Percentage.of(wasteFactor),
      // Un componente que el BOM define en cero (un opcional) no consume nada: no limita.
      bom: bomAvailability.filter((component) => component.perUnit.value > 0),
    });
    return {
      variantId: variant.id,
      availableUnits: breakdown.available,
      state: availabilityState(breakdown.available),
      byLiquid: breakdown.byLiquid,
      bySupplies: breakdown.bySupplies,
      limitedBy: breakdown.limitedBy,
      bulkAvailableMl: bulkAvailable.value,
    };
  });
}

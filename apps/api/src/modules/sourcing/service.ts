import {
  DEFAULT_PAGE_SIZE,
  type ConvertSourcingScenarioInput,
  type ConvertSourcingScenarioOutput,
  type CreatePurchaseOrderInput,
  type CreateSourcingScenarioInput,
  type PurchaseOrderDto,
  type SourcingScenarioDto,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import {
  deriveOrderFromScenario,
  DomainError,
  Money,
  Percentage,
  projectScenarioLines,
  Quantity,
  type ConversionLine,
  type ScenarioConversionError,
  type ScenarioLineInput,
} from "@joda/domain";
import { recordAuditEntry } from "../../db/audit.js";
import { decodeCursor, encodeCursor } from "../../db/cursor.js";
import { withIdempotentTx, type IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { shareLockVariantsAscending } from "../../db/stockLocks.js";
import { withTenantTx, type TenantTx } from "../../db/withTenantTx.js";
import { appError, isPrismaKnownError, toTRPCError } from "../../middleware/errorMapper.js";
import * as marketService from "../market/service.js";
import type { MarketContext } from "../market/service.js";
import { readAssumptions, toScenario } from "./mappers.js";
import * as repo from "./repository.js";

export type SourcingContext = MarketContext;

const NOT_FOUND = appError("NOT_FOUND", 404, "No encontrado.");
// Quien llega a un procedimiento de sourcing ya tiene un permiso de `market.sourcing` (el router lo
// pidió); lo que le falta es otro permiso que la operación necesita, de otro módulo o la lectura del
// mismo. Con sesión y acceso a algún módulo exigido, es 403 (api-conventions §9.2).
const FORBIDDEN_ACTION = appError(
  "FORBIDDEN_INSUFFICIENT_PERMISSION",
  403,
  "No tenés permiso para realizar esta acción.",
);
const INVALID_CURSOR = appError(
  "VALIDATION_INVALID_CURSOR",
  400,
  "El cursor de paginación no es válido.",
);
const MAX_MARGIN_PCT = 10_000; // numeric(7,3): hasta 4 dígitos enteros (contrato: marginPct)

function cursorId(cursor: string | undefined): string | undefined {
  if (!cursor) return undefined;
  const id = decodeCursor(cursor);
  if (!id) throw toTRPCError(INVALID_CURSOR);
  return id;
}

async function audit(
  tx: TenantTx,
  ctx: SourcingContext,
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
    entity: "sourcing_scenarios",
    entityId,
    before,
    after,
    ip: ctx.auditMeta.ip,
    userAgent: ctx.auditMeta.userAgent,
    requestId: ctx.auditMeta.requestId,
  });
}

/** Cada permiso que falta se comprueba ANTES de escribir, con un 403 limpio (la política RLS los respalda en la base). */
async function requirePermissions(tx: TenantTx, codes: readonly string[]): Promise<void> {
  for (const code of codes) {
    if (!(await repo.sessionHasPermission(tx, code))) throw toTRPCError(FORBIDDEN_ACTION);
  }
}

export async function listScenarios(
  db: PrismaClient,
  ctx: SourcingContext,
  input: { cursor?: string; limit?: number },
) {
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  const cursor = cursorId(input.cursor);
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await repo.listScenarios(tx, { tenantId: ctx.tenantId, cursor, limit });
    const selected = rows.slice(0, limit);
    return {
      items: selected.map(toScenario),
      nextCursor: rows.length > limit ? encodeCursor(selected.at(-1)!.id) : null,
    };
  });
}

export async function getScenario(
  db: PrismaClient,
  ctx: SourcingContext,
  id: string,
): Promise<SourcingScenarioDto> {
  return withTenantTx(db, ctx, async (tx) => {
    const row = await repo.findScenario(tx, ctx.tenantId, id);
    if (!row) throw toTRPCError(NOT_FOUND);
    return toScenario(row);
  });
}

function toDomainQuantity(uom: "unit" | "ml", qty: string): Quantity {
  return uom === "unit" ? Quantity.units(Number(qty)) : Quantity.ml(Number(qty));
}

const FREIGHT_UNAVAILABLE = appError(
  "VALIDATION_SCENARIO_FREIGHT",
  400,
  "No se pudo prorratear el flete entre las líneas con el método elegido. Por volumen o manual hacen falta datos por línea que el escenario no guarda, y por unidad no se pueden mezclar variantes en unidades con variantes en ml.",
);
const SCENARIO_INVALID = appError(
  "VALIDATION_SCENARIO_INVALID",
  400,
  "El escenario no se puede calcular con esos datos.",
);

/**
 * RF-SRC-01/02 · guarda el escenario con su proyección calculada por el dominio (RN-SRC-01/02).
 * El servidor recalcula siempre: lo proyectado no viaja desde el cliente, así un cliente distinto del
 * admin no puede guardar un margen que no sale de sus números. Sin Idempotency-Key: un escenario es
 * una simulación y se puede borrar (0032), no una mutación irreversible.
 */
export async function createScenario(
  db: PrismaClient,
  ctx: SourcingContext,
  input: CreateSourcingScenarioInput,
): Promise<SourcingScenarioDto> {
  return withTenantTx(db, ctx, async (tx) => {
    // `INSERT ... RETURNING` evalúa también la política de lectura (0032): sin `:read`, un 403 claro.
    await requirePermissions(tx, ["market.sourcing:read"]);
    // Sin `market.supplier:read` la base oculta al proveedor y se leería como «no disponible».
    if (input.lines.some((line) => line.supplierId)) {
      await requirePermissions(tx, ["market.supplier:read"]);
    }

    const variantIds = [...new Set(input.lines.map((line) => line.variantId))];
    const variants = await repo.findVariants(tx, ctx.tenantId, variantIds);
    if (variants.length !== variantIds.length) {
      throw toTRPCError(
        appError("VALIDATION_VARIANT_UNAVAILABLE", 400, "Una variante no está disponible."),
      );
    }
    const supplierIds = [
      ...new Set(input.lines.flatMap((line) => (line.supplierId ? [line.supplierId] : []))),
    ];
    if (supplierIds.length > 0) {
      const suppliers = await repo.findSuppliers(tx, ctx.tenantId, supplierIds);
      if (suppliers.length !== supplierIds.length) {
        throw toTRPCError(
          appError("VALIDATION_SUPPLIER_UNAVAILABLE", 400, "El proveedor no está disponible."),
        );
      }
    }
    const uomById = new Map(variants.map((variant) => [variant.id, variant.uom]));
    for (const line of input.lines) {
      // Una cantidad en unidades es entera: lo que `validateCrossFieldRules` de la pantalla hacía a mano.
      if (uomById.get(line.variantId) === "unit" && !/^\d+$/.test(line.qty)) {
        throw toTRPCError(
          appError(
            "VALIDATION_LINE_UOM",
            400,
            "La cantidad de una línea en unidades tiene que ser un entero.",
          ),
        );
      }
    }

    const projections = project(input, uomById);
    const lines = input.lines.map((line, index) => {
      const projection = projections[index]!;
      return {
        tenant_id: ctx.tenantId,
        position: index,
        supplier_id: line.supplierId ?? null,
        variant_id: line.variantId,
        qty: line.qty,
        unit_price_minor: BigInt(line.unitPriceMinor),
        currency: line.currency,
        fx_assumed: line.fxAssumed,
        lead_time_days: line.leadTimeDays ?? null,
        projected_landed_pyg: projection.landedPyg,
        projected_price_pyg: BigInt(line.projectedPricePyg),
        projected_margin_pct: projection.marginPct,
        variant_label: line.variantLabel ?? null,
      };
    });

    // Las líneas insertan filas que apuntan a varias variantes con una FK: sus `KEY SHARE` se toman en
    // el orden de las filas y, contra el `FOR UPDATE` ascendente de otro camino, se interbloquean.
    // Tomarlos antes, ascendentes, deja un solo orden (`.claude/rules/api.md`, RN-RES-07).
    await shareLockVariantsAscending(tx, ctx.tenantId, variantIds);
    const id = await repo.createScenario(
      tx,
      {
        tenant_id: ctx.tenantId,
        name: input.name,
        assumptions: input.assumptions,
        created_by: ctx.userId,
      },
      lines,
    );
    await audit(tx, ctx, "market.sourcing.create", id, null, {
      name: input.name,
      lineCount: input.lines.length,
      currency: input.assumptions.freightCurrency,
    });
    const row = await repo.findScenario(tx, ctx.tenantId, id);
    if (!row) throw new Error("escenario recién creado no se pudo releer");
    return toScenario(row);
  });
}

/** Proyección del dominio (RN-SRC-01/02) de cada línea, en el orden de entrada. */
function project(input: CreateSourcingScenarioInput, uomById: ReadonlyMap<string, "unit" | "ml">) {
  try {
    const domainLines: ScenarioLineInput[] = input.lines.map((line, index) => ({
      id: String(index),
      variantId: line.variantId,
      variantLabel: line.variantLabel ?? undefined,
      qty: toDomainQuantity(uomById.get(line.variantId)!, line.qty),
      unitPrice: Money.of(BigInt(line.unitPriceMinor), line.currency),
      fxRateToPyg: Number(line.fxAssumed),
      projectedPricePyg: Money.pyg(BigInt(line.projectedPricePyg)),
      vatRate: line.vatRate,
    }));
    const result = projectScenarioLines({
      lines: domainLines,
      assumptions: {
        freightTotal: Money.of(
          BigInt(input.assumptions.freightTotalMinor),
          input.assumptions.freightCurrency,
        ),
        freightMethod: input.assumptions.freightMethod,
        tariffRate: Percentage.of(input.assumptions.tariffRate),
      },
      // El umbral de RF-SRC-03 no se persiste: es un parámetro de quien compara.
      marginThresholdPct: Percentage.of(0),
    });
    if (!result.ok) throw toTRPCError(FREIGHT_UNAVAILABLE);
    return result.value.map((projection) => {
      if (Math.abs(projection.marginPct) >= MAX_MARGIN_PCT) {
        throw toTRPCError(
          appError(
            "VALIDATION_SCENARIO_MARGIN",
            400,
            "El margen proyectado de una línea queda fuera de rango; revisá el precio de venta y el costo.",
          ),
        );
      }
      return {
        landedPyg: projection.unitLandedPyg.minor,
        marginPct: projection.marginPct.toFixed(3),
      };
    });
  } catch (error) {
    // Un argumento fuera de rango que el contrato no cubre (el dominio lanza, RN-SRC-02).
    if (error instanceof DomainError) throw toTRPCError(SCENARIO_INVALID);
    throw error;
  }
}

export async function removeScenario(
  db: PrismaClient,
  ctx: SourcingContext,
  id: string,
): Promise<void> {
  return withTenantTx(db, ctx, async (tx) => {
    // `DELETE ... WHERE` lee columnas: sin `:read` no afecta ninguna fila y lo parecería un 404.
    await requirePermissions(tx, ["market.sourcing:read"]);
    if (!(await repo.lockScenario(tx, ctx.tenantId, id))) throw toTRPCError(NOT_FOUND);
    const before = await repo.findScenario(tx, ctx.tenantId, id);
    if (!before) throw toTRPCError(NOT_FOUND);
    // Decisión provisional de WP-C16b: un escenario convertido no se borra, es el registro del origen
    // de la orden (RF-SRC-05). La base lo permite (0032); la regla de negocio la pone la API.
    if (before.converted_to_po_id !== null) {
      throw toTRPCError(
        appError(
          "CONFLICT_SCENARIO_CONVERTED",
          409,
          "El escenario ya se convirtió en una orden de compra y no se puede borrar.",
        ),
      );
    }
    if ((await repo.removeScenario(tx, ctx.tenantId, id)) !== 1) {
      throw toTRPCError(FORBIDDEN_ACTION);
    }
    await audit(
      tx,
      ctx,
      "market.sourcing.remove",
      id,
      { name: before.name, lineCount: before.sourcing_scenario_lines.length },
      null,
    );
  });
}

function conversionError(error: ScenarioConversionError) {
  switch (error.code) {
    case "NO_LINES":
    case "NO_LINES_FOR_LABEL":
      return appError(
        "VALIDATION_SCENARIO_NO_LINES",
        400,
        "El escenario no tiene líneas para esa alternativa.",
      );
    case "LABEL_REQUIRED":
      return appError(
        "VALIDATION_SCENARIO_LABEL_REQUIRED",
        400,
        "El escenario compara más de una alternativa: indicá cuál convertir.",
        { labels: [...error.labels] },
      );
    case "MIXED_CURRENCY":
      return appError(
        "VALIDATION_SCENARIO_MIXED_CURRENCY",
        400,
        "Una orden de compra tiene una sola moneda y las líneas del escenario no la comparten.",
      );
    case "MIXED_FX":
      return appError(
        "VALIDATION_SCENARIO_MIXED_FX",
        400,
        "Una orden de compra tiene un solo tipo de cambio estimado y las líneas elegidas asumieron valores distintos.",
      );
    case "FREIGHT_ALLOCATION_FAILED":
      return FREIGHT_UNAVAILABLE;
  }
}

/**
 * RF-SRC-05 · convierte UNA alternativa del escenario en una orden de compra en borrador, dejando el
 * origen en `converted_to_po_id` y en la auditoría de las dos filas. Irreversible: acepta
 * `Idempotency-Key` (api-conventions §5). Permisos: el router pide `market.sourcing:write`; acá se
 * piden además `market.sourcing:read` y `market.purchase_order:write`/`:read` (la política de INSERT
 * de la orden y su `RETURNING`).
 */
export async function convertScenario(
  db: PrismaClient,
  ctx: SourcingContext,
  input: ConvertSourcingScenarioInput,
  idempotency: IdempotencyRequest | null,
): Promise<ConvertSourcingScenarioOutput> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => ({
    result: await convertInTransaction(tx, ctx, input),
    statusCode: 200,
  }));
  return result;
}

async function convertInTransaction(
  tx: TenantTx,
  ctx: SourcingContext,
  input: ConvertSourcingScenarioInput,
): Promise<ConvertSourcingScenarioOutput> {
  await requirePermissions(tx, [
    "market.sourcing:read",
    "market.purchase_order:write",
    "market.purchase_order:read",
    "market.supplier:read",
  ]);

  // La fila del escenario es la que decide el caso de uso: se toma ANTES que las variantes (que
  // `createOrderInTx` bloquea con KEY SHARE ascendente) y se relee después. Dos conversiones del
  // mismo escenario se serializan acá: la segunda ve `converted_to_po_id` y recibe un 409.
  if (!(await repo.lockScenario(tx, ctx.tenantId, input.scenarioId))) throw toTRPCError(NOT_FOUND);
  const scenario = await repo.findScenario(tx, ctx.tenantId, input.scenarioId);
  if (!scenario) throw toTRPCError(NOT_FOUND);
  if (scenario.converted_to_po_id !== null) {
    throw toTRPCError(
      appError(
        "CONFLICT_SCENARIO_ALREADY_CONVERTED",
        409,
        "El escenario ya se convirtió en una orden de compra.",
        { purchaseOrderId: scenario.converted_to_po_id },
      ),
    );
  }

  const variants = await repo.findVariants(tx, ctx.tenantId, [
    ...new Set(scenario.sourcing_scenario_lines.map((line) => line.variant_id)),
  ]);
  const uomById = new Map(variants.map((variant) => [variant.id, variant.uom]));
  const rowById = new Map(scenario.sourcing_scenario_lines.map((line) => [line.id, line]));
  const assumptions = readAssumptions(scenario.assumptions);

  const derived = deriveFromRows(scenario, assumptions, uomById, input.variantLabel);
  if (!derived.ok) throw toTRPCError(conversionError(derived.error));
  const terms = derived.value;
  const selected = terms.lineIds.map((id) => rowById.get(id)!);
  // Decisión provisional de WP-C16b: una orden es de UN proveedor. Una línea elegida que el escenario
  // le asignó a otro proveedor no se convierte en una orden de `input.supplierId` (con sus precios).
  if (selected.some((line) => line.supplier_id !== null && line.supplier_id !== input.supplierId)) {
    throw toTRPCError(
      appError(
        "CONFLICT_SCENARIO_SUPPLIER_MISMATCH",
        409,
        "Las líneas elegidas tienen precios de otro proveedor distinto del de la orden.",
      ),
    );
  }

  const order: CreatePurchaseOrderInput = {
    supplierId: input.supplierId,
    code: input.code,
    currency: terms.currency,
    fxRateToPyg: selected[0]!.fx_assumed.toFixed(),
    freightMinor: terms.freight.minor.toString(),
    customsMinor: terms.customs.minor.toString(),
    freightMethod: terms.freightMethod,
    expectedAt: input.expectedAt ?? null,
    notes: input.notes ?? null,
    lines: selected.map((line) => ({
      variantId: line.variant_id,
      qtyOrdered: line.qty.toFixed(),
      uom: uomById.get(line.variant_id)!,
      unitPriceMinor: line.unit_price_minor.toString(),
      destination: null,
    })),
  };
  let purchaseOrder: PurchaseOrderDto;
  try {
    purchaseOrder = await marketService.createOrderInTx(tx, ctx, order, {
      sourcingScenarioId: scenario.id,
      sourcingVariantLabel: input.variantLabel ?? null,
    });
  } catch (error) {
    // `UNIQUE (tenant_id, code)`: el código lo eligió quien convierte, y no tiene por qué ser libre.
    if (isPrismaKnownError(error) && error.code === "P2002") {
      throw toTRPCError(
        appError(
          "CONFLICT_PURCHASE_ORDER_CODE",
          409,
          "Ya existe una orden de compra con ese código.",
        ),
      );
    }
    throw error;
  }

  // La condición `converted_to_po_id IS NULL` viaja con la escritura; el índice único y el disparador
  // de 0052 la respaldan en la base.
  if (!(await repo.markConverted(tx, ctx.tenantId, scenario.id, purchaseOrder.id))) {
    throw toTRPCError(FORBIDDEN_ACTION);
  }
  await audit(
    tx,
    ctx,
    "market.sourcing.convert",
    scenario.id,
    { convertedToPurchaseOrderId: null },
    {
      convertedToPurchaseOrderId: purchaseOrder.id,
      variantLabel: input.variantLabel ?? null,
      supplierId: input.supplierId,
      code: input.code,
      lineCount: selected.length,
    },
  );
  return { purchaseOrderId: purchaseOrder.id };
}

function deriveFromRows(
  scenario: repo.ScenarioRow,
  assumptions: ReturnType<typeof readAssumptions>,
  uomById: ReadonlyMap<string, "unit" | "ml">,
  variantLabel: string | undefined,
) {
  const lines: ConversionLine[] = scenario.sourcing_scenario_lines.map((line) => ({
    id: line.id,
    variantLabel: line.variant_label ?? undefined,
    qty: toDomainQuantity(uomById.get(line.variant_id)!, line.qty.toFixed()),
    unitPrice: Money.of(
      line.unit_price_minor,
      line.currency as ConversionLine["unitPrice"]["currency"],
    ),
    fxRateToPyg: Number(line.fx_assumed),
  }));
  return deriveOrderFromScenario({
    lines,
    assumptions: {
      freightTotal: Money.of(BigInt(assumptions.freightTotalMinor), assumptions.freightCurrency),
      freightMethod: assumptions.freightMethod,
      tariffRate: Percentage.of(assumptions.tariffRate),
    },
    ...(variantLabel !== undefined && { variantLabel }),
  });
}

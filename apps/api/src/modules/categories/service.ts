import type {
  CreateMovementCategoryInput,
  MovementCategoryDto,
  RenameMovementCategoryInput,
} from "@joda/contracts";
import {
  checkCategoryDeactivation,
  type CategoryError,
  type CategoryState,
  type Clock,
  type SystemCategoryCode,
} from "@joda/domain";
import type { PrismaClient } from "@joda/db";
import { recordAuditEntry } from "../../db/audit.js";
import { withIdempotentTx, type IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { appError, hasSqlState, toTRPCError } from "../../middleware/errorMapper.js";
import { toCategory } from "./mappers.js";
import * as repo from "./repository.js";

// Categorías de movimiento — WP-T02 (docs/domain-rules.md RN-TES-08).
//
// Leer, decidir, escribir. Desactivar bloquea la fila de la categoría (`FOR UPDATE`): un movimiento
// que la usa a la vez la toma `FOR SHARE` en la base, así que uno de los dos espera al otro.

export interface CategoriesContext extends TenantTxContext {
  readonly auditMeta: {
    readonly ip: string | null;
    readonly userAgent: string | null;
    readonly requestId: string | null;
  };
}

export interface CategoriesServiceDeps {
  readonly clock: Clock;
}

const NOT_FOUND = appError("NOT_FOUND", 404, "No encontrado.");

function fail(code: string, status: number, message: string): never {
  throw toTRPCError(appError(code, status, message));
}

/** Traduce un fallo de negocio del dominio a su error de API. */
export function rejectCategory(error: CategoryError): never {
  switch (error.code) {
    case "CATEGORY_PROTECTED":
      return fail(
        "CONFLICT_CATEGORY_PROTECTED",
        409,
        "Esa categoría la usa el sistema: se puede renombrar, pero no desactivar.",
      );
    case "CATEGORY_INACTIVE":
      return fail("CONFLICT_CATEGORY_INACTIVE", 409, "La categoría está desactivada.");
    case "CATEGORY_RESERVED":
      return fail(
        "VALIDATION_CATEGORY_RESERVED",
        400,
        "Esa categoría es del sistema: la ponen solos el saldo inicial, los ajustes y el arqueo.",
      );
    case "CATEGORY_DIRECTION_MISMATCH":
      return fail(
        "VALIDATION_CATEGORY_DIRECTION",
        400,
        "La categoría es de otro sentido: una entrada lleva una categoría de ingreso y una salida, una de egreso.",
      );
  }
}

export function stateOf(row: repo.CategoryRow): CategoryState {
  return {
    code: row.system_code as SystemCategoryCode | null,
    direction: row.direction as CategoryState["direction"],
    active: row.deactivated_at === null,
  };
}

async function audit(
  tx: TenantTx,
  ctx: CategoriesContext,
  action: string,
  entityId: string,
  before: Record<string, string | boolean | null> | null,
  after: Record<string, string | boolean | null>,
) {
  await recordAuditEntry(tx, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    audience: ctx.audience,
    action,
    entity: "movement_categories",
    entityId,
    before,
    after,
    ip: ctx.auditMeta.ip,
    userAgent: ctx.auditMeta.userAgent,
    requestId: ctx.auditMeta.requestId,
  });
}

/** El nombre es único por tenant (índice `movement_categories_name`, sin distinguir mayúsculas). */
async function rejectingDuplicateName<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (!hasSqlState(error, "23505")) throw error;
    return fail("CONFLICT_CATEGORY_NAME_TAKEN", 409, "Ya hay una categoría con ese nombre.");
  }
}

async function loadCategory(tx: TenantTx, tenantId: string, id: string) {
  const row = await repo.findCategory(tx, tenantId, id);
  if (!row) throw toTRPCError(NOT_FOUND);
  return row;
}

/** Bloquea la categoría y la lee; 404 si no existe o no se ve. */
async function lockedCategory(tx: TenantTx, tenantId: string, id: string) {
  if (!(await repo.lockCategory(tx, tenantId, id))) throw toTRPCError(NOT_FOUND);
  return loadCategory(tx, tenantId, id);
}

export async function listCategories(
  db: PrismaClient,
  ctx: TenantTxContext,
  input: { includeInactive?: boolean },
): Promise<{ items: MovementCategoryDto[] }> {
  return withTenantTx(db, ctx, async (tx) => ({
    items: (await repo.listCategories(tx, ctx.tenantId, input.includeInactive ?? false)).map(
      toCategory,
    ),
  }));
}

/** RN-TES-08 · alta de una categoría del negocio: nombre y sentido. */
export async function createCategory(
  db: PrismaClient,
  ctx: CategoriesContext,
  input: CreateMovementCategoryInput,
  deps: CategoriesServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<MovementCategoryDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const id = await rejectingDuplicateName(() =>
      repo.insertCategory(tx, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        name: input.name,
        direction: input.direction,
        createdAt: deps.clock.now(),
      }),
    );
    await audit(tx, ctx, "accounting.categories.create", id, null, {
      name: input.name,
      direction: input.direction,
    });
    return { result: toCategory(await loadCategory(tx, ctx.tenantId, id)), statusCode: 200 };
  });
  return result;
}

/** RN-TES-08 · renombrar (también las del sistema: su identidad es el código). */
export async function renameCategory(
  db: PrismaClient,
  ctx: CategoriesContext,
  input: RenameMovementCategoryInput,
  idempotency: IdempotencyRequest | null,
): Promise<MovementCategoryDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const row = await lockedCategory(tx, ctx.tenantId, input.id);
    if (row.name !== input.name) {
      await rejectingDuplicateName(() =>
        repo.renameCategory(tx, { tenantId: ctx.tenantId, id: input.id, name: input.name }),
      );
      await audit(
        tx,
        ctx,
        "accounting.categories.rename",
        input.id,
        { name: row.name },
        { name: input.name },
      );
    }
    return { result: toCategory(await loadCategory(tx, ctx.tenantId, input.id)), statusCode: 200 };
  });
  return result;
}

/** RN-TES-08 · desactivar o reactivar. Repetirlo no cambia nada. */
export async function setCategoryActive(
  db: PrismaClient,
  ctx: CategoriesContext,
  input: { id: string; active: boolean },
  deps: CategoriesServiceDeps,
  idempotency: IdempotencyRequest | null,
): Promise<MovementCategoryDto> {
  const { result } = await withIdempotentTx(db, ctx, idempotency, async (tx) => {
    const row = await lockedCategory(tx, ctx.tenantId, input.id);
    if ((row.deactivated_at === null) !== input.active) {
      if (!input.active) {
        const allowed = checkCategoryDeactivation(stateOf(row));
        if (!allowed.ok) rejectCategory(allowed.error);
      }
      await repo.setDeactivated(tx, {
        tenantId: ctx.tenantId,
        id: input.id,
        deactivatedAt: input.active ? null : deps.clock.now(),
        deactivatedBy: input.active ? null : ctx.userId,
      });
      await audit(
        tx,
        ctx,
        input.active ? "accounting.categories.reactivate" : "accounting.categories.deactivate",
        input.id,
        { active: !input.active },
        { active: input.active },
      );
    }
    return { result: toCategory(await loadCategory(tx, ctx.tenantId, input.id)), statusCode: 200 };
  });
  return result;
}

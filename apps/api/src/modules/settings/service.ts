import {
  DEFAULT_PAGE_SIZE,
  type CreateRoleInput,
  type CreateStaffUserInput,
  type ListStaffUsersInput,
  type PermissionCatalogDto,
  type PermissionCode,
  type RoleDto,
  type StaffUserDto,
  type UpdateRoleInput,
} from "@joda/contracts";
import type { Prisma, PrismaClient } from "@joda/db";
import { findMissingReadPermissions, type Clock } from "@joda/domain";
import type { Redis } from "ioredis";
import { recordAuditEntry } from "../../db/audit.js";
import { decodeCursor, encodeCursor } from "../../db/cursor.js";
import { withTenantTx, type TenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { appError, hasSqlState, toTRPCError, type ApiError } from "../../middleware/errorMapper.js";
import { deleteCachedPermissions } from "../auth/permissionCache.js";
import { deleteCachedStaffSession } from "../auth/sessionCache.js";
import * as repo from "./repository.js";

// Administración de usuarios y roles del personal (WP-C24, RF-SEG-03, RF-SEG-06).
//
// REVOCACIÓN EN MENOS DE DOS MINUTOS. Los permisos de una sesión salen del caché de Redis de 60 s
// (modules/auth/permissionCache.ts) y la base los evalúa en vivo (`app.has_permission`). Todo
// cambio que quita permisos borra, DESPUÉS del commit, la entrada de cada usuario afectado: la
// próxima petición los resuelve de nuevo contra la base. Si borrar falla (Redis caído), la entrada
// vence sola a los 60 s: el peor caso sigue debajo de los dos minutos. Desactivar a un usuario
// además revoca sus sesiones vivas en la misma transacción y borra sus entradas del caché de
// sesión de 15 min, así la próxima petición va al camino lento y encuentra la sesión revocada.
//
// LA REGLA DEL ÚLTIMO DUEÑO la impone la base (0056, `guard_last_owner`), con un candado por
// tenant que resuelve la carrera de dos peticiones concurrentes: acá solo se traduce su rechazo.

export interface SettingsContext extends TenantTxContext {
  readonly sessionId: string;
  readonly auditMeta: {
    readonly ip: string | null;
    readonly userAgent: string | null;
    readonly requestId: string | null;
  };
}

export interface SettingsDeps {
  readonly redis: Redis;
  readonly clock: Clock;
}

const NOT_FOUND = appError("NOT_FOUND", 404, "No encontrado.");
const INVALID_CURSOR = appError(
  "VALIDATION_INVALID_CURSOR",
  400,
  "El cursor de paginación no es válido.",
);
export const LAST_OWNER_ERROR = appError(
  "CONFLICT_LAST_OWNER",
  409,
  "No se puede: es el último dueño activo del negocio. Asigná el rol de dueño a otra persona antes de quitárselo o de desactivarla.",
);
export const SELF_DEACTIVATION_ERROR = appError(
  "CONFLICT_SELF_DEACTIVATION",
  409,
  "No podés desactivar tu propio usuario. Pedíselo a otra persona que administre usuarios.",
);
export const SYSTEM_ROLE_ERROR = appError(
  "CONFLICT_SYSTEM_ROLE",
  409,
  "Los roles de sistema (dueño, encargado, vendedor y depósito) no se renombran, no se borran y sus permisos no se cambian desde acá. Creá un rol personalizado.",
);
const DUPLICATE_ROLE_ERROR = appError(
  "CONFLICT_DUPLICATE_ROLE",
  409,
  "Ya existe un rol con ese código.",
);
const DUPLICATE_USER_ERROR = appError(
  "CONFLICT_DUPLICATE_USER",
  409,
  "Ya existe un usuario con ese correo o vinculado a esa identidad.",
);

/** El permiso de escritura sin el de lectura de su par (docs/security-spec.md §3.1). */
export function missingReadPairError(
  missing: readonly { readonly write: string; readonly read: string }[],
): ApiError {
  const list = missing.map((pair) => `${pair.read} (lo exige ${pair.write})`).join(", ");
  return appError(
    "VALIDATION_PERMISSION_PAIR",
    400,
    `Cada permiso de escritura necesita también el de lectura de su par: sin él, la escritura falla sin explicar por qué. Falta: ${list}.`,
    { missing: missing.map((pair) => ({ write: pair.write, read: pair.read })) },
  );
}

function cursorId(cursor: string | undefined): string | undefined {
  if (!cursor) return undefined;
  const id = decodeCursor(cursor);
  if (!id) throw toTRPCError(INVALID_CURSOR);
  return id;
}

async function audit(
  tx: TenantTx,
  ctx: SettingsContext,
  action: string,
  entity: "staff_users" | "roles",
  entityId: string,
  after: Prisma.InputJsonObject,
) {
  await recordAuditEntry(tx, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    audience: ctx.audience,
    action,
    entity,
    entityId,
    before: null,
    after,
    ip: ctx.auditMeta.ip,
    userAgent: ctx.auditMeta.userAgent,
    requestId: ctx.auditMeta.requestId,
  });
}

/** Después del commit: la próxima petición de cada uno vuelve a resolver sus permisos en la base. */
async function invalidatePermissions(deps: SettingsDeps, userIds: readonly string[]) {
  await deleteCachedPermissions(deps.redis, userIds);
}

function toUserDto(row: repo.StaffUserRow, roles: readonly repo.StaffUserRoleRow[]): StaffUserDto {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    isActive: row.is_active,
    mfaEnrolled: row.mfa_enrolled,
    lastLoginAt: row.last_login_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    roles: roles
      .filter((role) => role.staff_user_id === row.id)
      .map((role) => ({
        id: role.role_id,
        code: role.code,
        name: role.name,
        isSystem: role.is_system,
      })),
  };
}

async function loadUser(tx: TenantTx, id: string): Promise<StaffUserDto> {
  const row = await repo.findStaffUser(tx, id);
  if (!row) throw toTRPCError(NOT_FOUND);
  return toUserDto(row, await repo.listRolesOfUsers(tx, [id]));
}

// ---------------------------------------------------------------------
// Usuarios
// ---------------------------------------------------------------------

export async function listUsers(
  db: PrismaClient,
  ctx: SettingsContext,
  input: ListStaffUsersInput,
) {
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  const cursor = cursorId(input.cursor);
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await repo.listStaffUsers(tx, { cursor, limit });
    const selected = rows.slice(0, limit);
    const roles = await repo.listRolesOfUsers(
      tx,
      selected.map((row) => row.id),
    );
    return {
      items: selected.map((row) => toUserDto(row, roles)),
      nextCursor: rows.length > limit ? encodeCursor(selected.at(-1)!.id) : null,
    };
  });
}

export async function createUser(
  db: PrismaClient,
  ctx: SettingsContext,
  input: CreateStaffUserInput,
): Promise<StaffUserDto> {
  try {
    return await withTenantTx(db, ctx, async (tx) => {
      const id = await repo.insertStaffUser(tx, {
        tenantId: ctx.tenantId,
        email: input.email.trim(),
        fullName: input.fullName.trim(),
        authSubject: input.authSubject.trim(),
      });
      await audit(tx, ctx, "settings.user.create", "staff_users", id, {
        email: input.email.trim(),
        fullName: input.fullName.trim(),
      });
      return loadUser(tx, id);
    });
  } catch (error) {
    if (hasSqlState(error, "23505")) throw toTRPCError(DUPLICATE_USER_ERROR);
    throw error;
  }
}

/** Lee bajo RLS el usuario y el rol: los dos tienen que ser del tenant de la sesión (pertenencia). */
async function loadUserAndRole(tx: TenantTx, userId: string, roleId: string) {
  const [user, role] = await Promise.all([
    repo.findStaffUser(tx, userId),
    repo.findRole(tx, roleId),
  ]);
  if (!user || !role) throw toTRPCError(NOT_FOUND);
  return { user, role };
}

export async function assignUserRole(
  db: PrismaClient,
  deps: SettingsDeps,
  ctx: SettingsContext,
  input: { readonly userId: string; readonly roleId: string },
): Promise<StaffUserDto> {
  const user = await withTenantTx(db, ctx, async (tx) => {
    const { role } = await loadUserAndRole(tx, input.userId, input.roleId);
    const inserted = await repo.insertUserRole(tx, {
      tenantId: ctx.tenantId,
      userId: input.userId,
      roleId: input.roleId,
      grantedBy: ctx.userId,
    });
    if (inserted) {
      await audit(tx, ctx, "settings.user.role.assign", "staff_users", input.userId, {
        roleId: role.id,
        roleCode: role.code,
      });
    }
    return loadUser(tx, input.userId);
  });
  // Agregar un rol no quita nada, pero sin esto el permiso nuevo tarda hasta 60 s en verse.
  await invalidatePermissions(deps, [input.userId]);
  return user;
}

export async function removeUserRole(
  db: PrismaClient,
  deps: SettingsDeps,
  ctx: SettingsContext,
  input: { readonly userId: string; readonly roleId: string },
): Promise<StaffUserDto> {
  let user: StaffUserDto;
  try {
    user = await withTenantTx(db, ctx, async (tx) => {
      const { role } = await loadUserAndRole(tx, input.userId, input.roleId);
      const deleted = await repo.deleteUserRole(tx, input);
      if (deleted) {
        await audit(tx, ctx, "settings.user.role.remove", "staff_users", input.userId, {
          roleId: role.id,
          roleCode: role.code,
        });
      }
      return loadUser(tx, input.userId);
    });
  } catch (error) {
    // El único 23514 que puede dar quitar una asignación es la guarda del último dueño (0056).
    if (hasSqlState(error, "23514")) throw toTRPCError(LAST_OWNER_ERROR);
    throw error;
  }
  await invalidatePermissions(deps, [input.userId]);
  return user;
}

export async function setActive(
  db: PrismaClient,
  deps: SettingsDeps,
  ctx: SettingsContext,
  input: { readonly userId: string; readonly isActive: boolean },
): Promise<StaffUserDto> {
  if (!input.isActive && input.userId === ctx.userId) throw toTRPCError(SELF_DEACTIVATION_ERROR);

  let result: { user: StaffUserDto; revokedSessionIds: readonly string[] };
  try {
    result = await withTenantTx(db, ctx, async (tx) => {
      const current = await repo.findStaffUser(tx, input.userId);
      if (!current) throw toTRPCError(NOT_FOUND);
      if (current.is_active === input.isActive) {
        return { user: await loadUser(tx, input.userId), revokedSessionIds: [] };
      }
      await repo.setStaffUserActive(tx, input);
      // Después del UPDATE: la sentencia ve también una sesión que un login concurrente creó antes
      // de que esta baja tomara la fila (0056, `guard_session_active_user`).
      const revokedSessionIds = input.isActive
        ? []
        : await repo.revokeLiveSessionsOfUser(tx, {
            userId: input.userId,
            revokedAt: deps.clock.now(),
          });
      await audit(
        tx,
        ctx,
        input.isActive ? "settings.user.activate" : "settings.user.deactivate",
        "staff_users",
        input.userId,
        { isActive: input.isActive, revokedSessions: String(revokedSessionIds.length) },
      );
      return { user: await loadUser(tx, input.userId), revokedSessionIds };
    });
  } catch (error) {
    // Desactivar: el único 23514 posible es la guarda del último dueño (0056).
    if (hasSqlState(error, "23514")) throw toTRPCError(LAST_OWNER_ERROR);
    throw error;
  }

  await Promise.all(
    result.revokedSessionIds.map((sessionId) => deleteCachedStaffSession(deps.redis, sessionId)),
  );
  await invalidatePermissions(deps, [input.userId]);
  return result.user;
}

// ---------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------

export async function listPermissionCatalog(
  db: PrismaClient,
  ctx: SettingsContext,
): Promise<PermissionCatalogDto> {
  return withTenantTx(db, ctx, async (tx) => ({
    items: (await repo.listPermissionCatalog(tx)).map((row) => ({
      code: row.code as PermissionCode,
      description: row.description,
    })),
  }));
}

async function loadRoles(tx: TenantTx): Promise<RoleDto[]> {
  const [roles, permissions, counts] = await Promise.all([
    repo.listRoles(tx),
    repo.listRolePermissions(tx),
    repo.countUsersByRole(tx),
  ]);
  return roles.map((role) => ({
    id: role.id,
    code: role.code,
    name: role.name,
    isSystem: role.is_system,
    permissions: permissions
      .filter((row) => row.role_id === role.id)
      .map((row) => row.permission_code as PermissionCode),
    userCount: counts.find((row) => row.role_id === role.id)?.users ?? 0,
  }));
}

async function loadRole(tx: TenantTx, id: string): Promise<RoleDto> {
  const role = (await loadRoles(tx)).find((candidate) => candidate.id === id);
  if (!role) throw toTRPCError(NOT_FOUND);
  return role;
}

export async function listRoles(db: PrismaClient, ctx: SettingsContext) {
  return withTenantTx(db, ctx, async (tx) => ({ items: await loadRoles(tx) }));
}

function assertPairsComplete(permissions: readonly string[]) {
  const missing = findMissingReadPermissions(permissions);
  if (missing.length > 0) throw toTRPCError(missingReadPairError(missing));
}

/**
 * Rechazos de la base al escribir un rol (0033). Un rol de sistema se rechaza ANTES, con
 * `SYSTEM_ROLE_ERROR`, al leerlo en la misma transacción (`is_system` no cambia: lo congela
 * `guard_system_roles`); es la misma lectura que protegen el 23514 de ese trigger (renombrar o
 * borrar) y el 42501 de RLS (escribir sus permisos). Si igual llega el 23514, es ese trigger y se
 * responde lo mismo. Un 42501 acá ya no puede ser un rol de sistema: es que la sesión perdió
 * `settings.user:write` a mitad de la petición, y lo responde el mapeo general (403).
 */
export function translateRoleWriteError(error: unknown): never {
  if (hasSqlState(error, "23505")) throw toTRPCError(DUPLICATE_ROLE_ERROR);
  if (hasSqlState(error, "23514")) throw toTRPCError(SYSTEM_ROLE_ERROR);
  throw error;
}

export async function createRole(
  db: PrismaClient,
  ctx: SettingsContext,
  input: CreateRoleInput,
): Promise<RoleDto> {
  const permissions = [...new Set(input.permissions)];
  assertPairsComplete(permissions);
  try {
    return await withTenantTx(db, ctx, async (tx) => {
      const id = await repo.insertRole(tx, {
        tenantId: ctx.tenantId,
        code: input.code,
        name: input.name.trim(),
      });
      await repo.replaceRolePermissions(tx, {
        tenantId: ctx.tenantId,
        roleId: id,
        codes: permissions,
      });
      await audit(tx, ctx, "settings.role.create", "roles", id, {
        code: input.code,
        name: input.name.trim(),
        permissions,
      });
      return loadRole(tx, id);
    });
  } catch (error) {
    return translateRoleWriteError(error);
  }
}

export async function updateRole(
  db: PrismaClient,
  deps: SettingsDeps,
  ctx: SettingsContext,
  input: UpdateRoleInput,
): Promise<RoleDto> {
  const permissions = [...new Set(input.permissions)];
  assertPairsComplete(permissions);
  let result: { role: RoleDto; affected: readonly string[] };
  try {
    result = await withTenantTx(db, ctx, async (tx) => {
      const role = await repo.findRole(tx, input.id);
      if (!role) throw toTRPCError(NOT_FOUND);
      if (role.is_system) throw toTRPCError(SYSTEM_ROLE_ERROR);
      await repo.renameRole(tx, input.id, input.name.trim());
      await repo.replaceRolePermissions(tx, {
        tenantId: ctx.tenantId,
        roleId: input.id,
        codes: permissions,
      });
      const affected = await repo.listUserIdsWithRole(tx, input.id);
      await audit(tx, ctx, "settings.role.update", "roles", input.id, {
        name: input.name.trim(),
        permissions,
      });
      return { role: await loadRole(tx, input.id), affected };
    });
  } catch (error) {
    return translateRoleWriteError(error);
  }
  await invalidatePermissions(deps, result.affected);
  return result.role;
}

export async function deleteRole(
  db: PrismaClient,
  deps: SettingsDeps,
  ctx: SettingsContext,
  id: string,
): Promise<void> {
  let affected: readonly string[];
  try {
    affected = await withTenantTx(db, ctx, async (tx) => {
      const role = await repo.findRole(tx, id);
      if (!role) throw toTRPCError(NOT_FOUND);
      if (role.is_system) throw toTRPCError(SYSTEM_ROLE_ERROR);
      const users = await repo.listUserIdsWithRole(tx, id);
      await repo.deleteRole(tx, id);
      await audit(tx, ctx, "settings.role.remove", "roles", id, {
        code: role.code,
        users: String(users.length),
      });
      return users;
    });
  } catch (error) {
    return translateRoleWriteError(error);
  }
  await invalidatePermissions(deps, affected);
}

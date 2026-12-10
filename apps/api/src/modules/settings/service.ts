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
// vence sola a los 60 s: el peor caso sigue debajo de los dos minutos.
// Desactivar a un usuario
// además revoca sus sesiones vivas en la misma transacción y borra sus entradas del caché de
// sesión de 15 min, así la próxima petición va al camino lento y encuentra la sesión revocada. Si
// borrar el caché de sesión falla, la sesión cacheada vive hasta 15 min (`sessionCache.ts`), pero
// `resolveGrantedPermissions` (modules/auth/service.ts) revalida contra la base que la sesión siga
// viva y el usuario activo cada vez que vence el caché de permisos: el techo real son esos 60 s.
// Repetir la baja repara un borrado que falló: cada baja, también la de un usuario ya inactivo,
// borra el caché de TODAS sus sesiones sin vencer, estén revocadas o no.
//
// EL TOPE DE LO QUE SE PUEDE CONCEDER (decisión de WP-C24, docs/decisiones/WP-C24.md). Tener
// `settings.user:write` no basta para darse el poder de otro: nadie concede, a través de un rol,
// un permiso que no tiene (tampoco reactivando a quien ya lo tiene en sus roles), y solo un dueño
// asigna, quita o desactiva a un dueño o asigna el rol `owner`. Se evalúa acá, con los permisos de
// la sesión (`ctx.grantedPermissions`).
//
// LA REGLA DEL ÚLTIMO DUEÑO la impone la base (0056, `guard_last_owner`), con un candado por
// tenant que resuelve la carrera de dos peticiones concurrentes: acá solo se traduce su rechazo.

export interface SettingsContext extends TenantTxContext {
  readonly sessionId: string;
  /** Los permisos de quien actúa, resueltos por la sesión (caché de 60 s). Vacío si no se conocen. */
  readonly grantedPermissions: ReadonlySet<string>;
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
/**
 * El único 23514 que puede dar quitar una asignación o desactivar a un usuario es la guarda del
 * último dueño (0056).
 */
function translateLastOwnerError(error: unknown): never {
  if (hasSqlState(error, "23514")) throw toTRPCError(LAST_OWNER_ERROR);
  throw error;
}
export const SYSTEM_ROLE_ERROR = appError(
  "CONFLICT_SYSTEM_ROLE",
  409,
  "Los roles de sistema (dueño, encargado, vendedor y depósito) no se renombran, no se borran y sus permisos no se cambian desde acá. Creá un rol personalizado.",
);
export const OWNER_ONLY_ERROR = appError(
  "FORBIDDEN_OWNER_ONLY",
  403,
  "Solo un dueño puede asignar el rol de dueño, ni asignar, quitar o desactivar a otro dueño.",
);
export const OWNER_ROLE_MISSING_ERROR = appError(
  "CONFLICT_OWNER_ROLE_MISSING",
  409,
  "Este negocio no tiene el rol de dueño sembrado, así que no se pueden cambiar roles ni desactivar usuarios. Avisá a soporte para que lo repare.",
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

/** Un permiso que quien actúa no tiene no se concede a otro a través de un rol. */
export function escalationError(missing: readonly string[]): ApiError {
  return appError(
    "FORBIDDEN_PERMISSION_ESCALATION",
    403,
    `No podés conceder permisos que vos no tenés: ${missing.join(", ")}. Quien tiene "settings.user:write" puede armarse cualquier rol: por eso solo concede lo que ya tiene.`,
    { missing: [...missing] },
  );
}

/** Rechaza si `permissions` incluye alguno que quien actúa no tiene. */
function assertActorHolds(ctx: SettingsContext, permissions: readonly string[]) {
  const missing = [...new Set(permissions)].filter((code) => !ctx.grantedPermissions.has(code));
  if (missing.length > 0) throw toTRPCError(escalationError(missing.sort()));
}

/**
 * Solo un dueño toca a otro dueño. Devuelve el id del rol `owner`: falla con un mensaje propio si
 * el tenant no lo tiene sembrado (la guarda de la base también falla cerrado, pero sin explicar).
 */
async function requireOwnerRoleId(tx: TenantTx): Promise<string> {
  const ownerRoleId = await repo.findOwnerRoleId(tx);
  if (!ownerRoleId) throw toTRPCError(OWNER_ROLE_MISSING_ERROR);
  return ownerRoleId;
}

async function assertActorIsOwner(tx: TenantTx, ctx: SettingsContext, ownerRoleId: string) {
  if (!(await repo.userHasRole(tx, { userId: ctx.userId, roleId: ownerRoleId })))
    throw toTRPCError(OWNER_ONLY_ERROR);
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
    const ownerRoleId = await requireOwnerRoleId(tx);
    if (
      role.id === ownerRoleId ||
      (await repo.userHasRole(tx, { userId: input.userId, roleId: ownerRoleId }))
    )
      await assertActorIsOwner(tx, ctx, ownerRoleId);
    assertActorHolds(ctx, await repo.listPermissionCodesOfRole(tx, role.id));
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
      const ownerRoleId = await requireOwnerRoleId(tx);
      if (
        role.id === ownerRoleId ||
        (await repo.userHasRole(tx, { userId: input.userId, roleId: ownerRoleId }))
      )
        await assertActorIsOwner(tx, ctx, ownerRoleId);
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
    return translateLastOwnerError(error);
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

  let result: { user: StaffUserDto; sessionIdsToForget: readonly string[] };
  try {
    result = await withTenantTx(db, ctx, async (tx) => {
      const current = await repo.findStaffUser(tx, input.userId);
      if (!current) throw toTRPCError(NOT_FOUND);
      const ownerRoleId = await requireOwnerRoleId(tx);
      if (await repo.userHasRole(tx, { userId: input.userId, roleId: ownerRoleId }))
        await assertActorIsOwner(tx, ctx, ownerRoleId);
      // Reactivar devuelve el acceso con los roles que ya tiene: es una concesión, y pasa por el tope.
      if (input.isActive)
        assertActorHolds(ctx, await repo.listPermissionCodesOfUser(tx, input.userId));
      const changed = current.is_active !== input.isActive;
      if (changed) await repo.setStaffUserActive(tx, input);
      // Después del UPDATE: la sentencia ve también una sesión que un login concurrente creó antes
      // de que esta baja tomara la fila (0056, `guard_session_active_user`). También corre si el
      // usuario YA estaba inactivo, por si quedó alguna viva.
      const revokedSessionIds = input.isActive
        ? []
        : await repo.revokeLiveSessionsOfUser(tx, {
            userId: input.userId,
            revokedAt: deps.clock.now(),
          });
      if (changed || revokedSessionIds.length > 0)
        await audit(
          tx,
          ctx,
          input.isActive ? "settings.user.activate" : "settings.user.deactivate",
          "staff_users",
          input.userId,
          { isActive: input.isActive, revokedSessions: String(revokedSessionIds.length) },
        );
      // Lo que se borra de Redis no son las recién revocadas sino todas las que no vencieron: en el
      // reintento tras un fallo de Redis, la primera baja ya las revocó y la lista de arriba está
      // vacía, pero su caché de 15 min puede seguir ahí.
      const sessionIdsToForget = input.isActive
        ? []
        : await repo.listUnexpiredSessionIdsOfUser(tx, {
            userId: input.userId,
            now: deps.clock.now(),
          });
      return { user: await loadUser(tx, input.userId), sessionIdsToForget };
    });
  } catch (error) {
    return translateLastOwnerError(error);
  }

  await Promise.all(
    result.sessionIdsToForget.map((sessionId) => deleteCachedStaffSession(deps.redis, sessionId)),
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
  assertActorHolds(ctx, permissions);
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
      // Candado de la fila del rol antes de leer sus permisos: sin él, dos ediciones concurrentes
      // calculan «lo que se agrega» contra la misma foto vieja, y una reescribe sin tope un permiso
      // que la otra acababa de quitar. Va después de descartar los de sistema: `FOR UPDATE` evalúa
      // la política de UPDATE.
      if (!(await repo.lockRole(tx, input.id))) throw toTRPCError(NOT_FOUND);
      // Solo lo que se AGREGA es una concesión: conservar un permiso que el rol ya tenía no lo es.
      const current = new Set(await repo.listPermissionCodesOfRole(tx, input.id));
      assertActorHolds(
        ctx,
        permissions.filter((code) => !current.has(code)),
      );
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

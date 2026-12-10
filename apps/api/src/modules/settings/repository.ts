import type { TenantTx } from "../../db/withTenantTx.js";

// Acceso a datos de la administración de usuarios y roles (WP-C24). Todo corre dentro de
// `withTenantTx`, bajo RLS: `staff_users`, `roles`, `role_permissions` y `staff_user_roles` se leen
// por tenant (0033: la API resuelve los permisos de cada sesión con ellas), y escribir las tres de
// RBAC exige `settings.user:write` en la base, además de en la capa 2.
//
// Las escrituras van por SQL crudo a propósito: las guardas de la base (el último dueño y la sesión
// activa de 0056, los roles de sistema de 0033) rechazan con un SQLSTATE (23514, 42501) que con el
// cliente tipado llega como un error sin código, que el mapeo convierte en 500; con `$executeRaw`
// llega como P2010 con el SQLSTATE, que el servicio reconoce con `hasSqlState`.

export interface StaffUserRow {
  readonly id: string;
  readonly email: string;
  readonly full_name: string;
  readonly is_active: boolean;
  readonly mfa_enrolled: boolean;
  readonly last_login_at: Date | null;
  readonly created_at: Date;
}

export interface StaffUserRoleRow {
  readonly staff_user_id: string;
  readonly role_id: string;
  readonly code: string;
  readonly name: string;
  readonly is_system: boolean;
}

export interface RoleRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly is_system: boolean;
}

export async function listStaffUsers(
  tx: TenantTx,
  input: { readonly cursor: string | undefined; readonly limit: number },
): Promise<readonly StaffUserRow[]> {
  // Orden estable por id (cursor opaco = último id), igual que los demás listados.
  return tx.staff_users.findMany({
    where: input.cursor ? { id: { gt: input.cursor } } : {},
    orderBy: { id: "asc" },
    take: input.limit + 1,
    select: {
      id: true,
      email: true,
      full_name: true,
      is_active: true,
      mfa_enrolled: true,
      last_login_at: true,
      created_at: true,
    },
  });
}

export async function findStaffUser(tx: TenantTx, id: string): Promise<StaffUserRow | null> {
  return tx.staff_users.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      full_name: true,
      is_active: true,
      mfa_enrolled: true,
      last_login_at: true,
      created_at: true,
    },
  });
}

/** Los roles de un conjunto de usuarios, en una sola consulta (nunca una por usuario). */
export async function listRolesOfUsers(
  tx: TenantTx,
  userIds: readonly string[],
): Promise<readonly StaffUserRoleRow[]> {
  if (userIds.length === 0) return [];
  const rows = await tx.staff_user_roles.findMany({
    where: { staff_user_id: { in: [...userIds] } },
    select: {
      staff_user_id: true,
      role_id: true,
      roles: { select: { code: true, name: true, is_system: true } },
    },
    orderBy: [{ staff_user_id: "asc" }, { role_id: "asc" }],
  });
  return rows.map((row) => ({
    staff_user_id: row.staff_user_id,
    role_id: row.role_id,
    code: row.roles.code,
    name: row.roles.name,
    is_system: row.roles.is_system,
  }));
}

export async function insertStaffUser(
  tx: TenantTx,
  input: {
    readonly tenantId: string;
    readonly email: string;
    readonly fullName: string;
    readonly authSubject: string;
  },
): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app.staff_users (tenant_id, auth_subject, email, full_name)
    VALUES (${input.tenantId}::uuid, ${input.authSubject}, ${input.email}, ${input.fullName})
    RETURNING id`;
  return rows[0]!.id;
}

export async function findRole(tx: TenantTx, id: string): Promise<RoleRow | null> {
  return tx.roles.findUnique({
    where: { id },
    select: { id: true, code: true, name: true, is_system: true },
  });
}

export async function listRoles(tx: TenantTx): Promise<readonly RoleRow[]> {
  return tx.roles.findMany({
    orderBy: [{ is_system: "desc" }, { code: "asc" }],
    select: { id: true, code: true, name: true, is_system: true },
  });
}

export async function listRolePermissions(
  tx: TenantTx,
): Promise<readonly { readonly role_id: string; readonly permission_code: string }[]> {
  return tx.role_permissions.findMany({
    select: { role_id: true, permission_code: true },
    orderBy: [{ role_id: "asc" }, { permission_code: "asc" }],
  });
}

export async function countUsersByRole(
  tx: TenantTx,
): Promise<readonly { readonly role_id: string; readonly users: number }[]> {
  const rows = await tx.staff_user_roles.groupBy({
    by: ["role_id"],
    _count: { staff_user_id: true },
  });
  return rows.map((row) => ({ role_id: row.role_id, users: row._count.staff_user_id }));
}

export async function listPermissionCatalog(
  tx: TenantTx,
): Promise<readonly { readonly code: string; readonly description: string }[]> {
  return tx.permissions.findMany({
    orderBy: { code: "asc" },
    select: { code: true, description: true },
  });
}

/** Los usuarios que tienen un rol: a quiénes hay que invalidarles el caché de permisos. */
export async function listUserIdsWithRole(
  tx: TenantTx,
  roleId: string,
): Promise<readonly string[]> {
  const rows = await tx.staff_user_roles.findMany({
    where: { role_id: roleId },
    select: { staff_user_id: true },
  });
  return rows.map((row) => row.staff_user_id);
}

/** `true` si la asignación es nueva; `false` si el usuario ya tenía el rol. */
export async function insertUserRole(
  tx: TenantTx,
  input: {
    readonly tenantId: string;
    readonly userId: string;
    readonly roleId: string;
    readonly grantedBy: string;
  },
): Promise<boolean> {
  const inserted = await tx.$executeRaw`
    INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id, granted_by)
    VALUES (${input.tenantId}::uuid, ${input.userId}::uuid, ${input.roleId}::uuid,
            ${input.grantedBy}::uuid)
    ON CONFLICT (staff_user_id, role_id) DO NOTHING`;
  return inserted === 1;
}

/** `true` si había una asignación que borrar. Lo puede rechazar la guarda del último dueño (23514). */
export async function deleteUserRole(
  tx: TenantTx,
  input: { readonly userId: string; readonly roleId: string },
): Promise<boolean> {
  const deleted = await tx.$executeRaw`
    DELETE FROM app.staff_user_roles
     WHERE staff_user_id = ${input.userId}::uuid AND role_id = ${input.roleId}::uuid`;
  return deleted === 1;
}

/** Lo puede rechazar la guarda del último dueño (23514) al desactivar. */
export async function setStaffUserActive(
  tx: TenantTx,
  input: { readonly userId: string; readonly isActive: boolean },
): Promise<void> {
  await tx.$executeRaw`
    UPDATE app.staff_users SET is_active = ${input.isActive}
     WHERE id = ${input.userId}::uuid`;
}

/** Revoca las sesiones vivas de un usuario y devuelve sus ids (para borrarlas del caché). */
export async function revokeLiveSessionsOfUser(
  tx: TenantTx,
  input: { readonly userId: string; readonly revokedAt: Date },
): Promise<readonly string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    UPDATE app.staff_sessions
       SET revoked_at = ${input.revokedAt}, revoked_reason = 'user_deactivated'
     WHERE staff_user_id = ${input.userId}::uuid AND revoked_at IS NULL
    RETURNING id`;
  return rows.map((row) => row.id);
}

export async function insertRole(
  tx: TenantTx,
  input: { readonly tenantId: string; readonly code: string; readonly name: string },
): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO app.roles (tenant_id, code, name)
    VALUES (${input.tenantId}::uuid, ${input.code}, ${input.name})
    RETURNING id`;
  return rows[0]!.id;
}

export async function renameRole(tx: TenantTx, id: string, name: string): Promise<void> {
  await tx.$executeRaw`UPDATE app.roles SET name = ${name} WHERE id = ${id}::uuid`;
}

/** Reemplaza el conjunto de permisos de un rol personalizado. En un rol de sistema, RLS lo rechaza (42501). */
export async function replaceRolePermissions(
  tx: TenantTx,
  input: { readonly tenantId: string; readonly roleId: string; readonly codes: readonly string[] },
): Promise<void> {
  await tx.$executeRaw`DELETE FROM app.role_permissions WHERE role_id = ${input.roleId}::uuid`;
  if (input.codes.length === 0) return;
  await tx.$executeRaw`
    INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
    SELECT ${input.tenantId}::uuid, ${input.roleId}::uuid, code
      FROM unnest(${[...input.codes]}::text[]) AS code`;
}

/** Borra un rol personalizado; sus asignaciones y permisos caen por la cascada. */
export async function deleteRole(tx: TenantTx, id: string): Promise<boolean> {
  const deleted = await tx.$executeRaw`DELETE FROM app.roles WHERE id = ${id}::uuid`;
  return deleted === 1;
}

/** El id del rol de sistema `owner` del tenant, o `null` si el tenant no lo tiene sembrado. */
export async function findOwnerRoleId(tx: TenantTx): Promise<string | null> {
  const role = await tx.roles.findFirst({
    where: { code: "owner", is_system: true },
    select: { id: true },
  });
  return role?.id ?? null;
}

export async function userHasRole(
  tx: TenantTx,
  input: { readonly userId: string; readonly roleId: string },
): Promise<boolean> {
  const row = await tx.staff_user_roles.findFirst({
    where: { staff_user_id: input.userId, role_id: input.roleId },
    select: { role_id: true },
  });
  return row !== null;
}

/** Los permisos que hoy tiene un rol: lo que asignarlo le concede a quien lo recibe. */
export async function listPermissionCodesOfRole(
  tx: TenantTx,
  roleId: string,
): Promise<readonly string[]> {
  const rows = await tx.role_permissions.findMany({
    where: { role_id: roleId },
    select: { permission_code: true },
  });
  return rows.map((row) => row.permission_code);
}

/** Los permisos que suman los roles de un usuario: lo que reactivarlo le devuelve. */
export async function listPermissionCodesOfUser(
  tx: TenantTx,
  userId: string,
): Promise<readonly string[]> {
  const rows = await tx.role_permissions.findMany({
    where: { roles: { staff_user_roles: { some: { staff_user_id: userId } } } },
    select: { permission_code: true },
    distinct: ["permission_code"],
  });
  return rows.map((row) => row.permission_code);
}

/** Las sesiones de un usuario que todavía no vencieron, revocadas o no: las que pueden estar en caché. */
export async function listUnexpiredSessionIdsOfUser(
  tx: TenantTx,
  input: { readonly userId: string; readonly now: Date },
): Promise<readonly string[]> {
  const rows = await tx.staff_sessions.findMany({
    where: { staff_user_id: input.userId, expires_at: { gt: input.now } },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

/** Toma el candado de la fila del rol hasta el fin de la transacción. `false` si ya no está. */
export async function lockRole(tx: TenantTx, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM app.roles WHERE id = ${id}::uuid FOR UPDATE`;
  return rows.length === 1;
}

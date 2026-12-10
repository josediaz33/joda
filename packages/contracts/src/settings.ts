import { z } from "zod";
import { idSchema } from "./shared/id.js";
import { paginatedOutputSchema, paginationInputSchema } from "./shared/pagination.js";
import { permissionCode } from "./security/permissions.js";

// Administración de usuarios y roles del personal (WP-C24, RF-SEG-03, RF-SEG-06), montada en
// `settings.*`. Solo administrativo: no hay esquema público. Leer exige `settings.user:read`;
// escribir, `settings.user:write` (docs/security-spec.md §2).

/** Un rol tal como aparece en la ficha de un usuario. */
export const staffUserRoleRefSchema = z
  .object({
    id: idSchema,
    code: z.string(),
    name: z.string(),
    isSystem: z.boolean(),
  })
  .strict();
export type StaffUserRoleRef = z.infer<typeof staffUserRoleRefSchema>;

export const staffUserSchema = z
  .object({
    id: idSchema,
    email: z.string(),
    fullName: z.string(),
    isActive: z.boolean(),
    mfaEnrolled: z.boolean(),
    lastLoginAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    roles: z.array(staffUserRoleRefSchema),
  })
  .strict();
export type StaffUserDto = z.infer<typeof staffUserSchema>;

export const listStaffUsersInput = paginationInputSchema;
export type ListStaffUsersInput = z.infer<typeof listStaffUsersInput>;
export const listStaffUsersOutput = paginatedOutputSchema(staffUserSchema);

/**
 * Alta de un usuario del personal. La API no crea la identidad en el proveedor de acceso (solo
 * verifica contraseñas, WP-C03): el usuario se vincula a una identidad que ya existe, por su
 * identificador (`auth_subject`). Nace activo y sin roles; el segundo factor lo inscribe él mismo
 * en su primer ingreso (WP-C04).
 */
export const createStaffUserInput = z
  .object({
    email: z.string().email("Ingresá un correo válido.").max(254),
    fullName: z.string().trim().min(1, "Ingresá el nombre completo.").max(120),
    authSubject: z
      .string()
      .trim()
      .min(1, "Ingresá el identificador de la identidad en el proveedor de acceso.")
      .max(200),
  })
  .strict();
export type CreateStaffUserInput = z.infer<typeof createStaffUserInput>;

export const staffUserRoleInput = z.object({ userId: idSchema, roleId: idSchema }).strict();
export type StaffUserRoleInput = z.infer<typeof staffUserRoleInput>;

export const setStaffUserActiveInput = z
  .object({ userId: idSchema, isActive: z.boolean() })
  .strict();
export type SetStaffUserActiveInput = z.infer<typeof setStaffUserActiveInput>;

export const roleSchema = z
  .object({
    id: idSchema,
    code: z.string(),
    name: z.string(),
    isSystem: z.boolean(),
    permissions: z.array(permissionCode),
    /** Usuarios del tenant que tienen el rol, activos o no. */
    userCount: z.number().int().nonnegative(),
  })
  .strict();
export type RoleDto = z.infer<typeof roleSchema>;

export const listRolesOutput = z.object({ items: z.array(roleSchema) }).strict();

/** El código de un rol personalizado: minúsculas, dígitos y guion bajo, sin espacios. */
export const roleCodeSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9_]{1,39}$/,
    "Usá de 2 a 40 letras minúsculas, dígitos o guion bajo, empezando por una letra.",
  );

const roleNameSchema = z.string().trim().min(1, "Ingresá el nombre del rol.").max(80);
const rolePermissionsSchema = z.array(permissionCode).max(64);

export const createRoleInput = z
  .object({
    code: roleCodeSchema,
    name: roleNameSchema,
    permissions: rolePermissionsSchema,
  })
  .strict();
export type CreateRoleInput = z.infer<typeof createRoleInput>;

/** Reemplaza el nombre y el conjunto completo de permisos de un rol personalizado. */
export const updateRoleInput = z
  .object({
    id: idSchema,
    name: roleNameSchema,
    permissions: rolePermissionsSchema,
  })
  .strict();
export type UpdateRoleInput = z.infer<typeof updateRoleInput>;

export const roleByIdInput = z.object({ id: idSchema }).strict();
export const settingsOkOutput = z.object({ ok: z.literal(true) }).strict();

export const permissionCatalogOutput = z
  .object({
    items: z.array(z.object({ code: permissionCode, description: z.string() }).strict()),
  })
  .strict();
export type PermissionCatalogDto = z.infer<typeof permissionCatalogOutput>;

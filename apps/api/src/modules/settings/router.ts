import {
  createRoleInput,
  createStaffUserInput,
  listRolesOutput,
  listStaffUsersInput,
  listStaffUsersOutput,
  permissionCatalogOutput,
  roleByIdInput,
  roleSchema,
  setStaffUserActiveInput,
  settingsOkOutput,
  staffUserRoleInput,
  staffUserSchema,
  updateRoleInput,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { z } from "zod";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import type { RequestContext } from "../../trpc/context.js";
import { router, staffProcedure } from "../../trpc/trpc.js";
import * as service from "./service.js";

function requireDeps(
  db: PrismaClient | null,
  deps: service.SettingsDeps | null,
): { db: PrismaClient; deps: service.SettingsDeps } {
  if (!db || !deps)
    throw toTRPCError(
      appError("INTERNAL", 500, "El servidor no tiene la base de datos configurada."),
    );
  return { db, deps };
}

function staff(ctx: RequestContext): service.SettingsContext {
  if (ctx.audience === "staff" && ctx.userId && ctx.tenantId && ctx.sessionId)
    return {
      userId: ctx.userId,
      tenantId: ctx.tenantId,
      audience: "staff",
      sessionId: ctx.sessionId,
      // Sin permisos resueltos (no debería pasar en una sesión de personal): no concede nada.
      grantedPermissions: ctx.grantedPermissions ?? new Set<string>(),
      auditMeta: {
        ip: ctx.req.ip,
        userAgent: ctx.req.headers["user-agent"] ?? null,
        requestId: ctx.requestId,
      },
    };
  throw toTRPCError(
    appError("UNAUTHENTICATED_SESSION_EXPIRED", 401, "Necesitás una sesión de personal."),
  );
}

// Quién administra (decisión provisional de WP-C24, docs/decisiones/WP-C24.md): leer usuarios y
// roles exige `settings.user:read`; todo cambio, `settings.user:write`, que por seed tiene solo el
// dueño. Sin ninguno de los dos: 404 (docs/api-conventions.md §4.3).
const READ = { permission: "settings.user:read" } as const;
const WRITE = { permission: "settings.user:write" } as const;
const emptyInput = z.object({}).strict().optional();

/** Usuarios, roles y permisos del personal (WP-C24, RF-SEG-03, RF-SEG-06), montado en `settings.*`. */
export function createSettingsRouter(db: PrismaClient | null, deps: service.SettingsDeps | null) {
  return router({
    user: router({
      list: staffProcedure
        .meta(READ)
        .input(listStaffUsersInput)
        .output(listStaffUsersOutput)
        .query(({ ctx, input }) => service.listUsers(requireDeps(db, deps).db, staff(ctx), input)),
      create: staffProcedure
        .meta(WRITE)
        .input(createStaffUserInput)
        .output(staffUserSchema)
        .mutation(({ ctx, input }) =>
          service.createUser(requireDeps(db, deps).db, staff(ctx), input),
        ),
      assignRole: staffProcedure
        .meta(WRITE)
        .input(staffUserRoleInput)
        .output(staffUserSchema)
        .mutation(({ ctx, input }) => {
          const resolved = requireDeps(db, deps);
          return service.assignUserRole(resolved.db, resolved.deps, staff(ctx), input);
        }),
      removeRole: staffProcedure
        .meta(WRITE)
        .input(staffUserRoleInput)
        .output(staffUserSchema)
        .mutation(({ ctx, input }) => {
          const resolved = requireDeps(db, deps);
          return service.removeUserRole(resolved.db, resolved.deps, staff(ctx), input);
        }),
      setActive: staffProcedure
        .meta(WRITE)
        .input(setStaffUserActiveInput)
        .output(staffUserSchema)
        .mutation(({ ctx, input }) => {
          const resolved = requireDeps(db, deps);
          return service.setActive(resolved.db, resolved.deps, staff(ctx), input);
        }),
    }),
    role: router({
      list: staffProcedure
        .meta(READ)
        .input(emptyInput)
        .output(listRolesOutput)
        .query(({ ctx }) => service.listRoles(requireDeps(db, deps).db, staff(ctx))),
      create: staffProcedure
        .meta(WRITE)
        .input(createRoleInput)
        .output(roleSchema)
        .mutation(({ ctx, input }) =>
          service.createRole(requireDeps(db, deps).db, staff(ctx), input),
        ),
      update: staffProcedure
        .meta(WRITE)
        .input(updateRoleInput)
        .output(roleSchema)
        .mutation(({ ctx, input }) => {
          const resolved = requireDeps(db, deps);
          return service.updateRole(resolved.db, resolved.deps, staff(ctx), input);
        }),
      remove: staffProcedure
        .meta(WRITE)
        .input(roleByIdInput)
        .output(settingsOkOutput)
        .mutation(async ({ ctx, input }) => {
          const resolved = requireDeps(db, deps);
          await service.deleteRole(resolved.db, resolved.deps, staff(ctx), input.id);
          return { ok: true as const };
        }),
    }),
    permission: router({
      list: staffProcedure
        .meta(READ)
        .input(emptyInput)
        .output(permissionCatalogOutput)
        .query(({ ctx }) => service.listPermissionCatalog(requireDeps(db, deps).db, staff(ctx))),
    }),
  });
}

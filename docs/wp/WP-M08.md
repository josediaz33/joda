# WP-M08 — Regenerar solo el cliente de Prisma tras un cambio de…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** — · [Índice](../backlog.md)

## Paquete

Regenerar solo el cliente de Prisma tras un cambio de esquema

## Criterio de aceptación

Después de un `git pull` con `schema.prisma` o migraciones nuevas, el cliente de Prisma generado queda al día sin un paso manual, y `pnpm test` de `apps/api` pasa sin correr `prisma generate` a mano. Candidatos: un `postinstall` de `packages/db`, o `prisma generate` como parte de `db:migrate`. Ojo: `postinstall` solo corre en `pnpm install`, que nadie corre tras un pull que no toca dependencias; una tarea `generate` de Turborepo con `prisma/schema.prisma` como input, prerrequisito de `typecheck`, `test` y `build`, cubre ese caso

## Decisiones y notas

**WP-M08.** Hallado al reproducir WP-M06 (2026-09-29): con el cliente de Prisma generado antes de que `schema.prisma` ganara columnas en las variantes (`requires_serial`, `material`, `color`, `size_label`), `pnpm test` de `apps/api` dio 23 fallas `PrismaClientValidationError` en catálogo, inventario y media, y `pnpm build` dio 38 errores de TypeScript (`Property 'requires_serial' does not exist on type 'never'`). Nada de eso tenía relación con el cambio en curso. Se resolvió a mano con `prisma generate --schema=prisma/schema.prisma`, que no toca la base ni el repo, solo `node_modules`.

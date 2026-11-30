# WP-C06 — Middleware de idempotencia con idempotency_keys

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C02 · [Índice](../../backlog.md)

## Paquete

Middleware de idempotencia con `idempotency_keys`

## Criterio de aceptación

Reintento con mismo cuerpo devuelve la respuesta guardada; con cuerpo distinto, 409

## Resolución (resumen)

**Resolución (C06, 2026-09-22, PR #42).** `withIdempotentTx()` (`apps/api/src/db/withIdempotentTx.ts`), envoltorio de `withTenantTx` (WP-C02) para mutaciones con efecto irreversible: con header `Idempotency-Key`, un reintento con el mismo cuerpo devuelve la respuesta guardada sin reprocesar; con un […]

- **La tabla `idempotency_keys` ya existía** desde `0002_identity_rbac.sql` (Bloque B), sin nada que la usara — este WP agrega el middleware que la consume, no la tabla. Sin migración nueva.

Verificado con Postgres/Redis reales (Testcontainers, no simulacros de Prisma): `packages/domain/src/security/idempotency.test.ts` (3 casos, la decisión pura); `apps/api/src/db/withIdempotentTx.test.ts` (6 casos: sin clave, primera vez, replay, conflict, rollback-no-quema-la-clave, y concurrencia real con dos llamadas orquestadas por promesas — confirmado a mano que este último falla si se comenta el lock); […]

**Revisión cruzada de C06 (2026-09-22).** No encontró violaciones de reglas no negociables ni de ADR. Cuatro hallazgos, ninguno bloqueante:

- **Concurrencia real sin resolver** (el de mayor peso) — el `SELECT` no tomaba lock, dos requests simultáneas con la misma clave podían correr el efecto dos veces. Cerrado con `pg_advisory_xact_lock` (arriba), con test de control verificado a mano (falla sin el lock).

Una pasada de riesgos propia después de ese cierre (sobre el lock recién agregado, que la revisión no pudo ver) encontró dos cosas más, las dos corregidas en la misma rama antes de fusionar: la clave del lock se armaba concatenando con `:` (colisión posible si `key` trae uno — corregido con […]

**PRs:** #42

_Texto completo (6 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 767–786._

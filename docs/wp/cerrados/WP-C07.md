# WP-C07 — Auditoría: escritura en audit_log dentro de la…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C02 · [Índice](../../backlog.md)

## Paquete

Auditoría: escritura en `audit_log` dentro de la transacción

## Criterio de aceptación

Toda mutación de inventario y contabilidad queda registrada

## Resolución (resumen)

**Resolución (C07, 2026-09-22, PR #44).** `recordAuditEntry(tx, entry)` (`apps/api/src/db/audit.ts`), la función que escribe en `audit_log` con el `tx` de la transacción de negocio — el mecanismo de auditoría, no un módulo concreto: inventario (**WP-C10**), contabilidad (**WP-C22**), compras […]

- **Campos fijos exactos de `docs/api-conventions.md` §10 / `docs/security-spec.md` §7** (`actor_id`, `audience`, `action`, `entity`, `entity_id`, `before`, `after`, `ip`, `user_agent`, `request_id`, `occurred_at`) — `action` usa el mismo nombre que el procedimiento tRPC, nunca una descripción […]

Verificado con Postgres real (Testcontainers, `apps/api/src/db/audit.test.ts`, 5 casos): una mutación con forma de inventario y otra de contabilidad quedan registradas con los campos fijos; aislamiento RLS conectada como `joda_api` (sin `tenant_id` en contexto no ve nada, con otro tenant tampoco, […]

**Revisión cruzada de C07 (2026-09-22).** No encontró violaciones de reglas no negociables ni de ADR (ADR-016, ADR-017 verificados explícitamente: la escritura la decide la aplicación, la base solo hace cumplir inmutabilidad). Un hallazgo accionable, corregido en la misma rama antes de fusionar: […]

Una pasada de riesgos propia después de ese cierre (`/code-review high`, dos agentes en paralelo) encontró tres cosas más sobre el diff ya revisado, las tres corregidas en la misma rama antes de fusionar: `before`/`after: unknown` no hacía cumplir la promesa de "JSON-seguro" del propio comentario […]

**PRs:** #44

_Texto completo (5 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 788–800._

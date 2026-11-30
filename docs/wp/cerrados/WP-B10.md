# WP-B10 — Corregir políticas RLS permisivas a restrictivas

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B08 · [Índice](../../backlog.md)

## Paquete

Corregir políticas RLS permisivas a restrictivas

## Criterio de aceptación

`tenant_isolation` pasa a `AS RESTRICTIVE` en toda tabla que la tiene (bucle, no tabla por tabla), con permisiva base `tenant_access*` donde Postgres la requiere. Prueba de comportamiento como `joda_api` por cada tabla con política de permiso además de aislamiento: con el permiso pero otro tenant → cero filas (en `rls_isolation.test.ts`). Invariante 23: toda tabla de `app.*` con RLS tiene `tenant_isolation` RESTRICTIVE, salvo `tenants`/`permissions`. Hallazgo de la revisión cruzada, corregido en el mismo PR: `guard_posted_journal` pasa a `SECURITY DEFINER` y falla cerrado, con verificación de tenant línea/asiento también sobre INSERT, sin distinguir "no existe" de "otro tenant" (invariantes 24–27, pruebas como `joda_api` en `rls_isolation.test.ts`). Riesgo alto

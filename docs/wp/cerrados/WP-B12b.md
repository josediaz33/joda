# WP-B12b — v_stock_available contra RLS sin romper el catálogo…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B12 · [Índice](../../backlog.md)

## Paquete

`v_stock_available` contra RLS sin romper el catálogo público

## Criterio de aceptación

**Pendiente de decisión de José.** `app.v_stock_available` sigue corriendo como su dueño: `joda_api` ve el saldo por variante de todos los tenants, sin contexto (test de comportamiento conocido en `rls_isolation.test.ts`). No se pudo volver `security_invoker` en B12 porque `public.v_catalog_variants` la consume, y una vista invoker anidada se evalúa con los permisos de quien consulta: `joda_readonly` recibía `permission denied` y el storefront perdía la disponibilidad (verificado). Opciones: (1) **recomendada** — `v_stock_available` invoker, y `v_catalog_variants` apunta a una vista interna nueva que corre como su dueño, sin GRANT a `joda_api`; toca el texto de `v_catalog_variants` pero no su modelo (sigue corriendo como su dueño, mismas columnas); (2) aceptar la fuga como excepción documentada. B12 pidió no tocar `public.v_catalog_*`, por eso no se eligió sin preguntar. Criterio: invertir el test conocido a cero filas, y que el test de `joda_readonly` sobre `v_catalog_variants` siga en verde

## Resolución (resumen)

**Resolución (B12b, 2026-09-25).** Opción 1, aprobada por José. `0022_stock_available_invoker.sql`:

- `v_stock_available` pasa a `security_invoker`. Exige solo tenant, igual que `inventory_balances` y `stock_reservations`: el vendedor la sigue viendo (C10, C19) y otro tenant no.

Pruebas, rojo antes y verde después:

- **Invariante 63** sin la excepción de `v_stock_available`.

**Revisión cruzada de B12b (2026-09-25, subagente `revisor`, sesión limpia, worktree y Postgres propios).** Verificó como `joda_api` y `joda_readonly` reales, rompió el invariante 66 y lo vio fallar, comparó las dos fórmulas a mano en cinco casos, y corrió C10 y `db:pull` sin drift. Veredicto: […]

_Texto completo (5 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 318–337._

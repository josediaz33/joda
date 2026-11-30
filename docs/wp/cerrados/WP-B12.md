# WP-B12 — Auditar vistas del esquema app contra RLS

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B10 · [Índice](../../backlog.md)

## Paquete

Auditar vistas del esquema `app` contra RLS

## Criterio de aceptación

Toda vista de `app.*` corre con los privilegios de su dueño y elude RLS. `v_trial_balance` lo demostró en la revisión cruzada de B10: `joda_api`, sin tenant ni usuario en contexto, lee el balance completo. Revisar también `v_stock_available` (la consume C10), `v_balance_drift` y `v_decant_yield`. Corrección: `security_invoker = true` en las que corresponda, con prueba de comportamiento como `joda_api` (sin tenant → 0 filas, otro tenant → 0 filas). **`public.v_catalog_*` son la excepción deliberada:** corren como su dueño a propósito, para que `joda_readonly` vea el catálogo publicado. No se tocan

## Resolución (resumen)

**Resolución (B12, 2026-09-25) — parcial por decisión, no por olvido.** `0021_app_views_security_invoker.sql`:

- **Pasaron a `security_invoker`:** `v_trial_balance`, `v_balance_drift` y `v_decant_yield`. Sin tenant, o con otro tenant, dan cero filas. `v_trial_balance` además exige `accounting.journal:read` (el vendedor no la ve).

Pruebas, rojo antes y verde después:

- **Invariantes 63 y 64.** El 63 exceptúa `v_stock_available` por nombre y exige que `public.v_catalog_*` no sean invoker.

**Revisión cruzada de B12 (2026-09-25, subagente `revisor`, sesión limpia; una interrupción por límite de uso, retomada).** Como `joda_api` real, sin tenant, con otro tenant y sin sesión (equivalente a no tener el permiso): las tres vistas convertidas dan cero filas donde corresponde, y […]

- **H1, períodos distintos: fijado como comportamiento correcto, no como defecto.** El revisor reprodujo que, con la reversión en un período posterior, el período original sigue mostrando el asiento y el de la reversión muestra el importe inverso. Es el tratamiento contable correcto: un período […]

**Resolución (B12, fusión).** El PR #63 se fusionó con el job **DB** de CI en rojo. `prisma/views/app/v_trial_balance.sql` no se había regenerado con `pnpm db:pull`: `db:reset` no lo corre, `db:migrate` sí. El `| tail` del script de espera ocultó el código de salida de `gh pr checks`, y el repo no […]

- **Proceso:** después de una migración que cambia una vista, correr `pnpm db:pull` y commitear el resultado.

**PRs:** #63, #65

_Texto completo (8 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 263–285, 289–292._

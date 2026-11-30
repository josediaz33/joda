# WP-B11b — Exigir permiso de escritura en sourcing_scenarios

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B11 · [Índice](../../backlog.md)

## Paquete

Exigir permiso de escritura en `sourcing_scenarios`

## Criterio de aceptación

Hoy `sourcing_scenarios` tiene política de INSERT (`market.sourcing:write`, `sourcing_write` de 0010) y UPDATE y DELETE solo por tenant: cualquier staff del tenant edita o borra un escenario. UPDATE y DELETE exigen `market.sourcing:write`. Mismo patrón que B11 (una política por comando, nunca `FOR ALL`) y la misma trampa de la lectura: el par de lectura es `market.sourcing:read`, y los roles sembrados que escriben tienen que leer. Se suma la tabla a los invariantes 91–94 y a `write_permissions.test.ts`, con la operación real de cada rol como `joda_api`. **Decisión de José (2026-10-01):** PR chico aparte, después de fusionar B11. **Ampliado el 2026-10-02 (decisión de José, a partir de la revisión cruzada):** entra también `sourcing_scenario_lines`, la tabla hija, con lectura `market.sourcing:read` y escritura `market.sourcing:write`: hoy un vendedor lee y edita precios de proveedor y márgenes

## Resolución (resumen)

**Resolución (B11b, 2026-10-01; ampliada el 2026-10-02 con la revisión cruzada).** `0032_write_permissions_sourcing_scenarios.sql`: en `sourcing_scenarios`, UPDATE y DELETE exigen `market.sourcing:write` (el INSERT ya lo exigía desde 0010, política `sourcing_write`), una política por comando. La […]

- **`sourcing_scenario_lines`, la tabla hija, entra al WP (decisión de José, 2026-10-02, a partir de la revisión cruzada).** La primera versión la dejaba afuera. Tenía una única permisiva `tenant_access` `FOR ALL` con `true` (0014): un vendedor leía y editaba precios de proveedor, FX asumido y margen proyectado (verificado), y `docs/security-spec.md` §2.1 dice que el vendedor no ve costos. Desde 0032, leer exige […]

**Revisión cruzada de B11b, B11c y B11d (2026-10-07, sesión limpia, sobre los cambios hechos tras la primera revisión; los tres ya estaban fusionados).** Reprodujo en una base nueva con las migraciones 0001–0034: `db:test` 125/125, `write_permissions.test.ts` 245/245 y diez mutaciones de las […]

- **Media · `po_lines_update` esquiva la regla de las líneas (migración `0036`).** La política de UPDATE no mira el estado de la orden ni limita las columnas, y un `UPDATE … SET purchase_order_id` mueve la línea: con una orden `sent` de una línea y un borrador, **la `sent` quedaba vacía** (1→0) y […]

_Texto completo (4 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 465–472, 503–510._

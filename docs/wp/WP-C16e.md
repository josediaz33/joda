# WP-C16e — Sourcing: tasa de IVA por línea y compare en servidor

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C16b · [Índice](../backlog.md)

## Paquete

Persistir `vat_rate` en `sourcing_scenario_lines` y exponer `market.sourcing.compare` (decisión provisional de C16b)

## Criterio de aceptación

Migración expand: `vat_rate` en `sourcing_scenario_lines` (nullable para lo ya guardado; las líneas viejas se comparan por lo persistido). `market.sourcing.compare` (`market.sourcing:read`) devuelve la comparación de `compareScenarioLines` de un escenario guardado, con el umbral de RF-SRC-03 como parámetro. Pruebas con Postgres real. CRÍTICO (migración y costos).

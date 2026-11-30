# WP-B11h — journal_lines se lee y se escribe por tenant

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B11 · [Índice](../backlog.md)

## Paquete

`journal_lines` se lee y se escribe por tenant: el vendedor ve el COGS y edita borradores

## Criterio de aceptación

Hallazgo de la revisión cruzada del PR #92 (2026-10-08), preexistente: `journal_lines` tiene una única `tenant_access` `FOR ALL` con `true`, mientras `journal_entries` exige `accounting.journal:read` para leer y `accounting.journal:write` para insertar. Como vendedor funcionan el `SELECT` de débitos y créditos (la regla `sale.cogs` dejará ahí el costo de cada venta: débito 5.1.01.001 y crédito 1.1.03.001 por `cogs_pyg`), el `UPDATE journal_lines SET debit_pyg = …`, el `DELETE` de una línea y el `INSERT` de otra sobre un asiento en borrador (el cuadre diferido lo verifica al cierre, no quién lo escribe). Contradice «el vendedor no ve caja ni costos» (`security-spec` §2). **Plazo (José, 2026-10-08): antes de habilitar cualquier regla de posteo (H01) y siempre antes del cutover.** Toca el motor de posteo, que escribe las líneas con la sesión de quien confirma la venta: la misma pregunta de C19 y de B11g. Criterio: SELECT con `accounting.journal:read`; INSERT, UPDATE y DELETE con `accounting.journal:write` y el asiento en `draft`; una prueba como `joda_api` por rol y un invariante que lo lea por texto, como el 114

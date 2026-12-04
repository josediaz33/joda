# WP-B23 — Interbloqueo del árbol de categorías entre cargas y la API

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B19 · [Índice](../backlog.md)

## Paquete

Eliminar el 40P01 posible entre una carga de varias filas sobre `categories` y otra carga o un movimiento de la API

## Criterio de aceptación

Hallazgo de la revisión de #139 (WP-B19), con el diagnóstico corregido. `lockCategoryTree` (API) bloquea todas las filas del árbol por `id` ascendente; `trg_categories_no_cycle` toma además un bloqueo de asesoramiento por tenant al cambiar un padre. **Qué pasa hoy:** (1) una carga de varias filas que no las toque en `id` ascendente, o que tome el bloqueo de asesoramiento antes de las filas, puede dar 40P01 contra un movimiento de la API; una carga en `id` ascendente sin bloqueo previo no; (2) que la API tome primero el bloqueo de asesoramiento **no** lo arregla, porque un UPDATE bloquea su fila antes de que corra el BEFORE ROW del trigger; (3) el único interbloqueo que agrega la migración 0051 es entre dos cargas concurrentes con filas solapadas (una toma el bloqueo del tenant tras bloquear una fila que la otra espera). No corrompe nada (Postgres aborta una transacción) y la ventana es chica: el ETL corre antes del corte. Para #139 se eligió documentar el contrato para quien carga (`docs/data-model.md` §4.19: filas en `id` ascendente y no tomar el bloqueo de asesoramiento a mano antes de las filas).

**Criterio:** un trigger BEFORE **de sentencia** (`FOR EACH STATEMENT`, sobre `UPDATE OF parent_id`) que tome el bloqueo de asesoramiento antes de que se bloquee ninguna fila, y `lockCategoryTree` tomándolo primero, de modo que todos los escritores del árbol lo adquieran antes que cualquier fila; con una prueba de tres conexiones (API, carga multi-fila, carga multi-fila solapada) que no se interbloquee, y el servicio mapeando 40P01 a un 409 reintentable por si algún camino lo sigue dando. Migración nueva (carril DB). Alternativa más barata si se descarta el trigger de sentencia: mantener el contrato documentado y mapear 40P01 a 409 reintentable.

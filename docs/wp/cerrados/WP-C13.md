# WP-C13 — Módulo fraccionamiento: planificación, órdenes,…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C11, A07, B11d · [Índice](../../backlog.md)

## Paquete

Módulo fraccionamiento: planificación, órdenes, ejecución

## Criterio de aceptación

RF-FRA-01…06; ejecutar sin merma real se rechaza `inventory.decant.plan`, `.start`, `.execute` y `.list`; resolución abajo.

## Resolución (resumen)

**Resolución (C13, 2026-10-03, rama `feat/c13-decant-orders`; revisada el 2026-10-07).** RF-FRA-01…06: `inventory.decant.plan`, `.start`, `.execute` y `.list`, sobre `planDecant`, `executeDecant` y la máquina de estados de `packages/domain` (no se reimplementó nada del dominio). Permiso: […]

**Decisiones de José al abrir el WP (2026-10-03):**

- **C13 no reserva.** La reserva (`stock_reservations`) es de C18, que tiene abierta la decisión de atarla a un lote. Planificar valida la disponibilidad contra el saldo que ve y la ejecución la vuelve a validar con el lote bloqueado. Hasta C18, **dos órdenes pueden comprometer el mismo granel**: la segunda falla al ejecutar, no al planificar (probado, y anotado en el criterio de C18).

**Respuestas de José a lo que quedaba para revisar (2026-10-07):**

- **Un insumo sale de UN lote: aceptado por ahora.** Una orden suele ser de un decant y cualquier lote con stock cubre un vial. El rechazo dice que la cantidad está repartida entre lotes (`CONFLICT_BOM_COMPONENT_SPLIT_ACROSS_LOTS`), y consumir de varios lotes con `allocateFromLots` (A06) es […]

**Cómo queda:**

- **Dos momentos, dos mutaciones.** `plan` crea la orden `pending` con los ml y la merma esperada (RN-FRA-02) y **no toca el inventario**: ni movimientos ni saldos (probado). `execute` recibe la merma REAL, obligatoria (`wasteActual` sin valor por defecto: sin ella es un 400 y no se consume nada); […]

**Decisiones que no estaban escritas y siguen vigentes:**

1. **La nota del insumo opcional que faltó** (caso borde 4) va en el movimiento `decant_consumption`, porque `decant_work_orders` no tiene columna de nota. Queda también en el audit y en la respuesta (`skippedOptionalComponentIds`).

**Revisión cruzada de C13 (2026-10-06, sesión limpia, solo reporte).** Aprobó con cambios: reprodujo el caso Layton como `joda_api` (COGS 131.210, `v_balance_drift` vacía) y no encontró nada que corrompa el ledger por el camino que C13 expone. Hallazgos y qué se hizo:

- **H1 · Media-alta · `createPlannedWorkOrder` no funciona con la sesión de un vendedor.** Los lotes se leen bajo RLS y `lots_read` pide `inventory.stock:read`, que el vendedor no tiene: planifica con un `CONFLICT_NO_BULK_AVAILABLE` engañoso («abrí un frasco») aunque el granel existe. Un rol con […]

**Segunda revisión cruzada de C13 (2026-10-07, sesión limpia, sobre el head `34b8371`, solo reporte).** Aprobó con cambios: no encontró nada que corrompa el ledger ni viole una regla no negociable o un ADR. Rompió el código en seis puntos y fallaron justo las pruebas que el PR dice. Hallazgos y qué […]

- **M1 · la decisión de E07 («sin precarga») seguía contradicha en tres lugares.** **Corregidos** el matiz de `waste_factor` en este backlog y el comentario de `packages/contracts/src/catalog-defaults.ts` (que citaba `frontend-spec.md` §8.6 al revés). La migración `0035_business_defaults_decisions.sql` repite el texto viejo y **no se edita** (ya aplicada, `.claude/rules/database.md`): la aclaración es este párrafo.

**Las cuatro preguntas de la tercera revisión, resueltas por José el 2026-10-08:** (1) la deduplicación de `plan` (H3) es un invariante de la base: columna `decant_work_orders.sale_order_line_id` e índice único parcial `WHERE status <> 'cancelled'`; la `Idempotency-Key` sigue opcional, solo para reintentos. (2) El permiso se llama `inventory.decant:plan`, lo reciben `vendedor` y `deposito` por seed, y `plan` exige […]

**Sin resolver, anotado:** decants para stock (RF-FRA-10): **WP-C13b**. Cancelar una orden (RN-EST-03; la salida de una orden en curso que no se puede ejecutar): **WP-C13c**. Disponibilidad bajo pedido (RF-FRA-08): **WP-C13d**. Residuo al agotar un frasco (RF-FRA-09): **WP-C13e**. Insumos de varios lotes: **WP-C13f**. RF-FRA-07 (merma real contra esperada) entra con los reportes (RF-REP-04, E11).

**PRs:** #92, #89

_Texto completo (22 nota(s), 7 no incluida(s) arriba): `git show 0eb6316:docs/backlog.md`, líneas 907–957, 970–1010._

# WP-C18 — Módulo ventas: reservas con TTL y job de liberación

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C17, A09 · [Índice](../../backlog.md)

## Paquete

Módulo ventas: reservas con TTL y job de liberación (reemplazado por C18a y C18b)

## Criterio de aceptación

**Reemplazado el 2026-10-29 por WP-C18a (esquema, hecho) y WP-C18b (API); este WP no se toma.** Lo que José decidió y lo que cada parte hace: «Decisiones (C18)», debajo de la tabla. C19 y G11 dependen de C18b. Texto original del WP, ya resuelto en esas decisiones: RF-VTA-04; reserva vencida liberada en menos de 5 min. **Decidir al tomarlo si una reserva puede ir atada a un lote concreto** (`stock_reservations.lot_id` existe y es nullable) **y qué implica para la apertura de frasco.** WP-C11 valida a nivel de variante: rechaza abrir si el disponible de la variante (`v_stock_available`, saldo menos reservas vivas) es menor a un frasco. Si una reserva pudiera estar atada al lote que se abre, la apertura tendría que respetarla, y C18 es quien vuelve a C11 con eso. **La apertura lee la disponibilidad de la variante sin bloquearla** (solo bloquea el lote): dos aperturas de lotes distintos de la misma variante, con el último frasco reservado, podrían pasar las dos. Hoy no hay hueco real porque `stock_reservations` está vacía; al poblarla, C18 decide cómo se serializa (bloquear la fila de la variante, o atar la reserva a un lote), con cuidado de no cruzarse con el orden de bloqueo de lotes de C19. **Lo mismo que B08c hizo con los movimientos y C12 con las unidades serializadas vale para `stock_reservations`:** la variante de la reserva es la de su lote y la de su unidad serializada. Hoy nada lo exige (`lot_id` y `serial_unit_id` referencian el lote y la unidad, no su variante). Se resuelve con dos FK compuestas, `(lot_id, variant_id, tenant_id)` y `(serial_unit_id, variant_id, tenant_id)`, probadas rompiéndolas como `joda_api` (necesita un `UNIQUE (id, variant_id, tenant_id)` en `serialized_units`, que hoy no tiene) **Las órdenes de fraccionamiento pendientes deben reservar granel e insumos** (RN-FRA-01/03). WP-C13 no reserva: hasta C18 dos órdenes pueden comprometer el mismo granel (la segunda falla al ejecutar). **La reserva toma el BOM al planificar y la ejecución libera la diferencia si el BOM cambió** (la ejecución consume el de hoy). C18 decide si se ata al lote de origen (`decant_work_orders.source_lot_id`). **Desde C17:** `sales.order.transition` ya hace `draft → awaiting_payment` sin reservar y deja cancelar sin soltar nada: C18 reserva en esa misma transacción (`modules/sales/service.ts::transitionOrder`) y suelta al cancelar. La reserva por unidad serializada es de C18. Para C19, ver «Resolución (C17)».

## Resolución (resumen)

**Decisiones (C18, 2026-10-29): WP-C18 se parte en C18a (esquema) y C18b (API).** C18 mezclaba un cambio de esquema con la API que lo usa, y el trabajo de base de datos va en un solo carril (`CONTRIBUTING.md` §6): la API necesita que la base ya impida las reservas incoherentes, así que el esquema va primero. La fila de C18 queda como registro, con su texto original; C19 y G11 dependen de C18b. Las menciones a […]

- **Decisiones de José.** Escritas en `docs/domain-rules.md`: RN-RES-02 (TTL), RN-RES-04 (el job), RN-RES-06 (a qué se ata una reserva), RN-RES-07 (orden de bloqueo), y un renglón nuevo en las precondiciones de RN-LOT-02.

**PRs:** #113

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 1023–1035._

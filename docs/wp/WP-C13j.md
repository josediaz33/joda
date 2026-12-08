# WP-C13j — Residuo del frasco: evaluarlo también al ajustar y al cancelar

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13e · [Índice](../backlog.md)

## Paquete

Dar de baja el fondo no recuperable (RN-LOT-04) también cuando el granel llega al umbral por un ajuste manual o porque se cancela la orden que mantenía una reserva sobre el frasco

## Criterio de aceptación

WP-C13e lo evalúa solo al ejecutar un fraccionamiento (decisión provisional): un `adjustment` o un `waste` manual sobre el granel (`inventory.stock:adjust`) que lo deja en el umbral, y una cancelación (`inventory.decant.cancel`, o la de la venta) que suelta la última reserva de un frasco que ya estaba en el fondo, lo dejan `open_for_decant` con un residuo que nadie da de baja. Reusar `evaluateBulkLotDepletion` (el dominio no cambia) desde esos caminos, con el mismo cuidado de bloqueos (RN-RES-07). **Notas de la revisión de #129 (sin implementar):** un ajuste manual positivo sobre un lote `depleted` deja ml que no se ofrecen para decantar pero sí cuentan en `v_stock_available`: decidir si se rechaza o se reabre el lote. El job `sales.reservation.release_expired` también suelta la última reserva de un frasco que ya estaba en el fondo y no lo evalúa: mismo hueco que la cancelación. Falta una prueba concurrente de ejecutar contra planificar o cancelar sobre el mismo frasco (el orden de bloqueo no cambió, pero no hay prueba que lo ate al cierre). **A decidir por José:** ¿un ajuste manual debe cerrar el frasco solo, o avisar? Verificable: una prueba de integración por camino (incluido el job de liberación de reservas vencidas); una prueba concurrente de ejecutar contra planificar y contra cancelar sobre el mismo frasco; el ajuste positivo sobre un lote `depleted` rechazado o reabriendo el lote, según lo que decida José (**a decidir por José**); y `v_balance_drift` en cero.

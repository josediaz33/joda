# WP-H01 — Motor de posteo con plantillas declarativas

**Estado:** ☐ pendiente · **Bloque:** H · **Depende de:** C22, A03 · [Índice](../backlog.md)

## Paquete

Motor de posteo con plantillas declarativas

## Criterio de aceptación

RF-CTB-03; asiento generado cuadra. **Dos `waste` que no son lo mismo (WP-C13e):** el `waste` con `reference_type = 'decant_work_order'` es la merma real de un fraccionamiento y ya está dentro del COGS de su orden (RN-FRA-04); el `waste` con `reference_type = 'lot_depletion'` (`reference_id` = el lote) es el fondo no recuperable de un frasco agotado (RN-LOT-04) y va aparte, como pérdida por merma y no como costo de venta. La plantilla de merma tiene que distinguirlos por `reference_type`. Conviene, cuando exista este consumidor, un CHECK `reference_type <> 'lot_depletion' OR (movement_type = 'waste' AND reference_id = lot_id)` (hoy es solo una convención de la API). **La reversión la genera el motor espejando el original** (mismas cuentas, débito y crédito intercambiados, `reverses_id` al original), con test: original + reversión dejan `v_trial_balance` como estaba. La base ya impide contabilizar una segunda reversión del mismo asiento (WP-B14b, `journal_entries_single_reversal`): el motor tiene que tratar ese 23505 como "ya revertido", no como error técnico **Plantilla del evento `decant.executed`:** el costo de un decant se asienta cuando el líquido sale del frasco, no al confirmar la venta (ver WP-C19); hasta entonces el margen de la línea figura como costo pendiente.

## La caja (de WP-C22)

**Postear la caja es de este WP:** C22 registra sesiones y movimientos (`cash_sessions`, `cash_movements`) sin generar asientos ni eventos. Faltan la plantilla de cada movimiento de caja y la de la **diferencia del arqueo** (`difference_pyg`, `difference_usd_minor`), contra la cuenta `5.3.02.001` «Diferencias de arqueo de caja» (faltante al débito, sobrante al crédito). **Cotización de la diferencia en dólares** (decisión 10, provisional, `docs/decisiones/WP-C22.md`): la diferencia se guarda en dólares; se convierte con el tipo de cambio del último movimiento en dólares de la sesión y, si la sesión no tuvo ninguno, no se postea: va a `unposted_events` hasta que haya cotización (RN-CTB-05). El plan de cuentas sigue pendiente de validar con el contador.

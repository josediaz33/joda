# WP-H01 — Motor de posteo con plantillas declarativas

**Estado:** ☐ pendiente · **Bloque:** H · **Depende de:** C22, A03 · [Índice](../backlog.md)

## Paquete

Motor de posteo con plantillas declarativas

## Criterio de aceptación

RF-CTB-03; asiento generado cuadra. **La reversión la genera el motor espejando el original** (mismas cuentas, débito y crédito intercambiados, `reverses_id` al original), con test: original + reversión dejan `v_trial_balance` como estaba. La base ya impide contabilizar una segunda reversión del mismo asiento (WP-B14b, `journal_entries_single_reversal`): el motor tiene que tratar ese 23505 como "ya revertido", no como error técnico **Plantilla del evento `decant.executed`:** el costo de un decant se asienta cuando el líquido sale del frasco, no al confirmar la venta (ver WP-C19); hasta entonces el margen de la línea figura como costo pendiente.

# WP-H01 — Motor de posteo con plantillas declarativas

**Estado:** ☐ pendiente · **Bloque:** H · **Depende de:** C22, A03 · [Índice](../backlog.md)

## Paquete

Motor de posteo con plantillas declarativas

## Criterio de aceptación

RF-CTB-03; asiento generado cuadra. **Dos `waste` que no son lo mismo (WP-C13e):** el `waste` con `reference_type = 'decant_work_order'` es la merma real de un fraccionamiento y ya está dentro del COGS de su orden (RN-FRA-04); el `waste` con `reference_type = 'lot_depletion'` (`reference_id` = el lote) es el fondo no recuperable de un frasco agotado (RN-LOT-04) y va aparte, como pérdida por merma y no como costo de venta. La plantilla de merma tiene que distinguirlos por `reference_type`. Conviene, cuando exista este consumidor, un CHECK `reference_type <> 'lot_depletion' OR (movement_type = 'waste' AND reference_id = lot_id)` (hoy es solo una convención de la API). **La reversión la genera el motor espejando el original** (mismas cuentas, débito y crédito intercambiados, `reverses_id` al original), con test: original + reversión dejan `v_trial_balance` como estaba. La base ya impide contabilizar una segunda reversión del mismo asiento (WP-B14b, `journal_entries_single_reversal`): el motor tiene que tratar ese 23505 como "ya revertido", no como error técnico **Plantilla del evento `decant.executed`:** el costo de un decant se asienta cuando el líquido sale del frasco, no al confirmar la venta (ver WP-C19); hasta entonces el margen de la línea figura como costo pendiente.

## La caja (de WP-C22)

**Postear el dinero es de este WP.** Desde WP-T01 (`0057`) el único ledger es `account_movements`; `cash_movements` quedó copiada y **congelada** (la borra WP-C22d): no se lee para postear. Cada fila lleva su cuenta (`financial_accounts.chart_account_id` es la contrapartida contable) y sus cuatro campos. Hay que postear, además de los movimientos de caja (`regular`): el **saldo inicial** (`opening_balance`), los **ajustes** (`adjustment`), los **inversos** (`reversal`, espejando el asiento del original que nombra `reverses_movement_id`) y las **diferencias de caja** al abrir (`cash_opening`) y al arquear (`cash_count`), contra `5.3.02.001` «Diferencias de arqueo de caja» (faltante al débito, sobrante al crédito). Una diferencia en dólares ya trae su `fx_rate_to_pyg` y su `amount_pyg`, declarados al abrir o cerrar: no se recalculan. Las cuentas que no son la caja pueden estar en negativo. El plan de cuentas sigue pendiente de validar con el contador.

**Nota de WP-T03 (`0059`).** Cada transferencia (`account_movements` con `transfer_id`, sus dos patas) genera **un** asiento: Dr cuenta de destino / Cr cuenta de origen, con el `chart_account_id` de cada `financial_accounts`. Una tarjeta o una deuda como destino baja un pasivo (Dr pasivo); como origen lo sube. El inverso (`kind = reversal`, con su propio `transfer_id`) espeja el asiento. Entre monedas, las dos patas llevan el mismo `amount_pyg` y por eso el asiento cuadra sin diferencia de cambio; si una cuenta en dólares se revalúa, la diferencia de cambio es una **pregunta abierta, sin decidir**. Las transferencias no llevan categoría: el posteo no las busca por ella.

# WP-C13e — Residuo no recuperable al agotar un frasco

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C13, A07 · [Índice](../../backlog.md)

## Paquete

Residuo no recuperable al agotar un frasco (RF-FRA-09, RN-LOT-04)

## Criterio de aceptación

Cuando el saldo del granel llega al umbral `unusable_residue_ml` del producto, dar de baja el fondo completo como `waste`, con su capa de costo, y cerrar el lote (`depleted`), sobre `evaluateUnusableResidue` de A07. MVP: antes del corte. Sin esto, cada frasco deja un faltante fantasma en el inventario

## Resolución (resumen)

**Resolución (C13e, 2026-11-30, sin migración; PR #129).** RN-LOT-04, RF-FRA-09; reglas en `docs/domain-rules.md` (RN-LOT-04, «Qué cumple hoy el código») y `docs/data-model.md` (`lot_depletion`).

- **Dominio:** `evaluateBulkLotDepletion` (`decant/depletion.ts`, 100 % de cobertura) sobre `evaluateUnusableResidue`: decide cerrar el frasco, la merma del residuo COMPLETO a su costo real (`Money.times`, el redondeo de `money.ts`) o dejarlo abierto (por encima del umbral, o con una reserva viva de otra orden).
- **API:** `inventory.decant.execute` evalúa al final, en la misma transacción, con el saldo posterior y las reservas de la orden ya soltadas: `waste` + capa en `movement_cost_allocations` + lote `depleted`. Todo o nada con la ejecución; sin bloqueos nuevos. La respuesta suma `bulkLotDepleted` y `residueWriteOff`; la auditoría, `inventory.lot.deplete`.
- **No es COGS del decant:** `reference_type = 'lot_depletion'` sobre el lote; la orden y la venta conservan líquido + merma real + insumos (RN-FRA-04). `v_balance_drift` en cero.
- **Decisiones provisionales** (`docs/decisiones-provisionales.md`): solo al ejecutar, reserva viva de otra orden lo deja abierto, el fondo no suma al COGS, cero ml cierra sin movimiento, sin `perfume_details` no evalúa.
- **Probado** (13 de integración): ejemplo 2,3 ml → 27.536 Gs., umbral justo, cero, reserva viva y vencida, idempotencia, depósito (sin `stock:adjust`), 404 sin `stock:read`, reversión total ante un fallo. Cuatro mutaciones sobre las guardas nuevas, las cuatro detectadas.
- **Fuera de alcance:** evaluar también en ajustes y cancelaciones (WP-C13j); mostrar el cierre en el diálogo de ejecución del admin (WP-E07f).

# WP-E06c — Admin: corregir una apertura errónea (caso 22)

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E06, C11b · [Índice](../backlog.md)

## Paquete

Pantalla de inventario del admin para corregir una apertura registrada por error: dar de baja el granel y reponer el frasco sellado.

## Criterio de aceptación

Desde el historial de un lote abierto (`open_for_decant`) hay una acción «Corregir apertura errónea» (visible con `inventory.stock:adjust` e `inventory.stock:read`) que lleva los dos pasos de `docs/domain-rules.md` caso 22: ajuste negativo del granel por todo su saldo (`inventory.adjustment.create`) y alta del sellado (`inventory.lot.create`, WP-C11b), ambos con motivo obligatorio e `Idempotency-Key`. Traduce los 409 de C11b (`CONFLICT_BULK_NOT_WRITTEN_OFF`, `CONFLICT_BULK_USED`, `CONFLICT_RESTORATION_EXCEEDS_OPENED`, `CONFLICT_LOT_NOT_OPEN`, `CONFLICT_VARIANT_SERIALIZED`) en `inventoryErrors.ts` y distingue el resultado incierto (red) del rechazo.

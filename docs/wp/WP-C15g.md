# WP-C15g — Recepción: Idempotency-Key al crear el borrador

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C15 · [Índice](../backlog.md)

## Paquete

`market.receipt.createDraft` (y `market.sourcing.create`) no aceptan `Idempotency-Key`: si la respuesta se pierde (red, 5xx), el depósito no sabe si el borrador se guardó y reintentar puede cargar la misma recepción dos veces. Hallazgo de la revisión de WP-E09 (PR #146).

## Criterio de aceptación

`createDraft` acepta `Idempotency-Key` con `withIdempotentTx` (docs/api-conventions.md §5), como `post`: la misma clave con el mismo cuerpo devuelve el mismo borrador y con otro cuerpo da 409 `CONFLICT_IDEMPOTENCY_KEY_REUSE`. Prueba de integración con Postgres real. El admin (`Receiving.tsx`) manda la clave, generada al primer envío y reutilizada mientras el cuerpo no cambie, y deja de mostrar el aviso «puede que se haya guardado» que hoy (WP-E09) suple la falta de clave. Evaluar lo mismo para `market.sourcing.create` (un escenario duplicado es menos grave: se borra).

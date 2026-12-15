# WP-T03 — Transferencias entre cuentas

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T01 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Mover plata de una cuenta propia a otra.

## Criterio de aceptación

- Una transferencia son **dos movimientos en una sola transacción** (salida del origen, entrada al destino), ligados entre sí. No puede quedar una pata sola: lo garantiza la base.
- Si las monedas difieren, lleva tipo de cambio y los cuatro campos de moneda extranjera; el redondeo sale de `money.ts` / `app.round_pyg()`.
- **Pagar una deuda o una tarjeta de crédito es una transferencia hacia esa cuenta** (baja lo que se debe).
- Origen distinto de destino; importe mayor que cero; cuentas activas.
- Se corrige con la transferencia inversa (las dos patas juntas), una sola vez.
- Las cuentas se bloquean en orden ascendente de id, para que dos transferencias cruzadas no se interbloqueen. Prueba de concurrencia.
- `Idempotency-Key`, auditoría en la misma transacción y permisos de `owner`/`manager` verificados en la base. El `vendedor` no transfiere.

## Piso funcional del v2

`handleTransfer` de `src/pages/Cuentas.tsx`: origen, destino, monto, fecha (puede ser anterior a hoy) y descripción opcional. En el historial se ve en las dos cuentas. El v2 deja editar la fecha y la descripción de una transferencia.

**Nota de WP-T02 (`0058`):** una transferencia no lleva categoría. `account_movement_has_category` (`category_id IS NOT NULL`) hay que relajarla para ese tipo, y `set_account_movement_category` devolver sin asignar. Ojo con el inverso de una pata: copia la categoría del original, es decir ninguna, y hoy la restricción lo rechazaría.

## Preguntas abiertas

- ¿Se admite fecha anterior (o futura)? ¿Hasta cuánto atrás?
- Fecha y descripción: ¿se corrigen anulando y volviendo a cargar, o se permite editarlas con auditoría?
- ¿Se puede transferir más que el saldo del origen cuando no es efectivo (sobregiro)?
- ¿Una transferencia desde o hacia la cuenta de la caja exige caja abierta? (para cobros en efectivo, José ya decidió rechazar con la caja cerrada)
- ¿La comisión bancaria de una transferencia se carga aparte como egreso?

**Nota de WP-T01 (`0057`):** Sumar `kind = 'transfer'` y `transfer_id` a `account_movements` (CHECK `account_movement_kind`, `guard_account_movement` y una política de INSERT: hoy la base solo deja escribir saldo inicial, ajuste, inverso y movimientos de caja). Insertar las patas en orden ascendente de `account_id`; con la caja, antes la sesión. El inverso de una sola pata hay que prohibirlo.

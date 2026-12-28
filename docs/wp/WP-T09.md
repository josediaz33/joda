# WP-T09 — Las cuentas de efectivo no quedan negativas

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T05 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

RN-TES-04 (confirmado por José, 2026-12-23): las cuentas de efectivo no quedan negativas. La base (`app.apply_account_movement`, 0057) y el dominio (`checkAccountMovement`) solo lo impiden en las dos cuentas de la caja (`is_cashbox`): una cuenta de tipo `cash` creada a mano puede quedar en rojo por un egreso, una transferencia, un pago, un ajuste o un saldo inicial.

## Criterio de aceptación

- Ningún movimiento deja negativa una cuenta de tipo `cash`, en el dominio y en la base (migración nueva).
- Antes de aplicarla se revisa que no haya cuentas de efectivo ya negativas (se corrigen con un ajuste).
- Las cuentas que no son de efectivo siguen igual.

**Cuándo:** antes del corte, es compuerta de F02 (confirmado por José, 2026-12-28).

## Preguntas abiertas

- El ETL (WP-D07) puede traer del v2 una cuenta de efectivo con saldo negativo: ¿con qué ajuste entra?

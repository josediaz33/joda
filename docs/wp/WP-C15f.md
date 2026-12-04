# WP-C15f — Recepción: cordura del tipo de cambio y tope de los gastos

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C15 · [Índice](../backlog.md)

## Paquete

Validar el tipo de cambio y acotar los gastos de una recepción

## Criterio de aceptación

`fxRateToPyg` solo se valida como positivo y `freightMinor`, `customsMinor` y `otherCostsMinor` no tienen tope: un valor absurdo desborda el `bigint` y sale como 500. **Criterio:** rango razonable del tipo de cambio por moneda (contra el de la orden) y tope de los gastos, con 400 en español y una prueba por borde; nada se redondea fuera de `money.ts`. **CRÍTICO:** dinero.

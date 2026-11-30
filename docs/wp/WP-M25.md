# WP-M25 — Prueba de seedDecantFixtureSale

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** E07 · [Índice](../backlog.md)

## Paquete

Prueba de `seedDecantFixtureSale` (idempotencia y guardas)

## Criterio de aceptación

Correr `seedDecantFixtureSale` dos veces deja un solo pedido `DEV-FRACC-01` y un solo canal `presencial`, con cliente de base inyectado como el resto de `scripts/dev` (`node --test`).

# WP-C20e — Retención de stock por seña (deposit_hold)

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C20, C18b · [Índice](../backlog.md)

## Paquete

Retención de stock por seña (deposit_hold)

## Criterio de aceptación

WP-C20 registra y aplica señas pero **no reserva stock** (RN-RES-02: «Seña recibida: hasta la fecha de vencimiento de la seña»; `stock_reservations.reason = 'deposit_hold'`). Hoy `app.can_write_stock_reservation('deposit_hold')` falla cerrado (0041): nadie lo escribe. Escribir la reserva atada a la seña con su vencimiento (`expires_at` de la seña, `computeReservationExpiresAt`), en la misma transacción y con el orden de bloqueo de RN-RES-07 (variantes antes que lotes); agregar la rama de `deposit_hold` en una migración nueva con el permiso que se decida (`accounting.deposit:write` es lo natural); liberar al aplicar, devolver o vencer. Decisión de negocio a registrar: qué variantes retiene una seña sin pedido.

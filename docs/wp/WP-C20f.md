# WP-C20f — Reporte de señas vencidas con saldo (RN-SEN-04)

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C20 · [Índice](../backlog.md)

## Paquete

Reporte de señas vencidas con saldo (RN-SEN-04)

## Criterio de aceptación

RN-SEN-04: una seña con `expires_at` vencida y saldo sin aplicar no se cancela sola; aparece en un reporte para decisión humana (devolución, aplicación forzada, reconocimiento como ingreso). El dominio ya tiene `isDepositAwaitingManualReview` (A09) y `sales.deposit.list` no filtra por vencimiento. Un endpoint (o filtro de `list`) con la fecha de Asunción, permiso `accounting.deposit:read`, paginado y con su prueba; sin tomar la decisión por el humano.

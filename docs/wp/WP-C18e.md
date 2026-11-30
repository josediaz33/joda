# WP-C18e — Configurar el TTL de reservas por tenant desde la API y…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C18b, B21 · [Índice](../backlog.md)

## Paquete

Configurar el TTL de reservas por tenant desde la API y el admin

## Criterio de aceptación

`tenants.reservation_ttl_hours` (0041, 1 a 720 h, 24 por defecto) se cambia hoy con un `UPDATE` de operaciones. Falta el procedimiento (`settings.*`), el permiso que lo protege y la pantalla de ajustes. **WP-B21 debe fusionarse ANTES de exponer el TTL por la API:** hoy cualquier sesión del tenant lo escribe por SQL. Auditado en la misma transacción.

# WP-B21 — Escritura de tenants y de las reservas sin permiso

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** C18b · [Índice](../backlog.md)

## Paquete

Escritura de `tenants` y de las reservas sin permiso: `tenant_self` y la reserva que se edita

## Criterio de aceptación

Hallazgo de WP-C18b. (1) `tenants` solo tiene la política `tenant_self` (0014, permisiva y `FOR ALL`): cualquier sesión del tenant, un vendedor incluido, escribe `legal_name`, `ruc` y `reservation_ttl_hours` por SQL (ninguna ruta de la API lo hace). Pasar a una política por comando con permiso (¿`settings.user:write`, que equivale a ser dueño?, o uno nuevo: decisión de José). **Debe fusionarse ANTES de exponer el TTL por la API (C18e).** (2) `stock_reservations`: quien tiene el permiso de un `reason` puede reescribir `qty`, `expires_at` o poner `released_at` en `NULL` (RN-RES-04: una liberada no se reactiva); la política de 0041 lo permite, y la rama `system` (el job) tampoco limita columnas: en el mismo UPDATE que libera puede cambiar `qty` o `expires_at` (el invariante 167 prueba que no deja una reserva sin liberar, no que respete las demás columnas). Un trigger de invariante (solo `released_at` pasa de nulo a no nulo, una vez) lo cierra; cambia las pruebas 156 y 157 de C18a, que mueven `variant_id` y `lot_id` con un `UPDATE`.

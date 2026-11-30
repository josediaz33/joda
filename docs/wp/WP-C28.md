# WP-C28 — inventory.lot.open devuelve costos a quien no puede…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C11, B11 · [Índice](../backlog.md)

## Paquete

`inventory.lot.open` devuelve costos a quien no puede leerlos

## Criterio de aceptación

El procedimiento exige `inventory.decant:execute` y devuelve lotes con `unitLandedCostPyg` y `landedCostPyg` y movimientos con `totalCostPyg`, aunque leer costos exija `inventory.stock:read` (security-spec §2.1). Hoy `owner`, `manager` y `deposito` tienen ambos permisos; con un rol que tenga solo el primero sí se filtra. Decide José: omitir los costos sin `stock:read`, o exigir ambos permisos. **Criterio de prueba (si omite):** integración con un rol que tenga solo `inventory.decant:execute`; la respuesta de `lot.open` no trae ningún campo de costo. **Si exige ambos:** ese rol recibe 404, y `owner`/`deposito` siguen abriendo. Lo toca la API y la seguridad, no el admin.

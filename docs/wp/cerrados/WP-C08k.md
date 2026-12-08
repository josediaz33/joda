# WP-C08k — Mostrar u ocultar una categoría exige…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08g, E05b · [Índice](../../backlog.md)

## Paquete

Mostrar u ocultar una categoría exige `catalog.product:publish`; renombrar o mover, `write`

## Criterio de aceptación

**Resuelto el 2026-10-12, decisión de José.** RN-CAT-05. `catalog.category.update` sigue declarando `write` y el servicio pide además `publish` cuando el pedido cambia `isVisible` (el router pasa `canPublish` desde `ctx.grantedPermissions`, como `activate`; la analogía de la fila anterior con 657d5e2 era imprecisa: esa corrección sacó campos del schema, no agregó un permiso). Mandar el valor que ya tiene no pide `publish`; el rechazo (403) ocurre antes de mover o escribir, y quien no puede publicar nunca escribe `is_visible`, así que no pisa un cambio concurrente (probado reteniendo la fila desde otra conexión). El alta sigue en `write`. **Qué es de José y qué del desarrollo** (WP-C08t): José decidió que mostrar u ocultar es de `publish` y renombrar o mover de `write`; el resto (cambiar = cambiar el valor, el 403 sin cambios, no escribir `is_visible`, el alta en `write`, el control del admin) es del desarrollo, ver la «Procedencia» de RN-CAT-05. **Admin:** Mostrar/Ocultar solo con `publish`. Pruebas: write sin publish renombra, mueve y reordena; no oculta ni muestra, ni mezclado con un renombrado o un movimiento (403 y sin cambios); con publish sí; carrera; en el admin, el botón desaparece sin `publish` (probado quitando el `Can`)

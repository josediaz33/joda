# WP-E05g — Pulido de WP-E05e: hallazgos no bloqueantes de la…

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E05e · [Índice](../backlog.md)

## Paquete

Pulido de WP-E05e: hallazgos no bloqueantes de la revisión de #105

## Criterio de aceptación

(1) Falta una prueba de integración en el api que fije lo que el admin ahora asume: `catalog.product.update` con `watchDetails` sin `requiresSerial` sobre un reloj con variantes actualiza el detalle y deja las variantes intactas (hoy solo hay pruebas con el mismo valor). (2) `watchDetailsToUpdate` compara contra `product.watchDetails.requiresSerial` de la prop al guardar, no contra los `defaultValues` del formulario: hoy es equivalente porque la pantalla pasa un snapshot, pero si la prop se refresca con el formulario abierto reaparece el pisado; comparar contra `form.formState.defaultValues`. (3) Una prueba de «en el alta no hay aviso» (hoy lo garantiza solo el guard estructural). (4) El título de la prueba principal narra «que otra persona cambie el campo», cosa que el formulario no puede observar: decir «no tocar el campo no lo manda». (5) Del aviso: con una sola variante dice «Si alguna se mide en ml», mejor «Si la variante»; el conteo es el de la carga del formulario; la región `status` vacía deja un margen permanente. (6) Aclaración para E05f: el mensaje del 409 de «Sí» ya lista los SKU, lo que falta mostrar es el conteo de `registeredUnits`; y los campos comunes (nombre, slug, descripción, categorías, etiquetas) y los otros formularios también viajan enteros

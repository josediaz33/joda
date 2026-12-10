# WP-E05g — Pulido de WP-E05e: hallazgos no bloqueantes de la…

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E05e · [Índice](../../backlog.md)

## Paquete

Pulido de WP-E05e: hallazgos no bloqueantes de la revisión de #105

## Criterio de aceptación

(1) Falta una prueba de integración en el api que fije lo que el admin ahora asume: `catalog.product.update` con `watchDetails` sin `requiresSerial` sobre un reloj con variantes actualiza el detalle y deja las variantes intactas (hoy solo hay pruebas con el mismo valor). (2) `watchDetailsToUpdate` compara contra `product.watchDetails.requiresSerial` de la prop al guardar, no contra los `defaultValues` del formulario: hoy es equivalente porque la pantalla pasa un snapshot, pero si la prop se refresca con el formulario abierto reaparece el pisado; comparar contra `form.formState.defaultValues`. (3) Una prueba de «en el alta no hay aviso» (hoy lo garantiza solo el guard estructural). (4) El título de la prueba principal narra «que otra persona cambie el campo», cosa que el formulario no puede observar: decir «no tocar el campo no lo manda». (5) Del aviso: con una sola variante dice «Si alguna se mide en ml», mejor «Si la variante»; el conteo es el de la carga del formulario; la región `status` vacía deja un margen permanente. (6) Aclaración para E05f: el mensaje del 409 de «Sí» ya lista los SKU, lo que falta mostrar es el conteo de `registeredUnits`; y los campos comunes (nombre, slug, descripción, categorías, etiquetas) y los otros formularios también viajan enteros

## Resolución

**Resolución (E05g, 2026-12-09, admin y una prueba de la API, sin cambio de comportamiento de la API).**

- (1) `catalog.integration.test.ts`: `catalog.product.update` con `watchDetails` sin `requiresSerial` sobre un reloj con dos variantes actualiza el detalle (garantía) y deja las variantes iguales (`variant.list` antes y después).
- (2) El admin compara contra `form.formState.defaultValues` y no contra la prop `product` (hecho junto con E05f, mismo código).
- (3) Prueba «en el alta de un reloj no hay aviso ni región de estado».
- (4) La prueba principal se llama ahora «corregir solo el nombre y guardar no manda el detalle del reloj».
- (5) El aviso con una sola variante dice «Si la variante se mide en ml» / «Si la variante ya tiene unidades registradas»; el margen pasó del `status` vacío al párrafo; el conteo de variantes es el de la carga del formulario (queda dicho en un comentario, no se relee).
- (6) Ya cubierto: ver E05f.
- Los puntos (2) a (5) van en el commit de E05f porque tocan las mismas líneas y las mismas pruebas.

**PRs:** [#158](https://github.com/josediaz33/joda/pull/158)

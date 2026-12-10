# WP-E05f — Formulario del reloj: mostrar los details del 409 de…

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E05e · [Índice](../../backlog.md)

## Paquete

Formulario del reloj: mostrar los `details` del 409 de C08h y no pisar el resto del detalle

## Criterio de aceptación

(1) El rechazo de la propagación trae `skus` o `registeredUnits` en `details` (RN-SER-02); el formulario muestra solo el mensaje general. Mostrar qué variantes (por SKU) o cuántas unidades lo impiden. (2) El detalle del reloj viaja entero al guardar (`caseMaterial`, `warrantyMonths`, etc.), así que corregir solo el nombre sigue pisando lo que otra persona haya cambiado en esos campos: la misma pérdida de actualización que E05e cerró para `requiresSerial`. Mandar solo los campos sucios de `watchDetails`

## Resolución

**Resolución (E05f, 2026-12-09, admin, sin base ni API).**

- (1) `productSaveError.ts` lee `error.data.details` del rechazo de C08h: con `registeredUnits` agrega «Hay N unidades con número de serie registradas en las variantes.»; con `skus` agrega «Variantes que lo impiden: …» solo si el mensaje de la API no los nombra (hoy ya los nombra, así que el cambio visible es el conteo; ver E05g (6)).
- (2) El formulario del reloj manda de `watchDetails` solo los campos cambiados respecto de sus `defaultValues` (comparación por valor, así que cambiar y volver es no tocar); sin cambios, no manda `watchDetails`. Reemplaza a `watchDetailsToUpdate` de E05e, que solo cubría `requiresSerial`.
- Fuera de alcance (WP-E05i): los campos comunes (nombre, slug, descripción, categorías, etiquetas) y los demás formularios siguen viajando enteros.
- Pruebas en `CatalogForms.test.tsx`: solo el nombre no manda detalle; solo la garantía manda solo la garantía; los tres casos del 409 (unidades, SKU ausentes del mensaje, SKU ya en el mensaje).

**PRs:** [#158](https://github.com/josediaz33/joda/pull/158)

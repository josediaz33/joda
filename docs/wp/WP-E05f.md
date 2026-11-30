# WP-E05f — Formulario del reloj: mostrar los details del 409 de…

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E05e · [Índice](../backlog.md)

## Paquete

Formulario del reloj: mostrar los `details` del 409 de C08h y no pisar el resto del detalle

## Criterio de aceptación

(1) El rechazo de la propagación trae `skus` o `registeredUnits` en `details` (RN-SER-02); el formulario muestra solo el mensaje general. Mostrar qué variantes (por SKU) o cuántas unidades lo impiden. (2) El detalle del reloj viaja entero al guardar (`caseMaterial`, `warrantyMonths`, etc.), así que corregir solo el nombre sigue pisando lo que otra persona haya cambiado en esos campos: la misma pérdida de actualización que E05e cerró para `requiresSerial`. Mandar solo los campos sucios de `watchDetails`

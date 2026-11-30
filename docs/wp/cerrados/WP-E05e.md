# WP-E05e — Aviso en el formulario del reloj

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** C08h · [Índice](../../backlog.md)

## Paquete

Aviso en el formulario del reloj: cambiar `requiresSerial` cambia también sus variantes

## Criterio de aceptación

**Resuelto el 2026-10-12.** El formulario manda `requiresSerial` solo si el operador lo cambió respecto de lo que cargó (si lo cambia y vuelve al valor original, tampoco), y antes de guardar avisa a cuántas variantes llega y por qué la API lo puede rechazar (a «Sí» con una variante en ml, a «No» con unidades registradas); sin variantes no avisa. Pruebas del caso pedido (abrir, que otra persona cambie el campo, corregir solo el nombre y guardar no lo manda) y del aviso; probado quitando cada cambio, cada una la detecta su prueba. Mostrar lo que trae el 409 en `details`: WP-E05f. Ver la resolución de C08h

# WP-M14 — Mensajes de validación de Zod en español en el admin

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** E05, E05b · [Índice](../backlog.md)

## Paquete

Mensajes de validación de Zod en español en el admin

## Criterio de aceptación

Los formularios del admin muestran el mensaje por defecto de Zod, en inglés («Too small: expected string to have >=1 characters»); ya pasaba en los de E05 y E05b lo repite. El criterio: `z.config(z.locales.es())` al arrancar el admin, o mensajes propios en los esquemas de `packages/contracts` que usan los formularios (se decide cuál; lo segundo también cubre los errores de la API), y una prueba que un campo vacío muestra un mensaje en español. Hallazgo de la revisión cruzada de #94

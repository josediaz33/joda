# WP-C08j — Formato del slug de categoría, producto y tag

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08, E05b · [Índice](../backlog.md)

## Paquete

Formato del `slug` de categoría, producto y tag

## Criterio de aceptación

Hallazgo de la revisión cruzada de #94. Hoy `slug` es `z.string().min(1)`: acepta `/`, espacios y mayúsculas. El de una categoría forma su `path` y la URL pública, no se edita después y la categoría no se puede borrar. El criterio: `packages/contracts` valida minúsculas, dígitos y guiones simples (`^[a-z0-9]+(?:-[a-z0-9]+)*$`) con un mensaje en español, dondequiera que reciba un slug (`createCategoryInput`, los de producto y `createTagInput`), con su test; verificar que el seed y los tests existentes lo cumplan

# WP-C08f — catalog.variant.update: no contradecir requires_serial…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08, E05c · [Índice](../../backlog.md)

## Paquete

`catalog.variant.update`: no contradecir `requires_serial` del reloj

## Criterio de aceptación

Resuelto el 2026-10-09: `updateVariant` rechaza un `isSerialized` que contradiga a `requires_serial` del producto (400 `VALIDATION_SERIALIZED_INHERITED`). Qué pasa con las variantes existentes al cambiar `requires_serial` pasó a WP-C08h, resuelto el 2026-10-11 (se propaga). Apagarlo con unidades registradas sigue siendo C08d. Ver la resolución de C08f abajo

## Resolución (resumen)

**Resolución (C08f, 2026-10-09).** `updateVariant` reutiliza `resolveIsSerialized` (la herencia de E05c) cuando el pedido trae `isSerialized`: si el producto es un reloj y el valor contradice a `requires_serial`, rechaza con 400 `VALIDATION_SERIALIZED_INHERITED` y el mismo mensaje en español que al […]

- **Qué no cambia.** Una actualización que no toca `isSerialized` no revalida nada: una variante de reloj anterior a E05c que ya contradice al producto se sigue pudiendo editar (precio, SKU), y mandar el valor que coincide la repara. Un `isSerialized` igual al heredado se acepta.

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 820–824._

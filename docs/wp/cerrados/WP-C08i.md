# WP-C08i — variant.update: isSerialized en una variante en ml de…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08f · [Índice](../../backlog.md)

## Paquete

`variant.update`: `isSerialized` en una variante en ml de un producto que no es reloj

## Criterio de aceptación

**Resuelto el 2026-10-12, la sospecha se reprodujo:** `isSerialized: true` sobre un `bulk` o un `decant` de un perfume salía como 500 (se vio antes de tocar el servicio). `resolveIsSerialized` ahora rechaza `isSerialized === true && uom !== 'unit'` en cualquier producto, no solo en un reloj con serie: 400 `VALIDATION_SERIALIZED_REQUIRES_UNIT` y la variante queda como estaba. Prueba de integración en `catalog.integration.test.ts` que falla sin el arreglo, con el control de que una variante en unidades de un perfume sí se serializa. No era una regresión de C08f (ya era así)

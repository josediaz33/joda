# WP-B20b — updateVariant y check-serials: simetría, JSDoc y mensaje

**Estado:** ☐ pendiente · **Bloque:** B · **Depende de:** B20 · [Índice](../backlog.md)

## Paquete

updateVariant y check-serials: simetría, JSDoc y mensaje

## Criterio de aceptación

**Nivel: CRÍTICO** (la base y el bloqueo de lotes: `lockLotsAndAssertNoSerialUnits` está en el camino de concurrencia; ante la duda, el nivel más alto).

Origen: revisión de #132 (PR de B20).

1. `apps/api/src/modules/catalog/service.ts` (~950-976): el JSDoc de `lockLotsAndAssertNoSerialUnits` quedó pegado a otro `const`. Moverlo a su función.
2. `updateVariant` traduce `23514` sin condicionar a `isSerialized === false`. Por simetría con `updateProduct`, condicionarlo igual. Prueba del caso de variante serializada.
3. `packages/db/checks/check-serials.mjs` aborta con stack trace de Node. Mejorar el mensaje de error (falla cerrada, sin cambiar qué verifica).
4. Un comentario de `0047` quedó muy largo. **La migración ya está aplicada: no se edita.** Este WP solo lo anota; no hay cambio en el archivo SQL.

## Decisiones y notas

- Sin cambio de esquema. El punto 4 queda como nota.
- Relacionado: WP-C15 y WP-D03 (notas de `0047` en su archivo).

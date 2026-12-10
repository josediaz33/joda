# WP-T02 — Categorías de movimiento

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T01 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Clasificar cada movimiento de una cuenta, con categorías administrables.

## Criterio de aceptación

- Como mínimo las del v2: venta, reposición, insumos, packaging, envíos, servicios, retiro personal, devolución personal y otros. Más **comisiones**, que usa [WP-T04](WP-T04.md).
- Administrables: alta, renombre y desactivación. Una categoría usada no se borra.
- **Retiro personal y devolución personal son tipos propios**, no solo un nombre: Utilidades ([WP-E21](WP-E21.md)) y los reportes los identifican aunque alguien renombre la categoría.
- Las categorías que escribe el sistema (venta, comisiones, retiro, devolución) no se pueden desactivar ni cambiar de sentido.
- Cada movimiento nuevo lleva categoría, salvo los de una transferencia ([WP-T03](WP-T03.md)).
- `tenant_id`, RLS por comando, seed por tenant, contratos Zod `.strict()`, auditoría y permisos verificados en la base.

## Piso funcional del v2

`MovementCategory` en `src/db/types.ts` y la lista de `src/pages/Contabilidad.tsx`: cada categoría tiene un sentido (ingreso o egreso). Venta, devolución personal y «Otro ingreso» son ingresos; el resto, egresos. «Transferencia» no es una categoría que se elija.

## Preguntas abiertas

- ¿«Otros» sirve para ingresos y egresos? El v2 lo ofrece como «Otro ingreso», pero lo usa también en egresos (vuelto y ajuste de saldo).
- ¿Quién administra las categorías: solo `owner`, o también `manager`?
- Las comisiones del v2 están en «servicios»: ¿el ETL las pasa a «comisiones»? (queda para WP-D07)

**Nota de WP-T01 (`0057`):** La categoría es una columna nueva en `account_movements` (0057), que no admite UPDATE: las filas existentes quedan sin categoría o se completan en la migración. `cash_opening`, `cash_count`, `opening_balance` e inversos los genera el sistema.

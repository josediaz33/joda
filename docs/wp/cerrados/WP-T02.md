# WP-T02 — Categorías de movimiento

**Estado:** ☑ hecho · **Bloque:** T · **Depende de:** T01 · **Nivel:** CRÍTICO · [Índice](../../backlog.md)

## Paquete

Clasificar cada movimiento de una cuenta, con categorías administrables.

## Criterio de aceptación

- Como mínimo las del v2: venta, reposición, insumos, packaging, envíos, servicios, retiro personal, devolución personal y otros. Más **comisiones**, que usa [WP-T04](../WP-T04.md).
- Administrables: alta, renombre y desactivación. Una categoría usada no se borra.
- **Retiro personal y devolución personal son tipos propios**, no solo un nombre: Utilidades ([WP-E21](../WP-E21.md)) y los reportes los identifican aunque alguien renombre la categoría.
- Las categorías que escribe el sistema (venta, comisiones, retiro, devolución) no se pueden desactivar ni cambiar de sentido.
- Cada movimiento nuevo lleva categoría, salvo los de una transferencia ([WP-T03](../WP-T03.md)).
- `tenant_id`, RLS por comando, seed por tenant, contratos Zod `.strict()`, auditoría y permisos verificados en la base.

## Piso funcional del v2

`MovementCategory` en `src/db/types.ts` y la lista de `src/pages/Contabilidad.tsx`: cada categoría tiene un sentido (ingreso o egreso). Venta, devolución personal y «Otro ingreso» son ingresos; el resto, egresos. «Transferencia» no es una categoría que se elija.

## Resolución (resumen)

**Resolución (T02, 2026-12-15, `0058_movement_categories.sql`; invariantes 328 a 336, `db:test` en 336/336).** Reglas RN-TES-08 en `docs/domain-rules.md`.

- **Base:** `movement_categories` (sentido, `system_code` estable, desactivación, sin DELETE) y `account_movements.category_id`, obligatoria salvo las transferencias futuras. Seed y migración crean las doce del sistema por tenant.
- **Qué pone la base sola:** saldo inicial, ajustes y diferencias de caja a «Saldos y ajustes»; un movimiento de caja sin categoría, a «Otro ingreso» u «Otro egreso»; el inverso, la del original. Valida tenant, sentido y estado de la elegida (`FOR SHARE`).
- **Filas existentes:** completadas en la migración con la misma regla, apagando el guarda del ledger solo para eso.
- **Dominio y API:** `accounting/categories.ts`; `accounting.categories.{list,create,rename,deactivate,reactivate}`; `categoryId` opcional al registrar un movimiento de caja y filtro por categoría en el extracto; los DTO de movimientos traen `category`.
- **Permisos:** lectura `accounting.account:read` o `cashbox:read`, escritura solo `accounting.account:write` (dueño). Ningún permiso nuevo; el vendedor no las lee.
- **Preguntas abiertas:** resueltas como decisiones provisionales en `docs/decisiones/WP-T02.md`.
- **Fuera de alcance:** pantallas (T06), transferencias (T03), cobros y comisiones (T04), egresos (T05), mapeo del ETL (D07).

**PRs:** pendiente de número

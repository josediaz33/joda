# WP-C20h — Trigger de tenant con NULL y pruebas de FK de señas

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C20 · [Índice](../backlog.md)

## Paquete

Trigger de tenant con NULL y prueba de FK cruzada de señas

## Criterio de aceptación

**Nivel: CRÍTICO** (base de datos y aislamiento por tenant).

Origen: revisión de #126 (PR de C20).

(b) N1. El trigger de la migración `0044` tiene `IF NEW.tenant_id <> app.current_tenant_id()`. Sin contexto de tenant, `app.current_tenant_id()` devuelve NULL, la comparación da NULL y el `IF` no dispara: falla abierto. Cambiar a `IS DISTINCT FROM` y resolver los inserts del superusuario (migraciones, ETL) para que no dependan de la comparación. Migración nueva (expand/contract); no se edita `0044`. Prueba en `packages/db/tests/` con el contexto de tenant ausente: el insert ajeno se rechaza.

(c) Baja 7. `cross_tenant_fks.test.ts` deja tres FKs en `REJECTED_BEFORE_THE_FK`: `customer_deposit_applications.deposit_id`, `customer_deposit_applications.sale_order_id` y `customer_deposits.customer_id`. Así la FK compuesta no se prueba por comportamiento. Cada una pasa a una prueba que llegue a la FK (sin que la rechace antes otro control) y falle si la FK falta.

## Decisiones y notas

- Los invariantes existentes siguen pasando (`pnpm db:test`); cada invariante nuevo suma una prueba.
- Relacionado: WP-C20g, WP-C20i.

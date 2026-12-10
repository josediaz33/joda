# WP-T01 — Cuentas financieras

**Estado:** ☑ hecho · **Bloque:** T · **Depende de:** C22 · **Nivel:** CRÍTICO · [Índice](../../backlog.md)

## Paquete

Las cuentas donde está la plata (y lo que se debe), con sus movimientos append-only y el saldo proyectado. Es la base de todo el Bloque T. Reemplaza a `Account` y `Movement` del ERP v2 ([paridad](../../paridad-v2.md)).

## Criterio de aceptación

- Tipos de cuenta: efectivo, banco, billetera, tarjeta de crédito, deuda y otra. Moneda: PYG o USD. Estado: activa o archivada (no se borra). Cada cuenta se liga a una cuenta del plan contable (`chart_of_accounts`).
- Movimientos **append-only**: no hay UPDATE ni DELETE. Un error se corrige con un movimiento inverso que referencia al original.
- El saldo se proyecta desde los movimientos, con invariante en la base: **saldo = Σ movimientos**, sin deriva.
- Las cuentas de deuda llevan signo inverso: su saldo es lo que se debe.
- La caja de WP-C22 pasa a ser una cuenta de tipo efectivo **sin perder sesiones ni arqueo** (`cash_sessions`, `cash_movements`, RN-CAJ-01 a 05 de `docs/domain-rules.md`; invariantes 278 a 294).
- Dinero: guaraníes en `bigint`; en moneda extranjera los cuatro campos (`amount_minor`, `currency`, `fx_rate_to_pyg`, `amount_pyg`).
- **Permisos:** saldos y extractos son de `owner` y `manager`. El `vendedor` no los lee. Lo tiene que garantizar la base (RLS), no solo la API. Permisos nuevos: seed (`permissions` + `seed_roles`), paridad con `packages/contracts` y nota en [WP-F02](../WP-F02.md).
- API con Zod `.strict()`, `Idempotency-Key`, auditoría en la misma transacción y 404 para quien no tiene permiso.

## Piso funcional del v2 (el sistema nuevo no puede hacer menos)

`src/pages/Cuentas.tsx` y `src/db/types.ts` del ERP v2 (solo lectura):

- Alta con nombre, tipo y **saldo inicial** (queda como movimiento «Saldo inicial»).
- Editar nombre y tipo. Archivar (`isActive = false`) sin perder el historial.
- Corregir el saldo con un motivo (el v2 genera un movimiento de ajuste por la diferencia). El «recalcular desde movimientos» no hace falta: el saldo es la proyección.
- El v2 arranca con tres cuentas: Caja (efectivo), Cuenta bancaria y Billetera digital.

## Fuera de alcance

Categorías (T02), transferencias (T03), cobros (T04), egresos (T05), pantallas (T06), asientos contables (H01).

## Resolución (resumen)

**Resolución (T01, 2026-12-10, `0057_financial_accounts.sql`; invariantes 303 a 327, `db:test` en 327/327).** Reglas RN-TES-01 a 07 en `docs/domain-rules.md`.

- **Base:** `financial_accounts`, `account_movements` (append-only, único ledger del dinero) y `account_balances` (proyección); RLS por comando; solo la caja no queda negativa; inverso único.
- **Caja:** dos cuentas de efectivo (PYG y USD); `cash_movements` copiada y congelada; las diferencias de apertura y arqueo entran al ledger, con nota y, en dólares, tipo de cambio.
- **Dominio y API:** `accounting/accounts.ts` y `accounting.accounts.{list,byId,movements,options,create,update,archive,restore,adjust,reverseMovement}`.
- **Permisos:** `accounting.account:read` (dueño y encargado) y `:write` (dueño); el vendedor solo `app.list_collection_accounts()`, sin saldos.
- **Preguntas abiertas:** resueltas como decisiones provisionales en `docs/decisiones/WP-T01.md`.
- **Fuera de alcance:** pantallas (T06), asientos (H01), borrar la tabla vieja (C22d).

**PRs:** #162

# WP-C22 — Módulo contabilidad: plan de cuentas, caja, arqueo

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C02 · [Índice](../../backlog.md)

## Paquete

Módulo contabilidad: plan de cuentas, caja, arqueo

## Criterio de aceptación

RF-CTB-01, RF-CTB-02. Si el plan de cuentas trae una cuenta de merma, tiene que haber una para el fondo no recuperable de un frasco agotado (`waste` con `reference_type = 'lot_depletion'`, WP-C13e), distinta del costo de ventas: la plantilla es de WP-H01.

## Resolución (resumen)

**Resolución (C22, 2026-12-09, `0054_cash_sessions.sql`; invariantes 278 a 291, `db:test` en 291/291).** Caja y arqueo, sin asientos (el posteo es de WP-H01). Reglas RN-CAJ-01 a 05 en `docs/domain-rules.md`.

- **Base:** `cash_sessions` y `cash_movements` (RLS por comando con `accounting.cashbox:read/write`); una sesión abierta por tenant; movimientos append-only; esperado por moneda comprobado al cerrar; saldo nunca negativo; snapshot USD.
- **Dominio:** `accounting/cashbox.ts` (esperado, salida, cierre y nota) y `convertToPygAtRate` en `money.ts`, ambos al 100%.
- **API:** `accounting.cashbox.{current,list,byId,open,recordMovement,close}`, idempotentes y auditados, con bloqueo `FOR UPDATE` de la sesión. Probadas aperturas, salidas y cierres simultáneos.
- **Admin:** pantalla «Caja» (`/caja`) con apertura, movimientos, arqueo con diferencia y historial; sumada al humo e2e (`e2e/specs/caja.spec.ts`).
- **Plan de cuentas:** se reusa `chart_of_accounts`; se siembran `5.1.02.002` (fondo no recuperable, criterio del WP) y `5.3.02.001` (diferencias de arqueo).
- **Decisiones provisionales:** nueve filas en `docs/decisiones/WP-C22.md`. **Fuera de alcance:** C22b (cobros y señas en efectivo), C22c (administrar el plan de cuentas), E10 (asientos y balances), H01 (posteo).

**PRs:** #156

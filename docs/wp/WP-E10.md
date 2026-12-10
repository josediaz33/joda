# WP-E10 — Módulo contabilidad y caja en el admin

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** C22c, H01, E04 · [Índice](../backlog.md)

## Paquete

Módulo contabilidad y caja en el admin

## Criterio de aceptación

La parte de contabilidad del admin:

- **Plan de cuentas:** la pantalla de los procedimientos de WP-C22c (listar, crear y desactivar cuentas; RF-CTB-01), con sus permisos.
- **Asientos:** consulta de los que genere el motor de posteo (WP-H01).
- Las pantallas nuevas se suman al humo de Playwright (`e2e/`).

**A resolver al tomarlo:** los balances y libros (RF-CTB-07 y 08) son de WP-H04, del que este WP no depende hoy. Si su pantalla entra acá, se agrega la dependencia.

## Avance

**La caja ya está hecha (WP-C22, PR #156):** pantalla «Caja» (`/caja`) con apertura, movimientos, arqueo diario e historial, en el humo (`caja.spec`). El arqueo diario, que era el criterio original de este WP, queda cumplido.

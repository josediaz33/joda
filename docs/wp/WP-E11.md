# WP-E11 — Reportes con Recharts

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** C25, E04, B11g · [Índice](../backlog.md)

## Paquete

Reportes con Recharts

## Criterio de aceptación

RF-REP-01…04

**Nota (C25, 2026-12-09):** la dependencia de WP-C25 no tiene respaldo en el criterio de este WP (los reportes leen datos, no bitácoras ni alertas); WP-C25 está ☑, así que no bloquea. Las alertas de negocio (WP-C25b, incluida la de margen negativo) son independientes de los reportes.

**Compuerta de WP-B11g (2026-12-02):** los reportes de margen y de COGS leen de la tabla de COGS con `sales.cogs:read` (solo `owner` y `manager`), que crea B11g. Sin B11g implementado, este WP no incluye ningún reporte de margen.

**Paridad con el v2 ([matriz](../paridad-v2.md), compuerta de WP-F02):** tiene que dar los totales de ventas de hoy y del mes, el costo, la utilidad y el margen por venta y por línea (RF-VTA-11, solo con `sales.cogs:read`) y el total comprado por proveedor. Las utilidades y su reparto son [WP-E21](WP-E21.md).

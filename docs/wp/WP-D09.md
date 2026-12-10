# WP-D09 — ETL: clientes, presupuestos y el resto del v2

**Estado:** ☐ pendiente · **Bloque:** D · **Depende de:** D03, C30 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Las entidades del v2 que ningún WP de migración carga ([paridad](../paridad-v2.md)): clientes, presupuestos, pedidos abiertos (con sus señas), distribuciones de utilidades, configuración y solicitudes de sourcing abiertas.

## Criterio de aceptación

- Idempotente con `legacy_map` (WP-D02); conteos coinciden y entran en la reconciliación (WP-D08).
- Los pedidos abiertos conservan sus señas sin duplicar plata con el saldo de apertura de las cuentas (WP-D07).
- Cada destino necesita su WP: [E19](WP-E19.md) (notas y dirección), [C30](WP-C30.md), [C31](WP-C31.md), [E21](WP-E21.md) y [E25](WP-E25.md). Lo que no tenga destino se reporta, no se descarta en silencio.

## Preguntas abiertas

- ¿Se migran los presupuestos y las solicitudes de sourcing ya cerrados, o solo los vivos?
- ¿Cómo se unifican las ventas que tienen nombre de cliente pero no ficha?

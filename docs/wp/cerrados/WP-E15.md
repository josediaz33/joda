# WP-E15 — Dashboard por rol

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E14 · [Índice](../../backlog.md)

## Paquete

El inicio del admin es un tablero de trabajo según el rol, con la estructura del Dashboard del ERP v2.

## Criterio de aceptación

Alertas (stock bajo, decants por preparar, pedidos esperando pago, cobradas sin entrega), ventas de 7 días y últimas ventas; lugar para saldos por cuenta; cada bloque con su permiso y la API lo niega; sin costos para el vendedor; solo lecturas, sin migraciones; de 360 px a escritorio.

## Resolución

- API `dashboard.sales` (`sales.order:read`), `dashboard.margin` (`sales.cogs:read` + `sales.order:read`; lleva el total del mes) y `dashboard.inventory` (`inventory.stock:read`), un esquema Zod por permiso.
- Decants y cobradas sin entrega reutilizan `inventory.decant.list` e `inventory.decant.undeliveredSales`.
- Días en America/Asuncion; importes como string, sumados en la base y en `bigint`.
- Decisiones: [docs/decisiones/WP-E15.md](../../decisiones/WP-E15.md). Pendiente: [E15b](../WP-E15b.md), [E15c](../WP-E15c.md) y [E15d](../WP-E15d.md).
- PR: [#164](https://github.com/josediaz33/joda/pull/164).

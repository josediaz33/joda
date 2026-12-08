# WP-E08 — Módulo ventas en el admin

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** C17–C21, E04 · [Índice](../../backlog.md)

## Paquete

Módulo ventas en el admin

## Criterio de aceptación

Venta de mostrador completa

**Compuerta de WP-B11g (2026-12-02):** ninguna pantalla ni procedimiento de este WP lee COGS ni margen hasta que B11g se implemente (tabla propia con RLS y `sales.cogs:read`, solo `owner` y `manager`).

**Pantalla «Cobradas sin entrega» (hallazgo de C13i, 2026-12-02):** lista de `inventory.decant.undeliveredSales` (`inventory.decant:plan`, sin costos): las ventas `paid` cuya línea de decant quedó sin orden activa tras cancelarla. Cada fila ofrece replanificar (`inventory.decant.plan`) o ir a reembolsar (`sales.order.refund`). La vista trae solo el código de la venta, la línea, la variante, la cantidad y las órdenes canceladas: la pantalla de ventas puede unir cliente, fecha de cobro e importes SI quien mira tiene `sales.order:read` (el `deposito` no lo tiene). `sales.order.refund` exige `sales.order:refund` y además, en el servicio, `inventory.stock:read`, `accounting.journal:read` y `accounting.deposit:read` (para leer lo que revierte): por seed solo `owner` y `manager` reúnen los cuatro. El depósito ve la fila y avisa, no reembolsa; la acción de reembolso debe ocultarse o deshabilitarse para quien no tenga los cuatro permisos. Sin esta pantalla, la vista de la base (`app.v_sales_paid_undelivered`) existe pero nadie la mira.

## Resolución (resumen)

**Resolución (E08, 2026-12-03; PR [#140](https://github.com/josediaz33/joda/pull/140), sin migraciones).** RF-VTA-01…09, RN-VTA-02/03, RN-SEN-01/03, RN-FRA-03. Cuatro pantallas con carga diferida (`apps/admin/src/routes/`): `/ventas` (lista con filtro y paginación), `/ventas/nueva`, `/ventas/:id` y `/ventas/sin-entrega`.

- **Pedido y reserva:** el borrador se arma con líneas (sin precios: los calcula el servidor, RN-VTA-01) y se reserva pasándolo a «esperando el pago»; el detalle muestra totales con IVA incluido, reservas con su vencimiento (`formatInstantDateTime`, nuevo en `packages/ui/format`) e historial.
- **Cobrar, cancelar, borrar y anular:** cada acción según el estado (`orderActions`). Confirmar y anular llevan `Idempotency-Key` que se reutiliza al reintentar el mismo cuerpo; anular exige el motivo (sin precarga) y los cuatro permisos (`REFUND_PERMISSIONS`), si faltan el botón queda deshabilitado con la explicación.
- **Señas:** registrar, aplicar, desvincular y devolver desde el pedido, con sus esquemas de `packages/contracts` y la misma política de claves. Exigen que el pedido tenga cliente.
- **Cobradas sin entrega:** lista de `inventory.decant.undeliveredSales`; cliente, fecha de cobro y total se unen desde el pedido SOLO con `sales.order:read`; el depósito ve la fila y el aviso, replanifica (`inventory.decant.plan`) pero no reembolsa.
- **COGS:** no se muestra ni se pide (B11g sigue abierto); una prueba lo verifica.
- **Pruebas:** 4 archivos de pantalla y `salesView` en el admin (+50 pruebas), `formatInstantDateTime` en `packages/ui` y `e2e/specs/ventas.spec.ts` (3 tests; el humo completo pasa 28/28 con puertos propios).
- **Fuera de alcance → WP nuevos:** E08c (elegir cliente y unidad serializada, hoy se pegan como UUID; el humo de señas), E08d (total estimado antes de crear). La inspección de relojes devueltos sigue siendo E08b. Decisiones provisionales en `docs/decisiones-provisionales.md` (E08).

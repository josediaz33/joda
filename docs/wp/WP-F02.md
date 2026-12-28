# WP-F02 — Guion de corte con orden, verificaciones y plan de…

**Estado:** ☐ pendiente · **Bloque:** F · **Depende de:** D08, E09, B11g, T04c, T06c, T09 y la paridad con el v2 (abajo) · [Índice](../backlog.md)

## Paquete

Guion de corte con orden, verificaciones y plan de reversión

## Criterio de aceptación

Ensayado en staging con datos reales anonimizados; configurar y comprobar el reenvío de `/trpc` **y de `/media/products`** desde el host del admin hacia la API según el ADR de topología pendiente; **comprobar en `admin.jodaparfums.com` que `document.cookie` muestra `__Host-joda_csrf` y que un login pasa** (WP-C26: el admin lee el token CSRF de esa cookie, que solo existe en el host que la emitió). **El guion corre `SELECT app.seed_roles('<tenant>')` por cada tenant existente (hallazgo de WP-B11):** `seed_roles` es `ON CONFLICT DO NOTHING` y `pnpm db:seed` no lo invoca por tenant, así que un tenant ya creado no recibe `accounting.deposit:read` para el vendedor, y sin él no puede registrar una seña. Verificar después que el rol `vendedor` de cada tenant tiene ese permiso. **Antes de `seed_roles`, volver a aplicar `packages/db/seed/0001_seed_base.sql`** (no `pnpm db:seed`: aplica también `0002`, que deja en `joda_api` la clave de desarrollo)**:** el catálogo `permissions` y la definición de `seed_roles` viven en el seed, y sin ellos un permiso nuevo no existe todavía. **Verificar también `inventory.decant:plan`** (WP-B18) en `vendedor`, `deposito`, `owner` y `manager` de cada tenant

**Nota de WP-C21 (`0043`):** el índice único parcial y la FK compuesta que agrega sobre `inventory_movements` no se crean con `CONCURRENTLY` y bloquean las escrituras del ledger mientras se construyen; en producción el guion de corte los aplica antes de la carga masiva o fuera de la transacción de la migración (WP-C21e).

**Nota de WP-B20 (`0047`):** antes de la carga masiva y otra vez después, correr `pnpm --filter @joda/db db:check:serials` (`packages/db/checks/serialized_units_variant_coherence.sql`) con la conexión del dueño del esquema: lista las variantes apagadas con unidades serializadas, tiene que dar cero filas y, si no, se corrige a mano antes de seguir (los triggers de 0047 solo vigilan lo nuevo). El ETL y la recepción dejan la variante serializada antes de insertar su primera unidad. El apagado de `is_serialized` asume READ COMMITTED: el ETL y psql no abren transacciones REPEATABLE READ ni SERIALIZABLE sobre `product_variants` y `serialized_units`.

**Nota de WP-B19 (`0051`):** una carga con `session_replication_role = replica` esquiva los triggers de `categories` (ciclo y `path`). Antes del corte, y otra vez después de cargar, correr sobre los datos reales la consulta del invariante 259 de `packages/db/tests/invariants.sql` (ningún `path` distinto del del padre más el slug, ningún padre de otro tenant, ningún ciclo), con la conexión del dueño del esquema; el chequeo ejecutable (un script como `db:check:serials`, que corra esa consulta con la conexión del dueño) lo escribe este WP.

**Nota de WP-B11g (2026-12-02; implementado en `0053`, 2026-12-08):** el guion verifica, después del seed base y `seed_roles` en cada tenant, que `sales.cogs:read` exista y lo tengan solo `owner` y `manager`, y que `settings.audit:read` lo tenga solo `owner` (invariante 266). Y que `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` estén en cero: el COGS migrado vive en `sale_cogs_entries` (filas `backfill`).

## Paridad con el ERP v2 (Bloque T, 2026-12-10)

**El corte no pierde ninguna función del v2.** Todo lo que la [matriz de paridad](../paridad-v2.md) marca «parcial» o «falta» es compuerta de este WP:

- Tesorería: T01 a T06, T06b, T04c (cobro repartido y vuelto), T06c (neto de la comisión a la vista de quien vende) T08 (ver y corregir el cobro de una venta) y T09 (las cuentas de efectivo no quedan negativas). T07 no está en el v2: no es compuerta.
- Ventas y clientes: C30, C31, C33, E08e, E19, C21b, C20c.
- Fiscal y reportes: C23, E20, E11, E21, WP-E15 (Dashboard por rol, Bloque UX) y E15b.
- Catálogo, inventario, compras y fraccionamiento: C32, E22, E24, E06b, E09b, E09c, C13b, E07b, E23.
- Configuración y datos: E25, D09.

El guion verifica además, por cada tenant, los permisos que agregue el Bloque T (ver «Despliegue del Bloque T», abajo).

**Preguntas abiertas:** el v2 permite corregir los precios de un pedido ya recibido y borrarlo; aquí una recepción contabilizada es inmutable (C15d solo corrige borradores): ¿se acepta la diferencia? `SupplierPrice` no tiene pantalla en el v2: ¿tiene datos que conservar?

**Despliegue del Bloque T (`0057` a `0061`):** el orden, los comandos y las verificaciones por tenant (permisos por rol, tasa de tarjeta, saldos sin diferencias) están en un solo lugar: [«Despliegue del Bloque T»](../../packages/db/README.md#despliegue-del-bloque-t-0057-a-0061). El guion de corte lo sigue tal cual.

**Desvíos de tesorería contra el v2 (decisiones de José antes del corte):** el v2 permitía pagar más que el total de una orden y editar un pago; aquí no (decisión provisional T05, `docs/decisiones/WP-T05.md`). El v2 registraba el anticipo de una orden (`prepaidAmount`) «al crear la orden», todavía en borrador; la API solo paga una orden **aprobada** (o enviada o recibida). Al migrar, el anticipo de una orden que sigue en borrador no puede entrar como pago: pregunta P10 de [WP-D07](WP-D07.md). El adjunto del comprobante es [WP-T05b](WP-T05b.md).

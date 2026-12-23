# WP-F02 — Guion de corte con orden, verificaciones y plan de…

**Estado:** ☐ pendiente · **Bloque:** F · **Depende de:** D08, E09, B11g y la paridad con el v2 (abajo) · [Índice](../backlog.md)

## Paquete

Guion de corte con orden, verificaciones y plan de reversión

## Criterio de aceptación

Ensayado en staging con datos reales anonimizados; configurar y comprobar el reenvío de `/trpc` **y de `/media/products`** desde el host del admin hacia la API según el ADR de topología pendiente; **comprobar en `admin.jodaparfums.com` que `document.cookie` muestra `__Host-joda_csrf` y que un login pasa** (WP-C26: el admin lee el token CSRF de esa cookie, que solo existe en el host que la emitió). **El guion corre `SELECT app.seed_roles('<tenant>')` por cada tenant existente (hallazgo de WP-B11):** `seed_roles` es `ON CONFLICT DO NOTHING` y `pnpm db:seed` no lo invoca por tenant, así que un tenant ya creado no recibe `accounting.deposit:read` para el vendedor, y sin él no puede registrar una seña. Verificar después que el rol `vendedor` de cada tenant tiene ese permiso. **Antes de `seed_roles`, volver a correr `pnpm db:seed`:** el catálogo `permissions` y la definición de `seed_roles` viven en el seed, y sin ellos un permiso nuevo no existe todavía. **Verificar también `inventory.decant:plan`** (WP-B18) en `vendedor`, `deposito`, `owner` y `manager` de cada tenant

**Nota de WP-C21 (`0043`):** el índice único parcial y la FK compuesta que agrega sobre `inventory_movements` no se crean con `CONCURRENTLY` y bloquean las escrituras del ledger mientras se construyen; en producción el guion de corte los aplica antes de la carga masiva o fuera de la transacción de la migración (WP-C21e).

**Nota de WP-B20 (`0047`):** antes de la carga masiva y otra vez después, correr `pnpm --filter @joda/db db:check:serials` (`packages/db/checks/serialized_units_variant_coherence.sql`) con la conexión del dueño del esquema: lista las variantes apagadas con unidades serializadas, tiene que dar cero filas y, si no, se corrige a mano antes de seguir (los triggers de 0047 solo vigilan lo nuevo). El ETL y la recepción dejan la variante serializada antes de insertar su primera unidad. El apagado de `is_serialized` asume READ COMMITTED: el ETL y psql no abren transacciones REPEATABLE READ ni SERIALIZABLE sobre `product_variants` y `serialized_units`.

**Nota de WP-B19 (`0051`):** una carga con `session_replication_role = replica` esquiva los triggers de `categories` (ciclo y `path`). Antes del corte, y otra vez después de cargar, correr sobre los datos reales la consulta del invariante 259 de `packages/db/tests/invariants.sql` (ningún `path` distinto del del padre más el slug, ningún padre de otro tenant, ningún ciclo), con la conexión del dueño del esquema; el chequeo ejecutable (un script como `db:check:serials`, que corra esa consulta con la conexión del dueño) lo escribe este WP.

**Nota de WP-B11g (2026-12-02; implementado en `0053`, 2026-12-08):** el guion verifica, después de `pnpm db:seed` y `seed_roles` en cada tenant, que `sales.cogs:read` exista y lo tengan solo `owner` y `manager`, y que `settings.audit:read` lo tenga solo `owner` (invariante 266). Y que `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` estén en cero: el COGS migrado vive en `sale_cogs_entries` (filas `backfill`).

## Paridad con el ERP v2 (Bloque T, 2026-12-10)

**El corte no pierde ninguna función del v2.** Todo lo que la [matriz de paridad](../paridad-v2.md) marca «parcial» o «falta» es compuerta de este WP:

- Tesorería: T01 a T06 y T06b (T07 no está en el v2: no es compuerta).
- Ventas y clientes: C30, C31, C33, E08e, E19, C21b, C20c.
- Fiscal y reportes: C23, E20, E11, E21, WP-E15 (Dashboard por rol, Bloque UX) y E15b.
- Catálogo, inventario, compras y fraccionamiento: C32, E22, E24, E06b, E09b, E09c, C13b, E07b, E23.
- Configuración y datos: E25, D09.

El guion verifica además, por cada tenant, los permisos que agregue el Bloque T (como los de `seed_roles` de arriba).

**Preguntas abiertas:** el v2 permite corregir los precios de un pedido ya recibido y borrarlo; aquí una recepción contabilizada es inmutable (C15d solo corrige borradores): ¿se acepta la diferencia? `SupplierPrice` no tiene pantalla en el v2: ¿tiene datos que conservar?

**Nota de WP-T01 (`0057`):** después de `pnpm db:seed`, correr por cada tenant `SELECT app.seed_roles('<tenant>')` y `SET search_path = app, public; SELECT app.seed_chart_of_accounts('<tenant>')` (idempotentes: crean las cuentas contables nuevas y las dos cuentas de la caja). Verificar que `accounting.account:read` lo tengan solo `owner` y `manager`, `accounting.account:write` solo `owner`, y que `app.v_account_balance_drift` dé cero filas. `0057` bloquea las tablas de la caja mientras copia: se aplica con la caja sin uso.

**Nota de WP-T03 (`0059`):** permiso nuevo `accounting.transfer:write` (dueño y encargado, no el vendedor), sembrado en `permissions` y `seed_roles`, con su par de lectura `accounting.account:read`. Verificar por tenant que dueño y encargado lo tienen y que el vendedor no.

**Nota de WP-T04 (`0060`):** no hay permisos nuevos que sembrar, pero **la comisión del medio se configura por tenant** (`accounting.accounts.setFeeRate`, solo el dueño): sin configurar rige tarjeta 3,3 % y los demás medios 0 (el valor del v2). Verificar por tenant, antes del corte, que la tasa de tarjeta es la que el negocio paga (si el banco cobra otra, el dueño la fija antes del primer cobro: el snapshot del cobro no se reescribe). La migración crea la categoría `sale_refund` en todos los tenants existentes (no hace falta sembrar). Aplicarla sola y desplegar la API y el admin juntos (`packages/db/README.md`).

**Nota de WP-T05 (`0061`):** **permiso nuevo `accounting.entry:write`** (registrar gastos, ingresos manuales y pagos a proveedor): `seed_roles` lo da a dueño y encargado de los tenants nuevos; **el guion de F02 tiene que sembrarlo en los tenants existentes y verificar por tenant** que dueño y encargado lo tienen y que el vendedor no. Como la sesión del admin parsea los permisos con un enum cerrado, desplegar primero el admin que conoce el código y después asignarlo. **Paridad con el v2:** los egresos manuales, el pago de lotes y el pago anticipado y al recibir existen en la API (`accounting.entries.create`, `accounting.supplierPayments.*`); los egresos manuales ya tienen pantalla (T06), falta la de pagos a proveedor ([WP-T06b](WP-T06b.md)) y el adjunto del comprobante ([WP-T05b](WP-T05b.md)). El v2 permitía pagar más que el total de una orden y editar un pago: aquí no (decisión provisional T05, `docs/decisiones/WP-T05.md`); si el negocio lo necesita, es una decisión de José antes del corte. **Desvío del v2:** el v2 registraba el anticipo de una orden (`prepaidAmount`) «al crear la orden», todavía en borrador; la API solo paga una orden **aprobada** (o enviada o recibida). Al migrar, el anticipo de una orden que sigue en borrador no puede entrar como pago: o se aprueba la orden antes, o queda como dato aparte hasta aprobarla (decisión de José antes del corte).

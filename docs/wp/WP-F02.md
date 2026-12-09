# WP-F02 — Guion de corte con orden, verificaciones y plan de…

**Estado:** ☐ pendiente · **Bloque:** F · **Depende de:** D08, E09, B11g · [Índice](../backlog.md)

## Paquete

Guion de corte con orden, verificaciones y plan de reversión

## Criterio de aceptación

Ensayado en staging con datos reales anonimizados; configurar y comprobar el reenvío de `/trpc` **y de `/media/products`** desde el host del admin hacia la API según el ADR de topología pendiente; **comprobar en `admin.jodaparfums.com` que `document.cookie` muestra `__Host-joda_csrf` y que un login pasa** (WP-C26: el admin lee el token CSRF de esa cookie, que solo existe en el host que la emitió). **El guion corre `SELECT app.seed_roles('<tenant>')` por cada tenant existente (hallazgo de WP-B11):** `seed_roles` es `ON CONFLICT DO NOTHING` y `pnpm db:seed` no lo invoca por tenant, así que un tenant ya creado no recibe `accounting.deposit:read` para el vendedor, y sin él no puede registrar una seña. Verificar después que el rol `vendedor` de cada tenant tiene ese permiso. **Antes de `seed_roles`, volver a correr `pnpm db:seed`:** el catálogo `permissions` y la definición de `seed_roles` viven en el seed, y sin ellos un permiso nuevo no existe todavía. **Verificar también `inventory.decant:plan`** (WP-B18) en `vendedor`, `deposito`, `owner` y `manager` de cada tenant

**Nota de WP-C21 (`0043`):** el índice único parcial y la FK compuesta que agrega sobre `inventory_movements` no se crean con `CONCURRENTLY` y bloquean las escrituras del ledger mientras se construyen; en producción el guion de corte los aplica antes de la carga masiva o fuera de la transacción de la migración (WP-C21e).

**Nota de WP-B20 (`0047`):** antes de la carga masiva y otra vez después, correr `pnpm --filter @joda/db db:check:serials` (`packages/db/checks/serialized_units_variant_coherence.sql`) con la conexión del dueño del esquema: lista las variantes apagadas con unidades serializadas, tiene que dar cero filas y, si no, se corrige a mano antes de seguir (los triggers de 0047 solo vigilan lo nuevo). El ETL y la recepción dejan la variante serializada antes de insertar su primera unidad. El apagado de `is_serialized` asume READ COMMITTED: el ETL y psql no abren transacciones REPEATABLE READ ni SERIALIZABLE sobre `product_variants` y `serialized_units`.

**Nota de WP-B19 (`0051`):** una carga con `session_replication_role = replica` esquiva los triggers de `categories` (ciclo y `path`). Antes del corte, y otra vez después de cargar, correr sobre los datos reales la consulta del invariante 259 de `packages/db/tests/invariants.sql` (ningún `path` distinto del del padre más el slug, ningún padre de otro tenant, ningún ciclo), con la conexión del dueño del esquema; el chequeo ejecutable (un script como `db:check:serials`, que corra esa consulta con la conexión del dueño) lo escribe este WP.

**Nota de WP-B11g (2026-12-02; implementado en `0053`, 2026-12-08):** el guion verifica, después de `pnpm db:seed` y `seed_roles` en cada tenant, que `sales.cogs:read` exista y lo tengan solo `owner` y `manager`, y que `settings.audit:read` lo tenga solo `owner` (invariante 266). Y que `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` estén en cero: el COGS migrado vive en `sale_cogs_entries` (filas `backfill`).

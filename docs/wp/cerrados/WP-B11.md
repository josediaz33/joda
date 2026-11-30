# WP-B11 — Exigir permiso de escritura en las tablas sensibles

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B10 · [Índice](../../backlog.md)

## Paquete

Exigir permiso de escritura en las tablas sensibles

## Criterio de aceptación

Hoy la escritura en `suppliers`, `purchase_orders`, `inventory_lots`, `chart_of_accounts` y `customer_deposits` solo exige tenant (permisivas `tenant_access_*` de B10). Requiere decidir quién crea lotes (recepción, fraccionamiento, ajuste): es una regla de negocio que no está escrita. **Mapeo aprobado por José (2026-09-25):** recepción de compra → `market.purchase_order:receive`; apertura de frasco → el mismo permiso que use el endpoint de WP-C11; devolución a cuarentena → `sales.order:refund`; ajuste y saldo de apertura → `inventory.stock:adjust`; decant por anticipado → `inventory.decant:execute`. **El permiso de la apertura lo decidió WP-C11: `inventory.decant:execute`** (`inventory.lot.open`, `apps/api/src/modules/inventory/router.ts`, fijado por `router.permissions.test.ts`). Quien abre un frasco escribe `inventory_lots` (la separación y el granel) y `inventory_movements`, así que la política de B11 para esas escrituras tiene que aceptar ese permiso. Se puede tomar apenas se fusione C11. Ojo con las pruebas de B09 que hacen que el vendedor cree un lote (`init_lot_balance`, `rls_isolation.test.ts`): con B11 el vendedor ya no va a poder, y hay que adaptarlas

## Resolución (resumen)

**Resolución (B11, 2026-09-30).** `0030_write_permissions_sensitive_tables.sql`: en `suppliers`, `purchase_orders`, `inventory_lots`, `chart_of_accounts` y `customer_deposits`, escribir exige tenant Y el permiso de escritura, una política por comando. La tabla completa, con la trampa de la lectura, […]

- **`chart_of_accounts`:** `accounting.journal:write`, simétrico con `coa_read`. Sin permiso nuevo.

**La trampa de la lectura (aportada por José durante la sesión).** Con RLS, `INSERT ... RETURNING` y los `UPDATE` o `DELETE` que leen columnas (con `WHERE` o `RETURNING`) evalúan también la política de lectura; un `UPDATE` sin `WHERE` ni `RETURNING` no lee nada. Consecuencias y qué se hizo:

- **Vendedor:** tenía `accounting.deposit:write` sin `:read`, así que no podía registrar una seña (el RETURNING de Prisma se rechaza con 42501). Gana `accounting.deposit:read` en el seed y en la matriz de `security-spec.md` §2.1; lo necesita también para aplicar la seña de un cliente al venderle. […]

**Verificado.** `write_permissions.test.ts`: 75 pruebas (55 del autor, 4 que cierran los huecos de la revisión cruzada y 16 de la guarda de `0031`), cada rol conectado como `joda_api` con la operación real (INSERT ... RETURNING de Prisma, UPDATE ... WHERE). **Las denegaciones de un rol sin lectura […]

**Sembrado y tenants existentes.** `seed_roles` es `ON CONFLICT DO NOTHING` y `pnpm db:seed` no lo invoca por tenant: un tenant ya creado no recibe `accounting.deposit:read` para el vendedor hasta correr `SELECT app.seed_roles('<tenant>')`. Una base de desarrollo lo recibe con `pnpm db:reset`; no […]

**Revisión cruzada de B11 (2026-10-01, sesión limpia, Postgres y worktree propios, PR #82 en `161a32f`).** Sin violación de regla no negociable ni de ADR. 1760 casos (44 actores × 5 tablas × 8 formas de sentencia) contra un oráculo escrito desde la tabla del PR: cero discrepancias. Ningún rol sin […]

- **Medio · el filtro `draft` del DELETE se elude en dos pasos.** Un rol con `:write` y `:read` hace `UPDATE ... SET status = 'draft'` y después `DELETE`, cada uno en su transacción: funcionó sobre órdenes `sent`, `approved` y `partially_received`. La política de UPDATE no mira el estado. Lo […]

**Segunda revisión de B11 (2026-10-01, sesión limpia, sobre la guarda de `0031`, `59eee18`).** Veredicto: se puede fusionar. 2942 corridas como `joda_api` real (15 actores, una orden por estado, 66 formas de sentencia: cadenas de UPDATE de dos y tres pasos, `SET status = DEFAULT`, `INSERT ... ON […]

- **ADR-026 quedó con texto desactualizado.** Dice "hoy son dos" (L34), que los terminales de la orden de compra siguen en el dominio porque volver atrás no desarmaría ningún invariante de la base (L36) y que ningún invariante lee hoy esos estados (L75). `trg_po_no_return_to_draft` aplica el […]

**PRs:** #82

_Texto completo (10 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 426–463._

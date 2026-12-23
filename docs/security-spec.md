# Especificación de Seguridad

Implementa ADR-015 (identidades separadas) y ADR-016 (RBAC en tres capas). Referencia obligatoria antes de tocar autenticación, permisos o políticas de base.

---

## 1. Modelo de identidad

Dos poblaciones, dos tablas, dos superficies.

|                   | Cliente              | Personal                              |
| ----------------- | -------------------- | ------------------------------------- |
| Tabla             | `customers`          | `staff_users`                         |
| Dominio           | `jodaparfums.com`    | `admin.jodaparfums.com`               |
| Cookie            | `__Host-joda_c`      | `__Host-joda_a` (scope al subdominio) |
| Audiencia         | `customer`           | `staff`                               |
| Segundo factor    | Opcional             | **Obligatorio**                       |
| Sesión            | 30 días              | 8 h                                   |
| Token de refresco | 90 días, rotativo    | 8 h, rotativo con detección de reúso  |
| Permisos          | Ninguno del catálogo | Según roles asignados                 |

**Que un cliente no pueda tener un rol de personal es un invariante de esquema:** no existe fila donde ponérselo. No es una condición que haya que recordar validar.

La separación de cookies importa: un XSS en el storefront no alcanza la sesión del admin, porque la cookie de personal está limitada al subdominio.

---

## 2. Catálogo de permisos

Forma: `recurso.subrecurso:acción`.

| Código                          | Descripción                           |
| ------------------------------- | ------------------------------------- |
| `catalog.product:read`          | Ver productos y variantes             |
| `catalog.product:write`         | Crear y editar productos              |
| `catalog.product:publish`       | Publicar al storefront                |
| `inventory.stock:read`          | Ver stock, lotes **y costos de lote** |
| `inventory.stock:adjust`        | Ajustar inventario                    |
| `inventory.decant:execute`      | Ejecutar órdenes de fraccionamiento   |
| `inventory.decant:plan`         | Planificar órdenes de fraccionamiento |
| `sales.order:read`              | Ver pedidos                           |
| `sales.order:write`             | Crear y confirmar pedidos             |
| `sales.order:refund`            | Anular y reembolsar                   |
| `sales.cogs:read`               | Ver el costo de lo vendido            |
| `accounting.cashbox:read`       | Ver caja y arqueos                    |
| `accounting.cashbox:write`      | Registrar movimientos de caja         |
| `accounting.account:read`       | Ver cuentas, saldos y extractos       |
| `accounting.account:write`      | Administrar y ajustar cuentas         |
| `accounting.transfer:write`     | Transferir entre cuentas y anular     |
| `accounting.entry:write`        | Registrar egresos, ingresos y pagos   |
| `accounting.deposit:read`       | Ver señas                             |
| `accounting.deposit:write`      | Registrar y aplicar señas             |
| `accounting.journal:read`       | Ver asientos y balances               |
| `accounting.journal:write`      | Contabilizar asientos                 |
| `market.supplier:read`          | Ver proveedores                       |
| `market.supplier:write`         | Crear y editar proveedores            |
| `market.purchase_order:read`    | Ver órdenes de compra                 |
| `market.purchase_order:write`   | Crear órdenes de compra               |
| `market.purchase_order:approve` | Aprobar órdenes de compra             |
| `market.purchase_order:receive` | Registrar recepciones                 |
| `market.sourcing:read`          | Ver escenarios de sourcing            |
| `market.sourcing:write`         | Crear escenarios                      |
| `market.channel:write`          | Gestionar canales y publicaciones     |
| `fiscal.document:read`          | Ver documentos fiscales               |
| `fiscal.document:issue`         | Emitir documentos fiscales            |
| `settings.user:read`            | Ver usuarios y roles                  |
| `settings.user:write`           | Gestionar usuarios y roles            |
| `settings.audit:read`           | Ver la bitácora de auditoría          |

**`sales.cogs:read` y `settings.audit:read`** (WP-B11g, `0053`). El primero lee el costo de lo vendido (`sale_cogs_entries`, RN-VTA-13; decisión de José, 2026-12-02: solo `owner` y `manager`). El segundo lee `audit_log`, cuyos snapshots traen costos; ningún procedimiento la lee hoy, y lo tiene solo `owner` (decisión provisional de B11g: la opción más restrictiva; el `manager` lo recibe con una línea de `seed_roles`). `manager` recibe todos los permisos menos `settings.user:write` y `settings.audit:read`. Fijados por el invariante 266; llegan a un tenant existente con el seed y `seed_roles` (guion de WP-F02).

**`inventory.decant:plan`** («Planificar órdenes de fraccionamiento»; decisión de José, 2026-10-07 y 2026-10-08; sembrado por WP-B18, `0039_decant_plan_lots_and_cost_layer_permission.sql`). La tabla tiene los 31 códigos de `permissions.ts` y del seed: esos dos catálogos los compara `permissionsParity.integration.test.ts` (WP-M11); los otorgamientos por rol los fijan los invariantes 137 y 138; esta tabla no la compara nadie. Lo reciben el `vendedor` y el `deposito` por seed; `owner` lo recibe porque el seed le da todos los permisos, y `manager` porque recibe todos menos `settings.user:write`. **`inventory.decant.plan` exige exactamente este permiso** desde WP-C19, sin lógica de «cualquiera de los dos»: el `deposito`, que planificaba por HTTP porque tiene `inventory.decant:execute`, no pierde la planificación porque lo recibe. Un tenant que ya existe lo recibe volviendo a correr el seed y `SELECT app.seed_roles('<tenant>')` (los permisos de un rol de sistema los escribe solo el seed, 0033), que es lo que ya hace el guion de corte de WP-F02. Diseño en §3.1, «Planificar un decant sin leer lotes». **`inventory.decant.cancel` exige exactamente este mismo permiso** (WP-C13c): deshacer el compromiso de `plan` lo hace quien puede tomarlo; soltar las reservas `decant_hold` pide `plan` o `execute` (0041), así que quien lo tiene siempre puede soltarlas. Cancelar una venta que tiene órdenes de fraccionamiento abiertas lo pide también (403 sin él). **`inventory.decant.availability` (RN-FRA-06, WP-C13d) también**: quien vende un decant tiene que ver cuántos puede prometer sin leer lotes. Solo lee, no devuelve costos y sin el permiso responde 403.

### 2.1 Matriz de roles

| Permiso                     | owner | manager | vendedor | deposito |
| --------------------------- | :---: | :-----: | :------: | :------: |
| `catalog.product:read`      |   ✓   |    ✓    |    ✓     |    ✓     |
| `catalog.product:write`     |   ✓   |    ✓    |          |          |
| `catalog.product:publish`   |   ✓   |    ✓    |          |          |
| `inventory.stock:read`      |   ✓   |    ✓    |          |    ✓     |
| `inventory.stock:adjust`    |   ✓   |    ✓    |          |    ✓     |
| `inventory.decant:execute`  |   ✓   |    ✓    |          |    ✓     |
| `inventory.decant:plan`     |   ✓   |    ✓    |    ✓     |    ✓     |
| `sales.order:read`          |   ✓   |    ✓    |    ✓     |          |
| `sales.order:write`         |   ✓   |    ✓    |    ✓     |          |
| `sales.order:refund`        |   ✓   |    ✓    |          |          |
| `sales.cogs:read`           |   ✓   |    ✓    |          |          |
| `accounting.cashbox:read`   |   ✓   |    ✓    |          |          |
| `accounting.cashbox:write`  |   ✓   |    ✓    |          |          |
| `accounting.account:read`   |   ✓   |    ✓    |          |          |
| `accounting.account:write`  |   ✓   |         |          |          |
| `accounting.transfer:write` |   ✓   |    ✓    |          |          |
| `accounting.entry:write`    |   ✓   |    ✓    |          |          |
| `accounting.deposit:read`   |   ✓   |    ✓    |    ✓     |          |
| `accounting.deposit:write`  |   ✓   |    ✓    |    ✓     |          |
| `accounting.journal:*`      |   ✓   |    ✓    |          |          |
| `market.*`                  |   ✓   |    ✓    |          | receive  |
| `fiscal.document:read`      |   ✓   |    ✓    |          |          |
| `fiscal.document:issue`     |   ✓   |    ✓    |    ✓     |          |
| `settings.user:read`        |   ✓   |    ✓    |          |          |
| `settings.user:write`       |   ✓   |         |          |          |
| `settings.audit:read`       |   ✓   |         |          |          |

**Tres decisiones deliberadas:**

- **`vendedor` no ve caja ni costos.** Que alguien cargue una venta no implica que vea el flujo financiero del negocio ni lo que cuesta cada frasco. Sí maneja señas, porque es parte de vender: las registra y las aplica al vender, y por eso tiene `accounting.deposit:write` **y** `accounting.deposit:read`. Con RLS, escribir una seña exige poder leerla (§3.1, "La trampa de la lectura"). `accounting.cashbox:read` sigue fuera de su alcance. **Lee todas las señas del tenant, no solo las de su cliente:** la base filtra por tenant, no por vendedor. Decisión aceptada (2026-10-01): acotarlo por cliente no se justifica en un negocio de este tamaño.
- **`deposito` no ve precios de compra por la API**, salvo el `cogs` que le devuelve la ejecución de un decant (`ExecuteDecantDialog`, WP-B11k). Mueve mercadería. A nivel de base, **sí los ve**: desde `0053` (WP-B11g) no lee la fila de una recepción contabilizada (proveedor, flete, gastos y tipo de cambio del documento), pero `inventory.stock:read` incluye costos de lote y del ledger (desde 0037), y el lote que nace de cada línea recibida guarda su costo unitario, moneda, tipo de cambio y costo puesto, con `goods_receipt_line_id` para cruzarlo; el movimiento `purchase_receipt` lleva su costo total. Cerrarlo es separar `inventory.stock:read` e `inventory.cost:read` (WP-B11k, decisión de José pendiente).
- **`vendedor` planifica decants sin leer lotes.** Al vender un decant tiene que poder planificar la orden (WP-C19), y para eso hace falta ver qué granel hay. Darle `inventory.stock:read` está descartado porque expone costos de lote; tiene `inventory.decant:plan` (como el `deposito`) y los lotes candidatos le llegan por `app.list_decant_plan_lots`, una función acotada que no devuelve costos (§3.1, «Planificar un decant sin leer lotes»).

**`catalog.product:publish` cubre más que el producto.** Es el permiso de cualquier cambio que decide qué ve el visitante: publicar y despublicar, mostrar u ocultar una variante, y mostrar u ocultar una categoría (WP-C08k, implementado). Volver a publicar un producto archivado que se reactivó también (WP-C08q, implementado), y archivar un producto que ya está publicado (WP-C08y, RN-CAT-07). El `vendedor` y el `deposito` no lo tienen; ver §3.3 por cómo se comprueba cuando el procedimiento solo declara `write`.

---

## 3. Las tres capas

| Capa               | Dónde      | Rol                                                                   |
| ------------------ | ---------- | --------------------------------------------------------------------- |
| **1 — RLS**        | PostgreSQL | Aislamiento por tenant + permisos sobre lo sensible. Deny-by-default. |
| **2 — Middleware** | API        | `requirePermission()` en cada procedimiento. **Defensa principal.**   |
| **3 — Servicio**   | API        | Reglas dependientes del recurso concreto.                             |
| _Guardas de React_ | Frontend   | **Experiencia de usuario, no seguridad.**                             |

### 3.1 Capa 1 — RLS

Toda tabla con `tenant_id` lleva RLS habilitado **y forzado**:

```sql
ALTER TABLE app.<tabla> ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.<tabla> FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.<tabla> AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- Permisiva base requerida por Postgres, que deniega todo si no hay
-- ninguna permisiva. El filtrado lo hace tenant_isolation, que es
-- RESTRICTIVE. Nunca uses esta política sin la restrictiva.
CREATE POLICY tenant_access ON app.<tabla>
  USING (true) WITH CHECK (true);
```

**`tenant_isolation` es RESTRICTIVE** (WP-B10): se combina con AND contra toda otra política. Si fuera permisiva (el default de Postgres), se combinaría con OR contra las de permiso de abajo, y tener el permiso alcanzaría para leer filas de cualquier tenant; ese era el defecto que corrigió B10. Detalle del patrón, incluida qué tablas llevan `tenant_access` y para qué comandos, en `docs/data-model.md` §7.

Encima, políticas de permiso sobre lo sensible:

```sql
CREATE POLICY accounting_read ON app.journal_entries
  FOR SELECT USING (app.has_permission('accounting.journal:read'));

CREATE POLICY lots_read ON app.inventory_lots
  FOR SELECT USING (app.has_permission('inventory.stock:read'));

CREATE POLICY movements_read ON app.inventory_movements
  FOR SELECT USING (app.has_permission('inventory.stock:read'));
```

#### Escritura sobre lo sensible (WP-B11, `0030_write_permissions_sensitive_tables.sql`)

Leer exigía un permiso desde 0010; escribir solo exigía tenant. Desde 0030, en `suppliers`, `purchase_orders`, `inventory_lots`, `chart_of_accounts` y `customer_deposits`, escribir exige el permiso de escritura, una política por comando. Combinado con `tenant_isolation` (RESTRICTIVE), el resultado es tenant **Y** permiso:

| Tabla               | INSERT                                                                                                       | UPDATE                                                 | DELETE                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | ---------------------------------------------------- |
| `suppliers`         | `market.supplier:write`                                                                                      | `market.supplier:write`                                | nadie (se desactiva con `is_active`)                 |
| `purchase_orders`   | `market.purchase_order:write`                                                                                | `market.purchase_order:write`, `:approve` o `:receive` | `market.purchase_order:write`, y **solo en `draft`** |
| `inventory_lots`    | `market.purchase_order:receive`, `inventory.decant:execute`, `sales.order:refund` o `inventory.stock:adjust` | los mismos cuatro                                      | nadie (historial de costo; se corrige con un ajuste) |
| `chart_of_accounts` | `accounting.journal:write`                                                                                   | `accounting.journal:write`                             | nadie (se desactiva con `is_active`)                 |
| `customer_deposits` | `accounting.deposit:write`                                                                                   | `accounting.deposit:write`                             | nadie (se devuelve o se aplica, nunca se borra)      |

Los cuatro permisos de los lotes son el mapeo que aprobó José el 2026-09-25: recepción de compra, apertura de frasco y decant por anticipado, devolución a cuarentena, y ajuste o saldo de apertura.

**Escenarios de sourcing y sus líneas (WP-B11b, `0032_write_permissions_sourcing_scenarios.sql`).** `sourcing_scenarios` quedó afuera de las cinco: el INSERT exigía `market.sourcing:write` desde 0010 (política `sourcing_write`) y UPDATE y DELETE solo exigían tenant. Su tabla hija, `sourcing_scenario_lines`, no exigía permiso de nada, ni para leer ni para escribir: cualquier staff, vendedor incluido, leía y editaba precios de proveedor, FX asumido y margen proyectado, y §2.1 dice que el vendedor no ve costos. Desde 0032, en las dos tablas, leer exige `market.sourcing:read` y INSERT, UPDATE y DELETE exigen `market.sourcing:write`, una política por comando; la trampa de la lectura de abajo vale igual y el invariante 94 la cubre. **El DELETE sí existe**, a diferencia de las cinco: un escenario es una simulación, no historial de costo ni plata recibida, y no tiene estado con el que desactivarlo. Borrarlo borra sus líneas por la cascada (que no evalúa RLS), y como exige el mismo permiso que borrarlas no abre nada. Los invariantes 91 a 94 verifican las dos tablas, y el 91 verifica además que la lectura de las líneas pida el permiso.

**La base impone el piso, no la operación.** La capa 1 no sabe cuál de las operaciones está haciendo quien escribe: en `inventory_lots` acepta cualquiera de los cuatro permisos, y en el UPDATE de `purchase_orders` la unión de los tres **sobre la fila entera**. Qué transición puede hacer cada permiso (aprobar, recibir, cancelar) lo imponen la capa 2 (`requirePermission`) y `packages/domain`, no la base. Un DELETE sin política permisiva no da error: afecta cero filas.

**Una orden enviada no se borra, y lo sostiene un guarda.** La política de DELETE de órdenes lee `status = 'draft'` como premisa: borrador significa "nunca enviada". La de UPDATE no mira el estado, así que sin más un rol con `:write` y `:read` devolvía una orden a `draft` con un UPDATE y la borraba en una segunda transacción. Lo impone `trg_po_no_return_to_draft` (`0031_purchase_order_no_return_to_draft.sql`): se entra a `draft` o a `pending_approval`, los dos estados previos a la aprobación, solo desde esos mismos dos. Cubre los dos porque `sent → pending_approval → draft → DELETE` era un rodeo de tres pasos. Es lo que permite la máquina de A08 (una orden devuelta a corregir antes de aprobarse), más las identidades `draft → draft` y `pending_approval → pending_approval`, así que la base no agrega ninguna arista entre estados distintos. De `approved` en adelante rechaza (`23514`), también para un `UPDATE` sin `WHERE` y para el depósito, que no lee órdenes. El criterio es ADR-026: la base impone la irreversibilidad de un estado cuando volver atrás desarmaría otro invariante de la base, y acá desarmaría la política de DELETE. Solo guarda la **entrada** a los estados previos a la aprobación: la matriz de transiciones de la orden y sus terminales (`received`, `cancelled`) siguen en el dominio, aunque la guarda sí les impide volver a esos dos estados. Lee solo `OLD` y `NEW`, falla cerrado por lista blanca (un estado de origen que no sea `draft` o `pending_approval` rechaza, también uno que se agregue al enum) y no es `SECURITY DEFINER`.

**Las cuentas financieras (WP-T01, `0057_financial_accounts.sql`).** Cuentas y saldos se leen con `accounting.account:read` (dueño y encargado) y se escriben con `accounting.account:write` (solo el dueño), una política por comando; el saldo proyectado no tiene escritura para `joda_api`. El extracto (`account_movements`) se lee con `account:read`; las filas de una sesión de caja, también con `cashbox:read`. Anular un movimiento de una sesión de caja pide además `accounting.cashbox:write`, en la política y en el guarda (403 en la API): administrar cuentas no alcanza para mover la caja. El vendedor no lee cuentas, saldos ni movimientos: para cobrar tiene `app.list_collection_accounts()` (`SECURITY DEFINER`, exige `sales.order:write` o `account:read`), que devuelve id, nombre, tipo, moneda y si es la caja, sin saldos ni datos contables. Para el movimiento de su cobro tiene la política de INSERT estrecha `account_movements_insert_payment` (WP-T04, `0060`), sin lectura.

**Las categorías de movimiento (WP-T02, `0058_movement_categories.sql`).** `movement_categories` se lee con `accounting.account:read` (dueño y encargado) o `accounting.cashbox:read` (la caja muestra la categoría de sus movimientos) y se escribe con `accounting.account:write` (solo el dueño), una política por comando; el INSERT exige además `account:read` (el `RETURNING` lee), `created_by` igual al usuario de la sesión y `system_code` nulo; el UPDATE exige `account:read` en su propia política (un UPDATE sin WHERE ni columnas leídas no pasa por la de lectura: sin eso un rol que escribe sin leer renombraría todas las filas), y `joda_api` no tiene DELETE. El guarda comprueba quién escribe ANTES de leer, igual que en las cuentas. El vendedor no lee ni escribe categorías: WP-T04 resuelve en la base las que su cobro necesita. La migración no agrega ningún permiso ni cambia ninguna política de `account_movements`; la categoría de un movimiento la valida un disparador que filtra por el tenant del movimiento. Invariantes 332 a 336.

**Las transferencias (WP-T03, `0059_account_transfers.sql`).** Permiso nuevo `accounting.transfer:write` (dueño y encargado, por `seed_roles`; el vendedor no): transferir y anular una transferencia es de los dos, administrar y ajustar cuentas sigue siendo solo del dueño. La política de INSERT `account_movements_insert_transfer` es angosta (solo `transfer` y el inverso de una transferencia, con `transfer_id`), exige además `account:read` (el `RETURNING` lee) y, si la pata es de una sesión de caja, `cashbox:write`; `account_movements_insert_manage` pasó a exigir `transfer_id IS NULL`, así que el permiso de administrar cuentas no amplía ni pierde alcance. El guarda `SECURITY DEFINER` falla cerrado, comprueba quién escribe antes de leer y rechaza una pata fuera de orden ascendente de cuenta o un inverso de una sola pata. El disparador diferido que exige las dos patas filtra por el tenant de la pata. El par de lectura `transfer:write` → `account:read` está en `PERMISSION_READ_PAIRS`. El concepto por defecto de la pata de la caja es neutro («Transferencia enviada» o «recibida») porque el extracto de la caja lo lee quien no lee las cuentas (`cashbox:read` sin `account:read`). Invariantes 337 a 347.

**Los egresos y los pagos a proveedor (WP-T05, `0061_expenses_supplier_payments.sql`).** Permiso nuevo `accounting.entry:write` (dueño y encargado, por `seed_roles`; el vendedor no): registrar un gasto, un ingreso manual o el pago de una orden de compra. Anular sigue siendo del dueño (`accounting.account:write`). Una política de INSERT nueva en `account_movements` (`account_movements_insert_entry`: `kind = regular`, `transfer_id`, `payment_id` y `supplier_payment_id` nulos, `created_by` el usuario de la sesión, y `cashbox:write` si es de una sesión) y otra para el movimiento del pago; las políticas de la caja y de administrar cuentas exigen `supplier_payment_id IS NULL`, así que **ningún rol ni `joda_api` gana alcance de escritura sobre el ledger**. La tabla `supplier_payments` es de solo agregar (`joda_api` sin UPDATE ni DELETE y `guard_append_only`), con RLS por tenant, lectura con `account:read` e inserción con `entry:write` y leer la orden (el inverso, `account:write`). Los guardas `SECURITY DEFINER` fallan cerrado y comprueban quién escribe antes de leer. `app.supplier_order_balance()` (`SECURITY DEFINER`, `EXECUTE` solo para `joda_api`) pide leer cuentas y leer la orden. **Despliegue:** la API y el admin tienen que conocer el código nuevo (la sesión parsea los permisos con un enum cerrado) antes de que un rol lo tenga (`packages/db/README.md`, «Despliegue del Bloque T»). Invariantes 366 a 382.

**Los cobros y las señas a una cuenta (WP-T04, `0060_collections_to_accounts.sql`).** Ningún permiso nuevo. El vendedor cobra (`sales.order:write` o `accounting.deposit:write`) pero no lee saldos, extractos ni `movement_categories`: su único camino de escritura en el ledger es el movimiento que nace de su cobro, con una política de INSERT propia y angosta (`account_movements_insert_payment`: `payment_id` presente, `regular`, sin transferencia, en guaraníes, `created_by` igual al usuario de la sesión, y `sales.order:write` o `accounting.deposit:write`; la devolución exige `sales.order:refund`), sin lectura (el INSERT va sin `RETURNING`). El guarda `SECURITY DEFINER` comprueba quién escribe antes de leer, ata el movimiento al cobro existente de su tenant (cuenta, fecha, importe y efectivo ⇔ caja) y rechaza una categoría elegida: la pone la base por código (`sale`, `fees`, `sale_refund`; las de la seña, `deposit` y `deposit_refund`). `account_movements_insert_manage` conserva `transfer_id IS NULL` y la política de la caja gana `payment_id IS NULL`: nada de lo que `joda_api` o los roles existentes podían escribir se amplía. `collection_fee_rates` se lee con `accounting.account:read` y se escribe con `account:write` (solo el dueño; el INSERT y el UPDATE piden además la lectura: un UPDATE sin WHERE no consulta la política de lectura); `joda_api` no tiene DELETE. **`payments` ya no tiene la política abierta por tenant:** se lee con `accounting.account:read` (la cuenta y la comisión de todos los cobros darían el extracto de cada cuenta a cualquier rol), inserta quien cobra con una política que exige cobro a una cuenta, estado `captured` y el permiso del objeto (`sales.order:write` para el cobro de un pedido, `accounting.deposit:write` para el de una seña; el guarda y la entrada y la comisión del movimiento lo repiten), y `joda_api` no actualiza ni borra; quien devuelve lee el cobro de ese pedido o seña con `app.payment_for_refund()` y lo pasa a devuelto con `app.mark_payment_refunded()` (ambas piden `sales.order:refund`). En la base, al `COMMIT`, un cobro es de un pedido cobrable por lo que falta o de una seña, con fechas de registro de ahora: quien cobra no acuña plata. El vendedor decide sin leer con `app.lock_open_cash_session()` (la sesión abierta, bloqueada) y `app.collection_fee_rate_bp()`, `SECURITY DEFINER` que comprueban el permiso y no devuelven saldos ni filas del ledger. Las funciones `SECURITY DEFINER` de quien devuelve filtran por el tenant de la sesión (un encargado de otro tenant no ve ni cambia un cobro ajeno: invariante 362); la guarda de la aplicación de una seña rechaza un pedido ya cobrado. Invariantes 348 a 365.

**La caja (WP-C22, `0054_cash_sessions.sql`; desde `0057` sus movimientos son `account_movements`).** `cash_sessions` y los movimientos con sesión leen con `accounting.cashbox:read` y escriben con `accounting.cashbox:write`: INSERT en las dos, UPDATE solo en la sesión (para cerrarla) y ni DELETE ni UPDATE de movimientos, con una política por comando (nunca `FOR ALL`). Quien escribe también lee (la trampa de abajo). `opened_by`, `closed_by` y `created_by` tienen que ser el usuario de la sesión: no se firma una apertura, un cierre ni un movimiento a nombre de otro. El vendedor y el depósito no tienen `accounting.cashbox:*`: 404 por la API y nada por la base. Los guardas de la caja (`SECURITY DEFINER`) comprueban quién escribe ANTES de leer, porque corren antes que el `WITH CHECK`: un rol sujeto a RLS necesita `cashbox:read` y `:write`, sin contexto de tenant se rechaza y solo pasa sin contexto quien no está sujeto a RLS (el dueño de la tabla). Sin eso, quien no puede leer la caja (incluso sin contexto, sobre otro tenant) averiguaba si una sesión existe. Invariantes 289 a 294 y `packages/db/test/integration/cashbox_permissions.test.ts` (rol de solo lectura, rol que escribe sin leer, firmas ajenas).

**La trampa de la lectura.** Con RLS, `INSERT ... RETURNING` y los `UPDATE` o `DELETE` que **leen columnas** (con `WHERE` o `RETURNING`) evalúan también la política de **lectura** de la tabla. Un rol con el permiso de escribir y sin el de leer no recibe un error que lo explique: el `INSERT ... RETURNING` que emite Prisma se rechaza con `42501`, y el `UPDATE ... WHERE` o `DELETE ... WHERE` afecta cero filas. Qué responde la API depende de cada ruta, según haya leído la fila antes **en la misma petición**: si la política de lectura se la ocultó, 404; si la leyó y es la escritura la que no la alcanza, 403; y una ruta que escribe sin leer antes recibe `P2025` de Prisma y responde 404 (`docs/api-conventions.md` §4.4). El borrado de una orden de compra es del segundo grupo (WP-C14): `removeOrder` lee y bloquea la orden, comprueba que el `DELETE` afectó exactamente una fila antes de auditar y, si afectó cero, responde 403 `FORBIDDEN_INSUFFICIENT_PERMISSION`, no 404: quien ya leyó la orden sabe que existe, así que no hay existencia que ocultar. La transición de estado de una orden (`transitionOrder`) responde igual. Un `UPDATE` sin `WHERE` ni `RETURNING` (o con `WHERE true`) no lee nada y solo necesita el permiso de escritura: el depósito, que tiene `:receive` y no `:read`, no edita una orden por id pero sí podría con un `UPDATE` sin `WHERE`, porque `:receive` habilita la fila entera. Consecuencias:

- **En los roles sembrados, todo permiso de escritura de estas tablas viene con el de lectura de la misma tabla.** El invariante 94 de `packages/db/tests/invariants.sql` falla si no, nombrando rol y tabla. Un permiso de escritura nuevo entra en ese invariante en el mismo PR.
- **Una excepción registrada:** `deposito` tiene `market.purchase_order:receive` y no `market.purchase_order:read`, así que no ve la orden que recibe. No se resuelve en la capa 1: desde `0050` (WP-C15) el depósito carga la recepción en borrador (`goods_receipts`, con las cantidades y sin precios) por `app.receivable_order_lines` y la contabiliza quien tiene `:read` y `:receive`. La excepción del invariante 94 se mantiene.
- **Un rol personalizado** que combine un permiso de escritura con uno de lectura distinto de su par queda en ese mismo hueco. La base no lo impide; lo impide la administración de roles (WP-C24): `settings.role.create` y `settings.role.update` rechazan con 400 `VALIDATION_PERMISSION_PAIR` un conjunto con una escritura sin la lectura de su par. La tabla de pares es `PERMISSION_READ_PAIRS` en `packages/domain/src/security/permissionPairs.ts` (la usan la API y el formulario del admin) y cubre los invariantes 94 y 129, incluidos `market.purchase_order:write` → `inventory.stock:read` (`return_out`, WP-B11f) `accounting.cashbox:write` → `accounting.cashbox:read` (la caja, WP-C22) y `accounting.account:write` → `accounting.account:read` y `accounting.journal:read` (las cuentas, WP-T01). Las dos excepciones registradas (`market.purchase_order:receive` sin `:read`, y `sales.order:write` sin `inventory.stock:read`) valen también para un rol personalizado: la API escribe ahí sin leer. `sales.cogs:read` y `settings.audit:read` (WP-B11g) son solo de lectura y no tienen par. Un `INSERT ... RETURNING` que igual llegue a la base sin su lectura (un rol armado por fuera de la API) responde 403 y no 500: `mapPgError` traduce el 42501.
- **Administrar usuarios y revocar (WP-C24, RF-SEG-03, RF-SEG-06).** Todo cambio de roles o de permisos de un rol borra, después del commit, el caché de permisos de los usuarios afectados (`staff-permissions:<userId>`): la petición siguiente se resuelve contra la base; si Redis no responde, el TTL de 60 s deja el peor caso por debajo de los dos minutos. Desactivar a un usuario revoca todas sus sesiones vivas (`revoked_reason = user_deactivated`) y borra su caché de sesión. Cada vez que vence el caché de permisos (60 s), la resolución de la sesión revalida también contra la base que la sesión no esté revocada y el usuario siga activo: si el borrado de Redis falló, el techo es de 60 s y no los 15 min del caché de sesión. Repetir la baja de un usuario ya inactivo repara el borrado: cada baja borra el caché de todas sus sesiones sin vencer, revocadas o no. El login con un correo repetido en varios tenants entra en la fila del `auth_subject` que verificó el proveedor, y con ninguna o más de una falla cerrado. La base impone dos invariantes (0056): `guard_last_owner` (un tenant conserva al menos un dueño activo; candado por tenant que resuelve la carrera de dos bajas concurrentes; en REPEATABLE READ falla cerrado con 40001) y `guard_session_active_user` (una sesión nace solo para un usuario activo de su tenant; cierra la carrera con un login concurrente). Quién administra, la auto-desactivación y el alta sin invitación: `docs/decisiones/WP-C24.md`.

#### Reservas de stock (WP-C18b, `0041_stock_reservations_runtime.sql`)

Desde 0010 `stock_reservations` solo exigía tenant para todo: cualquier sesión del tenant agotaba el disponible de una variante, o deshacía una promesa a un cliente, sin permiso alguno. Desde 0041, una política por comando (nunca `FOR ALL`), combinada con `tenant_isolation` (RESTRICTIVE):

| Comando | Quién                                                                                                             |
| ------- | ----------------------------------------------------------------------------------------------------------------- |
| SELECT  | tenant (el disponible lo ve todo el tenant, 0022)                                                                 |
| INSERT  | el permiso del `reason` de la reserva, abajo                                                                      |
| UPDATE  | el mismo permiso sobre la fila; o la audiencia `system` (el job), si la reserva está sin liberar y queda liberada |
| DELETE  | nadie: una reserva liberada o vencida conserva su fila                                                            |

| `reason`                            | Permiso                                              |
| ----------------------------------- | ---------------------------------------------------- |
| `checkout`, `order_pending_payment` | `sales.order:write`                                  |
| `decant_hold`                       | `inventory.decant:plan` o `inventory.decant:execute` |
| `deposit_hold`, `manual_hold`       | nadie, todavía                                       |

La función `app.can_write_stock_reservation(reason)` falla cerrado: un `reason` sin rama (`deposit_hold`, `manual_hold`, o uno que se agregue al enum) se rechaza hasta mapearlo a propósito. WP-C20 NO la agregó: la retención por seña (`deposit_hold`) es WP-C20e y la del personal (`manual_hold`) no tiene WP; quien las introduzca agrega su rama en una migración. **El storefront (audiencia `customer`) tampoco escribe reservas:** el checkout (WP-G11) necesita una política propia o una función `SECURITY DEFINER` acotada, no un permiso prestado.

**El job de liberación corre como `joda_api` con audiencia `system`**, que no tiene sesión de staff ni, por lo tanto, ningún permiso (`has_permission` exige staff). Por eso la política de UPDATE le abre UNA cosa: la audiencia se lee del ajuste directamente (`current_setting('app.audience', true) = 'system'`; `app.current_audience()` castea a `actor_audience` sin calificar y falla con el `search_path` de la API) y `USING` exige `released_at IS NULL` y `WITH CHECK` exige `released_at IS NOT NULL`: no inserta, no borra y no toca una ya liberada (esta rama no la reactiva). **No limita qué otras columnas cambia el mismo UPDATE** (ver abajo). La audiencia `system` la fija solo `withTenantTx`, desde una sesión resuelta (`sessionContextAudit.test.ts`).

**La función de los tenants con reservas vencidas** (`app.tenants_with_expired_reservations(p_as_of)`): `SECURITY DEFINER`, `search_path = app, pg_temp`, `REVOKE` de `PUBLIC` y `GRANT` solo a `joda_api`. Devuelve `SETOF uuid`: el id de cada tenant con al menos una reserva sin liberar vencida a `p_as_of`, y nada más (ni cantidades, ni variantes, ni pedidos). **Rechaza (42501) dentro del contexto de un tenant**: lista a todos, y una petición de un tenant no tiene por qué saber cuáles tienen reservas vencidas; solo el job la llama, antes de fijar un tenant. Invariantes 162 a 165.

**Lo que la política no impide**, anotado como WP-B21: que una sesión con el permiso reescriba `qty` o `expires_at` de una reserva suya, o la «reactive» poniendo `released_at` en `NULL` (RN-RES-04 lo da por regla de servicio, no de base); que la rama `system` cambie `qty` o `expires_at` en el mismo UPDATE que libera (la política mira `released_at`, no qué otra columna se toca: `SET qty = 5` sin liberar se rechaza porque `released_at` sigue nulo, y `SET qty = 5, released_at = now()` pasa); y que cualquier sesión del tenant escriba `tenants.reservation_ttl_hours` (la política `tenant_self` de 0014 es `FOR ALL` y sin permiso). Un trigger de invariante (solo `released_at` pasa de nulo a no nulo, una vez) cierra lo de las reservas. **WP-B21 debe fusionarse antes de exponer el TTL por la API (WP-C18e).**

**Nunca `FOR ALL` en una política de permiso.** Un `FOR ALL` permisivo también cubre `SELECT`: quien puede escribir leería la tabla entera aunque no tenga el permiso de leer. El invariante 92 lo verifica.

**Solo audiencia `staff`.** `has_permission` exige una sesión de staff viva (WP-B13), así que un contexto `system` o `customer` no escribe en estas cinco tablas. Hoy ningún código lo necesita; el día que un webhook de pago tenga que registrar una seña, necesita una política propia o una función `SECURITY DEFINER` acotada, no un permiso prestado. Ese camino sigue sin definirse: WP-C20 (señas) no lo fijó a propósito y queda en WP-G13 (webhooks de pago), que define qué evento verificado registra una seña antes de abrir la puerta (decisión provisional de C20).

#### Roles, permisos de rol y asignaciones (WP-B11c, `0033_write_permissions_roles.sql`)

Quien escribe estas tablas se da permisos: si bastara con el tenant, B11 entero se anularía con un `INSERT` en `role_permissions`. Desde 0033, en `roles`, `role_permissions` y `staff_user_roles`, INSERT, UPDATE y DELETE exigen `settings.user:write`, una política por comando.

| Tabla              | INSERT                                            | UPDATE                  | DELETE                |
| ------------------ | ------------------------------------------------- | ----------------------- | --------------------- |
| `roles`            | `settings.user:write`, y la fila no es de sistema | `settings.user:write`   | `settings.user:write` |
| `role_permissions` | `settings.user:write`, y el rol no es de sistema  | ídem (origen y destino) | ídem                  |
| `staff_user_roles` | `settings.user:write`                             | `settings.user:write`   | `settings.user:write` |

**La lectura no cambia: sigue por tenant.** La API lee `role_permissions` y `staff_user_roles` como `joda_api`, bajo RLS, para resolver los permisos de cada sesión (`getGrantedPermissionCodes`), y el vendedor no tiene `settings.user:read`. Exigirlo para leer rompería el login de todos. Por eso la trampa de la lectura de arriba no aplica: quien escribe estas tablas siempre puede leerlas. El invariante 104 verifica las dos mitades: la escritura exige el permiso, la lectura no.

**Los roles de sistema (`is_system`) no se borran ni se renombran, por nadie.** `trg_system_roles_guard` rechaza (`23514`) borrar un rol de sistema, cambiarle el `name` o el `code`, y cambiar la marca `is_system` en cualquier sentido; la política de INSERT exige `NOT is_system`. Es un trigger y no una política porque «por nadie» incluye al superusuario y a `service_role`, que eluden RLS. Sin él, quien pudiera borrar roles borraría el de dueño. Lee solo `OLD` y `NEW` y no es `SECURITY DEFINER` (invariante 29). Detalle en `docs/data-model.md` §4.7.

**Los permisos de un rol de sistema no se modifican desde la API.** `role_permissions` de un rol `is_system` no admite INSERT, UPDATE ni DELETE por `joda_api`: las tres políticas exigen, además del permiso, que el rol no sea de sistema (el UPDATE, en la fila de origen y en la de destino, para que no se mueva un permiso hacia uno). Esos permisos son la matriz de §2.1 y se cambian por el seed, que corre como superusuario. Sin esto, el dueño se vaciaba su propio rol con un `DELETE` y quedaba tan bloqueado como si lo hubiera borrado. Es solo RLS: el ETL (`service_role`) y el seed la eluden. El invariante 113 lo verifica por el texto de las políticas y `write_permissions.test.ts`, por comportamiento.

**El catálogo `permissions` lo carga el seed, no la API.** `joda_api` no tiene INSERT, UPDATE ni DELETE sobre él (`REVOKE` de 0033); conserva SELECT. Como no tiene RLS ni `tenant_id` (es global, 0014), el único freno era el privilegio: un `DELETE` de un vendedor del tenant A borraba por cascada las `role_permissions` de todos los tenants. El invariante 111 lo verifica, incluidos los privilegios de columna y los heredados de PUBLIC.

**La asignación del rol de dueño (cerrado en WP-C24).** Quien tiene `settings.user:write` podía borrar la fila de `staff_user_roles` del dueño: el rol estaba protegido como fila y como matriz, pero no su asignación. Desde `0056` la base impone la regla del último dueño (`guard_last_owner`, §3.1): un tenant conserva al menos un dueño activo, también frente a dos peticiones concurrentes.

**`settings.user:write` equivale a ser dueño, con un tope (WP-C24).** La inmutabilidad de los roles de sistema protege la matriz del seed, no limita ese permiso en la base: quien lo tiene sin ser dueño puede, escribiendo directo con `joda_api`, asignarse el rol de dueño o fabricar un rol con todos los permisos (lo probó la revisión cruzada de B11b/c/d, 2026-10-07). La API lo frena en la capa de servicio (`modules/settings/service.ts`, con los permisos de la sesión): nadie concede, a través de un rol, un permiso que no tiene (tampoco reactivando a quien ya lo tiene en sus roles); solo un dueño asigna el rol de dueño o asigna, quita o desactiva a un dueño; y la pantalla de roles advierte que otorgar `settings.user:write` equivale a ser dueño. El tope no está en la base: quien escriba SQL como `joda_api` con ese permiso sigue sin tenerlo (decisión de WP-C24, `docs/decisiones/WP-C24.md`; llevarlo a la base es [WP-C24g](wp/WP-C24g.md)).

#### El ledger, las líneas de órdenes, las recepciones y el borrado de pedidos (WP-B11d, `0034_write_permissions_children_ledger.sql`)

B11 puso permiso en las cabeceras y dejó sin él a lo que cuelga de ellas y al ledger: como vendedor funcionaban un `UPDATE purchase_order_lines SET unit_price_minor = 1`, un `INSERT` de tipo `adjustment` de +5 sobre un lote y borrar una venta (que desengancha la seña); y las líneas de una orden se leían sin permiso, precios de compra incluidos. Desde 0034, una política por comando (nunca `FOR ALL`). El SELECT sigue por tenant salvo en `purchase_order_lines`, que exige `market.purchase_order:read`.

| Tabla                  | SELECT                       | INSERT                                                         | UPDATE                                                 | DELETE                                                         |
| ---------------------- | ---------------------------- | -------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| `inventory_movements`  | `inventory.stock:read`       | según `movement_type`, ver abajo                               | nadie (ledger append-only)                             | nadie (ledger append-only)                                     |
| `purchase_order_lines` | `market.purchase_order:read` | `market.purchase_order:write`, y la orden padre en **`draft`** | `market.purchase_order:write`, `:approve` o `:receive` | `market.purchase_order:write`, y la orden padre en **`draft`** |
| `goods_receipts`       | tenant                       | `market.purchase_order:read` o `:receive`                      | `market.purchase_order:receive`                        | nadie (se cancela con su estado)                               |
| `goods_receipt_lines`  | tenant                       | `market.purchase_order:read` o `:receive`                      | `market.purchase_order:receive`                        | nadie                                                          |
| `sale_orders`          | tenant                       | solo tenant (ver «Lo que el WP no cierra»)                     | solo tenant                                            | `sales.order:write`, y **solo en `draft`**                     |

**El permiso del movimiento depende de su `movement_type`**, que es lo único que distingue qué operación hace quien escribe:

| `movement_type`                                                          | Permiso                         |
| ------------------------------------------------------------------------ | ------------------------------- |
| `sale`                                                                   | `sales.order:write`             |
| `adjustment`                                                             | `inventory.stock:adjust`        |
| `decant_consumption`, `decant_yield`, `bom_consumption`, `waste`         | `inventory.decant:execute`      |
| `transfer_in`, `transfer_out`                                            | `inventory.decant:execute`      |
| `purchase_receipt`                                                       | `market.purchase_order:receive` |
| `return_in` (devolución de un cliente)                                   | `sales.order:refund`            |
| `return_out` (devolución a un proveedor: es compras y genera un crédito) | `market.purchase_order:write`   |

Decisiones de José (2026-10-01): `return_out` va con compras, no con ventas; y los `transfer_*` con `inventory.decant:execute`. Como no se distinguen por `movement_type` sino por `reference_type` (texto libre), un `CHECK` impone que en un `transfer_*` valga solo `lot_separation` o `lot_opening` y que no sea NULL. El día que exista otro tipo de transferencia, se agrega a propósito; el CHECK aplica también al ETL (`service_role` elude RLS, no los CHECK). Un `movement_type` nuevo que no figure en la política se rechaza hasta mapearlo, y el invariante 114 falla para obligar a decidirlo.

**Las líneas de una orden se agregan y se quitan solo con la orden en `draft`** (decisión de José, 2026-10-02, a partir de la revisión cruzada). Es la misma premisa que la política de DELETE de la orden («nunca enviada», sostenida por `trg_po_no_return_to_draft`): sin ella, quien tenía `:write` borraba las líneas de una orden enviada y la dejaba vacía. El UPDATE queda abierto en cualquier estado porque la recepción actualiza `qty_received`; si el precio o la cantidad pedida pueden cambiar después de enviar, lo decide WP-C15. El `EXISTS` lee la orden bajo RLS, así que quien escribe líneas tiene que poder leer la orden.

**Un pedido en `draft` se borra; uno confirmado, no.** La política de DELETE lee `draft` como «nunca confirmada», y la sostiene `trg_so_no_return_to_draft` (se entra a `draft` solo desde `draft`; ADR-026, `docs/data-model.md` §4.6, guarda 4): sin ella, un `UPDATE` a `draft` y un `DELETE` borraban una venta cobrada.

**Una seña enganchada a un pedido impide borrarlo.** `customer_deposits.sale_order_id` pasa de `ON DELETE SET NULL` a `RESTRICT` (decisión de José, 2026-10-02): una seña existe antes del cobro, así que un borrador puede tener una enganchada, y borrarlo la desenganchaba en silencio. Con RESTRICT hay que desvincularla a propósito, y la API traduce el `23503` a un mensaje que lo dice (`CONFLICT_ORDER_HAS_DEPOSIT`, `errorMapper.ts`).

**La trampa de la lectura.** No aplica a las tablas cuyo SELECT es por tenant: ni `INSERT ... RETURNING` ni `UPDATE ... WHERE` dependen de otro permiso. **Sí aplica a `purchase_order_lines`**, cuya lectura exige `market.purchase_order:read`: quien escribe líneas sin poder leerlas recibe 42501 en el `INSERT` (el `EXISTS` lee la orden) y cero filas en un `UPDATE` o `DELETE` con `WHERE`. El invariante 94 la verifica para los roles sembrados, con la excepción registrada del depósito (`:receive` sin `:read`): desde 0034 ya no ve las líneas de la orden que recibe, y cómo recibe sin ver precios es de WP-C15. **Desde 0037 aplica también a `inventory_movements`** (ver «El costo del ledger», abajo): el SELECT del ledger ya no es por tenant.

**Lo que el WP no cierra, cada uno con su destino en `docs/backlog.md`.** (1) INSERT y UPDATE de `sale_orders` y las demás tablas de la venta (`sale_order_lines`, `payments`, ...) siguen solo por tenant, y un contexto `system` (el webhook que confirma un pago) no inserta los movimientos `sale` de esa confirmación, porque `has_permission` exige staff: necesita el camino definido de WP-G13. (2) ~~`movement_cost_allocations`, las capas de costo de cada salida, sigue solo por tenant en INSERT: WP-B11e.~~ Cerrado por WP-B11e (`0039`): el INSERT de las capas exige el permiso del movimiento y que el movimiento sea de la transacción (ver «Las capas de costo», abajo). (3) ~~La lectura de `goods_receipt_lines` (precio unitario y flete prorrateado) sigue por tenant: WP-C15.~~ Cerrado por WP-C15 (`0050`): `goods_receipts` y `goods_receipt_lines` se leen con `market.purchase_order:read` o `:receive`; el vendedor no tiene ninguno.

**La condición que hace que esta capa exista de verdad:**

| Rol             | Uso                              | `BYPASSRLS`           |
| --------------- | -------------------------------- | --------------------- |
| `joda_api`      | Runtime de la API                | **No**                |
| `joda_readonly` | Catálogo público                 | **No**                |
| `service_role`  | Migraciones y ETL, solo desde CI | Sí — nunca en runtime |

Si la API usara `service_role` o el dueño de las tablas, RLS **no se evaluaría** y toda la capa sería decorativa. Además, `joda_api` no tiene `UPDATE` ni `DELETE` sobre `inventory_movements`, `movement_cost_allocations`, `audit_log` ni `fiscal_events`.

**Verificado:** conectado como `joda_api`, sin `tenant_id` en contexto → cero filas; con otro tenant → cero filas; `UPDATE` sobre el libro → `permission denied`.

**Provisión de la credencial de runtime (WP-C02).** `apps/api` se conecta exclusivamente con `DATABASE_URL_API` (ver `.env.example`) — nunca con `DATABASE_URL`, que queda reservada a migraciones y ETL (el equivalente local de `service_role`). Sin `DATABASE_URL_API` el proceso no arranca: se valida con Zod al inicio (`apps/api/src/config/env.ts`), sin fallback a ninguna otra variable. Además, antes de aceptar tráfico, `apps/api` corre `SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user` (`apps/api/src/db/client.ts`, `assertRlsNotBypassed`) y aborta el arranque si devuelve `true` — la red que atrapa a `DATABASE_URL_API` apuntando por error al owner de las tablas o a un superusuario. La password de desarrollo la fija `packages/db/seed/0002_seed_joda_api_credential.sql`; en producción sale del gestor de secretos.

**Una línea de orden no cambia de orden (`0036_purchase_order_line_no_reparent.sql`, revisión cruzada de B11d).** El INSERT y el DELETE de líneas exigen la orden padre en `draft`, pero la política de UPDATE queda abierta (la recepción actualiza `qty_received`) y no puede comparar `OLD` con `NEW`: un `UPDATE` de `purchase_order_id` mandaba la línea a otra orden y vaciaba una enviada, o le agregaba una. `trg_po_line_no_reparent` lo rechaza para todo rol (`23514`); el detalle está en `docs/data-model.md` §4.6, guarda 5. Invariantes 126 y 127.

**El costo del ledger (`0037_read_permission_ledger_costs.sql`, WP-B11f).** Decisión de José (2026-10-07): el vendedor no obtiene `inventory_movements.total_cost_pyg` por ninguna vía, ni por la API ni leyendo la base. Hasta 0036 el costo de un lote (`inventory_lots`) y el de una línea de OC (`purchase_order_lines`) exigían permiso, pero el ledger y sus capas de costo se leían por tenant: como vendedor, `SELECT total_cost_pyg FROM app.inventory_movements` devolvía el costo de cada movimiento (el de un frasco, 1.496.500, en la base del smoke). **El alcance de B11f es el ledger y sus capas de costo;** las recepciones (`goods_receipts` y `goods_receipt_lines`) quedan pendientes en WP-C15 (ver abajo). Mismo mecanismo que las otras dos, sin inventar otro (con `(SELECT app.has_permission(...))` y no la función suelta: el ledger es la tabla de alto volumen, y suelta se evalúa fila por fila, 3,2 s contra 84 ms con 100.000 movimientos):

| Tabla                       | SELECT                 | INSERT                                    | UPDATE y DELETE            |
| --------------------------- | ---------------------- | ----------------------------------------- | -------------------------- |
| `inventory_movements`       | `inventory.stock:read` | según `movement_type` (0034)              | nadie (ledger append-only) |
| `movement_cost_allocations` | `inventory.stock:read` | el permiso del movimiento (0039, WP-B11e) | nadie (ledger append-only) |

- **Las capas también.** La suma de `movement_cost_allocations.total_cost_pyg` por movimiento es el `total_cost_pyg` del movimiento (trigger de 0009): dejarlas por tenant era el rodeo. Traen además `unit_cost_pyg`, el costo unitario de cada lote consumido.
- **La tabla entera, no la columna.** RLS decide por fila, y `joda_api` es un solo rol para todas las sesiones de la API: un `REVOKE SELECT (total_cost_pyg)` dejaría ciego también a quien debe verlo. Si el vendedor necesita cantidades de un movimiento, se le expone una proyección de la API sin `totalCostPyg`; hoy ningún procedimiento la pide (el kardex, `lot.history` y `serial.history`, exige `inventory.stock:read`).
- **Los disparadores no se ven afectados, pero uno hablaba de más.** Los que leen el ledger o sus capas son `SECURITY DEFINER` desde 0018: la verificación de que las capas cuadran con el movimiento no depende de quién escribe. Su mensaje, en cambio, traía el costo del movimiento (`asignado=X declarado=Y`), y como el INSERT de las capas es solo por tenant y la FK no evalúa RLS, el vendedor lo leía en un movimiento ajeno insertando una capa de 1. Desde 0037 los montos van solo con `inventory.stock:read`; el invariante 131 lo verifica. Quedaba la igualdad (una capa pasaba solo si su total era el del movimiento), que cerró WP-B11e (0039): la capa ya no se puede atar a un movimiento ajeno.
- **La trampa de la lectura es real para el vendedor.** Escribe un movimiento `sale` con `sales.order:write` y no puede leerlo, así que su `INSERT … RETURNING` (el que emite el `create` de Prisma) recibe 42501. Lo registra **sin `RETURNING`**, y toma el id para sus capas con `currval(pg_get_serial_sequence('app.inventory_movements', 'id'))` (no `lastval()`: dentro del INSERT de la capa devuelve la identidad de la propia capa). Se descartó dejar que el SELECT admita las filas `sale` de quien puede escribirlas, como sugería la fila de B11f: son las filas que traen el costo de lo que el vendedor vendió. Los otros roles sembrados que escriben movimientos (dueño, encargado, depósito) tienen `inventory.stock:read` y no tienen la trampa; el invariante 129 lo verifica, con la excepción registrada del vendedor, y el 130 que el vendedor siga sin ese permiso.
- **Lo que no cierra, con su destino en `docs/backlog.md`.** (1) ~~WP-C19 hereda la forma de escribir del vendedor (SQL crudo, sin `RETURNING`) y tiene que decidir con qué sesión elige la capa de costo.~~ Resuelto en `0042` (ver «Vender sin leer lotes», abajo). (2) ~~WP-B11e: una política de INSERT de las capas que consulte `inventory_movements` corre bajo RLS y no ve el movimiento del vendedor; y es el lugar de atar la capa a un movimiento que quien la escribe creó en esa transacción.~~ Resuelto en `0039` (ver «Las capas de costo», abajo). (3) ~~**WP-B11g, decisión de diseño:** el mismo costo vive en columnas que RLS no esconde y que el vendedor lee: `sale_orders.cogs_pyg`, `sale_order_lines.cogs_pyg` y los snapshots de `audit_log`, `idempotency_keys` y `unposted_events`.~~ Resuelto en `0053` (ver «El COGS y los snapshots de costo fuera del alcance del vendedor», abajo). (4) **La raíz del costo, pendiente en C15 (decisión de José, 2026-10-08):** `goods_receipt_lines` (precio unitario y flete prorrateado) y `goods_receipts` se leen por tenant, y con ellos se reconstruye el costo de una recepción. No se cierran en este PR sino en la parte de DB de WP-C15, con lectura `market.purchase_order:read` o `:receive`; el vendedor no tiene ninguno. Hasta entonces, «el vendedor no obtiene el costo» vale para el ledger y sus capas de costo, no para sus orígenes. (5) **WP-B11h:** `journal_lines` se lee y se escribe por tenant, a diferencia de `journal_entries`; plazo escrito por José: antes de habilitar cualquier regla de posteo (H01) y siempre antes del cutover. (6) El rechazo del disparador sin cifras vale para toda sesión sin `inventory.stock:read`, también el ETL o un `psql` sin contexto de staff: al depurar un descuadre los montos se consultan en el ledger.

#### Las capas de costo (`0039_decant_plan_lots_and_cost_layer_permission.sql`, WP-B11e)

Decisión de José (2026-10-02), a partir de la revisión cruzada de B11d. Hasta 0037 el INSERT de `movement_cost_allocations` era solo por tenant: como vendedor se registraba una capa sobre un movimiento que el vendedor no puede escribir, y sin cifras en el mensaje del disparador quedaba la igualdad (una capa sobre un movimiento ajeno sin capas pasaba si su total era el costo exacto: un oráculo del costo que el vendedor no puede leer). Desde 0039 la política de INSERT es `app.can_allocate_cost_to_movement(movement_id)`, que exige **dos cosas**:

1. **El mismo permiso que el `movement_type` del movimiento al que la capa pertenece**, con el mapeo de la tabla de arriba (B11d): quien no puede insertar un `adjustment` no puede registrarle capas, y quien puede insertar un `sale` sí. Un `movement_type` nuevo que no figure en la función se rechaza hasta mapearlo (falla cerrado; el invariante 149 obliga a decidirlo).
2. **Que el movimiento lo haya creado esta transacción.** El movimiento y sus capas son un solo acto, y el cuadre es una constraint diferida que se verifica al `COMMIT` de la transacción que los escribió; ningún flujo legítimo agrega capas a un movimiento de otra. Esto cierra la prueba por igualdad: no hay a qué apuntar una capa. La función lo sabe por el `xmin` de la fila del movimiento (`xmin = pg_current_xact_id()::xid`), sin agregar una columna al ledger.

- **Por qué una función.** La política tiene que saber el `movement_type` de `movement_id`, y desde 0037 el vendedor no ve el movimiento que acaba de insertar: un `EXISTS` sobre `inventory_movements` correría bajo RLS y rechazaría su INSERT. La función es `SECURITY DEFINER`, `search_path = app, pg_temp`, no escribe nada, devuelve un booleano, filtra por el tenant de la sesión y falla cerrado (`ELSE false`). Para un movimiento ajeno, uno que no existe, uno de otro tenant o uno de otra transacción la respuesta es la misma, y el rechazo del INSERT es el mismo `42501` genérico: no distingue.
- **VOLATILE a propósito.** Una función `STABLE` lee con el snapshot de la sentencia que la llama y no vería un movimiento insertado por un CTE de esa misma sentencia; la volátil sí.
- **Límite conocido, que falla cerrado: los savepoints.** Un movimiento insertado **dentro** de un `SAVEPOINT` lleva el id de la subtransacción en su `xmin`, y la función compara con el de la transacción: no coincide, ni siquiera tras un `RELEASE`, y sus capas se rechazan aunque las inserte el mismo bloque. **La regla para quien use savepoints: el movimiento se inserta fuera de todo savepoint;** uno abierto después de insertarlo no afecta a sus capas (lo fijan las tres pruebas de `write_permissions.test.ts` (dentro del savepoint, tras un `RELEASE` y con el savepoint abierto después)). Tampoco sirve un bloque PL/pgSQL con `EXCEPTION` (es un savepoint): por eso los invariantes 148 y 149 de `invariants.sql` leen el texto de la política y de la función y el comportamiento lo prueba `write_permissions.test.ts`, que usa transacciones reales. `withTenantTx` y Prisma no abren savepoints en una transacción interactiva.
- **Límite aceptado: la vuelta del contador.** `xmin` es de 32 bits y `pg_current_xact_id()::xid` lo trunca; las filas congeladas conservan su `xmin` original. Una transacción cuyo id coincida módulo 2^32 con el de un movimiento viejo podría atarle una capa, siempre con el permiso del tipo y el tenant correctos. Hacen falta más de 4.290 millones de transacciones entre las dos.
- **Quién la ejecuta.** Revocada de `PUBLIC` y concedida solo a `joda_api`, como `has_permission` para la API. Las cargas masivas (ETL, `service_role`) eluden RLS y no pasan por esta política.
- **Qué probó WP-B11e**, como `joda_api` y con la forma de cada rol (el vendedor y el que solo escribe compras, sin `RETURNING` y con `currval`; el resto, con `RETURNING`, que es la de Prisma): por cada `movement_type` del mapeo, el rol con el permiso registra el movimiento y su capa en la misma transacción y cuadran al cierre, y el vecino más plausible no la registra aunque el movimiento sea de su transacción; ni el dueño agrega una capa a un movimiento de otra transacción (recepción sin capas, o con capas); un movimiento inexistente se rechaza igual que uno ajeno; un movimiento del tenant vecino, creado en esta misma transacción, no sirve a una capa del tenant real (lo rechaza la función y no la FK); el CTE funciona; un movimiento dentro de un savepoint falla cerrado, también tras un `RELEASE`, y uno insertado antes de abrirlo no.

#### El COGS y los snapshots de costo fuera del alcance del vendedor (WP-B11g, `0053`)

Decisión de José (2026-12-02): el COGS sale de la venta a una tabla propia que se lee con `sales.cogs:read` (solo `owner` y `manager`). Y el pedido de José al implementarlo: que el depósito no lea los precios de una recepción contabilizada, de lo que este WP cierra solo el documento (ver «Lo que no cierra»). Lo que cambia en la capa 1:

| Tabla                         | SELECT                                                         | INSERT                                                                                                        | UPDATE / DELETE              |
| ----------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `sale_cogs_entries`           | audiencia `staff` y `sales.cogs:read`                          | `confirm` con `sales.order:write`, `decant` con `inventory.decant:execute`, `refund` con `sales.order:refund` | nadie (sin privilegio)       |
| `audit_log`                   | `settings.audit:read` (solo `owner`)                           | tenant                                                                                                        | nadie (sin privilegio, 0010) |
| `idempotency_keys`            | la fila es del usuario de la sesión (`created_by`)             | ídem                                                                                                          | nadie                        |
| `unposted_events`             | `accounting.journal:read`                                      | tenant (WP-C20d)                                                                                              | tenant (WP-C20d)             |
| `goods_receipts` y sus líneas | `market.purchase_order:read`, o `:receive` si no está `posted` | sin cambio (0050)                                                                                             | sin cambio (0050)            |

- **El COGS son filas que solo se agregan**, y el de una línea es su suma: quien lo escribe sin leerlo (el vendedor al confirmar, el depósito al ejecutar un decant) lo registra sin `RETURNING` (`insertSaleCogsEntries`), la misma excepción que el movimiento `sale` (0037). Un CHECK ata el signo al origen y una FK compuesta ata la línea a su pedido. `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` se copiaron a la tabla y quedaron fijos en cero (contract: WP-B11i).
- **El COGS no se reescribe**: además de no tener UPDATE ni DELETE, `trg_sale_cogs_immutable` (`guard_append_only`) frena al dueño de la tabla, como en `inventory_movements` y `audit_log`. La fila `backfill` no la inserta nadie: solo la migración.
- **La API escribe la auditoría y la bandeja sin `RETURNING`** (`createMany`): quien audita o deja un hecho contable no siempre los lee. La clave de idempotencia sí se lee: es la de quien repite la petición. Las claves anteriores a `0053` (`created_by` nulo) y las de otro usuario no las lee nadie; repetir una choca con el UNIQUE, se revierte el efecto y el cliente recibe `409 CONFLICT_DUPLICATE`, sin doble efecto. Para el WP del checkout: un flujo sin usuario (checkout anónimo, `created_by` nulo) no podría releer su propia clave.
- **Lo que prueba:** `cost_visibility.test.ts`, como `joda_api` con los roles sembrados: el vendedor no obtiene un costo de ninguna de esas tablas ni de las del ledger, y un barrido de toda tabla y vista legible no encuentra los costos sembrados; el mismo barrido con el depósito encuentra costos solo en `inventory_lots` e `inventory_movements`, las excepciones conocidas de WP-B11k, y ve solo su borrador de recepción; dueño y encargado, los controles positivos. Invariantes 248 y 265 a 277 (el 277 lista las funciones SECURITY DEFINER que devuelven costos, con su lista de excepciones).
- **Lo que no cierra:**
  - **El depósito lee el precio de lo recibido** por `inventory.stock:read`: las columnas de costo del lote (`unit_cost_minor`, `currency`, `fx_rate_to_pyg`, `unit_landed_cost_pyg`, `landed_cost_pyg`) cruzadas con la recepción por `goods_receipt_line_id`, el `total_cost_pyg` del ledger, las capas de `movement_cost_allocations` y el `cogs` que le devuelve la ejecución de un decant (`ExecuteDecantDialog`). WP-B11k, decisión de José.
  - **El vendedor lee el costo de los lotes que vende**: `app.list_sale_allocation_lots` (0042, SECURITY DEFINER, con `sales.order:write`) devuelve `unit_landed_cost_pyg`, que la API usa para costear el movimiento `sale`. WP-B11l.
  - La base no comprueba que el COGS de una línea coincida con sus capas de costo (WP-B11j).
  - `journal_lines` se sigue leyendo y escribiendo por tenant (WP-B11h).

#### Vender sin leer lotes (H1 de WP-C13 aplicado a la venta; WP-C19, `0042`)

Confirmar el pago elige de qué lotes sale la mercadería (RN-LOT-05) y a qué costo (RN-COS-04): necesita el saldo, la recepción y el costo unitario de cada lote, y el `vendedor` no tiene `inventory.stock:read`. Mismo problema y misma salida que planificar un decant: la función `SECURITY DEFINER` `app.list_sale_allocation_lots(variantes)` (`docs/data-model.md` §4.11), con el chequeo de `sales.order:write` adentro, que falla cerrado, devuelve solo lo que la elección necesita y **toma el bloqueo de los lotes** (el vendedor no podría). Reglas de la API que la acompañan:

- **El costo no sale de la API.** Ni en la respuesta de `sales.order.confirm`, ni en un mensaje de error, ni en `audit_log.after`, ni en `idempotency_keys.response`. Hay una prueba de cada una. Desde `0053` (WP-B11g) el vendedor tampoco lee esas dos tablas: ver «El COGS y los snapshots de costo fuera del alcance del vendedor», arriba.
- **El movimiento `sale` y su capa se escriben sin `RETURNING`** y con `currval(pg_get_serial_sequence('app.inventory_movements', 'id'))` (0037), y **fuera de todo `SAVEPOINT`** (0039): `insertSaleMovementWithLayer`.
- **`sales.order:write` basta para vender; un pedido con un decant bajo pedido exige además `inventory.decant:plan`.** `sales.order:write` es el permiso del movimiento `sale` (0034), de las reservas `order_pending_payment` (0041) y de `list_sale_allocation_lots`. La línea de un decant crea su orden de fraccionamiento en la misma transacción (`createPlannedWorkOrder`), y eso pide `inventory.decant:plan` (`list_decant_plan_lots`, 0039; las reservas `decant_hold`, 0041). Quien tiene solo `sales.order:write` confirma los pedidos sin decants; con un decant en el pedido, `sales.order.confirm` responde 403 antes de escribir nada (comprueba `app.has_permission('inventory.decant:plan')` al empezar) y el pedido no cambia. El `vendedor` tiene los dos por seed. No se suma ningún permiso ni se debilita ninguno.
- **El COGS, en `sale_cogs_entries` (WP-B11g, `0053`).** Una fila `confirm` por línea con costo, escrita sin `RETURNING` (`insertSaleCogsEntries`): el vendedor la registra y no la lee (`sales.cogs:read`). `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` quedan fijos en cero por CHECK hasta su contract (WP-B11i).

#### Elegir el cliente y el reloj sin leer inventario (WP-E08c)

Quien arma el pedido elige el cliente con `sales.customer.search` y la unidad serializada con `sales.serial.available`, los dos con `sales.order:write` (el `vendedor` no tiene `inventory.stock:read`, que es el de `inventory.serial.list`). Sus esquemas son propios (`saleCustomerOptionSchema`, `saleSerialUnitOptionSchema`, `.strict()`): ni lote, ni costo, ni estado, ni correo o teléfono del cliente, con su prueba de claves prohibidas. Sin ningún permiso de `sales.order`, 404; con solo `sales.order:read`, 403 (§9.2 de api-conventions). Lo que no cierra: `customers` sigue legible por tenant en la base (WP-B25) y `serialized_units` también (WP-C21h cierra solo sus escrituras; su lectura queda anotada en WP-B25); la barrera es la capa 2. El pedido trae `customerName`: si una política futura oculta el cliente, el pedido sale con `customerId` y sin nombre, y el admin lo muestra como «Cliente (sin datos visibles)», no como «Mostrador». Las bitácoras registran la ruta de cada petición sin el query string (§9): el texto buscado no queda en el log. Decisiones provisionales en `docs/decisiones/WP-E08c.md`.

#### Órdenes de fraccionamiento (WP-B18c, `0046`)

`decant_work_orders` ya no es de cualquier staff del tenant: la capa 1 (RLS) repite lo que la API pide en la capa 2. INSERT con `inventory.decant:execute`, o con `inventory.decant:plan` si la orden nace `pending` y sin ejecutor, fecha ni merma real; UPDATE con `execute`, o con `plan` solo para llevar una orden `pending`/`in_progress` a `cancelled` (la cancelación, manual o por la cascada de cancelar una venta, lleva `plan`: WP-C13c); sin DELETE; SELECT por tenant y solo para la audiencia `staff` (decisión provisional: sin `inventory.stock:read`, porque el vendedor planifica y `INSERT ... RETURNING` evalúa la lectura; antes era `true` y un `customer` leía las órdenes). Los permisos y las rutas de la API no cambian. Una política no limita columnas: congelarlas es WP-B22. Detalle en `docs/data-model.md` 4.16; invariantes 223 a 231.

#### Señas (WP-C20, `0044`)

`sales.deposit.{list,byId,create,applyToOrder,unlink,refund}` (RF-VTA-07, RF-VTA-08). La seña es un PASIVO (RN-SEN-01): la API no genera ingreso ni asiento, deja el hecho (`deposit.received`, `deposit.applied`, `deposit.refunded`) en `unposted_events` con su motivo (`rule_disabled`, `rule_missing` o `error` si la regla está encendida y todavía no hay motor, WP-H01).

- **Leer `accounting.deposit:read`; registrar, aplicar y desvincular `accounting.deposit:write`** (el vendedor tiene los dos). **Devolver una seña exige LOS DOS permisos: `sales.order:refund` (el router) y `accounting.deposit:write` (el servicio)**, decisión provisional de C20: la capa 1 (0030) acepta el UPDATE de `refunded_pyg` con `deposit:write`, y devolver plata es más sensible que registrarla. Hoy son dueño y encargado; el vendedor recibe 403 (mismo módulo `sales.order`), quien no tiene nada de ese módulo, 404.
- **`customer_deposit_applications` ya no es de cualquier staff del tenant** (0044): SELECT pide `accounting.deposit:read`, INSERT pide `accounting.deposit:write`, y UPDATE y DELETE no tienen política (una aplicación no se edita ni se borra; deshacerla es WP-C20c/C21c). Antes solo tenía la política de tenant.
- **Lo que la base sostiene** (invariantes 202 a 216): la aplicación vincula una seña y un pedido del mismo cliente (un pedido sin cliente no recibe señas) y lo aplicado a un pedido no supera su total; `applied_pyg` es la suma de las aplicaciones al COMMIT; una seña no cambia de monto, cliente ni tenant, y `refunded_pyg` no baja; un pedido con señas aplicadas no pasa a `cancelled` ni a `refunded`; una aplicación no entra en un pedido cancelado ni de otro tenant que el de la sesión.
- **Orden de bloqueo (RN-RES-07):** el pedido (`FOR UPDATE`) y después la seña. `confirm` y `refund` de C19/C21 bloquean el pedido y no tocan señas; devolver una seña bloquea solo la seña. Ningún camino toma la seña y después el pedido; el trigger de aplicación vuelve a tomar el pedido ya bloqueado.
- **Idempotency-Key** (opcional) en registrar, aplicar y devolver. Auditoría en la misma transacción (`sales.deposit.*`), con el motivo de la devolución.
- **Anular una venta (C21) exige además `accounting.deposit:read`:** la guarda de aplicaciones de seña lee bajo RLS y quien no las ve las contaría en cero. Sin él, 403 antes de escribir; y la base rechaza igual pasar a `refunded` con aplicaciones (0044). **Cancelar** un pedido sin poder leer señas responde 409 `CONFLICT_ORDER_HAS_DEPOSIT_APPLICATIONS` (el rechazo de la base se traduce).
- **Desvincular** una seña vale para un pedido en `draft` o `cancelled` (sin mover dinero: la seña vuelve a quedar libre).
- **Pendiente:** el camino de un webhook o del storefront (audiencia `system`/`customer`) para registrar una seña: WP-G13. `unposted_events` se lee con `accounting.journal:read` desde `0053` (WP-B11g); su escritura y `posting_rules` siguen con solo la política de tenant (cualquier staff las escribe): WP-C20d.

#### Anular una venta (WP-C21, `0043`)

`sales.order.refund` devuelve el inventario con un movimiento `return_in` por cada salida del pedido (RN-VTA-03). Reglas de la API que lo acompañan:

- **Permiso `sales.order:refund`** (dueño y encargado por seed), el mismo de la política de INSERT de `return_in` (0034) y de sus capas (0039). El vendedor, que tiene `sales.order:write` del mismo módulo, recibe 403 (`docs/api-conventions.md` §9.2); quien no tiene nada del módulo, 404.
- **Leer lo que se revierte exige además `inventory.stock:read` y `accounting.journal:read`** (el ledger, sus capas y los asientos del pedido): el dueño y el encargado los tienen. Sin ellos la lectura vendría vacía y la anulación parecería no tener nada que revertir, así que el servicio responde 403 antes de escribir. No se suma ningún permiso ni se abre ninguna lectura al vendedor.
- **Con `RETURNING`.** A diferencia del `sale` del vendedor, quien anula lee el ledger, así que el movimiento y sus capas se escriben en UNA sentencia con CTE, sin savepoint (0039): `app.can_allocate_cost_to_movement` es VOLATILE y ve el movimiento que acaba de insertar el CTE.
- **El costo no sale de la API.** Ni en la respuesta, ni en un error, ni en `audit_log.after` (`movementsReversed`, `costLayers`, `serialUnitsReturned`), ni en `idempotency_keys.response`. Hay una prueba de cada una.

#### Planificar un decant sin leer lotes (H1 de WP-C13; decisión de José, 2026-10-07; implementado por WP-B18, `0039`)

**El problema.** `lots_read` exige `inventory.stock:read`, que incluye los costos de lote (§2). El `vendedor` no lo tiene, así que bajo RLS no ve ningún lote, y planificar un decant al vender (`createPlannedWorkOrder`, que C19 llama dentro de su transacción de confirmación) necesita leer el granel candidato. Sin una salida, el vendedor recibía un `CONFLICT_NO_BULK_AVAILABLE` que decía «abrí un frasco» aunque el granel existía.

**La decisión.** No se afloja `lots_read` ni se le da `inventory.stock:read` al vendedor. Se agrega el permiso `inventory.decant:plan` (§2) y los lotes candidatos se leen por una función `SECURITY DEFINER` acotada. La implementa WP-B18 (serie B, antes de C19; `docs/backlog.md`, «Decisiones de José sobre H1, H3 y E07») en `0039_decant_plan_lots_and_cost_layer_permission.sql`: `app.list_decant_plan_lots(p_variant_id uuid)` devuelve `TABLE(lot_id uuid, available app.qty, opened_at timestamptz)`.

**Qué tiene que cumplir la función:**

- **`search_path` fijo y nombres calificados**: `SET search_path = app, pg_temp` con todo calificado, el patrón de `0017` y `0018`. En una `SECURITY DEFINER`, `pg_temp` se busca primero si no se lo fija.
- **El chequeo de permiso va adentro**: `app.has_permission('inventory.decant:plan')` dentro de la función. Que la API llame antes a `requirePermission` (capa 2) no alcanza: la función es la que le abre a `joda_api` una lectura que la política le cierra, y no puede depender de que quien la llame se acuerde.
- **Falla cerrado.** Sin el permiso, sin sesión de staff o sin tenant en el contexto, rechaza con un error; no devuelve cero filas. Un vacío es indistinguible de «no hay granel», que es el engaño de H1.
- **Filtra por el tenant de la sesión** (`app.current_tenant_id()`): con `SECURITY DEFINER` la función ve las filas de todos los tenants.
- **Devuelve solo `lot_id`, la cantidad disponible y la fecha de apertura.** Ningún costo (`unit_landed_cost`, `unit_cost`), proveedor ni fecha de recepción. Entrega candidatos; elegir cuál usa la orden sigue siendo del dominio (`planDecant`).
- **Se revoca de `PUBLIC` y se concede solo a `joda_api`**, como `find_staff_login_by_email` en `0011`.
- **La dependencia operativa de B09 (`0018`)**: la función lee `inventory_lots` por encima de `lots_read`, así que su dueño tiene que eludir RLS, y la migración lo declara como lo hacen las de `0018`.

**Lo que la especificación dejaba abierto, y WP-B18 decidió con la migración** (C19 lo usa; si se resolviera recién en C19, C19 volvería a necesitar esquema):

- **El parámetro y los filtros.** El parámetro es la variante de los lotes (`p_variant_id`), y **el estado lo decide el tipo de esa variante, no quien llama**: una variante `bulk` devuelve sus lotes `open_for_decant` con saldo (lo que hace `listOpenBulkLots`, `repository.ts`), por `opened_at` y luego `id`; cualquier otra devuelve sus lotes `available` con saldo (lo que hace `listSupplyLots`). La función no sirve para listar lotes en cuarentena, dañados ni agotados. Una variante que no existe en el tenant de la sesión se rechaza (`P0002`), y un parámetro nulo también (`22004`): un vacío ahí también engañaría.
- **El `LotSnapshot` de `plan`.** `planDecant` lee del lote `status`, `variantType`, `uom` y `available`, y nada más: `unitCost` está en el tipo pero no entra en el cálculo. El estado lo garantiza el filtro de la función (`open_for_decant` para el granel, `available` para un insumo), y `variantType` y `uom` salen de la **variante**, que el vendedor sí lee (`catalog.product:read`). C19 tipa la entrada de `planDecant` como un `Pick` del `LotSnapshot` sin `unitCost`, así que el costo no existe en la memoria de la petición del vendedor.
- **Los insumos del BOM.** La misma función, una llamada por componente: mismo contrato, y la suma de lo disponible la hace `plan`. Ningún costo por esa vía.
- **El `sourceLotId` del vendedor.** No lo puede pasar: elegir un lote concreto exige verlo, y ver un lote es `inventory.stock:read` (`findLotWithVariant` bajo `lots_read` da 404 sin él, como hoy). Que el servidor elija entre los candidatos es lo que la función permite; elegir uno a mano sigue siendo del administrador. No se agrega ninguna función de «mirar un lote» para el vendedor.

**Las respuestas tampoco muestran costos.** Ni la respuesta de `plan` ni la lectura de la orden por el vendedor exponen costos, lotes con costo ni totales. Son un esquema propio en `packages/contracts`, distinto del administrativo (la regla de `.claude/rules/contracts.md`, no el mismo con campos opcionales), y un **test de contrato** verifica que no filtra las claves prohibidas (`cost`, `landed`, `supplier`, `margin`, `fx_rate`). Hoy no existe un procedimiento donde el vendedor lea la orden (`inventory.decant.list` exige `inventory.stock:read`), y `adminDecantWorkOrderSchema` no tiene claves de costo: la exigencia vale para la respuesta de `plan` y para el procedimiento de lectura que C19 agregue, si lo agrega.

**Qué no cambia.** `lots_read` sigue exigiendo `inventory.stock:read`; el `vendedor` sigue sin leer `inventory_lots`; ejecutar la orden sigue exigiendo `inventory.decant:execute` (la política de `inventory_movements` de B11d); la función no escribe nada.

**Una orden activa por línea de venta (H3; decisión de José, 2026-10-08).** `decant_work_orders` guarda la línea de venta (`sale_order_line_id`) y un índice único parcial `WHERE status <> 'cancelled'` impide una segunda orden activa para la misma línea; cancelar permite replanificar. La `Idempotency-Key` de `plan` sigue siendo opcional y solo sirve para reintentos: no puede garantizar «una orden por línea», porque la elige el cliente. Es un invariante de la base y lo agregó WP-B18 (`0039`); que `plan` reciba la línea y traduzca la violación (`23505`, `decant_wo_one_active_per_line`) a un 409 es de C19. La columna es **nullable** (C13b planifica decants para stock, sin venta; un NULL no choca en un índice único) y su FK es compuesta, `(sale_order_line_id, tenant_id)` (0023). Que la línea sea del `sale_order_id` de la misma orden lo impone la base desde `0045` (FK compuesta `(sale_order_line_id, sale_order_id, tenant_id)` y un CHECK; WP-C13c y WP-B18b, `docs/data-model.md` 4.14).

**Qué probó WP-B18**, como `joda_api` y no como superusuario (`invariants.sql` 137 a 147 y `decant_plan_lots.test.ts`): el vendedor, sin `inventory.stock:read`, obtiene `lot_id`, disponible y apertura de su tenant, y nada más; una sesión sin `inventory.decant:plan`, con una audiencia que no es staff, sin sesión o sin tenant recibe el rechazo y no un vacío; el dueño de otro tenant no obtiene lotes ajenos; una sombra en `pg_temp` no cambia el resultado ni otorga el permiso; el storefront (`joda_readonly`) no la ejecuta; y el índice rechaza una segunda orden activa para la misma línea y admite una nueva después de cancelar la anterior. Lo que falta, la respuesta de `plan` sin claves de costo, lo comprueba C19 por la API.

### 3.2 Capa 2 — Middleware

```ts
export const requirePermission =
  (...required: PermissionCode[]) =>
  async (req: Request, reply: Reply) => {
    const s = req.session;
    if (!s || s.audience !== "staff") return reply.code(404).send();
    const granted = await permissionCache.get(s.userId);
    if (!required.every((p) => granted.has(p))) return reply.code(404).send();
  };
```

**404, no 403.** Un 403 confirma la existencia del endpoint.

**Los permisos no van en el token.** El token lleva `userId`, `tenantId`, `sessionId`, `audience`. Los permisos se resuelven en el servidor con caché en Redis, TTL 60 s: revocar un rol tiene efecto en un minuto, no cuando expire el token.

### 3.3 Capa 3 — Servicio

Reglas que dependen del recurso concreto y no se pueden expresar como permiso estático:

- Un `vendedor` solo anula ventas propias del día en curso.
- Ajustes de inventario por encima de un umbral de valor requieren `manager`.
- Cerrar un período contable requiere que no haya eventos sin postear.
- **`catalog.product:publish` es el permiso de lo que la tienda muestra, y no siempre lo declara el procedimiento.** Publicar y despublicar un producto, mostrar u ocultar una variante y **mostrar u ocultar una categoría** lo exigen, y `catalog.category.update` solo declara `catalog.product:write`: el servicio pide además `publish` cuando el pedido cambia `isVisible` (renombrar o mover sigue siendo `write`; RN-CAT-05, WP-C08k, decisión de José del 2026-10-12). Activar un producto que ya tiene `published_at` también lo exige, y **archivar** uno publicado también (RN-CAT-07, WP-C08y: lo saca de la tienda); reactivar un archivado, que vuelve sin publicar, solo pide `write` (RN-CAT-04, WP-C08q).

### 3.4 Frontend

```tsx
<Can perform="accounting.cashbox:read">
  <ResumenCaja />
</Can>
```

```tsx
{
  path: 'contabilidad',
  loader: requirePermissionLoader('accounting.cashbox:read'),
  lazy: () => import('./modules/contabilidad/routes'),
}
```

**Esto es experiencia de usuario, no seguridad.** Cualquiera puede editar el estado de React y renderizar la pantalla de caja. Lo que no puede es obtener los datos: la petición sale igual y la API responde 404.

`lazy()` además evita descargar el código del módulo.

> Si alguna vez una pantalla protegida solo por `<Can>` muestra datos reales, el bug está en la API.

---

## 4. Sesiones

### 4.1 Cookies

```
__Host-joda_a
  HttpOnly · Secure · SameSite=Strict · Path=/ · sin Domain (scope al host exacto)
```

El prefijo `__Host-` impide que un subdominio comprometido sobrescriba la cookie.

```
__Host-joda_csrf
  Secure · SameSite=Strict · Path=/ · sin Domain · legible por JavaScript (sin HttpOnly)
```

El token CSRF de doble envío (§5, WP-C26): 256 bits aleatorios que la API deja cuando la petición no trae uno válido, en toda respuesta de `/trpc` (lecturas incluidas: el admin lo recibe con `auth.session.current` al arrancar) y en el rechazo de una escritura fuera de tRPC. Las lecturas fuera de `/trpc` no lo emiten. Toda petición que no sea `GET`/`HEAD`/`OPTIONS` —las mutaciones de tRPC, incluidos login y segundo factor, y la subida de medios— repite el valor en la cabecera `X-CSRF-Token`; la API compara ambos en tiempo constante y, si faltan o difieren, responde 403 `FORBIDDEN_CSRF` antes de resolver la sesión. Las mutaciones de tRPC se validan en `createContext` (`apps/api/src/trpc/context.ts`) y el resto de las rutas en un gancho de Fastify (`modules/auth/csrf.ts`). Decisiones: `docs/decisiones/WP-C26.md`.

**El diseño exige que el admin y la API compartan origen.** El admin lee el token con `document.cookie`, y una cookie `__Host-` es del host exacto que la emitió: si la API se publica en otro host (p. ej. `api.jodaparfums.com`), el admin no la ve y toda escritura falla con 403. En producción, `/trpc` y `/media/products` se reenvían desde el host del admin hacia la API, como ya hace el proxy de Vite en desarrollo (ADR pendiente de topología, `docs/wp/notas-bloque-F.md`; lo verifica WP-F02).

### 4.2 Tokens

- **Acceso:** 15 min, en memoria del servidor de sesión. Nunca en `localStorage`.
- **Refresco:** rotativo. Cada uso emite uno nuevo e invalida el anterior.
- **Detección de reúso:** si reaparece un refresco ya consumido, se invalida **toda la familia de tokens** de esa sesión y se fuerza reautenticación. Es la señal de que alguien copió un token.

### 4.3 Segundo factor

Obligatorio para personal. TOTP. Un usuario sin segundo factor inscripto puede autenticarse pero solo accede a la pantalla de inscripción.

**El desafío se repite en cada sesión nueva, no solo la primera vez.** Un usuario ya inscripto que inicia sesión no queda automáticamente habilitado: la sesión nace igual de restringida (solo puede llamar a `auth.mfa.verify`) hasta presentar un código válido. Si no fuera así, el segundo factor dejaría de tener efecto después de la primera inscripción — cualquiera con la contraseña entraría para siempre sin él. Implementado en WP-C04: `staff_sessions.mfa_verified_at` guarda el momento en que ESA sesión (no el usuario en general) satisfizo el desafío.

---

## 5. Protección de entrada

| Vector                  | Mitigación                                                                                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inyección SQL           | Prisma parametriza. `$queryRawUnsafe` prohibido por regla de lint que falla el build. SQL crudo solo con `Prisma.sql` y marcadores.                                                                                                |
| Asignación masiva       | Zod `.strict()` en toda entrada. Rechaza campos no declarados.                                                                                                                                                                     |
| XSS                     | React escapa por defecto. `dangerouslySetInnerHTML` prohibido; contenido enriquecido pasa por sanitizador. CSP con nonce.                                                                                                          |
| CSRF                    | Cookies `SameSite` + token de doble envío en mutaciones del admin.                                                                                                                                                                 |
| Carga de archivos       | Validación por **bytes mágicos**, no por `Content-Type`. Reprocesamiento con `sharp` (elimina metadatos y cargas útiles embebidas). Nombre por hash. Límite de tamaño y dimensiones. Servidos desde dominio distinto al del admin. |
| Fuerza bruta            | Límite de tasa + retardo progresivo. Bloqueo temporal a los 10 intentos.                                                                                                                                                           |
| Enumeración de usuarios | Mensaje idéntico para usuario inexistente y contraseña incorrecta. Tiempo de respuesta constante.                                                                                                                                  |
| Recorrido de rutas      | Ninguna ruta de archivo se construye con entrada del usuario.                                                                                                                                                                      |
| SSRF                    | No hay endpoints que descarguen URLs provistas por el usuario. Si se agregan, lista blanca de dominios.                                                                                                                            |

### 5.1 Cabeceras

```
Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-...'; ...
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: geolocation=(), camera=(), microphone=()
```

---

## 6. Datos de pago

**El número de tarjeta no entra al sistema.** Checkout hospedado o iframe del proveedor: el dato viaja del navegador del cliente al proveedor sin pasar por el servidor, el dominio ni las bitácoras de JODA.

Se almacenan `card_last4` y `card_brand`, que no son datos de tarjeta bajo las normas de la industria.

**Lista negra en el registrador de bitácoras**, aplicada centralmente y no en cada llamada:

```ts
const REDACT = ["card", "pan", "cvv", "cvc", "token", "authorization", "password", "secret"];
```

**Verificación de webhooks:** validar firma del proveedor antes de procesar, y confirmar el monto contra la API del proveedor antes de dar una venta por pagada. Un webhook es una notificación, no una autorización.

---

## 7. Auditoría

`audit_log` es append-only e inmutable, y ni la API puede borrarla.

Registran: toda mutación de inventario, contabilidad, compras, precios, permisos y configuración fiscal.

Campos: `actor_id`, `audience`, `action`, `entity`, `entity_id`, `before`, `after`, `ip`, `user_agent`, `request_id`, `occurred_at`.

`action` usa el mismo nombre que el procedimiento tRPC, para poder cruzar bitácora con métricas.

---

## 8. Secretos

- Nunca en el repositorio. `.env` en `.gitignore`, con `.env.example` documentando las variables sin valores.
- Validados con Zod al arrancar: **si falta una variable, el proceso no levanta.** Fallar en el arranque es infinitamente preferible a fallar en la primera venta.
- Rotación de credenciales de base y de proveedores cada 12 meses, o inmediata ante sospecha.
- La credencial elevada de base (`service_role`) vive únicamente en los secretos de integración continua.

---

## 9. Datos personales

- Se recoge el mínimo: nombre, contacto, dirección de envío, documento cuando la facturación lo exige.
- No se almacenan datos de tarjeta, ni preferencias sensibles, ni historial de navegación asociado a la identidad.
- Un cliente puede solicitar la eliminación de su cuenta: se anonimizan sus datos personales conservando los registros contables y fiscales, que tienen obligación legal de retención.
- Las bitácoras no contienen datos personales más allá del identificador del actor.
- El log de cada petición de la API registra la ruta **sin el query string** (`apps/api/src/requestLog.ts`, WP-E08c): una consulta de tRPC viaja por GET con su entrada en `?input=…`, y una búsqueda de clientes llevaría ahí un nombre o un documento. `requestLog.test.ts` falla si el texto buscado aparece en el log.
- Desde WP-C25 la misma bitácora la usan el servidor de medios y todas las rutas (`apps/api/src/requestLog.ts`, `errorLog.ts`, `logRedaction.ts`). Lo que garantiza, y cómo: **(1)** el mensaje de cada línea se calcula antes de que pino lo arme (gancho `logMethod`): sin query string en ninguna ruta que aparezca en el texto, y, cuando la llamada trae un error (`log.warn({ err })`, `log.error(error)`, el `error.message` que pasa Fastify), el mensaje es el saneado, no el crudo; cubre las vías de `reply.js` y del `LogController` de Fastify que escriben la URL cruda. **(2)** Los errores se registran con una lista cerrada de campos: de un error de la base, el tipo, el SQLSTATE, la restricción y la traza, **nunca el mensaje ni `detail`**, que llevan el valor de la fila. **(3)** Toda clave cuyo nombre, en minúsculas, contiene `cookie`, `authorization`, `csrf`, `password`, `passwd`, `secret`, `token`, `otp`, `apikey`, `api-key`, `api_key`, `sessionid`, `session_id`, `credential`, `privatekey` o `private_key` (y las exactas `code`, la del TOTP, y `pin`) sale tachada en cualquier nivel de objetos y arreglos. **(4)** La línea de la petición no lleva la IP de origen (`audit_log` sí, §7). Cada línea lleva `requestId` (un UUID que genera siempre el servidor, el mismo de `audit_log.request_id` y de la cabecera `x-request-id` de la respuesta) y, con sesión, `actorId` y `tenantId`. **Lo que no cubre:** las vinculaciones de un logger hijo (`log.child({…})`) no pasan por la tachadura; un texto libre solo se sanea si la ruta empieza con `/`, con un tope de largo (el saneado es lineal: una regex cuadrática dejaba a la API sin atender con una URL de miles de barras); Node imprime en stderr el mensaje crudo de un error no capturado (y el proceso termina) fuera de este logger; los objetos que no son planos se dejan a sus serializadores (`req`, `res`, `err`). Quien registra algo nuevo sigue siendo responsable de no pasar datos personales. `observability.test.ts`, `observability.integration.test.ts` y `errorLog.test.ts` lo comprueban.

---

## 10. Lista de verificación para revisión de código

Antes de aprobar un PR que toque estas áreas:

- [ ] ¿Todo procedimiento nuevo declara su permiso en `meta`?
- [ ] ¿La transacción establece el contexto de sesión antes de la primera consulta, con el tercer parámetro en `true`?
- [ ] ¿Se usa `joda_api` y no una credencial elevada?
- [ ] ¿Toda tabla nueva tiene `tenant_id` y su política de aislamiento?
- [ ] ¿El DTO público excluye costos, proveedores, márgenes y cantidades exactas de stock?
- [ ] ¿La mutación irreversible acepta clave de idempotencia?
- [ ] ¿Los errores mostrados al usuario están en español y no filtran detalles internos?
- [ ] ¿Se registró la operación en la bitácora de auditoría, dentro de la misma transacción?
- [ ] ¿Hay algún secreto, token o dato personal en un `console.log` olvidado?

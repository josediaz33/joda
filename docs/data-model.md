# Modelo de Datos

Referencia del esquema. La verdad ejecutable está en `packages/db/migrations/`; este documento explica **por qué** está así.

Estado: validado contra PostgreSQL 16 — 63 tablas, 106 `CHECK`, 166 claves foráneas, 165 índices, 62 tablas con RLS (todas salvo `permissions`, catálogo global — ver WP-B08), 78/78 invariantes verificados.

---

## 1. Convenciones

| Aspecto         | Regla                                                                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Esquema         | Todo en `app`. Las vistas públicas en `public`.                                                                                                |
| Identificadores | `uuid` con `gen_random_uuid()`, salvo tablas de alto volumen que usan `bigint` identity (`inventory_movements`, `journal_lines`, `audit_log`). |
| Nombres         | Inglés, `snake_case`, tablas en plural.                                                                                                        |
| Aislamiento     | `tenant_id uuid NOT NULL` en toda tabla de negocio. Sin excepciones.                                                                           |
| Dinero          | Dominio `pyg` (bigint). Moneda extranjera: `minor_amount` + `currency_code` + `fx_rate`.                                                       |
| Cantidades      | Dominio `qty` = `numeric(14,3)`. Tres decimales para mililitros.                                                                               |
| Fechas          | `timestamptz` siempre. Almacenamiento en UTC.                                                                                                  |
| Enums           | Tipos nativos de PostgreSQL, no tablas de catálogo, cuando el conjunto es cerrado y lo conoce el código.                                       |
| Auditoría       | `created_at`, `updated_at` en entidades mutables. Las append-only solo `occurred_at`.                                                          |

**"Toda tabla de negocio" incluye las tablas de unión y de líneas**, aunque el tenant se pueda derivar del padre por FK. Las comprobaciones de integridad referencial de Postgres corren con privilegio interno y NO evalúan RLS, así que una FK al padre no protege nada. El bucle de `0010_security_rls.sql` habilita RLS donde existe la columna `tenant_id`: una tabla sin esa columna queda desprotegida en silencio. Es lo que pasó con 25 tablas hasta WP-B08 (§7 y §11 de `packages/db/README.md` tienen el detalle completo).

---

## 2. Mapa por módulo

```
IDENTIDAD              tenants · staff_users · customers · customer_addresses
                       permissions · roles · role_permissions · staff_user_roles
                       audit_log · idempotency_keys

CATÁLOGO               brands · categories · tags
                       products · perfume_details · watch_details · accessory_details
                       product_categories · product_tags
                       product_variants · bom_components
                       media · product_media

INVENTARIO             inventory_lots · serialized_units
                       inventory_movements · movement_cost_allocations
                       inventory_balances · stock_reservations
                       decant_work_orders

COMPRAS / MARKET       suppliers · supplier_contacts
                       purchase_orders · purchase_order_lines · purchase_order_transitions
                       goods_receipts · goods_receipt_lines
                       sourcing_scenarios · sourcing_scenario_lines

VENTAS                 sales_channels · channel_listings
                       sale_orders · sale_order_lines · sale_order_transitions
                       sale_cogs_entries
                       shipments · payments · payment_events
                       customer_deposits · customer_deposit_applications
                       returns · return_items

CONTABILIDAD           chart_of_accounts · accounting_periods
                       cash_sessions · cash_movements (congelada, 0057)
                       financial_accounts · account_movements · account_balances
                       journal_entries · journal_lines
                       posting_rules · unposted_events

FISCAL                 fiscal_config · fiscal_documents
                       fiscal_document_lines · fiscal_events
```

---

## 3. Relaciones centrales

### 3.1 Producto y sus verticales

```
                        products
                   (kind, UNIQUE(id, kind))
                            │
        ┌───────────────────┼───────────────────┐
        │                   │                   │
 perfume_details      watch_details      accessory_details
 FK (product_id,      FK (product_id,    FK (product_id,
     kind='perfume')      kind='watch')      kind='accessory')
```

La FK compuesta es lo que impide que un reloj tenga detalles de perfume. Cada tabla de detalle declara `kind` con `DEFAULT` y `CHECK` de valor fijo, y referencia `products (id, kind)`.

**Navegación separada del comportamiento:**

```
products ──< product_categories >── categories (árbol, path materializado)
products ──< product_tags       >── tags
```

`product_categories` lleva un índice único parcial `WHERE is_primary` que garantiza exactamente una categoría primaria por producto.

### 3.2 Variantes y BOM

```
products ──< product_variants
                   │  variant_type: sealed | bulk | decant | unit | supply | tester
                   │  production_mode: stocked | made_to_order
                   │  source_variant_id ──┐  (de qué granel se sirve)
                   │                      │
                   └──< bom_components >──┘  (qué insumos consume)
```

### 3.3 Inventario

```
product_variants ──< inventory_lots ──┬──< inventory_movements ──< movement_cost_allocations
                          │           │                                (capas de costo)
                          │           ├──── inventory_balances  (1:1, proyección)
                          │           │
                          │           └──< serialized_units
                          │
                          └──── parent_lot_id (autoreferencia: lote del que se derivó)

product_variants ──< stock_reservations   (separadas del ledger)

inventory_lots ──< decant_work_orders >── product_variants
                          │
                          ├── sale_order_id
                          └── sale_order_line_id   (nullable; una orden activa por línea, WP-B18)
```

**`inventory_balances` la escriben solo los triggers.** `init_lot_balance` y `project_lot_balance` son `SECURITY DEFINER`; `joda_api` solo tiene SELECT (WP-B09b, `0024_revoke_balances_write.sql`, invariante 74). Un saldo equivocado se corrige con un movimiento de ajuste, nunca editando la proyección.

**La autoreferencia `parent_lot_id` significa "lote del que se derivó"**, y es lo que modela la apertura de frasco. Se distinguen dos casos por el tipo de variante del hijo:

- **Apertura** (sellado → granel): el lote de granel apunta al lote sellado del que salió, con el costo de UNA unidad del sellado heredado íntegro (RN-LOT-02).
- **Separación** (sellado → sellado): al abrir un frasco de un lote de varias unidades, la unidad que se abre nace como un lote propio de una unidad que apunta al lote original (caso borde 21, WP-C11).

No hay una columna que diga cuál es cuál: el tipo de la variante del hijo lo dice.

**Del granel a la compra son dos saltos.** Al abrir un frasco de un lote de varias unidades, el granel apunta al lote de una unidad separado, y ese al lote original. Para llegar a la recepción, el proveedor y el costo de compra hay que seguir `parent_lot_id` hasta el lote que no tiene padre: solo ese conserva `goods_receipt_line_id`. El lote de una unidad que nace de la separación lo deja en NULL a propósito, para no contar la misma recepción dos veces. Con un lote de una unidad, la apertura es directa y hay un solo salto.

**`unit_cost_minor` es el costo de compra por unidad de medida del lote** (con su `currency` y `fx_rate_to_pyg`): por frasco en un sellado, por ml en un granel, el mismo criterio que `unit_landed_cost_pyg`. Al abrir un frasco, el granel lleva el del frasco dividido por el volumen nominal (RN-LOT-02, paso 3), redondeado con la regla de `money.ts`. **El costo de la mercadería vendida sale SIEMPRE de los campos en guaraníes** (`landed_cost_pyg`, `unit_landed_cost_pyg` y las capas de costo). `unit_cost_minor` es informativo y nunca se usa para calcular costos.

**`reference_type` de los movimientos de la apertura** (WP-C11): `lot_separation` en los dos movimientos de la separación (`reference_id` = el lote de una unidad que nace) y `lot_opening` en los dos de la apertura (`reference_id` = el lote sellado que se abre, también en la entrada al granel, no el id del granel).

**`reference_type` del alta de un lote sellado por ajuste** (WP-C11b, caso borde 22): `lot_restoration` en el `adjustment` positivo que repone el frasco de una apertura errónea, con `reference_id` = el lote sellado abierto que se corrige. **La guarda «no reponer dos veces el mismo frasco» depende de él**: suma los `adjustment` con ese `reference_type` y ese `reference_id` (hoy lo protege el bloqueo del lote abierto; un índice único parcial sería la defensa en profundidad, WP-B24). **Excepción de linaje:** el lote repuesto nace sin `parent_lot_id` ni `goods_receipt_line_id` (no "deriva" de otro: es mercadería que el sistema había dado por abierta), así que al proveedor y a la recepción solo se llega por el `reference_id` de su movimiento hacia el lote abierto, y de ahí por `parent_lot_id`. Enlazarlo con `parent_lot_id` queda descartado a propósito (decisión provisional de C11b): el padre significa «del que se derivó» y mezclaría este caso con la separación.

**`reference_type` de la merma del fondo no recuperable** (WP-C13e): `lot_depletion` en el `waste` que cierra un granel (RN-LOT-04), con `reference_id` = el lote. No usa `decant_work_order` a propósito: el COGS de una orden es la suma de los movimientos que la referencian (RN-FRA-04) y el fondo no es del decant. Sin CHECK en la base: es una convención de la API.

**`reference_type` de los movimientos de una ejecución de fraccionamiento** (WP-C13): `decant_work_order` en los `decant_consumption`, `waste` y `bom_consumption` de una orden, con `reference_id` = la orden. `decant_work_orders` no guarda el costo: el COGS del decant es la suma de los movimientos que la referencian (RN-FRA-04). Una merma real de 0 no genera movimiento (el ledger no admite `qty = 0`), y la nota de un insumo opcional que faltó (caso borde 4) va en el movimiento `decant_consumption`, porque la orden no tiene columna de nota.

### 3.4 Flujo de compra

```
suppliers ──< purchase_orders ──< purchase_order_lines
                    │                      │
                    │                      │
                    └──< goods_receipts ──< goods_receipt_lines ──> inventory_lots
                                                                          │
                                                                          └──> inventory_movements
```

La recepción es entidad propia: una orden puede llegar en varias tandas con fletes distintos.

### 3.5 Flujo de venta

```
customers ──< sale_orders ──< sale_order_lines ──> serialized_units
                  │                    │
                  │                    ├──> product_variants
                  │                    └──< sale_cogs_entries   (COGS: filas que solo se agregan)
                  ├──< payments ──< payment_events   (UNIQUE provider+external_event_id)
                  ├──< shipments
                  ├──< returns ──< return_items
                  ├──< fiscal_documents ──< fiscal_document_lines
                  └──< customer_deposit_applications >── customer_deposits
```

El COGS de una línea es la suma de sus filas de `sale_cogs_entries` (`confirm`, `decant`, `refund`, `backfill`) y el del pedido, la de sus líneas (WP-B11g, `0053`). `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` quedan fijos en cero hasta su contract (WP-B11i).

### 3.6 Contabilidad

```
chart_of_accounts (árbol) ──< journal_lines >── journal_entries >── accounting_periods
                                                       │
posting_rules ─────────────────────────────────────────┤
                                                       │
unposted_events ───────────────────────────────────────┘
```

`journal_entries.source_type` + `source_id` traza cada asiento al hecho económico que lo originó.

---

## 4. Catálogo de invariantes

Los 18 originales verificados en `packages/db/tests/invariants.sql` (el archivo tiene hoy 260: los de WP-C03 en adelante no están en esta tabla). **Agregar un invariante nuevo obliga a agregar su test.**

| #   | Invariante                                        | Mecanismo                                                              |
| --- | ------------------------------------------------- | ---------------------------------------------------------------------- |
| 1   | El libro de inventario no se edita                | Trigger `BEFORE UPDATE`                                                |
| 2   | El libro de inventario no se borra                | Trigger `BEFORE DELETE` + `REVOKE` a `joda_api`                        |
| 3   | El saldo de un lote nunca es negativo             | `CHECK (on_hand >= 0)` en la proyección                                |
| 4   | El signo del movimiento coincide con su tipo      | `CHECK` compuesto por `movement_type`                                  |
| 5   | La unidad del movimiento coincide con la del lote | Trigger `BEFORE INSERT`                                                |
| 6   | Un frasco abierto no se vende sellado             | Trigger `BEFORE INSERT` (desde WP-B08c, ningún movimiento)             |
| 7   | Todo asiento cuadra                               | Constraint trigger **diferida**                                        |
| 8   | Una línea contable es débito o crédito, no ambos  | `CHECK`                                                                |
| 9   | Un asiento contabilizado no se modifica           | Triggers sobre líneas y asiento (0020): solo `draft` cambia            |
| 10  | Una notificación de pago no se procesa dos veces  | `UNIQUE (provider, external_event_id)`                                 |
| 11  | Un producto no tiene detalles de otra vertical    | FK compuesta `(product_id, kind)`                                      |
| 12  | Una seña no se sobre-aplica                       | `CHECK (applied + refunded <= amount)`                                 |
| 13  | Las capas de costo cuadran con el movimiento      | Constraint trigger diferida                                            |
| 14  | Una nota de crédito referencia un documento       | `CHECK` condicional por `doc_type`                                     |
| 15  | Un documento aprobado tiene código de control     | `CHECK` condicional por `status`                                       |
| 16  | El total del pedido es consistente                | `CHECK (total = subtotal − descuento + envío)`                         |
| 17  | Una variante bajo pedido declara su granel        | `CHECK (production_mode = 'stocked' OR source_variant_id IS NOT NULL)` |
| 18  | La bitácora de auditoría no se borra              | Trigger `BEFORE UPDATE OR DELETE`                                      |

### 4.1 Por qué algunas constraints son diferidas

`trg_journal_balanced` y `trg_cost_allocation_matches` se validan al `COMMIT`, no en cada fila. Las líneas de un asiento se insertan de a una: validar inmediatamente rechazaría la primera línea siempre.

```sql
CREATE CONSTRAINT TRIGGER trg_journal_balanced
  AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.assert_entry_balanced();
```

Para testearlas hay que forzar la evaluación: `SET CONSTRAINTS app.trg_journal_balanced IMMEDIATE;`

### 4.2 Todo trigger que impone un invariante falla cerrado

**Si no puede leer lo que necesita para decidir, rechaza.** Nunca compara contra un valor que podría ser NULL por falta de visibilidad. Se escribe con `IF NOT FOUND THEN RAISE`, no con una comparación que se evalúe a falso:

```sql
-- MAL: si RLS oculta el asiento, v_status queda NULL, la comparación da
-- NULL (no TRUE) y el trigger deja pasar.
SELECT status INTO v_status FROM app.journal_entries WHERE id = ...;
IF v_status = 'posted' THEN RAISE ...; END IF;

-- BIEN: no encontrar el asiento es motivo de rechazo.
SELECT status INTO v_status FROM app.journal_entries WHERE id = ...;
IF NOT FOUND THEN RAISE ...; END IF;
IF v_status = 'posted' THEN RAISE ...; END IF;
```

No es hipotético. WP-B10 hizo que `journal_entries` exija `accounting.journal:read` para leer. `guard_posted_journal` corría con los permisos de quien edita, y un vendedor sin ese permiso pudo editar y borrar líneas de un asiento contabilizado. Corregido en `0017_guard_posted_journal_fail_closed.sql`.

Además, una función que impone un invariante verifica integridad, no expone datos: va `SECURITY DEFINER` con `SET search_path = app, pg_temp` (`pg_temp` al final, nombres calificados con `app.`). Si una tabla referenciada tiene `tenant_id`, la función verifica que coincida con el de la fila que dispara el trigger: como `SECURITY DEFINER` ve todos los tenants y una FK no evalúa RLS, nadie más lo haría.

Desde WP-B09 (`0018_invariant_triggers_security_definer.sql`) toda función de disparador de `app.*` sigue este patrón. Los invariantes 28–30 lo verifican de forma estructural: toda función de disparador tiene `search_path = app, pg_temp`; toda es `SECURITY DEFINER` salvo `set_updated_at`, `guard_append_only`, `guard_po_no_return_to_draft` (§4.5), `guard_system_roles` (§4.7) y `guard_so_no_return_to_draft` (§4.6), que no leen ninguna tabla; y el dueño de toda función `SECURITY DEFINER` elude RLS. Ese último es una dependencia operativa. `SECURITY DEFINER` corre como el rol que ejecutó la migración, y si ese rol no es superusuario ni `BYPASSRLS`, `FORCE ROW LEVEL SECURITY` lo filtra igual que a `joda_api`.

**Ningún trigger depende de que otro haya corrido antes.** Los `BEFORE INSERT` de una tabla se ejecutan en orden alfabético, y un trigger que rechaza primero puede ocultar que el siguiente falla abierto. Pasó con `assert_sealed_lot_not_open`: desde WP-B01 dejaba vender como sellado un frasco abierto cuando no veía el lote, y no se notaba porque `trg_movement_uom` corría antes y rechazaba. Por eso cada función hace su propia búsqueda con su propio `IF NOT FOUND`. Los invariantes 33 y 34 deshabilitan los demás triggers y prueban cada función por separado.

### 4.3 Toda FK entre tablas con `tenant_id` incluye `tenant_id`

**Una FK no evalúa RLS.** Verifica que la fila apuntada exista, no que sea del mismo tenant. Hasta WP-B08c, un staff creaba un lote propio con la variante de otro tenant.

Desde `0023_cross_tenant_fks.sql`, cada FK entre dos tablas con `tenant_id` es compuesta: `(col, tenant_id) REFERENCES destino (id, tenant_id)`. La tabla destino lleva `UNIQUE (id, tenant_id)`, redundante con la PK, porque Postgres lo exige para ser referenciada así. Es declarativa y falla cerrado por construcción. Con `col` en NULL no verifica nada, y está bien: no hay referencia.

- **Una tabla nueva sigue el mismo patrón.** El invariante 67 falla si aparece una FK entre tablas con `tenant_id` que no incluya `tenant_id`. `cross_tenant_fks.test.ts` compara su inventario contra `pg_constraint` y prueba cada FK como `joda_api`.
- **ON DELETE SET NULL se escribe `SET NULL (col)`.** Sin la lista de columnas, Postgres pondría en NULL también `tenant_id`.
- **`inventory_movements.lot_id` incluye además la variante:** `(lot_id, variant_id, tenant_id) REFERENCES inventory_lots (id, variant_id, tenant_id)`. La variante de un movimiento es la de su lote. Un lote con movimientos no cambia de variante.
- **`serialized_units.lot_id` incluye además la variante** (WP-C12, `0029_serialized_unit_lot_variant.sql`): `(lot_id, variant_id, tenant_id) REFERENCES inventory_lots (id, variant_id, tenant_id)`. La variante de una unidad serializada es la de su lote (RN-SER-04), el mismo patrón que los movimientos. Con `lot_id` nulo no verifica nada (una unidad puede existir sin lote), y un lote con unidades no cambia de variante.
- **`inventory_movements.serial_unit_id` incluye además la variante** (WP-C19, `0042_sale_confirmation.sql`): `(serial_unit_id, variant_id, tenant_id) REFERENCES serialized_units (id, variant_id, tenant_id)`, con el `UNIQUE (id, variant_id, tenant_id)` que ya agregó 0040. La unidad de un movimiento es de la variante del movimiento (RN-SER-04): un movimiento `sale` de un reloj no puede llevarse el costo y el saldo de otra variante. Mismo nombre y `ON DELETE RESTRICT` que la de 0023; con `serial_unit_id` NULL no verifica nada. Invariantes 171 y 172.
- **`inventory_movements.sale_order_line_id`** (WP-C19, `0042`; decisión de José, 2026-11-30): la línea de la venta de la que sale la mercadería, **en una columna y no en `note`**. Nullable, con FK compuesta `(sale_order_line_id, tenant_id) → sale_order_lines (id, tenant_id)`, `ON DELETE RESTRICT` (en `CROSS_TENANT_FKS`) e índice parcial `mov_sale_order_line`. La confirmación la escribe en cada salida `sale`; ningún CHECK la limita a `sale`, porque una devolución también se ligará a su línea. Agregar la columna no pasa por el disparador append-only y una vez escrita no se cambia (invariantes 177 a 179). La devolución que anula una venta también la lleva, y su vínculo con la salida que revierte es §4.12.
- **`stock_reservations.lot_id` y `.serial_unit_id` incluyen además la variante** (WP-C18a, `0040_stock_reservation_lot_unit_variant.sql`): `(lot_id, variant_id, tenant_id) REFERENCES inventory_lots (id, variant_id, tenant_id)` y `(serial_unit_id, variant_id, tenant_id) REFERENCES serialized_units (id, variant_id, tenant_id)`, ambas `ON DELETE RESTRICT`, con el nombre de las FK que reemplazan. La variante de una reserva es la de su lote y la de su unidad (RN-RES-06). La segunda necesita `UNIQUE (id, variant_id, tenant_id)` en `serialized_units`, que la migración agrega; `inventory_lots` ya lo tenía desde 0023. Con `lot_id` o `serial_unit_id` nulos no verifica nada: la reserva es por variante por defecto. Un lote o una unidad con reservas, vivas o liberadas, no cambia de variante. Invariantes 150 a 158; el comportamiento, con la conexión real de `joda_api`, en `rls_isolation.test.ts`.
- **`stock_reservations` desde 0041** (WP-C18b): índice único parcial `stock_reservations_one_open_per_serial_unit ON (serial_unit_id) WHERE serial_unit_id IS NOT NULL AND released_at IS NULL` (una unidad serializada tiene a lo sumo una reserva sin liberar) y `CHECK (serial_unit_id IS NULL OR qty = 1)`. «Sin liberar» y no «viva» porque un predicado de índice no puede depender de `now()`: una vencida que el job no liberó sigue ocupando la unidad, y el pedido que la reserva libera antes las vencidas de su variante. Más `reservation_ttl_hours` en `tenants` (1 a 720 horas, 24 por defecto; la duración de la reserva de un pedido en espera de pago sin medio registrado, RN-RES-02), las políticas de escritura de la tabla (`docs/security-spec.md` §3.1) y `app.tenants_with_expired_reservations(p_as_of)`, la función del job de liberación (RN-RES-04): `SECURITY DEFINER`, devuelve `SETOF uuid` (solo ids de tenant) y rechaza dentro del contexto de un tenant. Invariantes 159 a 170.
- **Los triggers de 0018 siguen verificando el tenant por su cuenta.** Corren antes que las FKs, que son AFTER, y no dependen de ellas (§4.2).

### 4.4 La apertura de frasco (WP-C11, `0028_sealed_open_single_unit.sql`)

Dos invariantes que hacen que la apertura no se pueda hacer mal aunque alguien se saltee la API:

- **Un lote de variante sellada en `open_for_decant` tiene `qty_initial = 1`.** `trg_sealed_open_single_unit`, `BEFORE INSERT OR UPDATE OF status, qty_initial, variant_id`. Es un invariante del estado de la fila, no una transición: no es una excepción de ADR-026: es un invariante sobre el contenido de una fila, no una transición, y sería un `CHECK` si `variant_type` estuviera en `inventory_lots`. Sin él, marcar abierto un lote de tres dejaba dos frascos sellados con saldo e invendibles (RN-LOT-03), y el granel heredaba el costo del lote entero (caso borde 21). Como todo trigger de invariante, falla cerrado (§4.2): si no encuentra la variante en el tenant del lote, rechaza.
- **Un producto tiene a lo sumo una variante de granel.** Índice único parcial `product_variants_one_bulk_per_product ON product_variants (product_id) WHERE variant_type = 'bulk'`. Un producto es un solo líquido aunque se venda en varios tamaños; la apertura necesita saber a qué granel va el frasco, y lo impone la base, no la búsqueda.

**El ETL tiene que respetar los dos** (WP-D03 y WP-D05, con criterio de aceptación). Un lote de varias unidades con alguna abierta en el v2 no se puede cargar tal cual: la migración falla si el dato es incoherente, en vez de aceptarlo.

### 4.5 Una orden de compra no vuelve a los estados previos a la aprobación (WP-B11, `0031_purchase_order_no_return_to_draft.sql`)

`trg_po_no_return_to_draft`, `BEFORE UPDATE OF status` sobre `purchase_orders`: `NEW.status` en (`draft`, `pending_approval`) es válido solo si `OLD.status` es uno de esos dos. De `approved` en adelante rechaza con `check_violation`.

- **Por qué lo impone la base (ADR-026).** La política de DELETE de `purchase_orders` (0030) permite borrar solo en `draft` y lee ese estado como "nunca enviada". Volver atrás desde `approved` en adelante desarmaría esa premisa: un `UPDATE` a `draft` y un `DELETE` borrarían una orden enviada. **Cubre también `pending_approval`**: guardar solo la entrada a `draft` dejaba el rodeo `sent → pending_approval → draft → DELETE`. Es lo que ya permite la máquina de A08, más las identidades `draft → draft` y `pending_approval → pending_approval`, así que no agrega ninguna arista entre estados distintos. No es la matriz de transiciones de la orden, que sigue en `packages/domain/src/procurement/purchaseOrder.ts` (WP-A08) con sus terminales: solo impide volver a los dos estados previos a la aprobación, y eso alcanza también a `received` y `cancelled` (invariantes 98 y 99).
- **Mecanismo.** Lee solo `OLD` y `NEW`, ninguna otra tabla, así que no es `SECURITY DEFINER` y no puede decidir sobre algo que RLS le oculte. Falla cerrado por lista blanca: un estado de origen que no sea `draft` o `pending_approval` rechaza, también uno que se agregue al enum. Compara con `IS DISTINCT FROM`, equivalente a `<>` mientras `status` sea NOT NULL. Fija `search_path = app, pg_temp`. El invariante 29 lo admite junto a `set_updated_at` y `guard_append_only`.
- **Verificación.** Invariantes 95–99 (`approved`, `sent`, `partially_received`, `received` y `cancelled` no vuelven a `draft`), 101 y 102 (`approved` y `sent` no vuelven a `pending_approval`) y los controles 100 (`pending_approval → draft` pasa) y 103 (`draft → pending_approval → approved` pasa). Se prueban por comportamiento, no por el texto de una política. `write_permissions.test.ts` prueba los rodeos de dos y de tres pasos como `joda_api`.

### 4.6 Guardas de irreversibilidad vigentes

Los estados de los que la base impone que no se vuelva (ADR-026). El ADR guarda el criterio —**¿volver de este estado desarmaría algún invariante de la base?**— y esta es la lista que cambia: un PR que suma una guarda agrega su entrada acá, en el mismo cambio que la migración, y uno que decide que un terminal no la lleva agrega la suya en «Terminales que siguen en el dominio». Qué hace cada guarda, de qué invariante depende y si su mapa tiene prueba de paridad con el del dominio está en su entrada; la matriz completa de cada máquina vive en `packages/domain`.

**1. Asiento contable.** WP-B14, 2026-09-25. `trg_journal_entry_guard` (`0020_journal_immutability.sql`). El asiento tiene tres estados y la base lleva su mapa completo: nace en `draft`, y rechaza toda arista que no sea `draft → draft`, `draft → posted` y `posted → reversed`. Esta última no toca ninguna otra columna y exige que exista su reversión contabilizada, porque RN-CTB-06 deshace un asiento con un asiento inverso, no con una marca.

- **Premisa de la que depende.** Las líneas de un asiento que no es borrador no cambian (`guard_posted_journal`). Es la inmutabilidad del libro contable: sin impedir que `posted` vuelva a `draft`, cualquiera con `accounting.journal:write` reabre el asiento, lo edita y lo vuelve a contabilizar sin rastro.
- **Sigue en el dominio** qué asiento generar, cuándo contabilizarlo, cuándo revertirlo y con qué líneas. El mapa está replicado en `packages/domain/src/accounting/journalEntry.ts` y la aplicación lo consulta antes de intentar la transición.
- **Paridad entre los dos mapas.** Sin prueba que los ate: cada lado prueba su copia (`journalEntry.test.ts` y los invariantes 48, 53, 55 y 56). Pendiente en WP-M09.

**2. Lote sellado terminal.** WP-B08c, 2026-09-25. `trg_sealed_lot_terminal` (`0023_cross_tenant_fks.sql`): un lote **sellado** no sale de `open_for_decant`. Es inmutabilidad física, no una regla importante: un frasco abierto no se desabre.

- **Premisa de la que depende.** `assert_sealed_lot_not_open` (RN-LOT-03): el lote sellado abierto no admite ningún movimiento. Si el estado pudiera volver, alcanzaría un UPDATE a `available` para eludirla y vender como sellado un frasco abierto o abrir dos veces el mismo frasco (caso borde 5).
- **No alcanza al granel hijo,** que también está en `open_for_decant` y sigue a `depleted` (RN-LOT-04).
- **Sigue en el dominio** cuándo abrir un frasco, cuál, y cómo separar la unidad de un lote de varios (caso borde 21, WP-C11).
- **Paridad entre los dos mapas.** No aplica: el dominio no modela un mapa de estados del lote para esta guarda (`lotOpening.ts` decide cuándo abrir, no replica la arista que la base prohíbe).
- **Decisión de José:** el 2026-09-25, que el lote sellado abierto «es terminal y rechaza cualquier movimiento»; el 2026-09-30, que «terminal» incluye el estado, no solo los movimientos: el trigger que impide sacarlo de `open_for_decant` es parte de la regla.

**3. Orden de compra que no vuelve a borrador.** WP-B11, 2026-10-01. `trg_po_no_return_to_draft` (`0031_purchase_order_no_return_to_draft.sql`): se entra a `draft` o a `pending_approval` solo desde `draft` o `pending_approval`. Por eso tampoco vuelve a `pending_approval` (§4.5).

- **Premisa de la que depende.** La política de DELETE de `purchase_orders` (`0030`) borra solo en `draft` y lee ese estado como «nunca enviada». Volver atrás desde `approved` en adelante desarma esa premisa, y el detalle de la guarda y de su prueba está en §4.5.
- **Sigue en el dominio** la matriz de la orden (`packages/domain/src/procurement/purchaseOrder.ts`, WP-A08), con sus terminales.
- **Paridad entre los dos mapas.** Sin prueba que ate la guarda a `PURCHASE_ORDER_TRANSITIONS`: la segunda revisión de B11 comparó a mano los 49 pares de estados con la matriz de A08 y no encontró arista que la guarda rechace y el dominio permita. Ningún WP la convierte en prueba.

**4. Pedido de venta que no vuelve a borrador.** WP-B11d, 2026-10-01. `trg_so_no_return_to_draft` (`0034_write_permissions_children_ledger.sql`), `BEFORE UPDATE OF status` sobre `sale_orders`: se entra a `draft` solo desde `draft`.

- **Premisa de la que depende.** La política de DELETE de `sale_orders` (`0034`) borra solo con `sales.order:write` y en `draft`, y lee ese estado como «nunca confirmada». Volver atrás desde `paid` o desde `cancelled` desarma esa premisa: un `UPDATE` a `draft` y un `DELETE` borrarían una venta cobrada y desengancharían su seña (`customer_deposits.sale_order_id`, que era `ON DELETE SET NULL` y desde 0034 es `RESTRICT`: una seña enganchada a un borrador también impide borrarlo). Una venta se anula por reversión (RN-VTA-03), no se borra.
- **Por qué es solo `draft`.** `SALE_ORDER_TRANSITIONS` (`packages/domain/src/sales/order.ts`) no tiene ninguna arista hacia `draft`, y `awaiting_payment` solo se alcanza desde `draft`. A diferencia de la orden de compra, no hay un análogo de `pending_approval` que cubrir, y la guarda no agrega ninguna arista entre estados distintos.
- **Mecanismo.** Lee solo `OLD` y `NEW`, falla cerrado por lista blanca (cualquier estado de origen que no sea `draft` rechaza, también uno que se agregue al enum) y no es `SECURITY DEFINER` (el invariante 29 la admite por nombre). Rechaza con `23514`.
- **Sigue en el dominio** la matriz del pedido (`packages/domain/src/sales/order.ts`, WP-A08) con sus terminales.
- **Paridad entre los dos mapas.** Sin prueba que ate la guarda a `SALE_ORDER_TRANSITIONS`: `write_permissions.test.ts` recorre a mano los ocho estados que no son borrador, dos caminos de varios pasos y el camino feliz entero, y si la matriz ganara una arista hacia `draft` ningún test lo detecta. Ningún WP la convierte en prueba.
- **Verificación.** Invariantes 120 a 122 y el control 123, como superusuario (y el 124 y el 125, la FK de la seña); y las pruebas de `write_permissions.test.ts` como `joda_api`, entre ellas los rodeos de dos y de varios pasos.

**5. Una línea de orden de compra no cambia de orden.** Revisión cruzada de WP-B11d, 2026-10-07. `trg_po_line_no_reparent` (`0036_purchase_order_line_no_reparent.sql`), `BEFORE UPDATE OF purchase_order_id` sobre `purchase_order_lines`: `purchase_order_id` no cambia.

- **Premisa de la que depende.** Las políticas de INSERT y DELETE de las líneas (`0034`) exigen la orden padre en `draft`: sin eso, `:write` vaciaba una orden enviada. La política de UPDATE queda abierta a propósito (la recepción actualiza `qty_received`; el precio y la cantidad pedida los decide WP-C15) y no puede comparar `OLD` con `NEW`, así que un `UPDATE` de `purchase_order_id` hacía lo que el INSERT y el DELETE prohíben: mover una línea de una orden enviada a un borrador la dejaba vacía, y a la inversa le agregaba una.
- **No es una guarda de estado.** No hay un mapa de estados ni un terminal: es un invariante sobre una columna, como `trg_sealed_open_single_unit` (ADR-026). Vale también para el ETL (`service_role`).
- **Mecanismo.** Lee solo `OLD` y `NEW`, compara con `IS DISTINCT FROM`, no es `SECURITY DEFINER` (el invariante 29 la admite por nombre) y rechaza con `23514`. No dispara en los `UPDATE` que no nombran `purchase_order_id`.
- **Verificación.** Invariante 126 (rechaza, como superusuario) y el control 127 (`qty_received`, el precio y reenviar la misma orden pasan); y las pruebas de `write_permissions.test.ts` como `joda_api` con los roles `:write`, `:approve`, `:receive` y el dueño, en las dos direcciones.

**6. El origen de un escenario convertido no se reescribe.** WP-C16b, 2026-12-04. `trg_scenario_conversion_write_once` (`0052_sourcing_conversion_guards.sql`), `BEFORE UPDATE OF converted_to_po_id` sobre `sourcing_scenarios`: de NULL a una orden, y de ahí no se mueve ni vuelve a NULL.

- **Premisa de la que depende (la pregunta de ADR-026: ¿volver desarmaría algún invariante de la base?).** Sí: el índice único parcial `sourcing_scenarios_converted_po_key` sostiene que una orden es origen de UN escenario, y la FK compuesta (`NO ACTION`) que la orden de origen no se borra. Si `converted_to_po_id` pudiera volver a NULL, la orden dejaría de estar protegida por esa FK (se borraría sin rastro) y el escenario quedaría convertible otra vez, con dos órdenes del mismo escenario; si pudiera cambiar a otra orden, la primera quedaría huérfana de origen y desprotegida igual. Junto con el índice único parcial `sourcing_scenarios_converted_po_key` y la FK que impide borrar la orden de origen (invariantes 261 a 264).
- **Mecanismo.** Lee solo `OLD` y `NEW`, no es `SECURITY DEFINER` (el invariante 29 la admite por nombre) y rechaza con `23514`. No dispara en el primer `UPDATE` (de NULL a una orden) ni en los que no cambian la columna.
- **Sigue en el dominio** qué escenario se convierte, con qué líneas y qué términos lleva la orden (`deriveOrderFromScenario`, RN-SRC-05). No hay mapa de estados: no hay paridad que probar.
- **Verificación.** Invariantes 261 y 262 (como superusuario) y la prueba de `apps/api` `sourcing.integration.test.ts` (como `joda_api`).

**Terminales que siguen en el dominio.** Se evaluaron con la pregunta del criterio y la respuesta fue no, salvo lo que dicen las guardas 3 y 4 para la orden de compra y el pedido de venta: si una de esas órdenes volviera atrás, ningún invariante de la base se desarmaría.

- **Orden de compra:** `received` y `cancelled`, salvo la entrada a `draft` y a `pending_approval`, que es la guarda 3. Esa guarda no los hace terminales: solo les impide volver a los dos estados previos a la aprobación.
- **Pedido de venta:** `cancelled` y `refunded`, salvo la entrada a `draft`, que es la guarda 4. Esa guarda no los hace terminales: solo les impide volver a borrador.
- **Orden de fraccionamiento:** `done` y `cancelled`. `decant_done_requires_actuals` lee el estado, porque exige los datos reales para `done`, pero se sigue cumpliendo si la orden retrocede: exigir datos para entrar a un estado no es apoyarse en que no se salga de él. Si eso cambiara, rige la misma pregunta.

### 4.7 Los roles de sistema no se borran ni se renombran (WP-B11c, `0033_write_permissions_roles.sql`)

`trg_system_roles_guard`, `BEFORE UPDATE OR DELETE` sobre `roles`: un rol con `is_system` no se borra, no cambia de `name` ni de `code`, y la marca `is_system` no cambia en ningún sentido (`23514`). Decisión de José (2026-10-01): «por nadie», que incluye al superusuario y a `service_role`; por eso es un trigger y no una política de RLS.

- **No es una guarda de irreversibilidad de §4.6.** No hay un estado ni una máquina: es inmutabilidad de las filas marcadas, el mismo tipo de invariante que el ledger y la auditoría (ADR-026, «Sí van a la base»).
- **Por qué congela también `is_system`.** Sin eso, bajar la marca y borrar el rol eran dos pasos: el rodeo que la revisión de B11 encontró con `draft`. La política de INSERT exige `NOT is_system`, así que tampoco se fabrican roles imborrables. `seed_roles` corre como dueño de las tablas (elude RLS) y los crea.
- **Mecanismo.** Lee solo `OLD` y `NEW`: no es `SECURITY DEFINER` y el invariante 29 la admite por nombre. Compara con `IS DISTINCT FROM`. Fija `search_path = app, pg_temp`.
- **Borrar un tenant** borraría por cascada sus roles de sistema y el trigger lo rechaza: ningún camino de producto lo hace (`staff_users.tenant_id` es `RESTRICT`) y quien lo necesite lo deshabilita a propósito.
- **Verificación.** Invariantes 105 a 109 (borrar, renombrar por `name` y por `code`, bajar y subir `is_system`) y el control positivo 110, como superusuario; el 112, que la política de INSERT de `roles` exija `NOT is_system`. `write_permissions.test.ts` lo prueba como `joda_api` con el dueño, que SÍ tiene `settings.user:write`.
- **Sus permisos tampoco se tocan desde la API (RLS, no trigger).** Las políticas de escritura de `role_permissions` excluyen los roles de sistema (invariante 113), porque sin eso el dueño se vaciaba su propio rol con un `DELETE` y quedaba tan bloqueado como si lo hubiera borrado. Se cambian por el seed. Es solo RLS: el seed y el ETL la eluden.
- **El catálogo `permissions` no lo escribe `joda_api`** (`REVOKE` de 0033, invariante 111).

### 4.8 Solo `sealed`, `decant` y `unit` se publican (WP-B17, `0038_variant_online_visible_types.sql`)

`product_variants_online_visible_type_check`: `CHECK (NOT online_visible OR variant_type IN ('sealed', 'decant', 'unit'))`. Una variante `tester`, `supply` o `bulk` no puede tener `online_visible = true` (RN-CAT-02), ni al insertarla ni al actualizarla.

- **Por qué un `CHECK` y no un trigger.** Lee solo columnas de su propia fila. `AGENTS.md` y `.claude/rules/database.md` reservan los triggers para invariantes; este es de una sola fila, y un `CHECK` declarativo no falla abierto ni se deshabilita con `DISABLE TRIGGER` ni con `session_replication_role` (mismo criterio que las FK compuestas de 0023).
- **Lista blanca.** Enumera lo que se puede publicar, no lo que no: un valor nuevo de `variant_type` queda sin poder publicarse hasta que alguien lo agregue acá, en vez de publicarse por omisión.
- **Datos anteriores.** La migración apaga el flag en las filas que ya lo violan antes de agregar el `CHECK` (con un `NOTICE` que lista tenant y SKU de las apagadas, que `db:migrate` imprime). La dirección es la segura: apagarlo saca la variante de `v_catalog_variants`. Ningún camino de la API las produce.
- **Reemplaza una normalización de la API.** Hasta 0038 `updateVariant` apagaba `online_visible` en un granel; ya no hace falta, y se quitó.
- **El ETL tiene que respetarlo.** Una variante `tester`, `supply` o `bulk` del v2 se carga con `online_visible = false`.
- **Verificación.** Invariantes 132 a 134 (tester, insumo y granel con el flag encendido), 135 (el `UPDATE` sobre una variante que ya existe) y el control positivo 136 (sellado, decant y unit lo aceptan).

### 4.9 Una orden de fraccionamiento activa por línea de venta, y los lotes para planificar (WP-B18, `0039_decant_plan_lots_and_cost_layer_permission.sql`)

- **`decant_work_orders.sale_order_line_id`** (nullable) con FK compuesta `(sale_order_line_id, tenant_id) → sale_order_lines (id, tenant_id)`, `ON DELETE RESTRICT` (4.3), y el índice único parcial `decant_wo_one_active_per_line ON decant_work_orders (sale_order_line_id) WHERE status <> 'cancelled'`. Una línea tiene una sola orden que no esté cancelada; **cancelarla permite replanificar** (H3, decisión de José, 2026-10-08). Es un invariante de la base y no una `Idempotency-Key` obligatoria: la clave la elige el cliente y dos llamadas con claves distintas, o sin clave, crearon las tres órdenes de H3. Es nullable porque C13b planifica decants para stock, sin venta, y un `NULL` no choca en un índice único. La violación llega como `23505` con el nombre del índice; traducirla a un 409 es de `plan` (C19).
- **Que la línea sea del pedido de la misma orden lo impone la base desde `0045`** (WP-C13c, WP-B18b; ver 4.14): la FK `(sale_order_line_id, sale_order_id, tenant_id)` sobre un `UNIQUE (id, sale_order_id, tenant_id)` de `sale_order_lines` y el `CHECK` de que no haya línea sin pedido. La FK de `0039` `(sale_order_line_id, tenant_id)` quedó subsumida y se retiró.
- **`app.list_decant_plan_lots(p_variant_id uuid)`**, `SECURITY DEFINER`: los lotes candidatos de una variante para planificar un decant, para quien tiene `inventory.decant:plan` y no `inventory.stock:read`. Devuelve `lot_id`, `available` y `opened_at`, y nada más; desde 0041 `available` es el saldo menos las reservas vivas atadas al lote (WP-C18b), y un lote sin nada libre no es candidato. Falla cerrado y filtra por el tenant de la sesión; el estado lo decide el tipo de la variante (`bulk` → `open_for_decant`; el resto → `available`). Diseño y alcance en `docs/security-spec.md` §3.1, «Planificar un decant sin leer lotes».
- **Verificación.** Invariantes 137 y 138 (el permiso en los roles sembrados y en ninguno más; el vendedor planifica y no ejecuta), 139 (la forma y los privilegios de la función), 140 a 145 (la función como `joda_api`: lo que devuelve, el rechazo sin permiso, sin sesión de staff y sin tenant, la sombra en `pg_temp`, otro tenant), 146 y 147 (el índice rechaza una segunda orden activa y admite una nueva tras cancelar). El comportamiento completo, con un tenant vecino con sus propios lotes, está en `packages/db/test/integration/decant_plan_lots.test.ts`.

### 4.10 Las capas de costo se atan al movimiento de la transacción y a su permiso (WP-B11e, `0039`)

`movement_cost_allocations` tiene una sola política de escritura, la de INSERT, `allocations_insert`: `WITH CHECK (app.can_allocate_cost_to_movement(movement_id))`. La función exige el mismo permiso que el `movement_type` del movimiento (el mapeo de WP-B11d, `docs/security-spec.md` §3.1) **y** que el movimiento lo haya creado la transacción de quien escribe la capa (`xmin = pg_current_xact_id()`). Sin UPDATE ni DELETE (la tabla es append-only). El SELECT sigue exigiendo `inventory.stock:read` (0037).

- **Por qué la segunda condición.** El cuadre (`trg_cost_allocation_matches`) es una constraint diferida que se verifica al `COMMIT` de la transacción que escribió el movimiento y sus capas; ningún flujo legítimo agrega capas a un movimiento de otra transacción. Cierra la prueba por igualdad que dejaba el rechazo sin cifras de 0037.
- **Por qué una función.** El vendedor no ve el movimiento que acaba de insertar (`movements_read`, 0037), y un `EXISTS` bajo RLS lo rechazaría.
- **Límite que falla cerrado.** Un movimiento insertado dentro de un `SAVEPOINT` (o de un bloque PL/pgSQL con `EXCEPTION`) lleva el `xmin` de la subtransacción y no sirve para atar capas, ni siquiera tras un `RELEASE`: **el movimiento se inserta fuera de todo savepoint**; uno abierto después de insertarlo no afecta a sus capas. Y la vuelta del contador de 32 bits del `xmin` (más de 4.290 millones de transacciones) queda aceptada.
- **Verificación.** Invariantes 148 (una sola política de escritura, de INSERT, por la función y sin `true`) y 149 (la función cubre todo `movement_type` y los seis permisos, y exige movimiento de esta transacción y del tenant), como el 114 para el movimiento. El comportamiento, por cada permiso del mapeo y con la forma de cada rol, está en `write_permissions.test.ts`.

### 4.11 Los lotes que una venta consume, sin que el vendedor los lea (WP-C19, `0042`)

**`app.list_sale_allocation_lots(p_variant_ids uuid[])`**, `SECURITY DEFINER` y `VOLATILE`: los lotes `available` con saldo de unas variantes, para quien confirma una venta (`sales.order:write`) y no tiene `inventory.stock:read`. Devuelve `lot_id`, `variant_id`, `received_at`, `expiry_at`, `on_hand` y `unit_landed_cost_pyg`: lo que la elección por política (RN-LOT-05) y las capas de costo (RN-COS-04) necesitan, y nada del proveedor, la moneda ni el costo total. `search_path = app, pg_temp`, chequeo de permiso adentro y falla cerrado (sin permiso, sin sesión de staff o sin tenant: 42501; una variante que no es del tenant: P0002), filtra por el tenant de la sesión, `REVOKE` de `PUBLIC` y `GRANT` solo a `joda_api`. **Toma el bloqueo de los lotes que devuelve** (`FOR UPDATE OF l`, una sentencia, `id` ascendente): quien no lee lotes no podría bloquearlos desde la API, y es `VOLATILE` por eso. La API la llama DESPUÉS de bloquear las variantes (RN-RES-07).

- **El costo llega a la API y no sale de ella.** Lo usa el dominio para armar las capas y no viaja en una respuesta, un error, la auditoría ni la clave de idempotencia. Lo que suma a la superficie: una sesión con `sales.order:write` que ejecute la función por fuera de la API leería el costo unitario de los lotes que nombre. Es el alcance que ya tiene quien escribe capas (4.10) y el vendedor sigue sin procedimiento que devuelva un costo. Decisión provisional, con cómo revertirla: `docs/decisiones/WP-C19.md`.
- **Verificación.** Invariantes 173 (la forma y los privilegios), 174 (el vendedor, que no lee lotes, recibe el lote con su saldo y su costo), 175 (rechaza sin permiso, sin sesión y sin tenant) y 176 (otro tenant); el bloqueo de los lotes lo prueba `confirm.integration.test.ts` con dos conexiones.

### 4.12 Una devolución es el espejo de la salida que revierte (WP-C21, `0043`)

**`inventory_movements.reverses_movement_id`**: el movimiento al que este revierte. Nullable, con FK compuesta `(reverses_movement_id, tenant_id) → inventory_movements (id, tenant_id)`, `ON DELETE RESTRICT` (en `CROSS_TENANT_FKS`). Agregarla es expand-safe (columna nueva, sin datos) y no pasa por el disparador append-only. Anular una venta (RN-VTA-03) inserta un `return_in` por cada salida `sale` del pedido; la base impone, sin decidir nada de negocio:

- **Espejo exacto** (`trg_movement_reversal_mirrors`, BEFORE INSERT, `SECURITY DEFINER`): quien declara `reverses_movement_id` es un `return_in` de una salida `sale` del mismo tenant, con lote, variante, unidad serializada, unidad de medida, pedido y línea iguales, la cantidad opuesta y el mismo costo total. Los mensajes no traen importes (0037).
- **Mismas capas** (`trg_movement_reversal_layers_mirror`, disparador de constraint diferido): al cierre de la transacción las capas de la devolución son las de la salida, capa por capa (lote, cantidad, costo unitario y total). Va sobre el movimiento y no sobre las capas para que una devolución sin capas tampoco pase; el cuadre de totales sigue siendo `trg_cost_allocation_matches`.
- **Una sola vez** (`inventory_movements_single_reversal`): índice único parcial sobre `reverses_movement_id`. Es la defensa de la base contra la doble anulación. **«Una vez» vale solo para las devoluciones que declaran `reverses_movement_id`:** un `return_in` sin ese vínculo (una devolución parcial futura, un ajuste a mano) no lo limita el índice ni el espejo.

Quién puede insertar la devolución y sus capas no cambia: `sales.order:refund` (0034, 0039). Invariantes 180 a 201 (uno por cada campo del espejo y por cada forma de capa distinta).

**Las capas de una devolución tienen `qty` positiva**, igual que las de la salida (`movement_cost_allocations.qty > 0`): sumar capas sin mirar el `movement_type` del movimiento al que pertenecen DUPLICA el costo de una venta anulada. Los reportes de costo y de margen (WP-B11g y los que lean el ledger) tienen que netear por `movement_type` (`sale` suma, `return_in` resta), como hace `expectBooksBalanceAfterRefund` en la prueba de integración.

**Una devolución no entra a un lote que no se vende** (WP-C21d, `0049`, `trg_movement_reversal_lot_returnable`, BEFORE INSERT, `SECURITY DEFINER`): una devolución que declara `reverses_movement_id` a un lote en `quarantine`, `damaged` o `depleted` se rechaza (`check_violation`); un `return_in` suelto no lo limita. Es el respaldo en la base de una decisión de negocio provisional (WP-C21d), no un invariante puro de la fila (`database.md`). La liberación de una unidad `returned` tras la inspección: §4.18.

### 4.13 La aplicación de una seña a un pedido (WP-C20, `0044`)

`customer_deposit_applications` (una fila por aplicación, RN-SEN-03) y el contador `customer_deposits.applied_pyg`. La base sostiene cinco invariantes, todos disparadores de integridad (ninguno decide qué seña aplicar ni cuánto):

- **`trg_deposit_application_guard`** (BEFORE INSERT, `SECURITY DEFINER`): seña y pedido son del mismo cliente (un pedido sin cliente no recibe señas), el pedido no está `cancelled`, y las aplicaciones de un pedido suman a lo sumo su `total_pyg`. Toma el pedido `FOR UPDATE` (lo prueba `deposits.integration.test.ts` con dos conexiones; sin él, falla). Una fila de otro tenant que el de la sesión se rechaza con el mismo mensaje que una inexistente.
- **`trg_deposit_counter_matches` y `trg_deposit_applications_match`** (constraints diferidos): al COMMIT, `applied_pyg` es la suma de las aplicaciones de la seña.
- **`trg_deposit_guard`** (BEFORE UPDATE de la seña): `amount_pyg`, `customer_id` y `tenant_id` no cambian y `refunded_pyg` no baja. `applied_pyg` puede bajar: lo usará la reversión de una aplicación (WP-C20c), atada a las aplicaciones que queden.
- **`trg_so_no_exit_with_deposits`** (BEFORE UPDATE OF status de `sale_orders`): un pedido con señas aplicadas no pasa a `cancelled` ni a `refunded` (decisión provisional puesta en un disparador: hasta WP-C20c y WP-C21c; revertirla es una migración nueva, y el ETL, WP-D07, carga los pedidos viejos ya en su estado final).

Políticas: ver `docs/security-spec.md`, «Señas». Invariantes 202 a 216. La API solo aplica a un pedido en `awaiting_payment` y engancha una seña a un pedido `draft` o `awaiting_payment` del mismo cliente.

### 4.14 La orden de fraccionamiento: su línea y su estado (WP-C13c, `0045`)

- **La línea es del pedido de la orden** (B-5 de la revisión de #124). La FK de `decant_work_orders.sale_order_line_id` pasa a ser `decant_wo_line_of_order_fkey (sale_order_line_id, sale_order_id, tenant_id) → sale_order_lines (id, sale_order_id, tenant_id)`, `ON DELETE RESTRICT`, sobre el `UNIQUE (id, sale_order_id, tenant_id)` que la referencia pide (`id` ya era único: el UNIQUE solo habilita la FK). Reemplaza a la de `0039` `(sale_order_line_id, tenant_id)`, que solo ataba el tenant: ejecutar suma el costo al pedido DE LA LÍNEA y nada garantizaba que fuera el de la orden. Un `CHECK` (`decant_wo_line_requires_order`) impide una línea sin pedido: una FK compuesta con una columna `NULL` no se evalúa. Una orden sin línea (decants para stock, C13b) no cambia: las dos columnas pueden ser `NULL`. Una línea que una orden referencia no cambia de pedido.
- **`trg_decant_wo_status_guard`** (BEFORE UPDATE OF status, `SECURITY DEFINER`): `done` y `cancelled` son terminales (RN-EST-03), y una orden con movimientos en el ledger (`reference_type = 'decant_work_order'`) no se cancela. Es `SECURITY DEFINER` para ver el ledger entero aunque quien cancela no lo lea (RLS le ocultaría las filas y la guarda no vería nada). No decide cuándo cancelar: eso es de la API.

Invariantes 217 a 221 (el 222, de WP-C17b, está en la sección siguiente; los 223 a 231, de WP-B18c, en 4.16). Los invariantes 217 y 218 son los de WP-B18b: rechazan por nombre de constraint (`decant_wo_line_of_order_fkey`, `decant_wo_line_requires_order`) y se probaron quitando la FK y el CHECK de la migración.

### 4.15 Canales de venta sembrados (WP-C17b)

`sales_channels` no se escribe por la API (RF-MKT-08 es P2): los siembra `app.seed_sales_channels(tenant)` (en `seed/0001_seed_base.sql`, junto con `seed_roles`), que el alta del tenant invoca. Deja `presencial` (activo) y `web` (**inactivo** hasta que el storefront venda; decisión provisional) y no pisa un canal existente (`ON CONFLICT DO NOTHING`). `sales.channel.list` los lee con `sales.order:read`. Invariante 222. Una política de escritura con permiso es de WP-C17d.

### 4.16 Quién escribe una orden de fraccionamiento (WP-B18c, `0046_decant_work_orders_write_permissions.sql`)

Hasta `0046` `decant_work_orders` solo tenía `tenant_access` (`FOR ALL`, `true`): cualquier staff del tenant creaba una orden o la pasaba a `done` por SQL, y la API era la única barrera (capa 2). Ahora una política por comando (nunca `FOR ALL`); `tenant_isolation` (RESTRICTIVE) sigue combinándose con AND:

| Comando | Condición                                                                                                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SELECT  | tenant y audiencia `staff` (antes `true`: un `customer` leía las órdenes del tenant). Decisión provisional: sin `inventory.stock:read`, porque `INSERT ... RETURNING` y `UPDATE ... WHERE` evalúan esta política y el vendedor no lo tiene. |
| INSERT  | `inventory.decant:execute`, o `inventory.decant:plan` si la orden nace `pending` y sin `executed_by`, `executed_at` ni `waste_actual` (con `plan` solo no se fabrica una orden en curso o ejecutada).                                       |
| UPDATE  | USING: `execute`, o `plan` sobre una orden `pending`/`in_progress`. WITH CHECK: `execute`, o `plan` si la orden queda `cancelled`. Iniciar y ejecutar exigen `execute`; cancelar, `plan` o `execute`.                                       |
| DELETE  | sin política: se deniega sin error (cero filas). Una orden se cancela, no se borra.                                                                                                                                                         |

Es lo que la API ya pedía (`plan`: `inventory.decant:plan`; `start` y `execute`: `inventory.decant:execute`; `cancel` y la cascada de cancelar una venta: `inventory.decant:plan`), así que ningún permiso cambia. El UPDATE no limita qué otras columnas cambia (una política ve filas, no columnas): `plan` puede, en una `pending` que cancela, cambiar `qty_units`, `executed_by` o `waste_actual`, y `execute` puede cambiar `waste_actual` de una `done` sin tocar el estado (`trg_decant_wo_status_guard` es `BEFORE UPDATE OF status`), lo que mueve `v_decant_yield`. Congelar columnas es **WP-B22** (un disparador); mientras tanto lo cubre la API, y el estado imposible lo impide `trg_decant_wo_status_guard` (4.14). Invariantes 223 a 231. **Despliegue:** la API que lee por pedido las órdenes que no puede bloquear (`FOR UPDATE` solo toma lo que el UPDATE deja escribir) tiene que estar antes que la `0046` o salir con ella: ver `packages/db/README.md`.

### 4.17 Una unidad serializada solo existe en una variante serializada (WP-B20, `0047_serialized_unit_variant_flag.sql`)

RN-SER-02 la imponía el servicio (`updateVariant` y el alta de unidades, WP-C08d) y la guarda tenía huecos: corre con la visibilidad de quien llama, no ve un lote que nace después con sus unidades (recepción, ETL) y no cubre una carga directa. Ahora son dos triggers `SECURITY DEFINER`, `search_path` fijo, `REVOKE ALL FROM PUBLIC`, que fallan cerrado:

- **`trg_serial_unit_variant_flag`** (`serialized_units`, BEFORE INSERT OR UPDATE OF `variant_id`, `tenant_id`): lee la variante de la unidad, **del tenant de la unidad, con `FOR SHARE`**, y rechaza si no existe (en ese tenant) o si `is_serialized` es falso (`foreign_key_violation` / `check_violation`). No dispara al cambiar estado, garantía o nota: la venta y la devolución de un reloj no toman ese bloqueo.
- **`trg_variant_serialized_unregistered`** (`product_variants`, BEFORE UPDATE OF `is_serialized`, `WHEN` solo al apagarlo): rechaza si la variante tiene unidades **de cualquier estado** (RN-SER-03). Encender no se frena. Con esto la lectura de `is_serialized` de `updateVariant` antes de su bloqueo deja de ser un riesgo: si cambia en el medio, la base lo rechaza.

**Por qué `FOR SHARE` y no `FOR KEY SHARE`.** La FK ya toma `KEY SHARE` sobre la variante, pero apagar `is_serialized` es un `UPDATE` que no toca la clave, con el que `KEY SHARE` no choca: no ordenaba nada. `FOR SHARE` sí choca con `FOR NO KEY UPDATE`/`FOR UPDATE`, y las dos mitades se serializan: quien llega primero gana y el segundo, en READ COMMITTED, relee la fila ya confirmada y la base lo rechaza (pruebas con dos conexiones: `packages/db/test/integration/serialized_unit_flag_locks.test.ts`). Orden de bloqueo (RN-RES-07, variante antes que lotes): el camino de la API ya tiene la variante en `FOR UPDATE`, que contiene a `FOR SHARE`, así que el trigger no agrega aristas; un camino que bloquee un lote antes que la variante se interbloquea con o sin el trigger (`40P01` en los dos casos, verificado).

**La API traduce el rechazo de la base al mismo 409 que su propia guarda** (SQLSTATE 23514 por SQL crudo, `docs/api-conventions.md` §4.4): `CONFLICT_VARIANT_HAS_SERIAL_UNITS` al apagar una variante, `CONFLICT_REQUIRES_SERIAL_UNITS_REGISTERED` al propagar `requires_serial`, `CONFLICT_VARIANT_NOT_SERIALIZED` al registrar una unidad (sin el conteo en `details`, porque con la transacción abortada ya no se puede contar). **Asume READ COMMITTED** (el nivel por omisión de Postgres, que `withTenantTx` no cambia): el trigger de apagado cuenta las unidades con una sentencia nueva, y en REPEATABLE READ o SERIALIZABLE usaría el snapshot de la transacción y podría no ver una unidad confirmada en el medio. El ETL y quien escriba por psql no abren esas transacciones sobre estas tablas. Invariantes 232 a 238. **Lo que ya estaba cargado no lo revisa ningún trigger:** `pnpm --filter @joda/db db:check:serials` (`packages/db/checks/serialized_units_variant_coherence.sql`) lista las variantes apagadas con unidades, tiene que dar cero filas y se corre antes del corte (WP-F02); **aborta con error si el rol conectado no es superusuario ni tiene `BYPASSRLS`** (con `joda_api` RLS le ocultaría filas y daría un cero falso). Quien cargue unidades por fuera de la API (recepción C15, ETL) tiene que dejar la variante serializada **antes** de insertar la primera.

### 4.18 Una unidad devuelta no suma al disponible hasta la inspección (WP-C21d, `0049_serial_unit_returned_inspection.sql`)

Decisión de José, 2026-12-02 (RN-SER-05). Tres piezas, ninguna decide qué hacer con una unidad: eso es de quien inspecciona.

- **Las dos vistas descuentan lo retenido.** `v_stock_available.available = saldo − reservas vivas − held` y `v_catalog_variants.in_stock` la misma cuenta. `held` es una columna nueva (al final de la vista) con las unidades de la variante que tienen lote y están en `returned`, `quarantine`, `damaged` o `refurbished`; `sold` no se descuenta (su salida ya bajó el saldo) ni `reserved` (ningún código lo escribe; la reserva de una unidad vive en `stock_reservations`). `on_hand` sigue siendo el saldo del ledger. La fórmula queda escrita dos veces, como desde 0022; los invariantes 66 y 243 las comparan.
- **`trg_serial_unit_status_transition`** (`serialized_units`, BEFORE UPDATE OF `status`, `SECURITY DEFINER`, solo cuando el estado cambia): `returned` solo se entra desde `sold` y solo se sale hacia `available`, `quarantine`, `damaged` o `refurbished`. No mira las demás transiciones ni un INSERT directo (el ETL puede cargar una unidad ya devuelta).
- **`trg_movement_reversal_lot_returnable`**: ver §4.12.

No hay migración de datos: una unidad que ya esté `returned` queda retenida desde que corre la migración. Sin permisos nuevos: `serialized_units` sigue con la política `tenant_access` de siempre (la política por comando de la tabla es WP-C21h) y el permiso lo exige la capa 2 de la API.

### 4.19 El árbol de categorías: sin ciclos y con el `path` del padre (WP-B19, `0051_categories_tree_integrity.sql`)

Dos guardas sobre `categories`, ambas invariantes de la fila (qué padre elegir y cómo recomponer el subárbol sigue siendo del servicio, `moveCategorySubtree`):

- **`trg_categories_no_cycle`** (BEFORE UPDATE OF `parent_id`, `tenant_id`, `SECURITY DEFINER`, falla cerrado): el padre nuevo no puede ser el nodo ni un descendiente suyo. Antes de comprobar toma `pg_advisory_xact_lock` por tenant: dos movimientos que juntos cerrarían un ciclo (A bajo B en una transacción, B bajo A en otra) se serializan, y el segundo comprueba contra el árbol ya confirmado. Un UPDATE que repite el mismo `parent_id` sale sin bloquear.
- **`trg_categories_path_coherent`** (constraint trigger, `DEFERRABLE INITIALLY DEFERRED`, al COMMIT): `path` es el `slug` si no hay padre y el `path` del padre más `/` más el `slug` si lo hay, los hijos siguen cumpliéndolo con el `path` de la fila, y la fila no está en un ciclo (esto cubre el INSERT, incluido uno de varias filas que se cuelgan unas de otras). Diferida para que un subárbol se recomponga en varias filas o sentencias.

El BEFORE rechaza con `23514` el ciclo (409 `CONFLICT_CHECK_VIOLATION` en la API) y con `23503` el padre inexistente o ajeno (409 `CONFLICT_FOREIGN_KEY`); el servicio rechaza antes con 400 `VALIDATION_CATEGORY_CYCLE`. El diferido falla en el COMMIT y, en un COMMIT fallido, el error llega sin SQLSTATE y saldría como 500: no se alcanza por el flujo normal (el servicio calcula el `path` y rechaza el ciclo antes), y su mapeo a 409 no se promete. El tenant del padre ya lo garantiza la FK compuesta `(parent_id, tenant_id)`. Invariantes 255 a 260, y la prueba de concurrencia con dos conexiones en `apps/api/src/db/categoryTree.integration.test.ts`.

**Contrato para quien carga categorías por fuera de la API (ETL, SQL a mano).** (1) Calcular el `path` él mismo: el que no coincide se rechaza al COMMIT. (2) Tocar las filas en `id` ascendente, que es el orden en que `lockCategoryTree` las bloquea: una carga así, sin otro bloqueo previo, no se interbloquea con la API (el trigger toma su bloqueo de asesoramiento después de la fila, igual que ella). No tomar a mano `pg_advisory_xact_lock` antes de las filas: contra la API sí da 40P01 (Postgres aborta una de las dos, sin corrupción). Dos cargas concurrentes con filas solapadas también pueden interbloquearse: no se corren en paralelo (WP-B23). (3) Cargar con `session_replication_role = replica` esquiva las dos guardas: antes del corte hay que correr un chequeo ejecutable sobre los datos reales (la consulta del invariante 259; WP-F02).

---

### 4.19 La recepción en dos pasos y quién la lee (WP-C15, `0050_goods_receipts_workflow.sql`)

- `goods_receipts` y `goods_receipt_lines` se leen con `market.purchase_order:read` **o** `:receive` (antes, por tenant): el vendedor no las lee. El depósito las lee a nivel de base, incluso las contabilizadas (una política por fila no esconde columnas); su DTO de la API no lleva precios.
- `goods_receipts.fx_rate_to_pyg` admite NULL mientras la recepción es `draft`; el CHECK `receipt_posted_has_fx` lo exige en `posted`.
- `goods_receipt_lines.serial_numbers text[]` guarda los seriales del borrador (CHECK `receipt_line_serials_fit`: no más que las unidades recibidas); al contabilizar se vuelven filas de `serialized_units`.
- `app.receivable_order_lines(código)`: lo que el depósito ve de la orden (sin precios); `SECURITY DEFINER`, falla cerrado.
- `trg_receipt_draft_only` y `trg_receipt_line_draft_only`: una recepción `posted` o `cancelled` y sus líneas no se modifican. El invariante 94 (depósito × `purchase_orders`) se mantiene como excepción registrada.
- `receivable_order_lines` devuelve solo órdenes `sent` o `partially_received`. `receipts_insert` y `receipts_update` exigen además `market.purchase_order:read` para dejar una recepción en `posted`.
- `trg_po_line_terms_frozen` (`SECURITY DEFINER`, `BEFORE UPDATE OF unit_price_minor, qty_ordered`): el precio y la cantidad pedida de una línea no cambian con la orden fuera de `draft`; `qty_received` sí. Decisión provisional (WP-C15), reversible quitando el disparador.
- **Verificación.** Invariantes 248 a 254 (253: la congelación; 254: contabilizar exige `:read`).

### 4.20 El origen de un escenario convertido en orden de compra (WP-C16b, `0052_sourcing_conversion_guards.sql`)

Convertir un escenario de sourcing (RF-SRC-05) escribe `sourcing_scenarios.converted_to_po_id`. La base sostiene tres cosas, ninguna lógica de negocio:

- **El origen se escribe una vez** (`trg_scenario_conversion_write_once`, invariantes 261 y 262): de NULL a una orden, y de ahí no se mueve ni vuelve a NULL (ADR-026, igual que los asientos de `0020`).
- **Una orden es origen de un solo escenario** (índice único parcial `sourcing_scenarios_converted_po_key`, invariante 263).
- **La orden de origen no se borra** (la FK compuesta de `0023`, `NO ACTION`, invariante 264): la API lo traduce a un 409 y la orden se cancela.

Además, `sourcing_scenario_lines.position` (`NOT NULL DEFAULT 0`, expand) guarda el orden en que se cargaron las líneas: sin él, leerlas por `id` (un uuid aleatorio) las devolvía mezcladas. Borrar un escenario convertido lo permite la base (0032) y lo rechaza la API (decisión provisional de C16b): un `DELETE` en cascada desde `tenants` no se distingue de uno manual.

### 4.21 La caja: sesiones y movimientos (WP-C22, `0054_cash_sessions.sql`)

`cash_sessions` es el período entre abrir la caja (con su fondo contado) y cerrarla con el arqueo; las entradas y salidas de efectivo son `account_movements` con su `session_id`, append-only (desde `0057`; `cash_movements` quedó congelada, §4.23). El efectivo esperado **no se guarda editable**: es el fondo más los movimientos, por moneda (PYG y USD). La base sostiene, sin lógica de negocio:

- **Una sesión abierta por tenant** (índice único parcial `cash_sessions_one_open`, invariante 282).
- **Sesión cerrada, inmutable y sin movimientos nuevos** (`trg_cash_session_guard`, `trg_account_movement_guard`, invariantes 278, 283 y 285): nace abierta, solo pasa de abierta a cerrada, y la apertura no se reescribe.
- **El esperado coincide con los movimientos** al cerrar (invariante 284) y **la diferencia sin nota se rechaza** (CHECK `cash_session_difference_explained`, invariante 286). `difference_*` es una columna generada (contado − esperado).
- **Una salida no deja negativo el efectivo de su moneda** (invariante 279); el guarda toma la sesión `FOR UPDATE`, igual que el servicio, así que dos salidas simultáneas se serializan (prueba con dos conexiones en `packages/db/test/integration/cashbox_permissions.test.ts`).
- **Los dos guardas comprueban quién escribe antes de leer** (`app.cash_writer_allowed()`): a un rol sujeto a RLS le exigen `cashbox:read` y `:write` (42501) y sin contexto de tenant fallan cerrado; el dueño de la tabla pasa. Son `SECURITY DEFINER` y corren antes que el `WITH CHECK` de las políticas: sin esto revelaban si una sesión existe (también la de otro tenant) o si un esperado coincide. El mensaje de una salida de más no lleva la cifra del efectivo. Invariante 289 y `cashbox_permissions.test.ts`.
- **La apertura no cambia al cerrar** (fondo, fecha y quién abrió; invariante 292) y **una sesión no se cierra antes de abrirse** (CHECK `cash_session_closed_after_opened`, invariante 294).
- **Snapshot de moneda extranjera** (CHECK `account_movement_pyg_snapshot`, invariantes 280 y 281): PYG con `fx_rate_to_pyg = 1`; USD con `amount_pyg = round_pyg(amount_minor × fx / 100)`.
- **Append-only:** `account_movements` no admite UPDATE ni DELETE y `cash_sessions` no admite DELETE (invariantes 287 y 288, `guard_append_only`, más `REVOKE` a `joda_api`).

`0054` también fija el `search_path` de `app.round_pyg(numeric)` (`app, pg_temp`): el CHECK del snapshot la evalúa con el rol `joda_api`, cuyo `search_path` no incluye `app`, y sin eso fallaba con «type "pyg" does not exist». RLS y permisos: §7.

### 4.22 El último dueño y la sesión de un usuario activo (WP-C24, `0055` y `0056_last_owner_and_active_sessions.sql`)

Dos guardas de invariante sobre la administración de usuarios. Ninguna decide quién puede administrar: eso es de `apps/api` (`modules/settings`).

- **`guard_last_owner`** (`trg_staff_user_roles_last_owner`, AFTER DELETE OR UPDATE sobre `staff_user_roles`; `trg_staff_users_last_owner`, AFTER UPDATE OF `is_active` de true a false sobre `staff_users`): un tenant conserva al menos un usuario ACTIVO con el rol de sistema `owner`. Cada cambio que reduce dueños activos toma un candado de transacción por tenant (`pg_advisory_xact_lock`) y recién entonces cuenta, en una sentencia nueva: en READ COMMITTED la segunda de dos peticiones concurrentes ve el commit de la primera y se rechaza. La inactividad del usuario (o que no tenga el rol) se lee después de tomar el candado, para que tres transacciones concurrentes no dejen cero dueños activos. En REPEATABLE READ falla cerrado con `40001`; falla cerrado también si el tenant no tiene el rol `owner` sembrado. Error `23514` con `CONSTRAINT = 'staff_last_owner'`. Un dueño inactivo no cuenta (decisión de WP-C24).
- **`guard_session_active_user`** (`trg_staff_sessions_active_user`, BEFORE INSERT sobre `staff_sessions`): una sesión nace solo para un usuario activo de su tenant. Lee la fila del usuario con `FOR SHARE`: choca con la baja concurrente (que espera o se resuelve contra la sesión recién creada) y cierra la carrera entre un login y una desactivación. Error `23514` con `CONSTRAINT = 'staff_session_active_user'`.
- **Mecanismo.** Las dos son `SECURITY DEFINER` con `search_path = app, pg_temp` (invariante 29: leen tablas) y sin `EXECUTE` para PUBLIC. `0055` agrega el valor `user_deactivated` a `staff_session_revocation_reason` (`ALTER TYPE ... ADD VALUE` va en su propia migración).
- **Verificación.** Invariantes 295 a 302 (con control positivo en cada prueba de comportamiento) y, con dos conexiones reales, `lastOwner.integration.test.ts` (incluida la carrera de tres transacciones) y `sessionActiveUser.integration.test.ts`.

### 4.23 Cuentas financieras: un solo ledger de dinero (WP-T01, `0057_financial_accounts.sql`)

`financial_accounts` (tipo, moneda, cuenta contable, `is_cashbox`, archivado), `account_movements` (append-only) y `account_balances` (proyección que solo escriben los disparadores). Las reglas son RN-TES-01 a 07.

- **El signo vive en `app.account_balance_delta`**; `v_account_balance_drift` compara el saldo con Σ movimientos y tiene que estar vacía.
- **La caja son dos cuentas** (`is_cashbox`, una por moneda). `cash_opening` y `cash_count` solo los escribe la base desde `trg_cash_session_settle`; no cuentan para el esperado de la sesión. La sesión guarda lo que se declara por la diferencia (`opening_note`, `opening_fx_rate_to_pyg`, `closing_fx_rate_to_pyg`).
- **Por qué ese disparador genera movimientos y no contradice ADR-026.** No decide nada: la cuenta es la de la caja de esa moneda, el importe y el sentido son la resta entre lo que dicen los libros y lo que la persona contó, y la nota y el cambio los declara ella (si faltan, rechaza). Es la proyección de saldos del ADR aplicada al arqueo: materializa el invariante «el saldo de la caja es el efectivo contado», que en el servicio quedaría a merced de que nadie escriba por fuera. Qué asiento generar por esa diferencia sigue siendo del dominio (WP-H01). Falla cerrado si faltan las cuentas de la caja y las bloquea en orden de `id`.
- **Guardas:** `guard_financial_account` (naturaleza y moneda fijas, archivar con saldo cero, cuenta contable coherente), `guard_account_movement` (permiso antes de leer, sesión `FOR UPDATE`, cuenta `FOR SHARE`, inverso exacto y único; el de un movimiento de caja pide además el permiso de caja) y `apply_account_movement` (saldo `FOR UPDATE`; solo la caja no queda negativa). Invariantes 303 a 327, `account_ledger_concurrency.test.ts` y `account_ledger_backfill.test.ts` (la migración sobre una caja en uso).
- **Expand/contract:** `0057` copia `cash_movements` al ledger (mismo id), reconstruye las diferencias de apertura y arqueo de las sesiones existentes y falla si no cuadra. La tabla vieja queda congelada; la borra WP-C22d.

### 4.24 Categorías de movimiento (WP-T02, `0058_movement_categories.sql`)

`movement_categories` (nombre único por tenant, sentido, `system_code`, desactivación) y `account_movements.category_id`, que todo movimiento lleva (`account_movement_has_category`; WP-T03 la relaja para las transferencias). Las reglas son RN-TES-08.

- **Quién escribe qué.** `guard_movement_category`: las del sistema (`system_code`) las crea solo el sistema; sentido, código y origen no cambian; las protegidas no se desactivan (CHECK). `set_account_movement_category` (antes del movimiento, después de `guard_account_movement`): pone la categoría de los movimientos del sistema, copia la del original en el inverso y valida tenant, sentido y estado de la elegida (`FOR SHARE`). `guard_movement_category` solo comprueba. `set_account_movement_category` además **asigna**: pone la categoría por defecto de lo que nadie elige (saldo inicial, ajuste, apertura y arqueo → «Saldos y ajustes»; un movimiento de caja sin categoría → «Otro ingreso» u «Otro egreso» según el sentido). Es una **excepción registrada** a «triggers solo para invariantes» (ADR-026): se hizo en la base para que la API anterior siga registrando durante el despliegue (la migración va primero) y para que ninguna ruta, ni un INSERT directo, deje un movimiento sin categoría; la elección de negocio —qué categoría lleva un egreso— sigue siendo de la API y de la pantalla, y si se decide exigir la categoría, se retira el default (decisión provisional de `docs/decisiones/WP-T02.md`).
- **Expand/contract y excepción sancionada a la inmutabilidad del ledger.** La migración completa `category_id` de las filas existentes con la misma regla, y para eso apaga `trg_account_movements_immutable`: es la única vez que `account_movements` admite un UPDATE. Es atómica (una sola transacción, `--single-transaction`), con la tabla bloqueada (`LOCK TABLE ... IN ACCESS EXCLUSIVE MODE`), y el guarda vuelve a `O` antes del `COMMIT`; el invariante 335 lo comprueba y `movement_categories_backfill.test.ts` prueba la migración sobre filas en uso. Ninguna otra migración ni ruta puede repetirlo.
- **Verificación.** Invariantes 328 a 336, `account_ledger_concurrency.test.ts` (desactivar contra un movimiento) y `movement_categories_backfill.test.ts`.

### 4.25 Transferencias entre cuentas (WP-T03, `0059_account_transfers.sql`)

Sin tabla nueva: `account_movements.transfer_id` (uuid, nulo fuera de una transferencia) y el tipo `transfer`. Una transferencia son dos filas con el mismo `transfer_id`, una de salida y otra de entrada; el inverso son dos `reversal` con su propio `transfer_id` y `reverses_movement_id` a cada pata original. Las reglas son RN-TES-09.

- **CHECK.** `account_movement_has_category` pasó a `(transfer_id IS NULL) = (category_id IS NOT NULL)` (las patas no llevan categoría); `account_movement_transfer_kind` (solo `transfer` y `reversal` llevan `transfer_id`); `account_movement_transfer_date` (`occurred_at <= created_at`, y en la caja `occurred_at = created_at`); índice único `(transfer_id, account_id)`.
- **Invariantes.** `trg_account_transfer_complete` (`CONSTRAINT TRIGGER` diferido): dos patas, entrada y salida, cuentas distintas del tenant, misma fecha y mismo `amount_pyg`, y mismo importe y cambio si la moneda es la misma. `guard_account_movement`: orden ascendente de `account_id` (bloqueo sin interbloqueo) y el XOR del inverso de una sola pata.
- **Expand/contract.** Solo agrega una columna nula y relaja un CHECK; la API anterior sigue registrando. `LOCK` sobre `cash_sessions` y `account_movements`: se aplica sola.
- **Verificación.** Invariantes 337 a 347 y `transfers.integration.test.ts`.

### 4.26 Cobros y señas a una cuenta (WP-T04, `0060_collections_to_accounts.sql`)

`payments` gana `account_id` (cuenta destino; nulo en los cobros que no pasan por una cuenta), `fee_rate_bp` y `fee_pyg` (snapshot de la comisión); `account_movements` gana `payment_id` y `payment_component` (`collection`, `fee`, `refund`); tabla nueva `collection_fee_rates` (`tenant_id`, `method`, `rate_bp`; sin fila rige el valor del v2) y las categorías de sistema `sale_refund`, `deposit` y `deposit_refund`. `payments` deja de tener la política abierta `tenant_access`: se lee con `accounting.account:read`, inserta quien cobra (sin `RETURNING`) y `joda_api` no actualiza ni borra (funciones `payment_for_refund`, `mark_payment_refunded` y `order_unrevertable_payments` para quien devuelve). Las reglas son RN-COB-01 a 09.

- **CHECK.** `payment_fee_consistent` (`fee_pyg = app.round_pyg(amount × rate / 10000)` y menor que el cobro), `payment_account_is_captured`, `payment_fee_needs_account`; `account_movement_payment_component`, `account_movement_payment_shape` (regular, guaraníes, sin transferencia; entra solo la `collection`) y `account_movement_payment_date`; índices únicos `payments_one_collection_per_order` y `account_movements_payment_once` (una entrada y a lo sumo una comisión por cobro).
- **Invariantes.** `guard_payment` (quién escribe; un cobro a una cuenta no cambia salvo `captured → refunded` con todo devuelto), `guard_account_movement` (el movimiento es el del cobro: cuenta, fecha, importe y efectivo ⇔ caja; la devolución no pasa de lo cobrado), `set_account_movement_category` (la categoría por componente, nunca la del cliente) y tres disparadores diferidos (`trg_payment_movements_complete`, que además ata el cobro a un pedido cobrable por lo que falta o a una seña; `trg_deposit_payment_matches`, `trg_refund_matches_deposit`); `trg_deposit_payment_immutable` y el índice único `customer_deposits_one_per_payment` (el cobro de una seña no cambia y sirve a una sola).
- **Expand/contract.** Solo agrega columnas con valor por defecto, una tabla, una categoría y políticas; la API anterior sigue registrando (sin `payment`). `LOCK` sobre `cash_sessions`, `payments` y `account_movements`: se aplica sola.
- **Verificación.** Invariantes 348 a 365 y `collections.integration.test.ts`.

### 4.27 Egresos y pagos a proveedor (WP-T05, `0061_expenses_supplier_payments.sql`)

`account_movements` gana `supplier_payment_id` (el pago a proveedor del que nace) y `reference` (el comprobante de texto de un gasto); tabla nueva `supplier_payments` (`tenant_id`, `purchase_order_id`, `kind` pago o inverso, `reverses_payment_id`, `currency`, `amount_minor`, `fx_rate_to_pyg`, `amount_pyg`, `reference`, `reason`, `occurred_at`, `created_at`, `created_by`: la moneda de la orden con los cuatro campos). Permiso nuevo `accounting.entry:write`.

- **CHECK.** `supplier_payment_pyg_snapshot` (RN-DIN-04), `supplier_payment_reversal_has_target`, `supplier_payment_reference`, `supplier_payment_reason`, `supplier_payment_date` (no futuro; el inverso, de ahora); `account_movement_supplier_payment_shape`, `account_movement_reference` y `account_movement_regular_date` (`NOT VALID`); índices únicos `supplier_payments_reversed_once` y `account_movements_supplier_payment_once`.
- **Invariantes.** `guard_supplier_payment` (quién escribe; orden del tenant en estado de pago, en su moneda y con el pago bajo lo que falta, la orden `FOR UPDATE`; el inverso espeja al pago), `guard_account_movement` y `set_account_movement_category` (la categoría del pago y la de las que escribe el cobro), el disparador diferido `trg_supplier_payment_movement_complete` (cada pago tiene su movimiento: mismo valor, fecha, autor y, en la misma moneda, mismo importe y cambio) y `app.supplier_order_balance()` (lo debido y lo pagado de una orden; `app.po_due_minor` no se ejecuta fuera de la base).
- **Expand/contract.** Solo agrega columnas nulas, una tabla, un CHECK `NOT VALID` y políticas; la API anterior sigue registrando. `LOCK` sobre `cash_sessions` y `account_movements`: se aplica sola.
- **Verificación.** Invariantes 366 a 379 y `entries.integration.test.ts`.

## 5. Vistas

| Vista                          | Propósito                                                                    | Consumidor                   |
| ------------------------------ | ---------------------------------------------------------------------------- | ---------------------------- |
| `app.v_stock_available`        | `saldo − reservas vivas − unidades retenidas` por variante                   | API, backoffice              |
| `app.v_balance_drift`          | Proyección contra suma del libro. **Debe devolver cero filas.**              | Job nocturno, alertas        |
| `app.v_decant_yield`           | Merma real contra esperada por producto                                      | Reportes                     |
| `app.v_trial_balance`          | Balance de sumas y saldos por período                                        | Contabilidad                 |
| `app.v_sales_paid_undelivered` | Ventas `paid` con una línea de decant bajo pedido sin orden activa (WP-C13i) | API, backoffice              |
| `public.v_catalog_products`    | Catálogo publicado, sin costos ni proveedores                                | Storefront (`joda_readonly`) |
| `public.v_catalog_variants`    | Variantes publicadas con disponibilidad **booleana**                         | Storefront (`joda_readonly`) |

Las vistas públicas son el contrato con el storefront. **El storefront nunca lee tablas base.** Si leyera, el esquema interno se volvería API pública y no se podría refactorizar nada.

**Con qué permisos corre cada vista** (WP-B12, `0021_app_views_security_invoker.sql`):

- `v_trial_balance`, `v_balance_drift` y `v_decant_yield` son `security_invoker`: RLS se evalúa como en una consulta directa. Sin tenant, cero filas. `v_trial_balance` además exige `accounting.journal:read`, y `v_balance_drift` exige `inventory.stock:read`.
- **`v_balance_drift` vacía no significa "sin deriva"** para quien no ve los lotes. El chequeo de deriva corre con el rol de migraciones/CI, o con tenant y `inventory.stock:read`, y en ese caso verificando que ve lotes.
- `v_trial_balance` cuenta los asientos `posted` y `reversed`: una reversión compensa a su original (RN-CTB-06). La compensación vale en el total. Por período, cada asiento queda en el suyo: si la reversión cae en un período posterior, el original sigue en su período (un período cerrado no se reescribe) y la reversión impacta en el propio (invariante 65).
- `v_sales_paid_undelivered` (WP-C13i, `0048`) es `security_invoker`, exige `inventory.decant:plan` dentro de la vista (sin él o sin contexto, cero filas: `decant_work_orders` solo la lee el personal, y sin la compuerta un cliente vería toda línea como «sin orden») y no trae costos, importes, cliente ni fecha de cobro (el `deposito` no tiene `sales.order:read`).
- `public.v_catalog_*` corren como su dueño a propósito, para que `joda_readonly` vea el catálogo publicado.
- `v_stock_available` es `security_invoker` desde WP-B12b (`0022_stock_available_invoker.sql`): exige solo tenant, así que el vendedor la ve y otro tenant no. `v_catalog_variants` ya no la lee: calcula `saldo − reservas vivas` desde `inventory_balances` y `stock_reservations` dentro de la propia vista, que sigue corriendo como su dueño. No se la leyó a través de una vista interna porque esa vista también correría como su dueño y el `ALTER DEFAULT PRIVILEGES` de 0010 se la concedería a `joda_api`. La fórmula queda escrita dos veces, y el invariante 66 verifica que las dos coincidan.

`v_catalog_variants` expone `in_stock` como booleano, nunca la cantidad: el stock es información competitiva.

---

## 6. Índices relevantes

Más allá de las claves primarias y foráneas:

| Índice                           | Sobre                                                                                               | Para qué                        |
| -------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------- |
| `products_facets_gin`            | `products.facets` (GIN, `jsonb_path_ops`)                                                           | Filtros del storefront          |
| `products_search_gin`            | `products.search_vector` (GIN)                                                                      | Búsqueda de texto               |
| `lots_variant_fifo`              | `(tenant_id, variant_id, received_at)` parcial                                                      | Selección FIFO                  |
| `lots_variant_fefo`              | `(tenant_id, variant_id, expiry_at)` parcial                                                        | Selección FEFO                  |
| `mov_lot_time`                   | `(lot_id, occurred_at, id)`                                                                         | Historial de lote               |
| `reservations_live`              | `(tenant_id, variant_id)` parcial `WHERE released_at IS NULL`                                       | Cálculo de disponible           |
| `reservations_expiry`            | `(expires_at)` parcial                                                                              | Job de liberación               |
| `reservations_lot_live`          | `(lot_id)` parcial `WHERE released_at IS NULL`                                                      | Apertura y plan (0041)          |
| `reservations_reference_live`    | `(reference_type, reference_id)` parcial `WHERE released_at IS NULL`                                | Soltar las de un origen (0041)  |
| `product_categories_one_primary` | `(product_id)` único parcial `WHERE is_primary`                                                     | Invariante de breadcrumb        |
| `decant_wo_one_active_per_line`  | `decant_work_orders (sale_order_line_id)` único parcial `WHERE status <> 'cancelled'`               | Una orden activa por línea (H3) |
| `decant_wo_by_line`              | `decant_work_orders (tenant_id, sale_order_line_id)` parcial `WHERE sale_order_line_id IS NOT NULL` | Canceladas de una línea (0048)  |
| `unposted_open`                  | `(tenant_id, occurred_at)` parcial `WHERE resolved_at IS NULL`                                      | Bandeja de eventos              |

Los índices parciales importan: `lots_variant_fifo` solo cubre lotes con estado utilizable, así que no crece con el histórico agotado.

---

## 7. Seguridad a nivel de fila

Toda tabla con `tenant_id` tiene RLS habilitado **y forzado**, con una política de aislamiento **RESTRICTIVE** más una permisiva base (WP-B10, `0016_rls_tenant_isolation_restrictive.sql`):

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

Encima, políticas de permiso sobre lo sensible: `journal_entries`, `chart_of_accounts`, `customer_deposits`, `sourcing_scenarios`, `suppliers`, `purchase_orders`, `inventory_lots`. En esas tablas no hay `tenant_access` para los comandos que cubre la política de permiso: ahí la permisiva es la de permiso, así que el resultado es tenant **Y** permiso.

Qué comandos cubre la política de permiso, en cada una:

- **Lectura (SELECT):** las siete, desde 0010.
- **Escritura de `stock_reservations`** (0041, WP-C18b): INSERT con el permiso del `reason` de la reserva y UPDATE con el mismo permiso (o la audiencia `system`, si la reserva está sin liberar y queda liberada: el job; ninguna rama limita qué otras columnas cambia el UPDATE: WP-B21); sin DELETE. Detalle en `docs/security-spec.md` §3.1.
- **Escritura:** `suppliers`, `purchase_orders`, `inventory_lots`, `chart_of_accounts` y `customer_deposits` desde 0030 (WP-B11): INSERT y UPDATE con su permiso de escritura, una política por comando, y DELETE denegado salvo en `purchase_orders` en borrador. `journal_entries` tiene su INSERT desde 0010 y su mapa de estados desde 0020. `sourcing_scenarios` tiene INSERT desde 0010 y UPDATE y DELETE desde 0032 (WP-B11b), los tres con `market.sourcing:write`, y su tabla hija `sourcing_scenario_lines` tiene los cuatro comandos con permiso desde 0032 (lectura con `market.sourcing:read`, escritura con `:write`); son las únicas de estas tablas donde el DELETE existe sin condición de estado. Las tablas que cuelgan de ellas y el ledger, desde 0034 (WP-B11d): `inventory_movements` (INSERT según `movement_type`, sin UPDATE ni DELETE), `purchase_order_lines` (la lectura exige `market.purchase_order:read`; agregar y quitar líneas, la orden padre en borrador), `goods_receipts` y `goods_receipt_lines` (recepciones sin DELETE) y el DELETE de `sale_orders` (solo en borrador); el SELECT de las demás sigue por tenant. `customer_deposits.sale_order_id` pasa a `ON DELETE RESTRICT`.
- **El costo del ledger (0037, WP-B11f):** `inventory_movements` y `movement_cost_allocations` se leen con `inventory.stock:read`, como `inventory_lots`. El vendedor no obtiene `inventory_movements.total_cost_pyg` por ninguna vía. RLS decide por fila, no por columna: se cierra la tabla entera, y las capas de costo también, porque su suma por `movement_id` es ese mismo total. En `movement_cost_allocations` la `tenant_access` `FOR ALL` pasó a una política por comando: el INSERT exige el permiso del movimiento y que sea de la transacción (0039, WP-B11e, 4.10), UPDATE y DELETE no tienen política.

- **Las cuentas (0057, WP-T01):** `financial_accounts` y `account_balances` se leen con `accounting.account:read`; `account_movements` con ese permiso o, si son de una sesión, con `accounting.cashbox:read`. Escribir cuentas, saldos iniciales, ajustes e inversos exige `accounting.account:write`; un movimiento de caja, `accounting.cashbox:write`. `account_balances` no tiene escritura para `joda_api`. El vendedor solo tiene `app.list_collection_accounts()`, sin saldos.
- **Las categorías (0058, WP-T02):** `movement_categories` se lee con `accounting.account:read` o `accounting.cashbox:read` y se escribe con `accounting.account:write` (dueño; el INSERT exige además poder leer y `system_code` nulo). Sin DELETE. El vendedor no las lee. Ninguna política de `account_movements` cambió.
- **Las transferencias (0059, WP-T03):** se escriben con `accounting.transfer:write` (dueño y encargado; el INSERT exige además `account:read` y, en la caja, `cashbox:write`) por una política propia; la de administrar cuentas exige `transfer_id IS NULL`. El vendedor no transfiere.
- **Los egresos y los pagos a proveedor (0061, WP-T05):** se escriben con `accounting.entry:write` (dueño y encargado; el INSERT exige además `account:read` y, en la caja, `cashbox:write`; el pago, leer la orden) por políticas propias; `supplier_payments` es de solo agregar y el inverso lo escribe `accounting.account:write`. Las políticas de la caja y de administrar cuentas exigen `supplier_payment_id IS NULL`. El vendedor no registra egresos.
- **La caja (0054, WP-C22; el ledger se mudó en 0057):** `cash_sessions` y `account_movements` con sesión se leen con `accounting.cashbox:read` y se escriben con `accounting.cashbox:write` (que exige además poder leer, §3.1), una política por comando. El INSERT de una sesión exige `opened_by` = el usuario de la sesión, el cierre `closed_by` y el de un movimiento `created_by`. Vendedor y depósito no leen ni escriben (invariantes 289 a 291) y quien solo lee no escribe ni cierra (`cashbox_permissions.test.ts`).
- **El COGS y los snapshots de costo fuera del alcance del vendedor (0053, WP-B11g):** `sale_cogs_entries` se lee con `sales.cogs:read` y se inserta con el permiso de su origen, sin UPDATE ni DELETE (y con `guard_append_only`). `audit_log` se lee con `settings.audit:read`, `idempotency_keys` solo con el usuario que la escribió (`created_by`) y `unposted_events` con `accounting.journal:read`: las tres dejaron la `tenant_access` `FOR ALL` por políticas por comando. `goods_receipts` y sus líneas: con `market.purchase_order:receive` sin `:read`, solo las que no están `posted`. El depósito sigue leyendo el costo de lote y del ledger con `inventory.stock:read` (WP-B11k).

La tabla de permisos por comando y la trampa de la lectura (un rol que escribe sin poder leer) están en `docs/security-spec.md` §3.1.

**Por qué RESTRICTIVE.** Las políticas permisivas se combinan con OR. Hasta WP-B10, `tenant_isolation` era permisiva (el default de Postgres), así que en las siete tablas de arriba alcanzaba con tener el permiso para leer filas de **cualquier** tenant. Una restrictiva se combina con AND contra todas las demás. El invariante 23 falla si aparece una tabla con RLS sin `tenant_isolation` RESTRICTIVE.

**`FORCE` es necesario** porque sin él el dueño de la tabla eludiría las políticas. Y la API se conecta con `joda_api`, creado `NOBYPASSRLS`: si usara `service_role`, nada de esto se evaluaría.

**Dos excepciones, sin `tenant_id` ni RLS, por diseño — no un olvido** (WP-B08, `packages/db/migrations/0014_rls_sweep.sql`):

- `permissions` — catálogo global de códigos de permiso, el mismo para todos los tenants.
- `tenants` — la tabla que define los tenants no puede tener su propio `tenant_id`. Tiene su propia política, `id = app.current_tenant_id()`, **permisiva y `FOR ALL`**: cualquier sesión del tenant la escribe, sin permiso (`reservation_ttl_hours` incluido). Es anterior a WP-C18b y queda anotado como WP-B21.

Cualquier otra tabla de `app.*` sin RLS es un descuido: `packages/db/tests/invariants.sql` (invariante 22) falla si aparece una. La motivación de este chequeo fue real, no hipotética — `product_media` tuvo exactamente este hueco durante todo WP-C09 (subida de imágenes de catálogo), detectado recién en la revisión cruzada: tenía una FK a `products`, pero ninguna FK de Postgres evalúa RLS, así que un `product_id` de otro tenant la pasaba igual. **La FK sola nunca alcanza para aislar por tenant** — cualquier tabla nueva que dependa del tenant solo por una FK transitiva necesita su propio `tenant_id`, punto.

---

## 8. Cómo agregar una vertical de producto

Ejemplo con "Accesorios" ya presente; para una nueva:

```sql
-- 1. Extender el enum
ALTER TYPE app.product_kind ADD VALUE 'candle';

-- 2. Tabla de detalles con la FK compuesta Y su propio tenant_id — la FK a
-- products NO alcanza para aislar por tenant (los checks de integridad
-- referencial de Postgres no evalúan RLS; ver WP-B08,
-- packages/db/migrations/0014_rls_sweep.sql, motivado por un producto de
-- OTRO tenant que pasaba la FK de product_media sin que nada lo notara).
CREATE TABLE app.candle_details (
  tenant_id   uuid NOT NULL REFERENCES app.tenants(id) ON DELETE CASCADE,
  product_id  uuid PRIMARY KEY REFERENCES app.products(id) ON DELETE CASCADE,
  kind        app.product_kind NOT NULL DEFAULT 'candle' CHECK (kind = 'candle'),
  wax_type    text NOT NULL,
  burn_hours  integer CHECK (burn_hours > 0),
  FOREIGN KEY (product_id, kind) REFERENCES app.products(id, kind)
);

-- 3. RLS — misma política que toda tabla con tenant_id (§7 de este
-- documento). Una migración nueva no hereda el bucle automático de
-- 0010_security_rls.sql (ya corrió); declarala explícita:
ALTER TABLE app.candle_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.candle_details FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.candle_details
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
```

El service que inserte en `candle_details` también tiene que pasar
`tenant_id` (el de `ctx`, igual que cualquier otro insert) — RLS protege la
FILA, no evita por sí solo insertar una fila propia que referencia un
`product_id` ajeno. Verificar que el producto exista PARA EL TENANT antes de
insertar (`findProductRow` dentro de `withTenantTx`, mismo patrón que
`createVariant`, WP-C08) sigue siendo responsabilidad del código, no de RLS.

Después: esquema Zod en `packages/contracts`, mapper de facetas en `packages/domain/src/catalog/facets.ts`, formulario en el admin. **Ninguna tabla existente se modifica.**

> `ALTER TYPE ... ADD VALUE` no puede correr dentro de un bloque de transacción en algunas versiones. Va en su propia migración, separada de la creación de la tabla.

---

## 9. Migraciones

**Política expand/contract**, siempre:

| Paso                                              | Deploy  |
| ------------------------------------------------- | ------- |
| Agregar la columna nueva (nullable o con default) | N       |
| Escribir en ambas columnas                        | N       |
| Migrar los datos existentes                       | N o N+1 |
| Dejar de leer la vieja                            | N+1     |
| Eliminar la vieja                                 | N+2     |

Nunca `DROP COLUMN` en el mismo deploy que deja de usarla. Nunca editar una migración ya aplicada: siempre una nueva.

Después de cada migración: `pnpm db:pull` para regenerar `schema.prisma`, y commitear el resultado en el mismo PR.

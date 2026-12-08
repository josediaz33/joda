-- =====================================================================
-- 0053_sale_cogs_read_permission.sql  (WP-B11g, ADR-016)
--
-- DEFECTO. B11f (0037) cerró el ledger y sus capas de costo al vendedor, pero
-- el mismo costo seguía legible por otras columnas y tablas que RLS no
-- escondía, conectado como `joda_api` con la sesión del vendedor:
--
--   · `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg`: el costo de lo
--     vendido que C19 llena al confirmar (y la ejecución de un decant suma).
--     El vendedor lee sus pedidos, y RLS decide por fila, no por columna.
--   · `audit_log.after`: la apertura de un frasco y el alta de un lote guardan
--     `unitLandedCostPyg`; `market.receipt.post`, el costo puesto. Se leía por
--     tenant (`tenant_access` FOR ALL con `true`).
--   · `idempotency_keys.response`: la respuesta guardada de un ajuste, de
--     `inventory.lot.create` o de una contabilización de recepción trae
--     costos. Se leía por tenant: cualquiera leía la respuesta de otro.
--   · `unposted_events.payload`: el evento `receipt.posted` lleva
--     `landed_cost_pyg`, `supplier_payable_pyg` y `freight_paid_pyg`. Se leía
--     por tenant.
--
-- Y el depósito (`market.purchase_order:receive` sin `:read`) leía las
-- recepciones CONTABILIZADAS, con su precio unitario, flete prorrateado,
-- tipo de cambio y gastos (0050 lo dejó explícito: «el DTO no lleva precios,
-- pero una política por fila no puede esconder columnas»), y las mismas tres
-- vías de arriba.
--
-- DECISIÓN DE JOSÉ (2026-12-02, WP-B11g). El COGS sale de `sale_orders` y
-- `sale_order_lines` a una tabla propia con su política RLS, y se lee con un
-- permiso nuevo `sales.cogs:read`, que tienen solo `owner` y `manager`.
-- Descartado: un DTO de la venta distinto por rol (RLS no filtra columnas: un
-- cliente SQL con la credencial del vendedor seguiría leyendo `cogs_pyg`).
--
-- CORRECCIÓN, en seis partes.
--
-- 1. `app.sale_cogs_entries`: EL COGS COMO ASIENTOS QUE SOLO SE AGREGAN. Una
--    fila por hecho que mueve el costo de una línea: la confirmación
--    (`confirm`, positivo), la ejecución de un decant bajo pedido (`decant`,
--    positivo), la anulación (`refund`, negativo) y la carga de lo que ya
--    había en las columnas viejas (`backfill`). El COGS de una línea es la
--    suma de sus filas y el del pedido, la de sus líneas: la identidad
--    «pedido = Σ líneas» que el servicio verificaba a mano queda en la forma
--    de la tabla. Por qué filas y no un saldo que se actualiza: quien escribe
--    el costo (el vendedor al confirmar, el depósito al ejecutar un decant)
--    NO lo puede leer, y un `UPDATE ... SET cogs = cogs + x WHERE id = ...`
--    lee la fila (evalúa la política de lectura, la «trampa de la lectura»
--    de 0037) y afectaría cero filas. Un `INSERT` sin `RETURNING` no lee
--    nada. `joda_api` no tiene UPDATE ni DELETE, y el trigger
--    `guard_append_only` (el de `inventory_movements` y `audit_log`) frena
--    también al dueño de la tabla: corregir es otra fila.
--
--    FK compuesta (línea, pedido, tenant) → `sale_order_lines`: la fila no
--    puede atar una línea a un pedido que no es el suyo ni cruzar tenants
--    (la FK no evalúa RLS, por eso lleva `tenant_id`). Un CHECK ata el signo
--    al origen.
--
-- 2. QUIÉN LEE Y QUIÉN ESCRIBE `sale_cogs_entries`:
--
--      SELECT  audiencia `staff` Y `sales.cogs:read` (owner y manager)
--      INSERT  `confirm` con `sales.order:write`, `decant` con
--              `inventory.decant:execute`, `refund` con `sales.order:refund`;
--              `backfill`, nadie (solo esta migración)
--      UPDATE / DELETE  nadie (sin política y sin privilegio)
--
--    El vendedor y el depósito escriben sin leer, a propósito: lo registran
--    SIN `RETURNING` (la misma excepción que el movimiento `sale` del
--    vendedor, 0037). `(SELECT app.has_permission(...))` para que se evalúe
--    una vez por sentencia.
--
-- 3. LAS COLUMNAS VIEJAS (expand/contract). `sale_orders.cogs_pyg` y
--    `sale_order_lines.cogs_pyg` NO se borran en este despliegue: se copian a
--    la tabla nueva (`backfill`, una fila por línea con costo), se ponen en
--    cero y un CHECK las fija en cero, para que ningún escritor viejo deje
--    un costo donde el vendedor lo lee. Si un pedido no cerraba contra sus
--    líneas, la migración falla en vez de inventar a qué línea va la
--    diferencia. Borrarlas es WP-B11i (contract), en un despliegue posterior.
--    Hoy no hay datos de producción (v2 sigue en Dexie hasta el bloque F):
--    el CHECK rompería a un escritor viejo durante el despliegue, y se
--    prefiere eso a que escriba un costo legible.
--
-- 4. `audit_log`, `idempotency_keys` y `unposted_events` dejan de leerse por
--    tenant. La `tenant_access` FOR ALL con `true` se reemplaza por una
--    política por comando:
--
--      tabla             SELECT                         INSERT          UPDATE / DELETE
--      ----------------  -----------------------------  --------------  ----------------
--      audit_log         `settings.audit:read` (owner)  tenant          sin privilegio
--      idempotency_keys  la fila es del usuario de la   ídem            nadie
--                        sesión (`created_by`)
--      unposted_events   `accounting.journal:read`      tenant          tenant (WP-C20d)
--
--    · `audit_log`: ningún procedimiento de la API la lee; se escribe en cada
--      mutación, con `createMany` (sin `RETURNING`) desde este WP. La lee el
--      permiso nuevo `settings.audit:read`, que siembra solo el `owner`
--      (decisión provisional: la opción más restrictiva; el `manager` lo
--      recibe con una línea del seed).
--    · `idempotency_keys`: la API solo lee la clave de quien repite la
--      petición, para devolverle SU respuesta. Columna nueva `created_by`
--      (por defecto, el usuario de la sesión) y la fila se lee y se escribe
--      solo con el mismo usuario. La columna se agrega SIN default y el
--      default se fija después, para que las filas anteriores queden con
--      `created_by` nulo (un `ADD COLUMN ... DEFAULT` volátil las llenaría
--      con el usuario de la sesión de la migración). Nadie las lee: repetir
--      una de esas claves, o la de otro usuario, choca con el UNIQUE y la
--      transacción se revierte, sin doble efecto (409).
--    · `unposted_events`: la bandeja contable la lee quien lee asientos (lo
--      que WP-C20d ya fijaba). La escritura queda como estaba (por tenant):
--      la escritura con permiso y `posting_rules` siguen siendo de WP-C20d.
--
-- 5. EL DEPÓSITO NO LEE LA FILA DE UNA RECEPCIÓN CONTABILIZADA. Con
--    `:receive` y sin `:read`, ve las recepciones que no están `posted`
--    (borradores y canceladas, que no llevan precios: el borrador nace con
--    `unit_price_minor` = 0 y sin fx ni gastos, y una cancelada fue un
--    borrador) y sus líneas. Quien tiene `:read` las ve todas. Lo que hace la
--    API del depósito (cargar, listar y cancelar borradores) no lee
--    contabilizadas.
--
--    ESTO NO LE ESCONDE EL PRECIO DE LO RECIBIDO. Con `inventory.stock:read`
--    el depósito sigue leyendo, por SQL, el lote que nace de cada línea
--    contabilizada (`inventory_lots.unit_cost_minor`, `currency`,
--    `fx_rate_to_pyg`, `unit_landed_cost_pyg`, `landed_cost_pyg` y
--    `goods_receipt_line_id`, que lo cruza con la línea), el movimiento
--    `purchase_receipt` del ledger con su `total_cost_pyg` y las capas de
--    `movement_cost_allocations`; y la ejecución de un decant le devuelve el
--    `cogs`. Es el diseño de 0037 («ver stock, lotes y costos de lote») y
--    cerrarlo es WP-B11k, que José decide. Lo que este punto cierra es la
--    recepción en sí: proveedor, flete, gastos y tipo de cambio del
--    documento, que no viven en el lote.
--
-- 6. PERMISOS NUEVOS: `sales.cogs:read` y `settings.audit:read`. Como en 0039,
--    no se crean acá: los cargan `seed/0001_seed_base.sql` (`permissions` y
--    `app.seed_roles`) y `packages/contracts`. A un tenant existente le
--    llegan volviendo a correr el seed y `SELECT app.seed_roles(<tenant>)`
--    (el guion de corte de WP-F02). Hasta entonces `has_permission` da falso
--    y nadie los lee, que es lo seguro.
--
-- Lo que no cierra:
--   · WP-B11k: el depósito lee el costo de lote y del ledger (punto 5).
--   · WP-B11l: `app.list_sale_allocation_lots` (0042, SECURITY DEFINER) le
--     devuelve al vendedor `unit_landed_cost_pyg` de los lotes que puede
--     consumir; la API lo usa para costear el movimiento `sale`. Un
--     invariante lista las funciones SECURITY DEFINER que devuelven costos.
--   · WP-B11j: la base no comprueba que un asiento de COGS coincida con las
--     capas de costo de la línea (quien vende podía antes reescribir
--     `cogs_pyg` y ahora puede agregar una fila `confirm`).
--   · WP-B11h: `journal_lines` se sigue leyendo y escribiendo por tenant.
-- =====================================================================
SET search_path = app, public;

-- ---------------------------------------------------------------------
-- 1 y 2. sale_cogs_entries
-- ---------------------------------------------------------------------
CREATE TABLE app.sale_cogs_entries (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id          uuid NOT NULL REFERENCES app.tenants(id) ON DELETE RESTRICT,
  sale_order_id      uuid NOT NULL,
  sale_order_line_id uuid NOT NULL,
  cogs_pyg           app.pyg NOT NULL,
  source             text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sale_cogs_entries_sale_order_line_id_fkey
    FOREIGN KEY (sale_order_line_id, sale_order_id, tenant_id)
      REFERENCES app.sale_order_lines (id, sale_order_id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT sale_cogs_entry_sign CHECK (
       (source IN ('confirm', 'decant') AND cogs_pyg > 0)
    OR (source = 'refund' AND cogs_pyg < 0)
    OR (source = 'backfill' AND cogs_pyg <> 0))
);

CREATE INDEX sale_cogs_entries_order ON app.sale_cogs_entries (tenant_id, sale_order_id);
CREATE INDEX sale_cogs_entries_line ON app.sale_cogs_entries (sale_order_line_id);

COMMENT ON TABLE app.sale_cogs_entries IS
  'COGS de la venta (WP-B11g): filas que solo se agregan; el de una línea es la suma de sus filas. Lectura: sales.cogs:read.';

-- El default de 0010 da UPDATE y DELETE a joda_api: corregir es otra fila.
REVOKE UPDATE, DELETE ON app.sale_cogs_entries FROM joda_api;

-- Y tampoco el dueño de la tabla, como inventory_movements y audit_log (0009).
CREATE TRIGGER trg_sale_cogs_immutable
  BEFORE UPDATE OR DELETE ON app.sale_cogs_entries
  FOR EACH ROW EXECUTE FUNCTION app.guard_append_only();

ALTER TABLE app.sale_cogs_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.sale_cogs_entries FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.sale_cogs_entries AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY sale_cogs_read ON app.sale_cogs_entries
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND (SELECT app.has_permission('sales.cogs:read')));

CREATE POLICY sale_cogs_insert ON app.sale_cogs_entries
  FOR INSERT WITH CHECK (
       (source = 'confirm' AND (SELECT app.has_permission('sales.order:write')))
    OR (source = 'decant'  AND (SELECT app.has_permission('inventory.decant:execute')))
    OR (source = 'refund'  AND (SELECT app.has_permission('sales.order:refund'))));

-- ---------------------------------------------------------------------
-- 3. Las columnas viejas: copia, cero y CHECK (expand/contract)
-- ---------------------------------------------------------------------
DO $$
DECLARE
  v_order uuid;
BEGIN
  SELECT o.id INTO v_order
    FROM app.sale_orders o
   WHERE o.cogs_pyg <> COALESCE((SELECT sum(l.cogs_pyg) FROM app.sale_order_lines l
                                  WHERE l.sale_order_id = o.id), 0)
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION
      'El COGS del pedido % no cierra contra el de sus líneas: no se puede copiar a sale_cogs_entries',
      v_order;
  END IF;
END $$;

INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
SELECT l.tenant_id, l.sale_order_id, l.id, l.cogs_pyg, 'backfill'
  FROM app.sale_order_lines l
 WHERE l.cogs_pyg <> 0;

UPDATE app.sale_order_lines SET cogs_pyg = 0 WHERE cogs_pyg <> 0;
UPDATE app.sale_orders SET cogs_pyg = 0 WHERE cogs_pyg <> 0;

ALTER TABLE app.sale_orders
  ADD CONSTRAINT sale_orders_cogs_moved CHECK (cogs_pyg = 0);
ALTER TABLE app.sale_order_lines
  ADD CONSTRAINT sale_order_lines_cogs_moved CHECK (cogs_pyg = 0);

COMMENT ON COLUMN app.sale_orders.cogs_pyg IS
  'Retirada (WP-B11g): siempre 0. El COGS está en sale_cogs_entries; se borra en WP-B11i.';
COMMENT ON COLUMN app.sale_order_lines.cogs_pyg IS
  'Retirada (WP-B11g): siempre 0. El COGS está en sale_cogs_entries; se borra en WP-B11i.';

-- ---------------------------------------------------------------------
-- 4. audit_log, idempotency_keys y unposted_events
-- ---------------------------------------------------------------------
DROP POLICY tenant_access ON app.audit_log;
CREATE POLICY audit_read ON app.audit_log
  FOR SELECT USING ((SELECT app.has_permission('settings.audit:read')));
CREATE POLICY tenant_access_insert ON app.audit_log
  FOR INSERT WITH CHECK (true);

-- Sin default al agregarla: las filas anteriores quedan en nulo (nadie las lee).
ALTER TABLE app.idempotency_keys ADD COLUMN created_by uuid;
ALTER TABLE app.idempotency_keys
  ALTER COLUMN created_by SET DEFAULT app.current_user_id();
DROP POLICY tenant_access ON app.idempotency_keys;
CREATE POLICY idempotency_own_read ON app.idempotency_keys
  FOR SELECT USING (created_by = app.current_user_id());
CREATE POLICY idempotency_own_insert ON app.idempotency_keys
  FOR INSERT WITH CHECK (created_by = app.current_user_id());

DROP POLICY tenant_access ON app.unposted_events;
CREATE POLICY unposted_read ON app.unposted_events
  FOR SELECT USING ((SELECT app.has_permission('accounting.journal:read')));
CREATE POLICY tenant_access_insert ON app.unposted_events
  FOR INSERT WITH CHECK (true);
CREATE POLICY tenant_access_update ON app.unposted_events
  FOR UPDATE USING (true) WITH CHECK (true);
CREATE POLICY tenant_access_delete ON app.unposted_events
  FOR DELETE USING (true);

-- ---------------------------------------------------------------------
-- 5. Recepciones: el depósito no lee las contabilizadas
-- ---------------------------------------------------------------------
DROP POLICY receipts_read ON app.goods_receipts;
CREATE POLICY receipts_read ON app.goods_receipts
  FOR SELECT USING (
    app.has_permission('market.purchase_order:read')
    OR (app.has_permission('market.purchase_order:receive') AND status <> 'posted'));

DROP POLICY receipt_lines_read ON app.goods_receipt_lines;
CREATE POLICY receipt_lines_read ON app.goods_receipt_lines
  FOR SELECT USING (
    app.has_permission('market.purchase_order:read')
    OR (app.has_permission('market.purchase_order:receive')
        AND EXISTS (SELECT 1 FROM app.goods_receipts r
                     WHERE r.id = goods_receipt_lines.goods_receipt_id
                       AND r.tenant_id = goods_receipt_lines.tenant_id
                       AND r.status <> 'posted')));

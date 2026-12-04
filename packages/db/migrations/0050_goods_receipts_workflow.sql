-- =====================================================================
-- 0050_goods_receipts_workflow.sql  (WP-C15)
--
-- La recepción de compras en dos pasos, con el depósito sin ver precios.
--
-- CONTEXTO. El depósito tiene `market.purchase_order:receive` y no `:read`
-- (precios de compra), así que la política de lectura de `purchase_orders` y,
-- desde 0034, la de `purchase_order_lines` le ocultan la orden que recibe. No
-- se le da `:read`. El circuito (RN-REC-01): el depósito carga la recepción
-- en BORRADOR (`goods_receipts.status = 'draft'`: cantidades recibidas, lote del
-- fabricante, vencimiento y seriales, sin precios) y la CONTABILIZA (`posted`:
-- crea los lotes y los movimientos y mueve la orden) quien tiene `:read` y
-- `:receive`. Esta migración pone en la base lo que ese circuito necesita.
--
-- 1. LA LECTURA DE `goods_receipts` Y `goods_receipt_lines` (decisión de José,
--    2026-10-08, 0037 "qué queda fuera" 4). Una recepción contabilizada lleva
--    el precio unitario y el flete prorrateado de cada línea, con los que se
--    reconstruye el costo de lo que entró. Hasta ahora se leían por tenant: el
--    vendedor las veía. Pasan a `market.purchase_order:read` O
--    `market.purchase_order:receive`; el vendedor no tiene ninguno. El depósito
--    las lee porque carga y consulta sus borradores (y, a nivel de base, también
--    las contabilizadas: el DTO de la API del depósito no lleva precios, pero
--    una política por fila no puede esconder columnas. Es el mismo alcance que
--    ya tiene sobre los costos de lote con `inventory.stock:read`).
--
-- 2. `goods_receipts.fx_rate_to_pyg` PUEDE SER NULO MIENTRAS ES BORRADOR. El
--    tipo de cambio real, el flete, el despacho y los otros gastos los fija
--    quien contabiliza (RN-COS-01: el fx es el de la recepción, no el de la
--    orden); el depósito que carga el borrador no los conoce. `NOT NULL` pasa a
--    un CHECK: una recepción `posted` exige el tipo de cambio.
--
-- 3. `goods_receipt_lines.serial_numbers`. Los números de serie de los relojes
--    se cargan al desempacar, que es tarea del depósito y es anterior al
--    posteo. Guardarlos en la línea del borrador evita una tabla nueva: al
--    contabilizar se vuelven filas de `serialized_units` (RN-SER-01…04). Solo
--    una línea en unidades los lleva, y no más que las unidades que recibe.
--
-- 4. `app.receivable_order_lines(código)`: LO QUE EL DEPÓSITO VE DE LA ORDEN QUE
--    RECIBE, SIN PRECIOS. Es el patrón de `app.list_sale_allocation_lots`
--    (0042): SECURITY DEFINER, `search_path` fijo con `pg_temp` al final,
--    chequeo de `market.purchase_order:receive` ADENTRO y falla cerrado (42501
--    sin permiso, sin sesión de staff o sin tenant: un vacío sería
--    indistinguible de «no existe esa orden»), filtro por el tenant de la sesión
--    y SOLO lo que se necesita para recibir: la orden (id, código, estado) y sus
--    líneas (id, variante, unidad, cantidad pedida y ya recibida). Ningún
--    precio, proveedor, moneda, gasto ni tipo de cambio. Un depósito comprometido
--    que la ejecute lee, de cada orden del tenant, lo que ya ve al recibirla.
--    Solo `joda_api` la ejecuta. No toma bloqueos (STABLE): el borrador no
--    decide nada; la que bloquea la orden es la contabilización.
--
-- 5. UNA RECEPCIÓN CONTABILIZADA O CANCELADA NO SE EDITA (ADR-026, igual que los
--    asientos de 0020). Cuelgan de ella lotes, movimientos y un evento contable
--    con los costos reales (flete, aduana); reescribirla los desacoplaría. Dos
--    disparadores de invariante, sin lógica de negocio: `draft` es el único
--    estado desde el que una recepción cambia (a `posted` o `cancelled`; los
--    dos son terminales), y una línea solo se agrega o se modifica con su
--    recepción en `draft`. La contabilización edita las líneas y el encabezado
--    ANTES de pasar la recepción a `posted`. No hay política de DELETE (0034).
--
-- 6. CONTABILIZAR EXIGE LEER (reparo de la revisión): una recepción solo pasa a
--    `posted` (INSERT o UPDATE) con `market.purchase_order:read` además de
--    `:receive`. La API ya lo pide (403); la política lo respalda en la base.
--
-- 7. EL PRECIO Y LA CANTIDAD PEDIDA DE UNA LÍNEA DE ORDEN SE CONGELAN FUERA DE
--    `draft` (decisión (2) del criterio de WP-C15, provisional: la opción más
--    restrictiva y fácil de revertir; ver docs/decisiones-provisionales.md). Antes
--    el UPDATE de las líneas quedaba abierto en cualquier estado porque la
--    recepción escribe `qty_received`: lo que la contabilización usa para costear
--    (el precio) podía cambiar bajo la recepción. Un disparador de columnas deja
--    pasar `qty_received` y `uom`, y rechaza cambiar `unit_price_minor` o
--    `qty_ordered` con la orden fuera de `draft`. Revertir: una migración que
--    quite `trg_po_line_terms_frozen`. NO se congelan `uom` ni `variant_id` de la
--    línea ni `purchase_orders.currency` (WP-C15b); la contabilización valida la
--    unidad y la variante de cada línea contra la de la orden.
--
-- Esta migración no mueve datos y es expand-safe: las columnas nuevas tienen
-- default y el CHECK de `posted` lo cumplen las filas existentes (el tipo de
-- cambio era NOT NULL).
-- =====================================================================
SET search_path = app, public;

-- 2. fx nulo en borrador
ALTER TABLE app.goods_receipts ALTER COLUMN fx_rate_to_pyg DROP NOT NULL;
ALTER TABLE app.goods_receipts
  ADD CONSTRAINT receipt_posted_has_fx CHECK (status <> 'posted' OR fx_rate_to_pyg IS NOT NULL);

-- 3. seriales del borrador
ALTER TABLE app.goods_receipt_lines
  ADD COLUMN serial_numbers text[] NOT NULL DEFAULT '{}';
ALTER TABLE app.goods_receipt_lines
  ADD CONSTRAINT receipt_line_serials_fit CHECK (
    cardinality(serial_numbers) = 0
    OR (uom = 'unit' AND cardinality(serial_numbers) <= qty_received)
  );

-- 1. lectura
DROP POLICY tenant_access_select ON app.goods_receipts;
CREATE POLICY receipts_read ON app.goods_receipts
  FOR SELECT USING (
    app.has_permission('market.purchase_order:read')
    OR app.has_permission('market.purchase_order:receive'));

DROP POLICY tenant_access_select ON app.goods_receipt_lines;
CREATE POLICY receipt_lines_read ON app.goods_receipt_lines
  FOR SELECT USING (
    app.has_permission('market.purchase_order:read')
    OR app.has_permission('market.purchase_order:receive'));

-- 4. la orden que recibe el depósito, sin precios
CREATE FUNCTION app.receivable_order_lines(p_order_code text)
RETURNS TABLE (
  order_id     uuid,
  order_code   text,
  order_status app.po_status,
  line_id      uuid,
  variant_id   uuid,
  uom          app.uom,
  qty_ordered  app.qty,
  qty_received app.qty,
  line_position int
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'No hay tenant en el contexto de la sesión: no se puede consultar la orden a recibir'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- `has_permission` exige además sesión de staff viva del mismo usuario y
  -- tenant (0019): sin sesión da falso, y este rechazo es el de «sin sesión».
  IF NOT app.has_permission('market.purchase_order:receive') THEN
    RAISE EXCEPTION 'Falta el permiso market.purchase_order:receive, o no hay una sesión de personal vigente'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT po.id, po.code, po.status, l.id, l.variant_id, l.uom, l.qty_ordered, l.qty_received,
         l.position
    FROM app.purchase_orders po
    JOIN app.purchase_order_lines l ON l.purchase_order_id = po.id
   WHERE po.tenant_id = v_tenant
     AND po.code = p_order_code
     AND po.status IN ('sent', 'partially_received')
   ORDER BY l.position, l.id;
END $$;

-- Solo las órdenes que se pueden recibir: el depósito no ve una orden en borrador o sin enviar.
REVOKE ALL ON FUNCTION app.receivable_order_lines(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.receivable_order_lines(text) TO joda_api;

-- 5. una recepción posteada o cancelada no se edita
CREATE FUNCTION app.guard_receipt_draft_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'La recepción % está % y ya no se modifica', OLD.code, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_receipt_draft_only
  BEFORE UPDATE ON app.goods_receipts
  FOR EACH ROW EXECUTE FUNCTION app.guard_receipt_draft_only();

CREATE FUNCTION app.guard_receipt_line_draft_only() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status app.receipt_status;
BEGIN
  SELECT r.status INTO v_status
    FROM app.goods_receipts r
   WHERE r.id = NEW.goods_receipt_id AND r.tenant_id = NEW.tenant_id;

  -- Falla cerrado: una recepción que no se encuentra tampoco es un borrador.
  IF v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'La recepción de la línea no es un borrador: sus líneas no se agregan ni se modifican'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_receipt_line_draft_only
  BEFORE INSERT OR UPDATE ON app.goods_receipt_lines
  FOR EACH ROW EXECUTE FUNCTION app.guard_receipt_line_draft_only();

-- 6. contabilizar exige leer
DROP POLICY receipts_insert ON app.goods_receipts;
CREATE POLICY receipts_insert ON app.goods_receipts
  FOR INSERT WITH CHECK (
    app.has_permission('market.purchase_order:receive')
    AND (status <> 'posted' OR app.has_permission('market.purchase_order:read')));
DROP POLICY receipts_update ON app.goods_receipts;
CREATE POLICY receipts_update ON app.goods_receipts
  FOR UPDATE USING (app.has_permission('market.purchase_order:receive'))
  WITH CHECK (
    app.has_permission('market.purchase_order:receive')
    AND (status <> 'posted' OR app.has_permission('market.purchase_order:read')));

-- 7. precio y cantidad pedida congelados fuera de draft
CREATE FUNCTION app.guard_po_line_terms_frozen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status app.po_status;
BEGIN
  SELECT po.status INTO v_status
    FROM app.purchase_orders po
   WHERE po.id = NEW.purchase_order_id AND po.tenant_id = NEW.tenant_id;

  -- Falla cerrado: una orden que no se encuentra tampoco es un borrador.
  IF v_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'El precio y la cantidad pedida de la línea no cambian con la orden en %', v_status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_po_line_terms_frozen
  BEFORE UPDATE OF unit_price_minor, qty_ordered ON app.purchase_order_lines
  FOR EACH ROW
  WHEN (OLD.unit_price_minor IS DISTINCT FROM NEW.unit_price_minor
        OR OLD.qty_ordered IS DISTINCT FROM NEW.qty_ordered)
  EXECUTE FUNCTION app.guard_po_line_terms_frozen();

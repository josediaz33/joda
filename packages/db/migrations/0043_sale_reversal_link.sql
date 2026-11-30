-- =====================================================================
-- 0043_sale_reversal_link.sql — WP-C21 (RF-VTA-09, RN-VTA-03)
--
-- ANULAR UNA VENTA ES INSERTAR UN MOVIMIENTO `return_in` POR CADA SALIDA
-- `sale` DEL PEDIDO, A LOS MISMOS LOTES Y CON LAS MISMAS CAPAS DE COSTO. El
-- ledger es append-only (trg_movements_immutable): la salida original no se
-- toca. Lo que faltaba era que la BASE supiera de qué salida es reversión
-- cada devolución, y lo hiciera cumplir. Sin eso, «mismo lote, mismo costo,
-- una sola vez» dependía solo de que la API lo escribiera bien, y el costo
-- de equivocarse es COGS que no cierra contra contabilidad.
--
-- 1. `inventory_movements.reverses_movement_id`: el movimiento al que
--    este revierte. NULLABLE (casi nada en el ledger revierte algo), con FK
--    compuesta `(reverses_movement_id, tenant_id)` contra el `UNIQUE (id,
--    tenant_id)` que ya tiene la tabla (0023): una devolución no apunta a
--    la salida de otro tenant. Es una columna nueva, nullable y sin datos:
--    expand-safe, no reescribe filas y no ejecuta `trg_movements_immutable`
--    (que es BEFORE UPDATE OR DELETE).
--
-- 2. Un movimiento se revierte UNA sola vez: índice único parcial sobre
--    `reverses_movement_id`. Es la defensa de la base contra la doble
--    anulación (la de la API es el estado del pedido, que es una sola fila
--    bloqueada; esta es la de quien llegue por otro camino, como el ETL).
--    ALCANCE: «una vez» vale solo para las devoluciones que DECLARAN
--    `reverses_movement_id`. Un `return_in` sin ese vínculo (una devolución
--    parcial futura, o un ajuste a mano) no está limitado por este índice ni
--    por el espejo: es otra operación, que traerá sus propias reglas.
--
-- 3. `trg_movement_reversal_mirrors` (BEFORE INSERT, SECURITY DEFINER): un
--    movimiento con `reverses_movement_id` tiene que ser una devolución
--    `return_in` de una salida `sale` DEL MISMO TENANT, con lote, variante,
--    unidad serializada, unidad de medida, pedido y línea iguales, la
--    cantidad opuesta y el MISMO costo total. Es un invariante, no lógica de
--    negocio: no decide a qué lote vuelve nada, solo impide que una
--    reversión no sea el espejo de lo que revierte. Los mensajes no traen
--    importes (0037): quien escribe una devolución puede no leer el ledger.
--
-- 4. `trg_movement_reversal_layers_mirror` (constraint trigger DIFERIDO sobre
--    `inventory_movements`): al `COMMIT`, las capas de costo de la reversión
--    son las de la salida original, capa por capa (lote, cantidad, costo
--    unitario y total), sin una de más ni una de menos. Va diferido porque
--    las capas se insertan después del movimiento; y va sobre el movimiento
--    y no sobre las capas para que una reversión SIN capas tampoco pase. El
--    cuadre de TOTALES ya lo impone `trg_cost_allocation_matches` (0009).
--
-- Lo que NO cambia: quién puede insertar la devolución (`return_in` exige
-- `sales.order:refund`, 0034) ni sus capas (`app.can_allocate_cost_to_movement`
-- exige el mismo permiso y que el movimiento sea de la misma transacción,
-- 0039). El saldo del lote lo sube `trg_project_balance`, como siempre.
-- =====================================================================
SET search_path = app, public;

-- 1. La columna y su FK compuesta.
ALTER TABLE app.inventory_movements ADD COLUMN reverses_movement_id bigint;

ALTER TABLE app.inventory_movements
  ADD CONSTRAINT inventory_movements_reverses_movement_id_fkey
  FOREIGN KEY (reverses_movement_id, tenant_id)
  REFERENCES app.inventory_movements (id, tenant_id)
  ON DELETE RESTRICT;

-- 2. Una sola reversión por movimiento. Parcial: casi ningún movimiento
--    revierte a otro y el índice no tiene que crecer con todo el ledger.
CREATE UNIQUE INDEX inventory_movements_single_reversal
  ON app.inventory_movements (reverses_movement_id)
  WHERE reverses_movement_id IS NOT NULL;

-- 3. La reversión es el espejo de lo que revierte.
CREATE FUNCTION app.assert_movement_reversal_mirrors() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_orig app.inventory_movements%ROWTYPE;
BEGIN
  IF NEW.reverses_movement_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.movement_type <> 'return_in' THEN
    RAISE EXCEPTION 'Un movimiento que revierte a otro tiene que ser una devolución (return_in)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT m.* INTO v_orig
    FROM app.inventory_movements m
   WHERE m.id = NEW.reverses_movement_id
     AND m.tenant_id = NEW.tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El movimiento a revertir no existe en el tenant de la devolución'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_orig.movement_type <> 'sale' THEN
    RAISE EXCEPTION 'Solo se revierte una salida por venta (sale)'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Sin importes en el mensaje: quien devuelve puede no leer el ledger (0037).
  IF NEW.lot_id <> v_orig.lot_id
     OR NEW.variant_id <> v_orig.variant_id
     OR NEW.serial_unit_id IS DISTINCT FROM v_orig.serial_unit_id
     OR NEW.uom <> v_orig.uom
     OR NEW.reference_type IS DISTINCT FROM v_orig.reference_type
     OR NEW.reference_id IS DISTINCT FROM v_orig.reference_id
     OR NEW.sale_order_line_id IS DISTINCT FROM v_orig.sale_order_line_id
     OR NEW.qty <> -v_orig.qty
     OR NEW.total_cost_pyg IS DISTINCT FROM v_orig.total_cost_pyg THEN
    RAISE EXCEPTION 'La devolución no es el espejo de la salida que revierte (lote, variante, unidad, pedido, línea, cantidad y costo tienen que coincidir)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_movement_reversal_mirrors
  BEFORE INSERT ON app.inventory_movements
  FOR EACH ROW
  WHEN (NEW.reverses_movement_id IS NOT NULL)
  EXECUTE FUNCTION app.assert_movement_reversal_mirrors();

-- 4. Las capas de la reversión son las de la salida, al cierre de la transacción.
CREATE FUNCTION app.assert_reversal_layers_mirror() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF EXISTS (
    (SELECT a.lot_id, a.qty, a.unit_cost_pyg, a.total_cost_pyg
       FROM app.movement_cost_allocations a
      WHERE a.movement_id = NEW.reverses_movement_id AND a.tenant_id = NEW.tenant_id
     EXCEPT ALL
     SELECT a.lot_id, a.qty, a.unit_cost_pyg, a.total_cost_pyg
       FROM app.movement_cost_allocations a
      WHERE a.movement_id = NEW.id AND a.tenant_id = NEW.tenant_id)
    UNION ALL
    (SELECT a.lot_id, a.qty, a.unit_cost_pyg, a.total_cost_pyg
       FROM app.movement_cost_allocations a
      WHERE a.movement_id = NEW.id AND a.tenant_id = NEW.tenant_id
     EXCEPT ALL
     SELECT a.lot_id, a.qty, a.unit_cost_pyg, a.total_cost_pyg
       FROM app.movement_cost_allocations a
      WHERE a.movement_id = NEW.reverses_movement_id AND a.tenant_id = NEW.tenant_id)
  ) THEN
    RAISE EXCEPTION 'Las capas de costo de la devolución del movimiento % no son las de la salida que revierte',
      NEW.reverses_movement_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER trg_movement_reversal_layers_mirror
  AFTER INSERT ON app.inventory_movements
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.reverses_movement_id IS NOT NULL)
  EXECUTE FUNCTION app.assert_reversal_layers_mirror();

-- Funciones de trigger: nadie las llama a mano. Como las demás de este tipo,
-- el dueño las ejecuta como trigger y el resto no tiene por qué.
REVOKE ALL ON FUNCTION app.assert_movement_reversal_mirrors() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.assert_reversal_layers_mirror() FROM PUBLIC;

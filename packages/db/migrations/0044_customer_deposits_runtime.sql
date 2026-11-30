-- =====================================================================
-- 0044_customer_deposits_runtime.sql — WP-C20 (RF-VTA-07, RF-VTA-08, RN-SEN)
--
-- LA SEÑA YA TENÍA SU TABLA (0006) Y SU PERMISO DE ESCRITURA (0030); LO QUE
-- NO TENÍA ERA QUE LA BASE SOSTUVIERA LA APLICACIÓN A UN PEDIDO. Hasta acá,
-- `customer_deposit_applications` solo tenía la política de tenant
-- (`tenant_access`, `FOR ALL` con `true`, 0014): cualquier staff del tenant,
-- sin permiso alguno de señas, la leía y la escribía. Y «la seña no se aplica
-- por más de lo recibido» (RN-SEN-02) lo imponía un CHECK sobre un contador
-- (`applied_pyg`) que nada ataba a las aplicaciones que dice resumir.
--
-- 1. POLÍTICAS DE `customer_deposit_applications`. Se reemplaza `tenant_access`
--    por una política por comando, como 0030 hizo con la seña: SELECT exige
--    `accounting.deposit:read`, INSERT exige `accounting.deposit:write`;
--    UPDATE y DELETE no tienen política permisiva, así que se deniegan sin
--    error (cero filas): una aplicación es plata asignada y no se edita ni se
--    borra. DESHACERLA es la reversión de WP-C20c (RN-SEN, caso borde 15), que
--    trae su propio mecanismo. `tenant_isolation` (RESTRICTIVE, 0016) sigue
--    combinándose con AND.
--
-- 2. `trg_deposit_application_guard` (BEFORE INSERT, SECURITY DEFINER): una
--    aplicación vincula una seña y un pedido DEL MISMO CLIENTE (un pedido sin
--    cliente no recibe señas) y las señas aplicadas a un pedido no superan su
--    total, y el pedido no está `cancelled`. Una fila de otro tenant que el de la
--    sesión se rechaza con el mismo mensaje que una inexistente (la política de
--    INSERT corre DESPUÉS de este disparador: sin esto, los mensajes distintos
--    dirían si una seña ajena existe). Son invariantes de integridad, no lógica de negocio: no decide qué
--    seña aplicar ni cuánto, solo impide dejar la plata mal asignada. Toma el
--    pedido `FOR UPDATE` para que dos aplicaciones concurrentes por otro
--    camino no lean la misma suma (la API ya lo bloquea antes, RN-RES-07: el
--    pedido primero, la seña después; ahí es una re-toma del mismo bloqueo).
--
-- 3. `trg_deposit_counter_matches` y `trg_deposit_applications_match`
--    (constraint triggers DIFERIDOS, uno en la seña y otro en sus
--    aplicaciones): al COMMIT, `customer_deposits.applied_pyg` es la
--    suma de sus aplicaciones. El contador es una proyección; sin esto, un
--    UPDATE directo lo movía sin dejar una aplicación (o al revés) y el pasivo
--    por seña dejaba de cuadrar con lo aplicado. Va diferido porque la
--    aplicación y el contador se escriben en sentencias distintas.
--
-- 4. `trg_deposit_guard` (BEFORE UPDATE sobre `customer_deposits`): `amount_pyg`,
--    `customer_id` y `tenant_id` no cambian (corregir una seña mal cargada es
--    devolverla y registrar otra, no editarla) y `refunded_pyg` no baja (el
--    dinero que se devolvió no se desdevuelve). `applied_pyg` sí puede bajar:
--    es lo que hace la reversión de una aplicación (C20c); lo ata el
--    constraint trigger del punto 3 a las aplicaciones que queden. La capa 1
--    (0030) deja el UPDATE a cualquiera con `deposit:write`; qué columna cambia
--    cada operación lo impone la API.
--
-- 5. `trg_so_no_exit_with_deposits` (BEFORE UPDATE OF status sobre
--    `sale_orders`, SECURITY DEFINER): un pedido con señas aplicadas no pasa a
--    `cancelled` ni a `refunded`. Cancelar suelta las reservas pero no devuelve
--    la seña aplicada: quedaría plata asignada a una venta que no va a ocurrir;
--    anular una venta cobrada tampoco la revierte. La base lo impide aunque
--    quien lo intenta no pueda leer las señas (RLS le ocultaría las aplicaciones
--    al conteo de la API, que responde con mensaje propio cuando las ve). Vale
--    hasta que WP-C20c (revertir una aplicación) y WP-C21c (anular con señas)
--    lo reemplacen: ES una decisión provisional puesta en un disparador (docs/
--    decisiones-provisionales.md); revertirla es una migración nueva que lo
--    reemplace, y el ETL (WP-D07) que cargue pedidos viejos cancelados o
--    anulados con aplicaciones tiene que cargarlos ya en su estado final (el
--    disparador solo mira el CAMBIO de estado, no inserciones).
--
-- No cambia: quién puede escribir `customer_deposits` (0030); la FK
-- `customer_deposits.sale_order_id` (RESTRICT, 0034); los CHECK de 0006.
-- Sin columnas nuevas ni datos que migrar: ninguna fila existente cambia.
-- =====================================================================
SET search_path = app, public;

-- ---------------------------------------------------------------------
-- 1. Políticas de las aplicaciones.
-- ---------------------------------------------------------------------
DROP POLICY tenant_access ON app.customer_deposit_applications;

CREATE POLICY deposit_applications_read ON app.customer_deposit_applications
  FOR SELECT USING (app.has_permission('accounting.deposit:read'));
CREATE POLICY deposit_applications_insert ON app.customer_deposit_applications
  FOR INSERT WITH CHECK (app.has_permission('accounting.deposit:write'));

-- ---------------------------------------------------------------------
-- 2. La aplicación: mismo cliente, y sin pasar el total del pedido.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_deposit_application() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_deposit_customer uuid;
  v_order_customer   uuid;
  v_order_total      bigint;
  v_order_status     app.sale_order_status;
  v_already_applied  bigint;
BEGIN
  -- Con SECURITY DEFINER esta función ve todos los tenants y corre antes que la política de
  -- INSERT: una aplicación de otro tenant se rechaza igual que una seña inexistente.
  IF NEW.tenant_id <> app.current_tenant_id() THEN
    RAISE EXCEPTION 'La seña % no existe en el tenant de la aplicación', NEW.deposit_id
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT d.customer_id INTO v_deposit_customer
    FROM app.customer_deposits d
   WHERE d.id = NEW.deposit_id AND d.tenant_id = NEW.tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La seña % no existe en el tenant de la aplicación', NEW.deposit_id
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT o.customer_id, o.total_pyg::bigint, o.status
    INTO v_order_customer, v_order_total, v_order_status
    FROM app.sale_orders o
   WHERE o.id = NEW.sale_order_id AND o.tenant_id = NEW.tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El pedido % no existe en el tenant de la aplicación', NEW.sale_order_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_order_status = 'cancelled' THEN
    RAISE EXCEPTION 'El pedido % está cancelado y no recibe señas', NEW.sale_order_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_order_customer IS NULL OR v_order_customer <> v_deposit_customer THEN
    RAISE EXCEPTION 'La seña % es de otro cliente que el pedido %', NEW.deposit_id, NEW.sale_order_id
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(sum(a.amount_pyg::bigint), 0) INTO v_already_applied
    FROM app.customer_deposit_applications a
   WHERE a.sale_order_id = NEW.sale_order_id AND a.tenant_id = NEW.tenant_id;
  IF v_already_applied + NEW.amount_pyg::bigint > v_order_total THEN
    RAISE EXCEPTION 'Las señas aplicadas al pedido % superarían su total', NEW.sale_order_id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER trg_deposit_application_guard
  BEFORE INSERT ON app.customer_deposit_applications
  FOR EACH ROW EXECUTE FUNCTION app.guard_deposit_application();

-- ---------------------------------------------------------------------
-- 3. `applied_pyg` es la suma de las aplicaciones, al COMMIT.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.assert_deposit_applied_matches() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_deposit uuid;
  v_tenant  uuid;
  v_counter bigint;
  v_sum     bigint;
BEGIN
  IF TG_TABLE_NAME = 'customer_deposits' THEN
    v_deposit := NEW.id;
    v_tenant  := NEW.tenant_id;
  ELSE
    v_deposit := COALESCE(NEW.deposit_id, OLD.deposit_id);
    v_tenant  := COALESCE(NEW.tenant_id, OLD.tenant_id);
  END IF;

  SELECT d.applied_pyg::bigint INTO v_counter
    FROM app.customer_deposits d
   WHERE d.id = v_deposit AND d.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RETURN NULL; -- la seña ya no existe: nada que cuadrar
  END IF;

  SELECT COALESCE(sum(a.amount_pyg::bigint), 0) INTO v_sum
    FROM app.customer_deposit_applications a
   WHERE a.deposit_id = v_deposit AND a.tenant_id = v_tenant;

  IF v_counter <> v_sum THEN
    RAISE EXCEPTION 'La seña % declara % aplicados y sus aplicaciones suman %', v_deposit, v_counter, v_sum
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER trg_deposit_counter_matches
  AFTER INSERT OR UPDATE OF applied_pyg ON app.customer_deposits
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.assert_deposit_applied_matches();

CREATE CONSTRAINT TRIGGER trg_deposit_applications_match
  AFTER INSERT OR UPDATE OR DELETE ON app.customer_deposit_applications
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.assert_deposit_applied_matches();

-- ---------------------------------------------------------------------
-- 4. Lo que una seña no cambia una vez recibida.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_deposit_update() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.amount_pyg IS DISTINCT FROM OLD.amount_pyg
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'La seña % no cambia de monto, de cliente ni de tenant: se devuelve y se registra otra', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.refunded_pyg::bigint < OLD.refunded_pyg::bigint THEN
    RAISE EXCEPTION 'La seña % no deshace una devolución ya hecha', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_deposit_guard
  BEFORE UPDATE ON app.customer_deposits
  FOR EACH ROW EXECUTE FUNCTION app.guard_deposit_update();

-- ---------------------------------------------------------------------
-- 5. Un pedido con señas aplicadas no se cancela.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_so_no_exit_with_deposits() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.status IN ('cancelled', 'refunded') AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (SELECT 1 FROM app.customer_deposit_applications a
                  WHERE a.sale_order_id = OLD.id AND a.tenant_id = OLD.tenant_id) THEN
    RAISE EXCEPTION 'El pedido % tiene señas aplicadas y no puede pasar a %', OLD.id, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_so_no_exit_with_deposits
  BEFORE UPDATE OF status ON app.sale_orders
  FOR EACH ROW EXECUTE FUNCTION app.guard_so_no_exit_with_deposits();

-- ---------------------------------------------------------------------
-- Funciones de disparador: nadie las ejecuta por fuera del disparador (como 0043).
-- ---------------------------------------------------------------------
REVOKE ALL ON FUNCTION app.guard_deposit_application() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.assert_deposit_applied_matches() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.guard_deposit_update() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.guard_so_no_exit_with_deposits() FROM PUBLIC;

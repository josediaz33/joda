-- =====================================================================
-- 0061_expenses_supplier_payments.sql  (WP-T05; RN-TES-10, RN-TES-11)
--
-- LOS EGRESOS Y LOS PAGOS A PROVEEDOR. La plata que sale de una cuenta sin ser una transferencia ni
-- la devolución de un cobro: un gasto, un retiro personal, un ingreso manual («otro ingreso»,
-- devolución personal) y el pago de una orden de compra. Todo sobre el MISMO ledger
-- (`account_movements`, 0057): no hay un segundo libro.
--
-- 1. Permiso NUEVO `accounting.entry:write` (dueño y encargado; lo siembra `seed_roles`): registrar
--    gastos, ingresos manuales y pagos a proveedor. Administrar y corregir cuentas sigue siendo del
--    dueño (`accounting.account:write`). El vendedor no registra egresos ni los lee. Cada política y
--    cada guarda pide además `accounting.account:read` (un `INSERT ... RETURNING` evalúa la lectura).
-- 2. `account_movements.reference`: el comprobante de un gasto, una referencia de texto (número o
--    URL), opcional. Subir un archivo es otro WP (decisión provisional T05).
-- 3. Un gasto o ingreso manual es un movimiento `regular` con categoría, SIN `transfer_id`,
--    `payment_id` ni `supplier_payment_id`. `account_movements_insert_entry` lo admite (con la caja,
--    además `accounting.cashbox:write`) y el guarda pide el permiso ANTES de leer nada.
-- 4. `app.supplier_payments`: cada pago a una orden de compra, EN LA MONEDA DE LA ORDEN, con los
--    cuatro campos de RN-DIN-04 (una orden en dólares pagada desde una cuenta en guaraníes guarda
--    dólares, cambio y guaraníes; el movimiento de la cuenta es el valor en guaraníes). Solo se
--    agrega: el inverso es otra fila (`kind = 'reversal'`), una sola vez, y es del dueño. La base
--    exige que el pago sea de una orden del tenant en estado de pago (aprobada o posterior), que no
--    supere lo que falta (`app.po_due_minor` menos lo pagado) y que no sea futuro. El pago toma la
--    orden `FOR UPDATE`: dos pagos de la misma orden se serializan.
-- 5. Cada pago tiene exactamente UN movimiento de cuenta (disparador diferido al `COMMIT`):
--    mismo valor en guaraníes, misma fecha, mismo autor; si las monedas coinciden, mismo importe y
--    cambio; una orden en guaraníes solo se paga desde una cuenta en guaraníes. El movimiento
--    lleva la categoría «Reposición» que pone la base; el pago NO se anula a mano
--    (`accounts.reverseMovement` lo rechaza): se anula con su pago.
-- 6. Las categorías que escribe el cobro (`sale_refund`, `deposit`, `deposit_refund`) dejan de
--    poder elegirse a mano en un movimiento común (decisión T05).
-- 7. Orden de bloqueo: la sesión de caja (la toma el servicio), la orden de compra (la toma el
--    pago), la cuenta y su saldo (los toma el guarda del movimiento). Un cierre de caja concurrente
--    o una anulación de la orden esperan al pago o lo encuentran cerrado.
--
-- CAPAS REDUNDANTES, A PROPÓSITO: el permiso lo comprueban la política y el guarda; el tenant, la
-- política y el guarda; la fecha, el CHECK, el guarda y la API; que el pago tenga su movimiento, el
-- disparador diferido. Cada capa tiene su prueba con la otra apagada (invariantes 366 a 382).
--
-- No crea asientos: contabilizar el gasto y el pago es de WP-H01.
--
-- DESPLIEGUE. Toma `ACCESS EXCLUSIVE` sobre `account_movements` y bloquea antes `cash_sessions` (el
-- mismo orden que la aplicación). Aplicarla sola, con `psql --single-transaction`, con la caja sin
-- movimientos en curso. Migrar primero y después desplegar la API; el permiso nuevo llega a los
-- tenants existentes con el guion de F02 (`seed_roles`), y el admin tiene que conocer el código
-- ANTES de que un rol lo tenga (la sesión lo parsea con un enum cerrado).
-- =====================================================================
SET search_path = app, public;

LOCK TABLE app.cash_sessions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE app.account_movements IN ACCESS EXCLUSIVE MODE;

-- ---------------------------------------------------------------------
-- 0. La orden de compra ya es referenciable por (id, tenant): `purchase_orders_id_tenant_key` (0023)
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 1. Quién escribe, comprobado ANTES de leer (mismo motivo que 0057 §5)
-- ---------------------------------------------------------------------
CREATE FUNCTION app.entry_writer_allowed() RETURNS boolean
LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT app.caller_bypasses_rls()
      OR (app.has_permission('accounting.entry:write')
          AND app.has_permission('accounting.account:read')) IS TRUE
$$;
REVOKE ALL ON FUNCTION app.entry_writer_allowed() FROM PUBLIC;

-- Pagar una orden: `entry:write`, leer cuentas y leer la orden. Anular el pago: administrar cuentas.
CREATE FUNCTION app.supplier_payment_writer_allowed(p_reversal boolean) RETURNS boolean
LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT app.caller_bypasses_rls()
      OR (app.has_permission('accounting.account:read')
          AND CASE WHEN p_reversal THEN app.has_permission('accounting.account:write')
                   ELSE app.has_permission('accounting.entry:write')
                        AND app.has_permission('market.purchase_order:read') END) IS TRUE
$$;
REVOKE ALL ON FUNCTION app.supplier_payment_writer_allowed(boolean) FROM PUBLIC;

-- ---------------------------------------------------------------------
-- 2. Lo que debe y lo que se pagó de una orden
-- ---------------------------------------------------------------------
-- Lo que se le debe al proveedor, en la moneda de la orden: el valor de las líneas (cantidad pedida
-- por precio, redondeado por línea como la recepción) más los costos de la orden (flete, aduana y
-- otros). Si ya hay recepciones contabilizadas, los costos son el mayor entre los de la orden y los
-- reales de las recepciones: el flete real que supera al estimado se puede pagar (el v2 pagaba el
-- envío al recibir). Provisional: docs/decisiones/WP-T05.md. Sin permisos: la usan el guarda y
-- `supplier_order_balance`, que sí los piden.
CREATE FUNCTION app.po_due_minor(p_tenant uuid, p_po uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT (COALESCE((SELECT sum(app.round_pyg(l.qty_ordered * l.unit_price_minor))
                      FROM app.purchase_order_lines l
                      JOIN app.purchase_orders o ON o.id = l.purchase_order_id
                     WHERE o.id = p_po AND o.tenant_id = p_tenant), 0)
          + GREATEST(
              COALESCE((SELECT o.freight_minor + o.customs_minor + o.other_costs_minor
                          FROM app.purchase_orders o
                         WHERE o.id = p_po AND o.tenant_id = p_tenant), 0),
              COALESCE((SELECT sum(r.freight_minor + r.customs_minor + r.other_costs_minor)
                          FROM app.goods_receipts r
                         WHERE r.purchase_order_id = p_po AND r.tenant_id = p_tenant
                           AND r.status = 'posted'), 0)))::bigint
$$;
REVOKE ALL ON FUNCTION app.po_due_minor(uuid, uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------
-- 3. Los pagos a proveedor
-- ---------------------------------------------------------------------
CREATE TABLE app.supplier_payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES app.tenants(id) ON DELETE RESTRICT,
  purchase_order_id   uuid NOT NULL,
  -- `payment` paga; `reversal` anula UN pago (los dos con importes positivos: el signo es el tipo).
  kind                text NOT NULL DEFAULT 'payment',
  reverses_payment_id uuid,
  -- En la moneda de la ORDEN, con los cuatro campos de RN-DIN-04.
  currency            app.currency_code NOT NULL,
  amount_minor        app.minor_amount NOT NULL,
  fx_rate_to_pyg      app.fx_rate NOT NULL,
  amount_pyg          app.pyg NOT NULL,
  -- El comprobante (número o URL), opcional; el motivo, solo en el inverso.
  reference           text,
  reason              text,
  occurred_at         timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid NOT NULL DEFAULT app.current_user_id(),
  CONSTRAINT supplier_payments_id_tenant_key UNIQUE (id, tenant_id),
  CONSTRAINT supplier_payments_order_fkey
    FOREIGN KEY (purchase_order_id, tenant_id)
    REFERENCES app.purchase_orders (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT supplier_payments_reverses_fkey
    FOREIGN KEY (reverses_payment_id, tenant_id)
    REFERENCES app.supplier_payments (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT supplier_payments_created_by_fkey
    FOREIGN KEY (created_by, tenant_id) REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT supplier_payment_kind CHECK (kind IN ('payment', 'reversal')),
  CONSTRAINT supplier_payment_currency CHECK (currency IN ('PYG', 'USD')),
  CONSTRAINT supplier_payment_amount_positive CHECK (amount_minor > 0),
  -- RN-DIN-04, sin excepciones.
  CONSTRAINT supplier_payment_pyg_snapshot CHECK (
    CASE
      WHEN currency = 'PYG' THEN fx_rate_to_pyg = 1 AND amount_pyg = amount_minor
      ELSE amount_pyg = app.round_pyg(amount_minor::numeric * fx_rate_to_pyg / 100)
    END),
  -- Un dólar entre 1.000 y 1.000.000 guaraníes: fuera de ahí es un error de tipeo (el dólar ronda los 7.300).
  CONSTRAINT supplier_payment_fx_range CHECK (
    currency = 'PYG' OR (fx_rate_to_pyg >= 1000 AND fx_rate_to_pyg < 1000000)),
  CONSTRAINT supplier_payment_reversal_has_target CHECK (
    (kind = 'reversal') = (reverses_payment_id IS NOT NULL)),
  -- El comprobante es del pago; el motivo es del inverso, y obligatorio.
  CONSTRAINT supplier_payment_reference CHECK (
    reference IS NULL OR (kind = 'payment' AND length(btrim(reference)) BETWEEN 1 AND 200)),
  CONSTRAINT supplier_payment_reason CHECK (
    (kind = 'reversal') = (reason IS NOT NULL)
    AND (reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 200)),
  -- Nunca una fecha futura, y el inverso ocurre en el momento.
  CONSTRAINT supplier_payment_date CHECK (
    occurred_at <= created_at AND (kind = 'payment' OR occurred_at = created_at))
);
CREATE UNIQUE INDEX supplier_payments_reversed_once
  ON app.supplier_payments (reverses_payment_id) WHERE reverses_payment_id IS NOT NULL;
CREATE INDEX supplier_payments_order
  ON app.supplier_payments (purchase_order_id, created_at, id);

COMMENT ON TABLE app.supplier_payments IS
  'Pagos a una orden de compra (WP-T05), en la moneda de la orden; solo se agregan, el inverso es otra fila.';

-- Lo pagado, neto de lo anulado, en la moneda de la orden.
CREATE FUNCTION app.po_paid_minor(p_tenant uuid, p_po uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT COALESCE(sum(CASE p.kind WHEN 'payment' THEN p.amount_minor ELSE -p.amount_minor END), 0)::bigint
    FROM app.supplier_payments p
   WHERE p.tenant_id = p_tenant AND p.purchase_order_id = p_po
$$;
REVOKE ALL ON FUNCTION app.po_paid_minor(uuid, uuid) FROM PUBLIC;

-- El estado de pago de UNA orden para la API: moneda, estado, lo que se debe y lo pagado. Pide leer
-- cuentas y leer la orden; una orden de otro tenant no existe (0 filas).
CREATE FUNCTION app.supplier_order_balance(p_po uuid)
RETURNS TABLE (currency text, status text, due_minor bigint, paid_minor bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF app.current_audience() IS DISTINCT FROM 'staff' OR app.current_tenant_id() IS NULL
     OR NOT (app.has_permission('accounting.account:read')
             AND app.has_permission('market.purchase_order:read')) THEN
    RAISE EXCEPTION 'Sin permiso para ver los pagos de una orden' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
    SELECT o.currency::text, o.status::text,
           app.po_due_minor(o.tenant_id, o.id), app.po_paid_minor(o.tenant_id, o.id)
      FROM app.purchase_orders o
     WHERE o.id = p_po AND o.tenant_id = app.current_tenant_id();
END $$;
REVOKE ALL ON FUNCTION app.supplier_order_balance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.supplier_order_balance(uuid) TO joda_api;

-- El pago es de una orden del tenant, en su moneda, en un estado que se paga, y no supera lo que
-- falta. Toma la orden `FOR UPDATE`: dos pagos de la misma orden (o un pago y su anulación) entran
-- uno después del otro.
CREATE FUNCTION app.guard_supplier_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_order    record;
  v_original record;
BEGIN
  IF NOT app.supplier_payment_writer_allowed(NEW.kind = 'reversal') THEN
    RAISE EXCEPTION 'Sin permiso para pagar a proveedores' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF app.current_tenant_id() IS NOT NULL AND NEW.tenant_id <> app.current_tenant_id() THEN
    RAISE EXCEPTION 'La orden de compra % no existe en el tenant del pago', NEW.purchase_order_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF abs(extract(epoch FROM (NEW.created_at - clock_timestamp()))) > 300 THEN
    RAISE EXCEPTION 'La fecha de registro del pago no es la de ahora' USING ERRCODE = 'JT001';
  END IF;

  SELECT o.status::text AS status, o.currency::text AS currency INTO v_order
    FROM app.purchase_orders o
   WHERE o.id = NEW.purchase_order_id AND o.tenant_id = NEW.tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La orden de compra % no existe en el tenant del pago', NEW.purchase_order_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.currency::text <> v_order.currency THEN
    RAISE EXCEPTION 'El pago está en % y la orden % en otra moneda', NEW.currency, NEW.purchase_order_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.kind = 'payment' THEN
    IF v_order.status NOT IN ('approved', 'sent', 'partially_received', 'received') THEN
      RAISE EXCEPTION 'La orden de compra % está en estado %: no admite pagos',
        NEW.purchase_order_id, v_order.status USING ERRCODE = 'check_violation';
    END IF;
    IF app.po_paid_minor(NEW.tenant_id, NEW.purchase_order_id) + NEW.amount_minor
       > app.po_due_minor(NEW.tenant_id, NEW.purchase_order_id) THEN
      RAISE EXCEPTION 'El pago supera lo que falta de la orden de compra %', NEW.purchase_order_id
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    SELECT p.purchase_order_id, p.kind, p.currency, p.amount_minor, p.fx_rate_to_pyg, p.amount_pyg
      INTO v_original
      FROM app.supplier_payments p
     WHERE p.id = NEW.reverses_payment_id AND p.tenant_id = NEW.tenant_id
       FOR UPDATE;
    IF NOT FOUND OR v_original.kind <> 'payment'
       OR v_original.purchase_order_id <> NEW.purchase_order_id THEN
      RAISE EXCEPTION 'El pago que se anula no es de la orden de compra %', NEW.purchase_order_id
        USING ERRCODE = 'check_violation';
    END IF;
    IF (NEW.currency, NEW.amount_minor, NEW.fx_rate_to_pyg, NEW.amount_pyg)
       IS DISTINCT FROM
       (v_original.currency, v_original.amount_minor, v_original.fx_rate_to_pyg,
        v_original.amount_pyg) THEN
      RAISE EXCEPTION 'El inverso tiene que espejar al pago' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.guard_supplier_payment() FROM PUBLIC;

CREATE TRIGGER trg_supplier_payment_guard
  BEFORE INSERT ON app.supplier_payments
  FOR EACH ROW EXECUTE FUNCTION app.guard_supplier_payment();
CREATE TRIGGER trg_supplier_payments_immutable
  BEFORE UPDATE OR DELETE ON app.supplier_payments
  FOR EACH ROW EXECUTE FUNCTION app.guard_append_only();

-- ---------------------------------------------------------------------
-- 4. El movimiento del pago, y el comprobante de un gasto
-- ---------------------------------------------------------------------
ALTER TABLE app.account_movements
  ADD COLUMN supplier_payment_id uuid,
  ADD COLUMN reference           text;

ALTER TABLE app.account_movements
  ADD CONSTRAINT account_movements_supplier_payment_fkey
    FOREIGN KEY (supplier_payment_id, tenant_id)
    REFERENCES app.supplier_payments (id, tenant_id) ON DELETE RESTRICT,
  -- El pago es un movimiento común que SALE; su inverso, la entrada. Nunca de un cobro ni de una
  -- transferencia; ni futuro, y de la caja, en el momento.
  ADD CONSTRAINT account_movement_supplier_payment_shape CHECK (
    supplier_payment_id IS NULL OR (
          payment_id IS NULL AND transfer_id IS NULL AND kind IN ('regular', 'reversal')
      AND ((kind = 'regular') = (direction = 'out'))
      AND occurred_at <= created_at AND (session_id IS NULL OR occurred_at = created_at))),
  -- El comprobante es de un gasto o un ingreso manual, no de un cobro, una transferencia ni un pago.
  ADD CONSTRAINT account_movement_reference CHECK (
    reference IS NULL OR (
          length(btrim(reference)) BETWEEN 1 AND 200 AND kind = 'regular'
      AND transfer_id IS NULL AND payment_id IS NULL AND supplier_payment_id IS NULL));

-- Un movimiento común nunca es futuro y el de la caja es de ahora. NOT VALID: rige para lo que se
-- escriba desde ahora y no revalida el historial al migrar (todo lo anterior ya cumple por
-- construcción de la API; si alguien lo quiere comprobar, `VALIDATE CONSTRAINT`).
ALTER TABLE app.account_movements
  ADD CONSTRAINT account_movement_regular_date CHECK (
    kind <> 'regular' OR (occurred_at <= created_at AND (session_id IS NULL OR occurred_at = created_at)))
  NOT VALID;

CREATE UNIQUE INDEX account_movements_supplier_payment_once
  ON app.account_movements (supplier_payment_id) WHERE supplier_payment_id IS NOT NULL;

COMMENT ON COLUMN app.account_movements.supplier_payment_id IS
  'El pago a proveedor de donde nace el movimiento (WP-T05); su inverso lleva el del inverso del pago.';
COMMENT ON COLUMN app.account_movements.reference IS
  'El comprobante de un gasto o ingreso manual (WP-T05): número o URL, texto libre y opcional.';

-- Cada pago tiene su movimiento, y es el que corresponde. Diferido: corre al COMMIT, cuando el
-- pago y su movimiento ya están. Falla CERRADO.
CREATE FUNCTION app.check_supplier_payment_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_move     record;
  v_original uuid;
BEGIN
  SELECT m.kind, m.direction, m.currency::text AS currency, m.amount_minor, m.fx_rate_to_pyg,
         m.amount_pyg, m.occurred_at, m.created_at, m.created_by, m.reverses_movement_id
    INTO v_move
    FROM app.account_movements m
   WHERE m.supplier_payment_id = NEW.id AND m.tenant_id = NEW.tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'El pago a proveedor % no tiene su movimiento en una cuenta', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_move.kind <> (CASE NEW.kind WHEN 'payment' THEN 'regular' ELSE 'reversal' END)
     OR v_move.direction <> (CASE NEW.kind WHEN 'payment' THEN 'out' ELSE 'in' END)
     OR v_move.amount_pyg <> NEW.amount_pyg
     OR v_move.occurred_at <> NEW.occurred_at OR v_move.created_at <> NEW.created_at
     OR v_move.created_by <> NEW.created_by THEN
    RAISE EXCEPTION 'El movimiento no es el del pago a proveedor %', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  -- La misma moneda: el mismo importe y cambio. Otra: una orden en dólares sale de una cuenta en
  -- guaraníes (el movimiento es su valor en guaraníes); una orden en guaraníes no sale de una en dólares.
  IF v_move.currency = NEW.currency::text THEN
    IF v_move.amount_minor <> NEW.amount_minor OR v_move.fx_rate_to_pyg <> NEW.fx_rate_to_pyg THEN
      RAISE EXCEPTION 'El movimiento no es el del pago a proveedor %', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.currency::text <> 'USD' OR v_move.currency <> 'PYG' THEN
    RAISE EXCEPTION 'Una orden en guaraníes se paga desde una cuenta en guaraníes'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.kind = 'reversal' THEN
    SELECT m.id INTO v_original
      FROM app.account_movements m
     WHERE m.supplier_payment_id = NEW.reverses_payment_id AND m.tenant_id = NEW.tenant_id;
    IF v_move.reverses_movement_id IS DISTINCT FROM v_original THEN
      RAISE EXCEPTION 'El inverso del pago % no anula el movimiento del pago', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.check_supplier_payment_movement() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER trg_supplier_payment_movement_complete
  AFTER INSERT ON app.supplier_payments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.check_supplier_payment_movement();

-- ---------------------------------------------------------------------
-- 5. El guarda y la categoría del movimiento
-- ---------------------------------------------------------------------
-- Igual que en 0060 salvo: quién escribe un gasto o un pago a proveedor, el pago a proveedor no se
-- anula a mano, y las categorías del cobro no se eligen.
CREATE OR REPLACE FUNCTION app.guard_account_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status    text;
  v_account   record;
  v_original  record;
  v_payment   record;
  v_refunded  bigint;
BEGIN
  -- Antes de leer nada: quién escribe.
  IF NEW.payment_id IS NOT NULL THEN
    -- El movimiento de un cobro: cobrar (o devolver). No pide el permiso de la caja ni leer el ledger.
    IF NOT app.payment_writer_allowed(NEW.payment_component) THEN
      RAISE EXCEPTION 'Sin permiso para registrar cobros' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF abs(extract(epoch FROM (NEW.created_at - clock_timestamp()))) > 300 THEN
      RAISE EXCEPTION 'La fecha de registro del movimiento no es la de ahora'
        USING ERRCODE = 'JT001';
    END IF;
  ELSIF NEW.supplier_payment_id IS NOT NULL THEN
    -- El movimiento de un pago a un proveedor (o de su inverso): pagar, y además la caja si toca la caja.
    IF NOT app.supplier_payment_writer_allowed(NEW.kind = 'reversal') THEN
      RAISE EXCEPTION 'Sin permiso para pagar a proveedores' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.session_id IS NOT NULL AND NOT app.cash_writer_allowed() THEN
      RAISE EXCEPTION 'Sin permiso para escribir en la caja' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF abs(extract(epoch FROM (NEW.created_at - clock_timestamp()))) > 300 THEN
      RAISE EXCEPTION 'La fecha de registro del movimiento no es la de ahora'
        USING ERRCODE = 'JT001';
    END IF;
  ELSIF NEW.transfer_id IS NOT NULL THEN
    -- Una pata de transferencia (o de su inverso): transferir, y además la caja si toca la caja.
    IF NOT app.transfer_writer_allowed() THEN
      RAISE EXCEPTION 'Sin permiso para transferir entre cuentas'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.session_id IS NOT NULL AND NOT app.cash_writer_allowed() THEN
      RAISE EXCEPTION 'Sin permiso para escribir en la caja' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF NEW.kind IN ('cash_opening', 'cash_count') THEN
    IF NOT app.cash_writer_allowed() THEN
      RAISE EXCEPTION 'Sin permiso para escribir en la caja' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'Los ajustes de arqueo solo los genera la sesión de caja'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.kind = 'regular' AND NEW.session_id IS NULL THEN
    -- Un gasto, un retiro o un ingreso manual fuera de la caja: quien registra egresos (y lee cuentas).
    IF NOT app.entry_writer_allowed() THEN
      RAISE EXCEPTION 'Sin permiso para registrar egresos o ingresos' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF abs(extract(epoch FROM (NEW.created_at - clock_timestamp()))) > 300 THEN
      RAISE EXCEPTION 'La fecha de registro del movimiento no es la de ahora'
        USING ERRCODE = 'JT001';
    END IF;
  ELSIF NEW.kind = 'regular' AND NEW.session_id IS NOT NULL THEN
    IF NOT app.cash_writer_allowed() THEN
      RAISE EXCEPTION 'Sin permiso para escribir en la caja' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF NOT app.account_writer_allowed() THEN
    RAISE EXCEPTION 'Sin permiso para escribir en las cuentas'
      USING ERRCODE = 'insufficient_privilege';
  -- Anular un movimiento de caja mueve la caja: pide además su permiso.
  ELSIF NEW.session_id IS NOT NULL AND NOT app.cash_writer_allowed() THEN
    RAISE EXCEPTION 'Sin permiso para escribir en la caja' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF app.current_tenant_id() IS NOT NULL AND NEW.tenant_id <> app.current_tenant_id() THEN
    IF NEW.session_id IS NOT NULL THEN
      RAISE EXCEPTION 'La sesión de caja % no existe en el tenant del movimiento', NEW.session_id
        USING ERRCODE = 'check_violation';
    END IF;
    RAISE EXCEPTION 'La cuenta % no existe en el tenant del movimiento', NEW.account_id
      USING ERRCODE = 'check_violation';
  END IF;

  -- Orden de bloqueo: la sesión, después el cobro (o la orden de compra, que toma el pago), después la
  -- cuenta, después su saldo.
  IF NEW.session_id IS NOT NULL THEN
    SELECT s.status INTO v_status
      FROM app.cash_sessions s
     WHERE s.id = NEW.session_id AND s.tenant_id = NEW.tenant_id
       FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'La sesión de caja % no existe en el tenant del movimiento', NEW.session_id
        USING ERRCODE = 'check_violation';
    END IF;
    -- La diferencia del arqueo se escribe al cerrar; todo lo demás, con la sesión abierta.
    IF v_status <> (CASE NEW.kind WHEN 'cash_count' THEN 'closed' ELSE 'open' END) THEN
      RAISE EXCEPTION 'La sesión de caja % está cerrada: no admite movimientos', NEW.session_id
        USING ERRCODE = 'check_violation';
    END IF;
    -- Un movimiento de caja sin cuenta es de la cuenta de caja de su moneda.
    IF NEW.account_id IS NULL THEN
      SELECT a.id INTO NEW.account_id
        FROM app.financial_accounts a
       WHERE a.tenant_id = NEW.tenant_id AND a.is_cashbox AND a.currency = NEW.currency;
    END IF;
  END IF;

  IF NEW.payment_id IS NOT NULL THEN
    -- Se toma el cobro: dos devoluciones del mismo cobro no leen la misma suma.
    SELECT p.* INTO v_payment
      FROM app.payments p
     WHERE p.id = NEW.payment_id AND p.tenant_id = NEW.tenant_id
       FOR UPDATE;
    IF NOT FOUND OR v_payment.account_id IS NULL THEN
      RAISE EXCEPTION 'El cobro % no existe en el tenant del movimiento', NEW.payment_id
        USING ERRCODE = 'check_violation';
    END IF;
    -- La entrada y la comisión de un pedido las escribe quien cobra pedidos; las de una seña, quien
    -- recibe señas (como el cobro mismo).
    IF NEW.payment_component IN ('collection', 'fee')
       AND NOT app.payment_target_allowed(v_payment.sale_order_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Sin permiso para registrar cobros' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  IF NEW.supplier_payment_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM app.supplier_payments sp
        WHERE sp.id = NEW.supplier_payment_id AND sp.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'El pago a proveedor % no existe en el tenant del movimiento', NEW.supplier_payment_id
      USING ERRCODE = 'check_violation';
  END IF;

  -- Las patas de una transferencia entran en orden ascendente de cuenta: así dos transferencias
  -- cruzadas toman las cuentas en el mismo orden y no se interbloquean.
  IF NEW.transfer_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM app.account_movements m
        WHERE m.transfer_id = NEW.transfer_id AND m.tenant_id = NEW.tenant_id
          AND m.account_id >= NEW.account_id) THEN
    RAISE EXCEPTION 'Las patas de una transferencia se insertan en orden ascendente de cuenta'
      USING ERRCODE = 'check_violation';
  END IF;

  -- FOR SHARE: choca con el archivo (que toma la fila para escribirla).
  SELECT a.account_type, a.currency, a.is_cashbox, a.archived_at INTO v_account
    FROM app.financial_accounts a
   WHERE a.id = NEW.account_id AND a.tenant_id = NEW.tenant_id
     FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La cuenta % no existe en el tenant del movimiento', NEW.account_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_account.currency <> NEW.currency THEN
    RAISE EXCEPTION 'El movimiento está en % y la cuenta % en otra moneda', NEW.currency, NEW.account_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_account.is_cashbox AND NEW.session_id IS NULL THEN
    RAISE EXCEPTION 'La cuenta de caja % solo se mueve con una sesión de caja abierta', NEW.account_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT v_account.is_cashbox AND NEW.session_id IS NOT NULL THEN
    RAISE EXCEPTION 'La cuenta % no es de la caja: su movimiento no lleva sesión', NEW.account_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_account.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'La cuenta % está archivada: no admite movimientos', NEW.account_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.payment_id IS NOT NULL THEN
    -- Lo cobrado no entra a una tarjeta ni a una deuda.
    IF app.account_is_liability(v_account.account_type) THEN
      RAISE EXCEPTION 'La cuenta % es un pasivo: no recibe ni paga cobros', NEW.account_id
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.payment_component IN ('collection', 'fee') THEN
      -- La entrada y la comisión son las del cobro: su cuenta, su fecha y su importe.
      IF NEW.account_id <> v_payment.account_id
         OR NEW.occurred_at IS DISTINCT FROM v_payment.captured_at
         OR NEW.amount_minor <> (CASE NEW.payment_component
                                   WHEN 'collection' THEN v_payment.amount_pyg
                                   ELSE v_payment.fee_pyg END) THEN
        RAISE EXCEPTION 'El movimiento no es el del cobro %', NEW.payment_id
          USING ERRCODE = 'check_violation';
      END IF;
      -- El efectivo entra solo a la caja, y la caja solo recibe efectivo.
      IF v_account.is_cashbox <> (v_payment.method = 'cash') THEN
        RAISE EXCEPTION 'El efectivo se cobra en la caja y la caja solo recibe efectivo'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSE
      -- Se devuelve ahora y no más de lo cobrado.
      IF NEW.occurred_at <> NEW.created_at THEN
        RAISE EXCEPTION 'Una devolución ocurre en el momento' USING ERRCODE = 'check_violation';
      END IF;
      SELECT COALESCE(sum(m.amount_minor), 0)::bigint INTO v_refunded
        FROM app.account_movements m
       WHERE m.payment_id = NEW.payment_id AND m.tenant_id = NEW.tenant_id
         AND m.payment_component = 'refund';
      IF v_refunded + NEW.amount_minor > v_payment.amount_pyg THEN
        RAISE EXCEPTION 'Las devoluciones del cobro % superarían lo cobrado', NEW.payment_id
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  IF NEW.kind = 'reversal' THEN
    SELECT m.account_id, m.session_id, m.kind, m.direction, m.currency, m.amount_minor,
           m.fx_rate_to_pyg, m.amount_pyg, m.transfer_id, m.payment_id, m.supplier_payment_id
      INTO v_original
      FROM app.account_movements m
     WHERE m.id = NEW.reverses_movement_id AND m.tenant_id = NEW.tenant_id;
    IF NOT FOUND OR v_original.account_id <> NEW.account_id THEN
      RAISE EXCEPTION 'El movimiento que se anula no es de la cuenta %', NEW.account_id
        USING ERRCODE = 'check_violation';
    END IF;
    -- El movimiento de un cobro no se anula a mano: lo cobrado se devuelve (un egreso) y el cobro
    -- nunca queda sin su entrada. Lo más restrictivo; reversible en un WP que lo necesite.
    IF v_original.payment_id IS NOT NULL THEN
      RAISE EXCEPTION 'El movimiento de un cobro no se anula: se devuelve el cobro'
        USING ERRCODE = 'check_violation';
    END IF;
    -- El pago a un proveedor se anula con su pago (anulado a mano dejaría la orden como pagada), y el
    -- inverso de un pago no se mezcla con el de un movimiento común.
    IF (v_original.supplier_payment_id IS NOT NULL) <> (NEW.supplier_payment_id IS NOT NULL) THEN
      RAISE EXCEPTION 'El movimiento de un pago a proveedor se anula con el pago, no a mano'
        USING ERRCODE = 'check_violation';
    END IF;
    IF v_original.kind IN ('reversal', 'cash_opening', 'cash_count') THEN
      RAISE EXCEPTION 'Un movimiento de tipo % no se anula', v_original.kind
        USING ERRCODE = 'check_violation';
    END IF;
    -- La pata de una transferencia no se anula sola: una transferencia se anula entera, con las
    -- dos patas juntas (las completa el disparador diferido), y solo una pata anula una pata.
    IF (v_original.transfer_id IS NOT NULL) <> (NEW.transfer_id IS NOT NULL) THEN
      RAISE EXCEPTION 'La pata de una transferencia no se anula sola: se anula la transferencia entera'
        USING ERRCODE = 'check_violation';
    END IF;
    -- Cerrada la sesión, el arqueo ya absorbió el error: anular después lo corregiría dos veces. La
    -- excepción es el pago a un proveedor: su efectivo vuelve a la caja de AHORA (la sesión abierta, que
    -- se comprobó más arriba; la cuenta y su sesión van juntas) y el arqueo de la sesión del pago no se
    -- toca. Sin esto, una orden pagada en efectivo no se podría des-pagar nunca (decisión T05).
    IF v_original.supplier_payment_id IS NULL
       AND v_original.session_id IS DISTINCT FROM NEW.session_id THEN
      RAISE EXCEPTION 'Un movimiento de caja se anula solo dentro de su sesión abierta'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.direction = v_original.direction
       OR (NEW.currency, NEW.amount_minor, NEW.fx_rate_to_pyg, NEW.amount_pyg)
          IS DISTINCT FROM
          (v_original.currency, v_original.amount_minor, v_original.fx_rate_to_pyg,
           v_original.amount_pyg) THEN
      RAISE EXCEPTION 'El movimiento inverso tiene que espejar al original'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION app.set_account_movement_category() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  -- Los que no elige nadie: van siempre, y solos, a «Saldos y ajustes».
  v_balance_kind boolean :=
    NEW.kind IN ('opening_balance', 'adjustment', 'cash_opening', 'cash_count');
  v_category record;
  v_original uuid;
  v_code     text;
  v_is_deposit boolean;
BEGIN
  -- El movimiento de un cobro: la categoría es del componente y no la elige quien cobra (el vendedor
  -- ni siquiera lee las categorías).
  IF NEW.payment_id IS NOT NULL THEN
    IF NEW.category_id IS NOT NULL THEN
      RAISE EXCEPTION 'La categoría de un cobro la pone el sistema' USING ERRCODE = 'check_violation';
    END IF;
    -- Una seña (cobro sin pedido) tiene sus categorías: no es ingreso de venta hasta aplicarse.
    SELECT (p.sale_order_id IS NULL) INTO v_is_deposit
      FROM app.payments p
     WHERE p.id = NEW.payment_id AND p.tenant_id = NEW.tenant_id;
    v_code := CASE NEW.payment_component
                WHEN 'collection' THEN CASE WHEN v_is_deposit THEN 'deposit' ELSE 'sale' END
                WHEN 'fee' THEN 'fees'
                ELSE CASE WHEN v_is_deposit THEN 'deposit_refund' ELSE 'sale_refund' END END;
    SELECT c.id INTO NEW.category_id
      FROM app.movement_categories c
     WHERE c.tenant_id = NEW.tenant_id AND c.system_code = v_code;
    IF NOT FOUND THEN
      PERFORM app.ensure_movement_categories(NEW.tenant_id);
      SELECT c.id INTO STRICT NEW.category_id
        FROM app.movement_categories c
       WHERE c.tenant_id = NEW.tenant_id AND c.system_code = v_code;
    END IF;
    RETURN NEW;
  END IF;

  -- El pago a un proveedor es siempre reposición y no la elige quien paga (el inverso lleva la de su
  -- original, más abajo).
  IF NEW.supplier_payment_id IS NOT NULL AND NEW.kind = 'regular' THEN
    IF NEW.category_id IS NOT NULL THEN
      RAISE EXCEPTION 'La categoría de un pago a proveedor la pone el sistema'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT c.id INTO NEW.category_id
      FROM app.movement_categories c
     WHERE c.tenant_id = NEW.tenant_id AND c.system_code = 'restock';
    IF NOT FOUND THEN
      PERFORM app.ensure_movement_categories(NEW.tenant_id);
      SELECT c.id INTO STRICT NEW.category_id
        FROM app.movement_categories c
       WHERE c.tenant_id = NEW.tenant_id AND c.system_code = 'restock';
    END IF;
    RETURN NEW;
  END IF;

  -- Una transferencia (o su inverso) no es ingreso ni egreso: no lleva categoría.
  IF NEW.transfer_id IS NOT NULL THEN
    IF NEW.category_id IS NOT NULL THEN
      RAISE EXCEPTION 'Una transferencia no lleva categoría' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.kind = 'reversal' THEN
    SELECT m.category_id INTO v_original
      FROM app.account_movements m
     WHERE m.id = NEW.reverses_movement_id AND m.tenant_id = NEW.tenant_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'El movimiento que se anula no existe en el tenant'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.category_id IS NOT NULL AND NEW.category_id IS DISTINCT FROM v_original THEN
      RAISE EXCEPTION 'El movimiento inverso lleva la categoría del original'
        USING ERRCODE = 'check_violation';
    END IF;
    -- Aunque esté desactivada: anular no es usarla de nuevo.
    NEW.category_id := v_original;
    RETURN NEW;
  END IF;

  IF NEW.category_id IS NULL THEN
    v_code := CASE
      WHEN v_balance_kind THEN 'balance'
      WHEN NEW.kind = 'regular' AND NEW.session_id IS NOT NULL THEN
        CASE NEW.direction WHEN 'in' THEN 'other_income' ELSE 'other_expense' END
    END;
    -- Cualquier otro movimiento tiene que decir su categoría: lo rechaza la restricción.
    IF v_code IS NULL THEN
      RETURN NEW;
    END IF;
    SELECT c.id INTO NEW.category_id
      FROM app.movement_categories c
     WHERE c.tenant_id = NEW.tenant_id AND c.system_code = v_code;
    IF NOT FOUND THEN
      PERFORM app.ensure_movement_categories(NEW.tenant_id);
      SELECT c.id INTO STRICT NEW.category_id
        FROM app.movement_categories c
       WHERE c.tenant_id = NEW.tenant_id AND c.system_code = v_code;
    END IF;
    RETURN NEW;
  END IF;

  -- FOR SHARE: choca con la desactivación (que toma la fila para escribirla).
  SELECT c.direction, c.system_code, c.deactivated_at INTO v_category
    FROM app.movement_categories c
   WHERE c.id = NEW.category_id AND c.tenant_id = NEW.tenant_id
     FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La categoría % no existe en el tenant del movimiento', NEW.category_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF (v_category.system_code IS NOT DISTINCT FROM 'balance') <> v_balance_kind THEN
    RAISE EXCEPTION 'La categoría % no corresponde a un movimiento de tipo %',
      NEW.category_id, NEW.kind USING ERRCODE = 'check_violation';
  END IF;
  -- Las categorías que escribe el cobro (devolución de venta, seña recibida y su devolución) no se
  -- eligen a mano: un movimiento común con ellas descuadraría los reportes (WP-T05).
  IF v_category.system_code IN ('sale_refund', 'deposit', 'deposit_refund') THEN
    RAISE EXCEPTION 'La categoría % la escribe el cobro: no se elige a mano', NEW.category_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_category.direction IS NOT NULL AND v_category.direction <> NEW.direction THEN
    RAISE EXCEPTION 'La categoría % es del sentido contrario al movimiento', NEW.category_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_category.deactivated_at IS NOT NULL THEN
    RAISE EXCEPTION 'La categoría % está desactivada', NEW.category_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------
-- 6. Políticas
-- ---------------------------------------------------------------------
ALTER TABLE app.supplier_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.supplier_payments FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.supplier_payments AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY supplier_payments_read ON app.supplier_payments
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND (SELECT app.has_permission('accounting.account:read')));
-- Pagar: `entry:write` y leer la orden. Anular: administrar cuentas (el dueño). Quien escribe también
-- lee (INSERT ... RETURNING evalúa la lectura).
CREATE POLICY supplier_payments_insert ON app.supplier_payments
  FOR INSERT WITH CHECK (
    current_setting('app.audience', true) = 'staff'
    AND (SELECT app.has_permission('accounting.account:read'))
    AND created_by = app.current_user_id()
    AND (CASE kind
           WHEN 'payment' THEN (SELECT app.has_permission('accounting.entry:write'))
                               AND (SELECT app.has_permission('market.purchase_order:read'))
           ELSE (SELECT app.has_permission('accounting.account:write'))
         END));
REVOKE UPDATE, DELETE ON app.supplier_payments FROM joda_api;

-- Ni la caja sola ni el ajuste cubren el movimiento de un pago a proveedor: entra por la suya.
DROP POLICY account_movements_insert_cashbox ON app.account_movements;
CREATE POLICY account_movements_insert_cashbox ON app.account_movements
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.cashbox:write'))
    AND session_id IS NOT NULL AND kind = 'regular'
    AND payment_id IS NULL AND supplier_payment_id IS NULL
    AND created_by = app.current_user_id());

DROP POLICY account_movements_insert_manage ON app.account_movements;
CREATE POLICY account_movements_insert_manage ON app.account_movements
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.account:write'))
    AND kind IN ('opening_balance', 'adjustment', 'reversal')
    AND transfer_id IS NULL AND supplier_payment_id IS NULL
    -- El inverso de un movimiento de caja pide además el permiso de caja.
    AND (session_id IS NULL OR (SELECT app.has_permission('accounting.cashbox:write')))
    AND created_by = app.current_user_id());

-- Un gasto, un retiro o un ingreso manual: dueño y encargado. Es un movimiento común (`regular`) que
-- no es de un cobro, de una transferencia ni de un pago a proveedor. En la caja pide además su permiso.
CREATE POLICY account_movements_insert_entry ON app.account_movements
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.entry:write'))
    AND (SELECT app.has_permission('accounting.account:read'))
    AND kind = 'regular'
    AND transfer_id IS NULL AND payment_id IS NULL AND supplier_payment_id IS NULL
    AND (session_id IS NULL OR (SELECT app.has_permission('accounting.cashbox:write')))
    AND created_by = app.current_user_id());

-- El movimiento de un pago a proveedor y el de su inverso (el dueño).
CREATE POLICY account_movements_insert_supplier_payment ON app.account_movements
  FOR INSERT WITH CHECK (
    supplier_payment_id IS NOT NULL AND kind IN ('regular', 'reversal')
    AND transfer_id IS NULL AND payment_id IS NULL
    AND (SELECT app.has_permission('accounting.account:read'))
    AND (CASE kind
           WHEN 'regular' THEN (SELECT app.has_permission('accounting.entry:write'))
           ELSE (SELECT app.has_permission('accounting.account:write'))
         END)
    AND (session_id IS NULL OR (SELECT app.has_permission('accounting.cashbox:write')))
    AND created_by = app.current_user_id());

-- =====================================================================
-- 0060_collections_to_accounts.sql  (WP-T04 y WP-C22b; RN-COB-01…09, RN-TES-10)
--
-- LOS COBROS Y LAS SEÑAS DEJAN LA PLATA EN UNA CUENTA.
--
-- Hasta acá `app.payments` no tenía quién lo escribiera y el dinero que entraba por
-- una venta o una seña no llegaba a ninguna cuenta. Esta migración ata el cobro
-- (`payments`) a los movimientos del ledger de dinero (`account_movements`, 0057), en
-- la misma transacción, sin darle al vendedor más escritura que esa.
--
-- 1. EL COBRO. `payments` gana `account_id` (la cuenta destino), `fee_rate_bp` y
--    `fee_pyg` (la comisión del medio, snapshot). Un cobro a una cuenta es inmutable
--    salvo su estado (`captured` → `refunded`, y solo con todo devuelto); su tasa tiene
--    que ser la configurada; uno solo por pedido; y nunca existe sin su movimiento de
--    entrada (y el de comisión si la hay): disparador diferido al `COMMIT`.
-- 2. LOS MOVIMIENTOS DEL COBRO. `account_movements` gana `payment_id` y
--    `payment_component`: `collection` (entra lo cobrado), `fee` (sale la comisión, así
--    la cuenta queda con el neto) y `refund` (sale lo devuelto al cliente). Son siempre
--    `regular`, en guaraníes, y la CATEGORÍA la pone la base por componente (`sale`,
--    `fees`, `sale_refund`), nunca el cliente. Es el ÚNICO camino de escritura del
--    vendedor: la política `account_movements_insert_payment` es angosta (sin lectura,
--    sin categoría elegida) y el guarda verifica contra el cobro existente de su
--    tenant que el importe, la cuenta y la fecha son los del cobro. La caja (RN-CAJ-05)
--    exige sesión abierta: con la caja cerrada el cobro en efectivo se rechaza, y el
--    efectivo solo entra a una cuenta de caja (y la caja solo recibe efectivo).
-- 3. LA COMISIÓN. `collection_fee_rates` (por medio y por tenant, la edita el dueño);
--    sin fila rige el valor del v2: tarjeta 3,3 % (3 % + IVA), los demás medios 0.
--    `app.collection_fee_rate_bp()` la entrega al que cobra sin darle la tabla.
-- 4. DEVOLUCIÓN DE VENTA. Categoría de sistema `sale_refund` (egreso), protegida como
--    las demás. Devolver dinero es un egreso nuevo, no el inverso del cobro: ocurre
--    en otro momento, de otra sesión de caja, y puede salir de otra cuenta.
-- 5. LA SEÑA. `customer_deposits.payment_id` ya existía (0006): ahora una seña
--    recibida en una cuenta lleva su cobro, y al `COMMIT` su monto es el del cobro y
--    lo devuelto (`refunded_pyg`) es la suma de sus movimientos `refund`.
-- 6. LO QUE EL VENDEDOR USA SIN LEER: `app.lock_open_cash_session()` (la sesión abierta,
--    bloqueada, para decidir «caja cerrada») y `app.collection_fee_rate_bp()`. Ninguna
--    devuelve saldos ni filas del ledger.
--
-- Orden de bloqueos: la sesión de caja, el cobro, la cuenta, su saldo. El servicio toma
-- la sesión antes de escribir el cobro; el pedido o la seña van antes que todo.
--
-- Qué NO cambia: `account_movements_insert_manage` (sigue con `transfer_id IS NULL`),
-- lo que `joda_api` o los roles existentes pueden escribir en el ledger (la política
-- de la caja solo gana `payment_id IS NULL`), y ningún permiso nuevo: cobra quien tiene
-- `sales.order:write` o `accounting.deposit:write`; devuelve quien tiene
-- `sales.order:refund`.
--
-- No crea asientos: contabilizar es de WP-H01.
--
-- DESPLIEGUE. Toma `ACCESS EXCLUSIVE` sobre `payments` y `account_movements` y bloquea
-- antes `cash_sessions` (el mismo orden que la aplicación). Aplicarla sola, con
-- `psql --single-transaction`, y con la caja sin movimientos en curso. Orden: la
-- migración, después la API, después el admin (una API vieja sobre esta base sigue
-- funcionando; el admin nuevo manda un campo que una API vieja rechazaría).
-- =====================================================================
SET search_path = app, public;

-- El alta de la categoría nueva y de las columnas escribe tablas con FORCE ROW LEVEL
-- SECURITY: un rol sujeto a RLS vería cero filas. Falla cerrado, como 0057 y 0058.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r
                  WHERE r.rolname = current_user AND (r.rolsuper OR r.rolbypassrls)) THEN
    RAISE EXCEPTION '0060 necesita un rol que no esté sujeto a RLS para sembrar la categoría nueva';
  END IF;
END $$;

-- Mismo orden que la aplicación: la sesión de caja antes que el cobro y el movimiento.
LOCK TABLE app.cash_sessions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE app.payments IN ACCESS EXCLUSIVE MODE;
LOCK TABLE app.account_movements IN ACCESS EXCLUSIVE MODE;

-- ---------------------------------------------------------------------
-- 1. Las categorías «Devolución de venta», «Seña recibida» y «Devolución de seña»
-- Una seña recibida NO es un ingreso de venta hasta aplicarse (ADR-013, RN-SEN-01): tiene su categoría.
-- ---------------------------------------------------------------------
ALTER TABLE app.movement_categories DROP CONSTRAINT movement_category_system_code;
ALTER TABLE app.movement_categories ADD CONSTRAINT movement_category_system_code CHECK (
  system_code IN (
    'sale', 'sale_refund', 'deposit', 'deposit_refund', 'restock', 'supplies', 'packaging', 'shipping',
    'services', 'fees', 'personal_withdrawal', 'personal_return', 'other_income', 'other_expense',
    'balance'));

-- Espejo de `isProtectedCategory` en `packages/domain/src/accounting/categories.ts`.
CREATE OR REPLACE FUNCTION app.movement_category_is_protected(p_system_code text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(p_system_code IN ('sale', 'sale_refund', 'deposit', 'deposit_refund', 'restock',
                                    'shipping', 'fees', 'personal_withdrawal', 'personal_return',
                                    'other_income', 'other_expense', 'balance'),
                  false)
$$;

-- Igual que en 0058 salvo la fila nueva.
CREATE OR REPLACE FUNCTION app.ensure_movement_categories(p_tenant uuid) RETURNS void
LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('sale',                'Venta',               'in'),
      ('sale_refund',         'Devolución de venta', 'out'),
      ('deposit',             'Seña recibida',       'in'),
      ('deposit_refund',      'Devolución de seña',  'out'),
      ('restock',             'Reposición de stock', 'out'),
      ('supplies',            'Insumos',             'out'),
      ('packaging',           'Packaging',           'out'),
      ('shipping',            'Envíos',              'out'),
      ('services',            'Servicios',           'out'),
      ('fees',                'Comisiones',          'out'),
      ('personal_withdrawal', 'Retiro personal',     'out'),
      ('personal_return',     'Devolución personal', 'in'),
      ('other_income',        'Otro ingreso',        'in'),
      ('other_expense',       'Otro egreso',         'out'),
      ('balance',             'Saldos y ajustes',    NULL)
    ) AS t(code, name, direction)
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM app.movement_categories c
                           WHERE c.tenant_id = p_tenant AND c.system_code = r.code);
    INSERT INTO app.movement_categories (tenant_id, name, direction, system_code, created_by)
    VALUES (
      p_tenant,
      -- Si alguien ya usó el nombre, el sistema no se queda sin su categoría.
      r.name || CASE WHEN EXISTS (
          SELECT 1 FROM app.movement_categories c
           WHERE c.tenant_id = p_tenant AND lower(btrim(c.name)) = lower(r.name))
        THEN ' ' || left(gen_random_uuid()::text, 8) ELSE '' END,
      r.direction, r.code, NULL)
    ON CONFLICT (tenant_id, system_code) WHERE system_code IS NOT NULL DO NOTHING;
  END LOOP;
END $$;

SELECT app.ensure_movement_categories(t.id) FROM app.tenants t;

-- ---------------------------------------------------------------------
-- 2. La comisión del medio de pago
-- ---------------------------------------------------------------------
-- Una fila por tenant y medio SOLO cuando el dueño la cambió; sin fila rige el valor del v2.
CREATE TABLE app.collection_fee_rates (
  tenant_id  uuid NOT NULL REFERENCES app.tenants(id) ON DELETE RESTRICT,
  method     app.payment_method NOT NULL,
  -- Puntos básicos: 330 es 3,3 %. Tope del 10 %: una tasa mal tipeada no se come el cobro.
  rate_bp    integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL DEFAULT app.current_user_id(),
  PRIMARY KEY (tenant_id, method),
  CONSTRAINT collection_fee_rates_updated_by_fkey
    FOREIGN KEY (updated_by, tenant_id) REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT collection_fee_rate_range CHECK (rate_bp BETWEEN 0 AND 1000),
  CONSTRAINT collection_fee_rate_method CHECK (method <> 'deposit_applied')
);
COMMENT ON TABLE app.collection_fee_rates IS
  'Comisión por medio de cobro (WP-T04), en puntos básicos. Sin fila rige el valor del v2 (tarjeta 330).';

-- El valor del v2 (3 % + IVA 10 %): tarjeta y QR. Un solo lugar, espejo de `DEFAULT_COLLECTION_FEE_BP`
-- en `packages/domain/src/accounting/collections.ts`.
CREATE FUNCTION app.collection_fee_rate_for(p_tenant uuid, p_method app.payment_method)
RETURNS integer
LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT COALESCE(
    (SELECT r.rate_bp FROM app.collection_fee_rates r
      WHERE r.tenant_id = p_tenant AND r.method = p_method),
    CASE WHEN p_method = 'card' THEN 330 ELSE 0 END)
$$;
REVOKE ALL ON FUNCTION app.collection_fee_rate_for(uuid, app.payment_method) FROM PUBLIC;

-- ---------------------------------------------------------------------
-- 3. Quién cobra y quién devuelve, comprobado ANTES de leer (mismo motivo que 0057 §5)
-- ---------------------------------------------------------------------
-- Cobrar (entrada y comisión) es de quien vende o recibe señas; devolver, de quien reembolsa.
-- Ninguno pide leer: el vendedor no lee el ledger.
CREATE FUNCTION app.payment_writer_allowed(p_component text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT app.caller_bypasses_rls()
      OR (CASE WHEN p_component = 'refund'
               THEN app.has_permission('sales.order:refund')
               ELSE app.has_permission('sales.order:write')
                    OR app.has_permission('accounting.deposit:write')
          END) IS TRUE
$$;
REVOKE ALL ON FUNCTION app.payment_writer_allowed(text) FROM PUBLIC;

-- Quien cobra un PEDIDO tiene `sales.order:write` y quien cobra una SEÑA, `accounting.deposit:write`: un
-- rol de un solo lado no escribe el cobro del otro (el vendedor tiene los dos).
CREATE FUNCTION app.payment_target_allowed(p_for_order boolean) RETURNS boolean
LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT app.caller_bypasses_rls()
      OR (CASE WHEN p_for_order THEN app.has_permission('sales.order:write')
               ELSE app.has_permission('accounting.deposit:write') END) IS TRUE
$$;
REVOKE ALL ON FUNCTION app.payment_target_allowed(boolean) FROM PUBLIC;

-- La tasa vigente para quien cobra. NULL si no cobra ni administra cuentas.
CREATE FUNCTION app.collection_fee_rate_bp(p_method app.payment_method) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT CASE
    WHEN app.current_audience() = 'staff'
     AND (app.payment_writer_allowed('collection') OR app.has_permission('accounting.account:read'))
    THEN app.collection_fee_rate_for(app.current_tenant_id(), p_method)
  END
$$;
REVOKE ALL ON FUNCTION app.collection_fee_rate_bp(app.payment_method) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.collection_fee_rate_bp(app.payment_method) TO joda_api;

-- La sesión de caja abierta, bloqueada (`FOR UPDATE`): lo primero que toma un cobro en efectivo,
-- antes de las cuentas. El vendedor no lee `cash_sessions`; esto le dice solo si hay una abierta.
-- NULL si no hay (caja cerrada: el cobro en efectivo se rechaza).
CREATE FUNCTION app.lock_open_cash_session() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  IF app.current_audience() IS DISTINCT FROM 'staff'
     OR NOT (app.payment_writer_allowed('collection') OR app.payment_writer_allowed('refund')) THEN
    RAISE EXCEPTION 'Sin permiso para cobrar' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT s.id INTO v_id
    FROM app.cash_sessions s
   WHERE s.tenant_id = app.current_tenant_id() AND s.status = 'open'
     FOR UPDATE;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION app.lock_open_cash_session() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lock_open_cash_session() TO joda_api;

-- ---------------------------------------------------------------------
-- 4. El cobro
-- ---------------------------------------------------------------------
ALTER TABLE app.payments
  ADD COLUMN account_id  uuid,
  ADD COLUMN fee_rate_bp integer NOT NULL DEFAULT 0,
  ADD COLUMN fee_pyg     app.pyg NOT NULL DEFAULT 0;

ALTER TABLE app.payments
  ADD CONSTRAINT payments_account_fkey
    FOREIGN KEY (account_id, tenant_id)
    REFERENCES app.financial_accounts (id, tenant_id) ON DELETE RESTRICT,
  -- La comisión es la tasa sobre el monto, redondeada como todo guaraní (`app.round_pyg`), y menor
  -- que lo cobrado: la cuenta recibe un neto positivo.
  ADD CONSTRAINT payment_fee_consistent CHECK (
        fee_rate_bp BETWEEN 0 AND 1000
    AND fee_pyg = app.round_pyg(amount_pyg::numeric * fee_rate_bp / 10000)
    AND fee_pyg < amount_pyg),
  -- Un cobro a una cuenta está cobrado (o devuelto), con fecha, y no es una seña aplicada.
  ADD CONSTRAINT payment_account_is_captured CHECK (
    account_id IS NULL
    OR (status IN ('captured', 'refunded') AND captured_at IS NOT NULL
        AND captured_at <= created_at AND method <> 'deposit_applied')),
  -- Sin cuenta no hay comisión que registrar.
  ADD CONSTRAINT payment_fee_needs_account CHECK (account_id IS NOT NULL OR fee_pyg = 0);

-- Un cobro por pedido: el pago repartido en varios medios no está en este WP (decisión provisional).
CREATE UNIQUE INDEX payments_one_collection_per_order
  ON app.payments (sale_order_id)
  WHERE account_id IS NOT NULL AND sale_order_id IS NOT NULL;
CREATE INDEX payments_account ON app.payments (account_id) WHERE account_id IS NOT NULL;

COMMENT ON COLUMN app.payments.account_id IS
  'Cuenta destino del cobro (WP-T04). NULL en los cobros que no pasan por una cuenta (webhooks, WP-G13).';

-- Quién escribe un cobro a una cuenta y qué no cambia después. Los demás cobros (sin cuenta) siguen
-- solo por tenant, como hasta ahora.
CREATE FUNCTION app.guard_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_refunded bigint;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.account_id IS NULL THEN
      RETURN NEW;
    END IF;
    IF NOT app.payment_target_allowed(NEW.sale_order_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Sin permiso para registrar cobros' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF app.current_tenant_id() IS NOT NULL AND NEW.tenant_id <> app.current_tenant_id() THEN
      RAISE EXCEPTION 'La cuenta % no existe en el tenant del cobro', NEW.account_id
        USING ERRCODE = 'check_violation';
    END IF;
    -- Un cobro nace cobrado y de ahora: ni devuelto de entrada, ni con la fecha de registro que quiera
    -- quien cobra (la fecha del cobro mismo, `captured_at`, puede ser anterior; futura no, por el
    -- CHECK contra `created_at`). Una holgura de 5 minutos cubre el desfase de reloj de la API.
    IF NEW.status <> 'captured' THEN
      RAISE EXCEPTION 'Un cobro a una cuenta nace cobrado' USING ERRCODE = 'check_violation';
    END IF;
    IF abs(extract(epoch FROM (NEW.created_at - clock_timestamp()))) > 300 THEN
      RAISE EXCEPTION 'La fecha de registro del cobro no es la de ahora' USING ERRCODE = 'JT001';
    END IF;
    -- La comisión es la configurada: quien cobra no la elige.
    IF NEW.fee_rate_bp <> app.collection_fee_rate_for(NEW.tenant_id, NEW.method) THEN
      RAISE EXCEPTION 'La comisión del cobro no es la configurada para el medio'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE. Un cobro sin cuenta nunca la recibe después.
  IF OLD.account_id IS NULL AND NEW.account_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF (NEW.tenant_id, NEW.sale_order_id, NEW.method, NEW.provider, NEW.amount_pyg, NEW.account_id,
      NEW.fee_rate_bp, NEW.fee_pyg, NEW.captured_at, NEW.created_at)
     IS DISTINCT FROM
     (OLD.tenant_id, OLD.sale_order_id, OLD.method, OLD.provider, OLD.amount_pyg, OLD.account_id,
      OLD.fee_rate_bp, OLD.fee_pyg, OLD.captured_at, OLD.created_at) THEN
    RAISE EXCEPTION 'Un cobro a una cuenta no cambia: se devuelve y se registra otro'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT app.payment_writer_allowed('refund') THEN
      RAISE EXCEPTION 'Sin permiso para devolver cobros' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF OLD.status <> 'captured' OR NEW.status <> 'refunded' THEN
      RAISE EXCEPTION 'El cobro % solo pasa de cobrado a devuelto', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT COALESCE(sum(m.amount_minor), 0)::bigint INTO v_refunded
      FROM app.account_movements m
     WHERE m.payment_id = OLD.id AND m.tenant_id = OLD.tenant_id AND m.payment_component = 'refund';
    IF v_refunded <> OLD.amount_pyg THEN
      RAISE EXCEPTION 'El cobro % no está devuelto por completo', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.guard_payment() FROM PUBLIC;

CREATE TRIGGER trg_payment_guard
  BEFORE INSERT OR UPDATE ON app.payments
  FOR EACH ROW EXECUTE FUNCTION app.guard_payment();

-- ---------------------------------------------------------------------
-- 5. El movimiento del cobro
-- ---------------------------------------------------------------------
ALTER TABLE app.account_movements
  ADD COLUMN payment_id        uuid,
  ADD COLUMN payment_component text;

ALTER TABLE app.account_movements
  ADD CONSTRAINT account_movements_payment_fkey
    FOREIGN KEY (payment_id, tenant_id)
    REFERENCES app.payments (id, tenant_id) ON DELETE RESTRICT,
  ADD CONSTRAINT account_movement_payment_component CHECK (
        (payment_id IS NULL) = (payment_component IS NULL)
    AND (payment_component IS NULL OR payment_component IN ('collection', 'fee', 'refund'))),
  -- Siempre un movimiento común, en guaraníes, y el sentido sale del componente: el cobro entra; la
  -- comisión y lo devuelto salen.
  ADD CONSTRAINT account_movement_payment_shape CHECK (
    payment_id IS NULL OR (
          kind = 'regular' AND transfer_id IS NULL AND reverses_movement_id IS NULL
      AND currency = 'PYG'
      AND (payment_component = 'collection') = (direction = 'in'))),
  -- Nunca una fecha futura, y la caja se mueve en el momento: su sesión es de ahora.
  ADD CONSTRAINT account_movement_payment_date CHECK (
    payment_id IS NULL
    OR (occurred_at <= created_at AND (session_id IS NULL OR occurred_at = created_at)));

-- Un cobro tiene una entrada y a lo sumo una comisión; las devoluciones pueden ser varias.
CREATE UNIQUE INDEX account_movements_payment_once
  ON app.account_movements (payment_id, payment_component)
  WHERE payment_component IN ('collection', 'fee');
CREATE INDEX account_movements_payment
  ON app.account_movements (payment_id) WHERE payment_id IS NOT NULL;

COMMENT ON COLUMN app.account_movements.payment_id IS
  'El cobro o la seña de donde nace el movimiento (WP-T04), con `payment_component`.';

-- ---------------------------------------------------------------------
-- 6. El guarda del movimiento, con el cobro
-- ---------------------------------------------------------------------
-- Igual que en 0059 salvo: quién escribe un movimiento de cobro y qué se comprueba contra su cobro.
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

  -- Orden de bloqueo: la sesión, después el cobro, después la cuenta, después su saldo.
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
           m.fx_rate_to_pyg, m.amount_pyg, m.transfer_id, m.payment_id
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
    -- Cerrada la sesión, el arqueo ya absorbió el error: anular después lo corregiría dos veces.
    IF v_original.session_id IS DISTINCT FROM NEW.session_id THEN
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

-- ---------------------------------------------------------------------
-- 7. La categoría la pone la base por componente
-- ---------------------------------------------------------------------
-- Igual que en 0059 salvo el primer bloque. Corre después de `trg_account_movement_guard`.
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
-- 8. Nunca un cobro sin su movimiento, ni una seña que no cuadre con el suyo
-- ---------------------------------------------------------------------
-- Diferidos: corren al `COMMIT`, cuando el cobro y sus movimientos ya están. Fallan CERRADO y leen
-- con el rol del guarda (el que cobra no lee el ledger).
CREATE FUNCTION app.check_payment_movements() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_collection record;
  v_fee        record;
  v_order      record;
  v_applied    bigint;
BEGIN
  -- El cobro es de UN pedido o de UNA seña, y el dinero que reconoce es el que corresponde: un cobro
  -- suelto, o de un pedido en borrador o por otro monto, no se acuña. (Se juzga al COMMIT: el pedido
  -- ya cambió de estado y la seña ya existe.)
  IF NEW.sale_order_id IS NOT NULL THEN
    SELECT o.status::text AS status, o.total_pyg::bigint AS total_pyg INTO v_order
      FROM app.sale_orders o
     WHERE o.id = NEW.sale_order_id AND o.tenant_id = NEW.tenant_id;
    IF NOT FOUND OR v_order.status IN ('draft', 'cancelled', 'refunded') THEN
      RAISE EXCEPTION 'El cobro % es de un pedido que no se cobra', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT COALESCE(sum(a.amount_pyg), 0)::bigint INTO v_applied
      FROM app.customer_deposit_applications a
     WHERE a.sale_order_id = NEW.sale_order_id AND a.tenant_id = NEW.tenant_id;
    IF NEW.amount_pyg <> v_order.total_pyg - v_applied THEN
      RAISE EXCEPTION 'El cobro % no es lo que falta cobrar del pedido', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM app.customer_deposits d
                WHERE d.payment_id = NEW.id AND d.tenant_id = NEW.tenant_id) THEN
      RAISE EXCEPTION 'El cobro % es de un pedido y de una seña a la vez', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM app.customer_deposits d
                     WHERE d.payment_id = NEW.id AND d.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'El cobro % no es de un pedido ni de una seña', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT m.account_id, m.amount_minor INTO v_collection
    FROM app.account_movements m
   WHERE m.payment_id = NEW.id AND m.tenant_id = NEW.tenant_id AND m.payment_component = 'collection';
  IF NOT FOUND OR v_collection.account_id <> NEW.account_id
     OR v_collection.amount_minor <> NEW.amount_pyg THEN
    RAISE EXCEPTION 'El cobro % no tiene su entrada en la cuenta', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT m.account_id, m.amount_minor INTO v_fee
    FROM app.account_movements m
   WHERE m.payment_id = NEW.id AND m.tenant_id = NEW.tenant_id AND m.payment_component = 'fee';
  -- Con comisión en cero no hay movimiento de comisión: un importe de cero no entra al ledger.
  IF NEW.fee_pyg > 0 AND (NOT FOUND OR v_fee.account_id <> NEW.account_id
                          OR v_fee.amount_minor <> NEW.fee_pyg) THEN
    RAISE EXCEPTION 'El cobro % no tiene su comisión en la cuenta', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.check_payment_movements() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER trg_payment_movements_complete
  AFTER INSERT ON app.payments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.account_id IS NOT NULL)
  EXECUTE FUNCTION app.check_payment_movements();

-- La seña con su cobro: el monto es el mismo, no está enganchada a un pedido por el cobro, y lo
-- devuelto es la suma de las devoluciones del cobro. Se dispara desde la seña y desde cada devolución.
CREATE FUNCTION app.check_deposit_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_deposit  record;
  v_payment  record;
  v_refunded bigint;
BEGIN
  -- Siempre la seña VIGENTE (no la fila del disparador): la seña se inserta y después se actualiza
  -- su devuelto, y un evento diferido de una fila ya actualizada o borrada no puede juzgar un estado viejo.
  IF TG_TABLE_NAME = 'customer_deposits' THEN
    SELECT d.* INTO v_deposit
      FROM app.customer_deposits d
     WHERE d.id = NEW.id AND d.tenant_id = NEW.tenant_id;
  ELSE
    SELECT d.* INTO v_deposit
      FROM app.customer_deposits d
     WHERE d.payment_id = NEW.payment_id AND d.tenant_id = NEW.tenant_id;
  END IF;
  IF NOT FOUND THEN
    RETURN NULL;     -- la devolución es de un cobro de pedido (no de una seña), o la seña ya no está
  END IF;
  IF v_deposit.payment_id IS NULL THEN
    RETURN NULL;     -- una seña anterior a WP-T04: no pasó por una cuenta
  END IF;
  SELECT p.account_id, p.sale_order_id, p.amount_pyg INTO v_payment
    FROM app.payments p
   WHERE p.id = v_deposit.payment_id AND p.tenant_id = v_deposit.tenant_id;
  IF NOT FOUND OR v_payment.account_id IS NULL THEN
    RETURN NULL;     -- un cobro que no pasa por una cuenta (webhooks, WP-G13)
  END IF;
  IF v_payment.sale_order_id IS NOT NULL OR v_payment.amount_pyg <> v_deposit.amount_pyg THEN
    RAISE EXCEPTION 'La seña % no coincide con su cobro', v_deposit.id
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(sum(m.amount_minor), 0)::bigint INTO v_refunded
    FROM app.account_movements m
   WHERE m.payment_id = v_deposit.payment_id AND m.tenant_id = v_deposit.tenant_id
     AND m.payment_component = 'refund';
  IF v_refunded <> v_deposit.refunded_pyg THEN
    RAISE EXCEPTION 'La seña % declara % devueltos y sus devoluciones suman %',
      v_deposit.id, v_deposit.refunded_pyg, v_refunded USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.check_deposit_payment() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER trg_deposit_payment_matches
  AFTER INSERT OR UPDATE OF refunded_pyg, payment_id, amount_pyg ON app.customer_deposits
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.check_deposit_payment();
CREATE CONSTRAINT TRIGGER trg_refund_matches_deposit
  AFTER INSERT ON app.account_movements
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.payment_component = 'refund')
  EXECUTE FUNCTION app.check_deposit_payment();

-- La seña y su cobro, para siempre (M3). Sin esto, `UPDATE ... SET payment_id = NULL` dejaría devolver
-- la seña sin egreso (el control diferido no juzga una seña sin cobro), y un cobro serviría a dos señas.
CREATE FUNCTION app.guard_deposit_payment_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.payment_id IS DISTINCT FROM OLD.payment_id THEN
    RAISE EXCEPTION 'El cobro de la seña % no cambia', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.guard_deposit_payment_immutable() FROM PUBLIC;

CREATE TRIGGER trg_deposit_payment_immutable
  BEFORE UPDATE OF payment_id ON app.customer_deposits
  FOR EACH ROW EXECUTE FUNCTION app.guard_deposit_payment_immutable();

CREATE UNIQUE INDEX customer_deposits_one_per_payment
  ON app.customer_deposits (payment_id) WHERE payment_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- 8b. Quién lee y quién devuelve en `payments` (M2)
-- ---------------------------------------------------------------------
-- Hasta acá `payments` tenía una política `tenant_access` abierta: CUALQUIER rol del tenant leía y
-- escribía cobros. Con la cuenta y la comisión adentro eso es un extracto sin permiso
-- (`SELECT account_id, sum(amount_pyg - fee_pyg) GROUP BY 1`) y plata que se acuña. Ahora: se lee
-- con `accounting.account:read`; se inserta (sin `RETURNING`) quien cobra, y solo un cobro a una
-- cuenta; `joda_api` no actualiza ni borra (el paso a devuelto es una función). Quien devuelve
-- no necesita leer cuentas: lee el cobro de ESE pedido o seña con `app.payment_for_refund()`.
DROP POLICY tenant_access ON app.payments;
CREATE POLICY payments_read ON app.payments
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND (SELECT app.has_permission('accounting.account:read')));
CREATE POLICY payments_insert ON app.payments
  FOR INSERT WITH CHECK (
    current_setting('app.audience', true) = 'staff'
    AND account_id IS NOT NULL AND status = 'captured'
    AND ((sale_order_id IS NOT NULL AND (SELECT app.has_permission('sales.order:write')))
         OR (sale_order_id IS NULL AND (SELECT app.has_permission('accounting.deposit:write')))));
REVOKE UPDATE, DELETE ON app.payments FROM joda_api;

-- El cobro de un pedido o de una seña, para quien devuelve (sin pedirle leer cuentas).
CREATE FUNCTION app.payment_for_refund(p_order uuid, p_payment uuid)
RETURNS TABLE (id uuid, sale_order_id uuid, method text, provider text, status text,
               collected bigint, account_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF app.current_audience() IS DISTINCT FROM 'staff' OR NOT app.payment_writer_allowed('refund') THEN
    RAISE EXCEPTION 'Sin permiso para devolver cobros' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
    SELECT p.id, p.sale_order_id, p.method::text, p.provider, p.status::text, p.amount_pyg::bigint,
           p.account_id
      FROM app.payments p
     WHERE p.tenant_id = app.current_tenant_id() AND p.account_id IS NOT NULL
       AND ((p_order IS NOT NULL AND p.sale_order_id = p_order)
            OR (p_payment IS NOT NULL AND p.id = p_payment));
END $$;
REVOKE ALL ON FUNCTION app.payment_for_refund(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payment_for_refund(uuid, uuid) TO joda_api;

-- Pasa un cobro a devuelto (el disparador comprueba que esté devuelto por completo).
CREATE FUNCTION app.mark_payment_refunded(p_payment uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF app.current_audience() IS DISTINCT FROM 'staff' OR NOT app.payment_writer_allowed('refund') THEN
    RAISE EXCEPTION 'Sin permiso para devolver cobros' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE app.payments p SET status = 'refunded'
   WHERE p.id = p_payment AND p.tenant_id = app.current_tenant_id() AND p.status = 'captured';
END $$;
REVOKE ALL ON FUNCTION app.mark_payment_refunded(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.mark_payment_refunded(uuid) TO joda_api;

-- Los cobros de un pedido que la anulación NO sabe devolver (los que no pasan por una cuenta, o ya
-- no cobrados): bloquean la anulación. Para quien anula, sin pedirle leer cuentas.
CREATE FUNCTION app.order_unrevertable_payments(p_order uuid) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF app.current_audience() IS DISTINCT FROM 'staff' OR NOT app.payment_writer_allowed('refund') THEN
    RAISE EXCEPTION 'Sin permiso para devolver cobros' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN (SELECT count(*)::int FROM app.payments p
           WHERE p.tenant_id = app.current_tenant_id() AND p.sale_order_id = p_order
             AND p.status <> 'failed'
             AND NOT (p.account_id IS NOT NULL AND p.status = 'captured'));
END $$;
REVOKE ALL ON FUNCTION app.order_unrevertable_payments(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.order_unrevertable_payments(uuid) TO joda_api;

-- Las cuentas donde cobrar, para quien cobra (0057 lo pedía con `sales.order:write`: quien solo recibe
-- señas, `accounting.deposit:write`, también cobra).
CREATE OR REPLACE FUNCTION app.list_collection_accounts()
RETURNS TABLE (account_id uuid, name text, account_type text, currency app.currency_code,
               is_cashbox boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT a.id, a.name, a.account_type, a.currency, a.is_cashbox
    FROM app.financial_accounts a
   WHERE a.tenant_id = app.current_tenant_id()
     AND current_setting('app.audience', true) = 'staff'
     AND (app.payment_writer_allowed('collection') OR app.has_permission('accounting.account:read'))
     AND a.archived_at IS NULL
     AND NOT app.account_is_liability(a.account_type)
   ORDER BY a.is_cashbox DESC, a.name, a.id
$$;

-- ---------------------------------------------------------------------
-- 8c. Una seña no se aplica a un pedido ya cobrado
-- ---------------------------------------------------------------------
-- El cobro a una cuenta de un pedido es lo que faltaba cobrar (total menos señas aplicadas): aplicar
-- una seña DESPUÉS lo dejaría cobrado de más. Igual que en 0044 salvo el control del cobro. La carrera
-- con un cobro concurrente la cierran los bloqueos del pedido: esta guarda lo toma FOR UPDATE y el
-- INSERT del cobro toma su clave foránea (FOR KEY SHARE), así que una de las dos espera a la otra y
-- juzga con lo que la otra dejó (pruebas en account_ledger_concurrency.test.ts).
CREATE OR REPLACE FUNCTION app.guard_deposit_application() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_deposit_customer uuid;
  v_order_customer   uuid;
  v_order_total      bigint;
  v_order_status     app.sale_order_status;
  v_already_applied  bigint;
BEGIN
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

  IF EXISTS (SELECT 1 FROM app.payments p
              WHERE p.sale_order_id = NEW.sale_order_id AND p.tenant_id = NEW.tenant_id
                AND p.account_id IS NOT NULL) THEN
    RAISE EXCEPTION 'El pedido % ya tiene su cobro: no recibe más señas', NEW.sale_order_id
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

-- ---------------------------------------------------------------------
-- 9. Permisos y RLS
-- ---------------------------------------------------------------------
REVOKE DELETE ON app.collection_fee_rates FROM joda_api;

ALTER TABLE app.collection_fee_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.collection_fee_rates FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.collection_fee_rates AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY collection_fee_rates_read ON app.collection_fee_rates
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND (SELECT app.has_permission('accounting.account:read')));
-- Quien escribe también lee (INSERT ... RETURNING evalúa la lectura).
CREATE POLICY collection_fee_rates_insert ON app.collection_fee_rates
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.account:write'))
    AND (SELECT app.has_permission('accounting.account:read'))
    AND updated_by = app.current_user_id());
CREATE POLICY collection_fee_rates_update ON app.collection_fee_rates
  -- Un UPDATE sin WHERE ni RETURNING no consulta la política de lectura: sin esta condición, un rol
  -- que escribe sin leer cambiaría todas las tasas. Por eso la lectura se pide acá también.
  FOR UPDATE USING (
    (SELECT app.has_permission('accounting.account:write'))
    AND (SELECT app.has_permission('accounting.account:read')))
  WITH CHECK (
    (SELECT app.has_permission('accounting.account:write'))
    AND (SELECT app.has_permission('accounting.account:read'))
    AND updated_by = app.current_user_id());

-- La política de la caja no cubre los movimientos de un cobro: esos entran por la suya.
DROP POLICY account_movements_insert_cashbox ON app.account_movements;
CREATE POLICY account_movements_insert_cashbox ON app.account_movements
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.cashbox:write'))
    AND session_id IS NOT NULL AND kind = 'regular'
    AND payment_id IS NULL
    AND created_by = app.current_user_id());

-- El camino angosto del vendedor: el movimiento que nace de su cobro. Sin lectura (el INSERT va sin
-- RETURNING), en guaraníes y a su nombre. La categoría no la elige: la pone la base y el guarda
-- rechaza una elegida (la política se evalúa DESPUÉS de los disparadores, así que no la vería
-- vacía). El guarda lo ata al cobro existente de su tenant.
CREATE POLICY account_movements_insert_payment ON app.account_movements
  FOR INSERT WITH CHECK (
    payment_id IS NOT NULL AND kind = 'regular' AND transfer_id IS NULL AND currency = 'PYG'
    AND created_by = app.current_user_id()
    AND (CASE payment_component
           WHEN 'refund' THEN (SELECT app.has_permission('sales.order:refund'))
           ELSE (SELECT app.has_permission('sales.order:write'))
                OR (SELECT app.has_permission('accounting.deposit:write'))
         END));

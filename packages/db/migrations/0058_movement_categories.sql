-- =====================================================================
-- 0058_movement_categories.sql  (WP-T02; RN-TES-08)
--
-- LAS CATEGORÍAS DE LOS MOVIMIENTOS DE DINERO.
--
-- 1. `app.movement_categories`: nombre, sentido (`in` ingreso, `out` egreso) y
--    `system_code`, la identidad estable de las que el sistema conoce (las del
--    v2 más comisiones, los dos «otro» y «Saldos y ajustes»). Utilidades y los
--    reportes identifican retiro y devolución personal por el código, no por el
--    nombre. Se renombran y se desactivan; no se borran, y el sentido y el
--    código no cambian. Las que escribe el sistema no se desactivan.
-- 2. `account_movements.category_id`: todo movimiento la lleva. La base pone la
--    que corresponde cuando no se elige: saldo inicial, ajuste y diferencias de
--    caja van a «Saldos y ajustes» (la única sin sentido, y solo de ellos); una
--    entrada o salida de caja, a «Otro ingreso» u «Otro egreso» (así la API
--    anterior sigue registrando); el inverso, SIEMPRE a la del original, para
--    que un reporte por categoría netee. Las transferencias (WP-T03) no llevan:
--    tendrá que relajar `account_movement_has_category`.
-- 3. Las filas que ya existen se completan con esa misma regla. El ledger no
--    admite UPDATE: la migración apaga el guarda `trg_account_movements_immutable`
--    solo para escribir la columna nueva y lo vuelve a encender, en la misma
--    transacción y con la tabla bloqueada.
-- 4. RLS: las categorías se leen con `accounting.account:read` o
--    `accounting.cashbox:read` y se administran con `accounting.account:write`
--    (dueño). El vendedor no las lee. Ningún permiso nuevo y ninguna política
--    de `account_movements` cambia.
--
-- Orden de bloqueos: la sesión de caja, la cuenta, la categoría (FOR SHARE) y
-- el saldo. Desactivar toma solo la fila de la categoría.
-- =====================================================================
SET search_path = app, public;

-- El backfill lee y escribe tablas con FORCE ROW LEVEL SECURITY: un rol sujeto
-- a RLS vería cero filas. Falla cerrado, como 0057.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r
                  WHERE r.rolname = current_user AND (r.rolsuper OR r.rolbypassrls)) THEN
    RAISE EXCEPTION '0058 necesita un rol que no esté sujeto a RLS para completar las categorías';
  END IF;
END $$;

-- Mismo orden que la aplicación: la sesión de caja antes que el movimiento.
LOCK TABLE app.cash_sessions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE app.account_movements IN ACCESS EXCLUSIVE MODE;

-- ---------------------------------------------------------------------
-- 1. Categorías
-- ---------------------------------------------------------------------
-- Las que escribe el sistema (o escribirán T04, T05 y C31): no se desactivan.
-- Espejo de `isProtectedCategory` en `packages/domain/src/accounting/categories.ts`.
CREATE FUNCTION app.movement_category_is_protected(p_system_code text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(p_system_code IN ('sale', 'restock', 'shipping', 'fees', 'personal_withdrawal',
                                    'personal_return', 'other_income', 'other_expense', 'balance'),
                  false)
$$;

CREATE TABLE app.movement_categories (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenants(id) ON DELETE RESTRICT,
  name           text NOT NULL,
  -- NULL solo en «Saldos y ajustes», que va en los dos sentidos.
  direction      text,
  -- NULL en las categorías que crea el negocio.
  system_code    text,
  deactivated_at timestamptz,
  deactivated_by uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  -- NULL solo en las que crea el sistema.
  created_by     uuid DEFAULT app.current_user_id(),
  CONSTRAINT movement_categories_id_tenant_key UNIQUE (id, tenant_id),
  CONSTRAINT movement_categories_created_by_fkey
    FOREIGN KEY (created_by, tenant_id) REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT movement_categories_deactivated_by_fkey
    FOREIGN KEY (deactivated_by, tenant_id)
    REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT movement_category_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT movement_category_direction CHECK (direction IN ('in', 'out')),
  CONSTRAINT movement_category_system_code CHECK (system_code IN (
    'sale', 'restock', 'supplies', 'packaging', 'shipping', 'services', 'fees',
    'personal_withdrawal', 'personal_return', 'other_income', 'other_expense', 'balance')),
  CONSTRAINT movement_category_both_ways_is_balance CHECK (
    (direction IS NULL) = (system_code IS NOT DISTINCT FROM 'balance')),
  CONSTRAINT movement_category_deactivation_complete CHECK (
    (deactivated_at IS NULL) = (deactivated_by IS NULL)),
  CONSTRAINT movement_category_protected_stays_active CHECK (
    deactivated_at IS NULL OR NOT app.movement_category_is_protected(system_code))
);
CREATE UNIQUE INDEX movement_categories_name
  ON app.movement_categories (tenant_id, lower(btrim(name)));
CREATE UNIQUE INDEX movement_categories_system_code
  ON app.movement_categories (tenant_id, system_code) WHERE system_code IS NOT NULL;

COMMENT ON TABLE app.movement_categories IS
  'Categorías de los movimientos de dinero (WP-T02). Se desactivan, no se borran.';

-- Las categorías del sistema de un tenant. Idempotente: no toca las que ya están (aunque se hayan
-- renombrado). La llaman el seed, esta migración y, si faltaran, el primer movimiento que las use.
CREATE FUNCTION app.ensure_movement_categories(p_tenant uuid) RETURNS void
LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('sale',                'Venta',               'in'),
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
REVOKE ALL ON FUNCTION app.ensure_movement_categories(uuid) FROM PUBLIC;

-- Quién escribe una categoría y qué no cambia nunca.
CREATE FUNCTION app.guard_movement_category() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.system_code IS NOT NULL THEN
    -- Las del sistema las crea el seed, una migración o el movimiento que las necesita.
    IF NOT (app.caller_bypasses_rls() OR pg_trigger_depth() > 1) THEN
      RAISE EXCEPTION 'Las categorías del sistema solo las crea el sistema'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF NOT app.account_writer_allowed() THEN
    RAISE EXCEPTION 'Sin permiso para administrar las categorías'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF app.current_tenant_id() IS NOT NULL AND NEW.tenant_id <> app.current_tenant_id() THEN
    RAISE EXCEPTION 'La categoría % no existe en el tenant', NEW.id USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.tenant_id, NEW.system_code, NEW.direction, NEW.created_at, NEW.created_by)
       IS DISTINCT FROM
       (OLD.id, OLD.tenant_id, OLD.system_code, OLD.direction, OLD.created_at, OLD.created_by) THEN
      RAISE EXCEPTION 'El sentido, el tipo y el origen de la categoría % no cambian', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.deactivated_at IS NOT NULL AND NEW.deactivated_at IS NOT NULL
       AND (NEW.deactivated_at, NEW.deactivated_by)
           IS DISTINCT FROM (OLD.deactivated_at, OLD.deactivated_by) THEN
      RAISE EXCEPTION 'La desactivación de la categoría % no se reescribe', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.deactivated_at IS NULL AND NEW.deactivated_at IS NOT NULL
       AND app.current_user_id() IS NOT NULL
       AND NEW.deactivated_by IS DISTINCT FROM app.current_user_id() THEN
      RAISE EXCEPTION 'La categoría % se desactiva a nombre de quien la desactiva', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.guard_movement_category() FROM PUBLIC;

CREATE TRIGGER trg_movement_category_guard
  BEFORE INSERT OR UPDATE ON app.movement_categories
  FOR EACH ROW EXECUTE FUNCTION app.guard_movement_category();
CREATE TRIGGER trg_movement_category_no_delete
  BEFORE DELETE ON app.movement_categories
  FOR EACH ROW EXECUTE FUNCTION app.guard_append_only();

-- ---------------------------------------------------------------------
-- 2. La categoría del movimiento, y las filas que ya existen
-- ---------------------------------------------------------------------
SELECT app.ensure_movement_categories(t.id) FROM app.tenants t;

ALTER TABLE app.account_movements ADD COLUMN category_id uuid;

-- Única escritura sobre filas del ledger: la columna nueva, con el guarda apagado solo acá.
ALTER TABLE app.account_movements DISABLE TRIGGER trg_account_movements_immutable;

UPDATE app.account_movements m
   SET category_id = c.id
  FROM app.movement_categories c
 WHERE c.tenant_id = m.tenant_id
   AND m.kind <> 'reversal'
   AND c.system_code = CASE
         WHEN m.kind <> 'regular' THEN 'balance'
         WHEN m.direction = 'in' THEN 'other_income'
         ELSE 'other_expense'
       END;

UPDATE app.account_movements r
   SET category_id = o.category_id
  FROM app.account_movements o
 WHERE r.kind = 'reversal' AND o.id = r.reverses_movement_id;

ALTER TABLE app.account_movements ENABLE TRIGGER trg_account_movements_immutable;

ALTER TABLE app.account_movements
  -- WP-T03: las transferencias no llevan categoría y relajan esta restricción.
  ADD CONSTRAINT account_movement_has_category CHECK (category_id IS NOT NULL),
  ADD CONSTRAINT account_movements_category_id_fkey
    FOREIGN KEY (category_id, tenant_id)
    REFERENCES app.movement_categories (id, tenant_id) ON DELETE RESTRICT;
CREATE INDEX account_movements_category
  ON app.account_movements (category_id, occurred_at DESC);

-- Corre después de `trg_account_movement_guard` (los BEFORE van por orden alfabético): quién
-- escribe, el tenant y el original del inverso ya están comprobados.
CREATE FUNCTION app.set_account_movement_category() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  -- Los que no elige nadie: van siempre, y solos, a «Saldos y ajustes».
  v_balance_kind boolean :=
    NEW.kind IN ('opening_balance', 'adjustment', 'cash_opening', 'cash_count');
  v_category record;
  v_original uuid;
  v_code     text;
BEGIN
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
REVOKE ALL ON FUNCTION app.set_account_movement_category() FROM PUBLIC;

CREATE TRIGGER trg_account_movement_set_category
  BEFORE INSERT ON app.account_movements
  FOR EACH ROW EXECUTE FUNCTION app.set_account_movement_category();

-- ---------------------------------------------------------------------
-- 3. Permisos y RLS
-- ---------------------------------------------------------------------
REVOKE DELETE ON app.movement_categories FROM joda_api;

ALTER TABLE app.movement_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.movement_categories FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.movement_categories AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- La caja muestra la categoría de sus movimientos: quien la lee, las lee.
CREATE POLICY movement_categories_read ON app.movement_categories
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND ((SELECT app.has_permission('accounting.account:read'))
         OR (SELECT app.has_permission('accounting.cashbox:read'))));
CREATE POLICY movement_categories_insert ON app.movement_categories
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.account:write'))
    -- Quien escribe también lee (INSERT ... RETURNING evalúa la lectura).
    AND (SELECT app.has_permission('accounting.account:read'))
    AND created_by = app.current_user_id()
    AND system_code IS NULL);
CREATE POLICY movement_categories_update ON app.movement_categories
  -- Un UPDATE sin WHERE ni RETURNING no consulta la política de lectura: sin esta condición, un rol
  -- que escribe sin leer renombraría todas las filas. Por eso la lectura se pide acá también.
  FOR UPDATE USING (
    (SELECT app.has_permission('accounting.account:write'))
    AND (SELECT app.has_permission('accounting.account:read')))
  WITH CHECK (
    (SELECT app.has_permission('accounting.account:write'))
    AND (SELECT app.has_permission('accounting.account:read')));

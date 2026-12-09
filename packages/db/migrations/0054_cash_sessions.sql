-- =====================================================================
-- 0054_cash_sessions.sql  (WP-C22; RF-CTB-02, RN-CAJ-01…05)
--
-- LA CAJA NO TENÍA TABLAS. El permiso existía desde el seed base
-- (`accounting.cashbox:read` y `:write`, solo `owner` y `manager`), y el
-- plan de cuentas ya traía «Caja en guaraníes» y «Caja en dólares», pero no
-- había dónde registrar una apertura, un movimiento de efectivo ni un
-- arqueo. Esta migración crea las dos tablas de la caja. No crea asientos ni
-- eventos de posteo: contabilizar la caja es del bloque H (WP-H01).
--
-- 1. `app.cash_sessions`: UNA JORNADA DE CAJA. Se abre con el fondo inicial
--    contado en cada moneda (guaraníes y dólares) y se cierra con el arqueo:
--    el efectivo esperado (fondo + entradas − salidas, por moneda), el
--    contado y la diferencia (columna generada, contado − esperado). Una
--    sola caja por tenant: a lo sumo UNA sesión abierta (índice único
--    parcial `cash_sessions_one_open`), que es lo que hace segura la
--    apertura concurrente (la segunda choca con el índice; la API la toma
--    con `ON CONFLICT DO NOTHING` y responde 409). Decisión provisional
--    (docs/decisiones/WP-C22.md): varias cajas por tenant es una columna
--    `register_id` y otro índice, sin datos que migrar.
--
-- 2. `app.cash_movements`: EL EFECTIVO QUE ENTRA Y SALE, SOLO SE AGREGA.
--    Cada fila es una entrada (`in`) o una salida (`out`) en PYG o USD, con
--    los cuatro campos del dinero (RN-DIN-04): `amount_minor`, `currency`,
--    `fx_rate_to_pyg` y `amount_pyg`, este último un snapshot que el CHECK
--    `cash_movement_pyg_snapshot` ata a `app.round_pyg(minor / 100 × fx)`
--    (en PYG, fx = 1 y `amount_pyg = amount_minor`). El efectivo esperado se
--    DERIVA de estas filas; no hay un saldo editable. Corregir un movimiento
--    es registrar otro en sentido contrario.
--
-- 3. `trg_cash_movement_guard` (BEFORE INSERT, SECURITY DEFINER): el
--    movimiento entra solo en una sesión ABIERTA de su tenant, y una salida
--    no deja negativo el efectivo de su moneda. Toma la sesión `FOR UPDATE`:
--    dos salidas concurrentes no leen el mismo saldo, y un cierre
--    concurrente (que también la toma) no calcula el esperado con un
--    movimiento a medio entrar. Es SECURITY DEFINER para sumar TODOS los
--    movimientos de la sesión aunque quien inserta no pudiera leerlos: si
--    RLS le ocultara filas, la suma sería otra y la guarda fallaría abierta.
--    Por eso compara primero el tenant de la fila con el de la sesión, y
--    antes de leer nada exige `cashbox:read` y `:write` al actor: el
--    guarda corre antes que el WITH CHECK de la política y no puede
--    revelar la cifra del efectivo a quien no puede verla (el mensaje de
--    una salida de más la lleva).
--
-- 4. `trg_cash_session_guard` (BEFORE INSERT OR UPDATE, SECURITY DEFINER):
--    una sesión nace abierta; la única transición es abierta → cerrada; la
--    apertura (fondo, fecha, quién) no cambia; una sesión cerrada no se
--    modifica más; y al cerrar, el esperado que se escribe es exactamente el
--    fondo más la suma de los movimientos de la sesión, por moneda. El CHECK
--    `cash_session_difference_explained` exige una nota si el arqueo no
--    cuadra (RN-CAJ-04).
--
-- 5. RLS: `tenant_isolation` RESTRICTIVE y, por comando, lectura con
--    `accounting.cashbox:read` (y audiencia `staff`) y escritura con
--    `accounting.cashbox:write`. Quien abre, cierra o registra es el usuario
--    de la sesión: las políticas de escritura exigen `opened_by`,
--    `closed_by` o `created_by` = `app.current_user_id()`. Sin DELETE en
--    ninguna de las dos (sin política y con REVOKE a `joda_api`), y sin
--    UPDATE en los movimientos (REVOKE y `guard_append_only`, también para
--    el dueño de la tabla).
--
-- No cambia: el plan de cuentas (0007; el seed agrega dos cuentas), los
-- permisos (seed base) ni ninguna fila existente.
-- =====================================================================
SET search_path = app, public;

-- ---------------------------------------------------------------------
-- 0. `app.round_pyg` con su propio search_path
--
-- Su cuerpo (0001) castea a `pyg` sin calificar, así que resuelve el tipo con
-- el search_path de QUIEN LA LLAMA. La API (`joda_api`) no tiene `app` en el
-- suyo: hasta acá nadie la llamaba en runtime, pero el CHECK
-- `cash_movement_pyg_snapshot` sí, en cada INSERT de la API, y fallaba con
-- «type "pyg" does not exist». Fijarle el search_path no cambia lo que
-- calcula ni su volatilidad (sigue IMMUTABLE, apta para un CHECK).
-- ---------------------------------------------------------------------
ALTER FUNCTION app.round_pyg(numeric) SET search_path = app, pg_temp;

-- ---------------------------------------------------------------------
-- 1. Sesiones de caja
-- ---------------------------------------------------------------------
CREATE TABLE app.cash_sessions (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES app.tenants(id) ON DELETE RESTRICT,
  status               text NOT NULL DEFAULT 'open',
  -- Fondo inicial contado al abrir, por moneda (USD en centavos).
  opening_pyg          app.pyg NOT NULL,
  opening_usd_minor    app.minor_amount NOT NULL,
  opened_at            timestamptz NOT NULL DEFAULT now(),
  opened_by            uuid NOT NULL DEFAULT app.current_user_id(),
  -- Arqueo: se escriben juntos al cerrar.
  closed_at            timestamptz,
  closed_by            uuid,
  expected_pyg         app.pyg,
  expected_usd_minor   app.minor_amount,
  counted_pyg          app.pyg,
  counted_usd_minor    app.minor_amount,
  difference_pyg       bigint GENERATED ALWAYS AS (counted_pyg - expected_pyg) STORED,
  difference_usd_minor bigint GENERATED ALWAYS AS (counted_usd_minor - expected_usd_minor) STORED,
  closing_note         text,
  CONSTRAINT cash_sessions_id_tenant_key UNIQUE (id, tenant_id),
  CONSTRAINT cash_sessions_opened_by_fkey
    FOREIGN KEY (opened_by, tenant_id) REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT cash_sessions_closed_by_fkey
    FOREIGN KEY (closed_by, tenant_id) REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT cash_session_status CHECK (status IN ('open', 'closed')),
  CONSTRAINT cash_session_amounts_not_negative CHECK (
        opening_pyg >= 0 AND opening_usd_minor >= 0
    AND (expected_pyg IS NULL OR expected_pyg >= 0)
    AND (expected_usd_minor IS NULL OR expected_usd_minor >= 0)
    AND (counted_pyg IS NULL OR counted_pyg >= 0)
    AND (counted_usd_minor IS NULL OR counted_usd_minor >= 0)),
  -- Abierta: sin nada del arqueo. Cerrada: con todo el arqueo.
  CONSTRAINT cash_session_closing_complete CHECK (
       (status = 'open'
        AND closed_at IS NULL AND closed_by IS NULL
        AND expected_pyg IS NULL AND expected_usd_minor IS NULL
        AND counted_pyg IS NULL AND counted_usd_minor IS NULL
        AND closing_note IS NULL)
    OR (status = 'closed'
        AND closed_at IS NOT NULL AND closed_by IS NOT NULL
        AND expected_pyg IS NOT NULL AND expected_usd_minor IS NOT NULL
        AND counted_pyg IS NOT NULL AND counted_usd_minor IS NOT NULL)),
  -- RN-CAJ-04: un arqueo que no cuadra lleva su explicación.
  CONSTRAINT cash_session_difference_explained CHECK (
       status = 'open'
    OR (counted_pyg = expected_pyg AND counted_usd_minor = expected_usd_minor)
    OR closing_note IS NOT NULL),
  -- Una sesión no se cierra antes de abrirse (los dos instantes vienen del mismo reloj).
  CONSTRAINT cash_session_closed_after_opened CHECK (closed_at IS NULL OR closed_at >= opened_at),
  CONSTRAINT cash_session_note_length CHECK (
    closing_note IS NULL OR length(btrim(closing_note)) BETWEEN 1 AND 500)
);

-- Una sola caja por tenant: a lo sumo una sesión abierta (RN-CAJ-01).
CREATE UNIQUE INDEX cash_sessions_one_open ON app.cash_sessions (tenant_id) WHERE status = 'open';
CREATE INDEX cash_sessions_recent ON app.cash_sessions (tenant_id, opened_at DESC, id DESC);

COMMENT ON TABLE app.cash_sessions IS
  'Jornada de caja (WP-C22): fondo inicial al abrir y arqueo al cerrar, por moneda. Una abierta por tenant.';

-- ---------------------------------------------------------------------
-- 2. Movimientos de efectivo
-- ---------------------------------------------------------------------
CREATE TABLE app.cash_movements (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenants(id) ON DELETE RESTRICT,
  session_id     uuid NOT NULL,
  direction      text NOT NULL,
  currency       app.currency_code NOT NULL,
  amount_minor   app.minor_amount NOT NULL,
  fx_rate_to_pyg app.fx_rate NOT NULL,
  amount_pyg     app.pyg NOT NULL,
  concept        text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid NOT NULL DEFAULT app.current_user_id(),
  CONSTRAINT cash_movements_session_id_fkey
    FOREIGN KEY (session_id, tenant_id) REFERENCES app.cash_sessions (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT cash_movements_created_by_fkey
    FOREIGN KEY (created_by, tenant_id) REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT cash_movement_direction CHECK (direction IN ('in', 'out')),
  -- RF-CTB-02: guaraníes y dólares.
  CONSTRAINT cash_movement_currency CHECK (currency IN ('PYG', 'USD')),
  CONSTRAINT cash_movement_amount_positive CHECK (amount_minor > 0),
  -- RN-DIN-04: el snapshot en guaraníes es el de la regla, con el redondeo de la base.
  CONSTRAINT cash_movement_pyg_snapshot CHECK (
       (currency = 'PYG' AND fx_rate_to_pyg = 1 AND amount_pyg = amount_minor)
    OR (currency <> 'PYG'
        AND amount_pyg = app.round_pyg(amount_minor::numeric * fx_rate_to_pyg / 100))),
  CONSTRAINT cash_movement_concept_length CHECK (length(btrim(concept)) BETWEEN 1 AND 200)
);

CREATE INDEX cash_movements_session ON app.cash_movements (session_id, created_at, id);

COMMENT ON TABLE app.cash_movements IS
  'Efectivo que entra y sale de una sesión de caja (WP-C22): filas que solo se agregan.';

-- ---------------------------------------------------------------------
-- 3. El movimiento: sesión abierta y sin dejar negativo el efectivo
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_cash_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status      text;
  v_opening_pyg bigint;
  v_opening_usd bigint;
  v_balance     bigint;
BEGIN
  -- Quién puede ver la caja se comprueba ANTES de leerla: este guarda es SECURITY DEFINER y corre
  -- antes que el WITH CHECK de la política de INSERT, así que sin esto un actor sin permiso
  -- averiguaba si la sesión existe y, con una salida de más, cuánto efectivo hay (el mensaje de
  -- abajo lleva la cifra). Escribir exige poder leer (la trampa de la lectura, security-spec §3.1).
  -- Sin contexto de tenant (el dueño de la tabla) no hay actor al que comprobar.
  IF app.current_tenant_id() IS NOT NULL
     AND NOT (app.has_permission('accounting.cashbox:write')
              AND app.has_permission('accounting.cashbox:read')) THEN
    RAISE EXCEPTION 'Sin permiso para registrar movimientos de caja'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- SECURITY DEFINER ve todos los tenants y corre antes que la política de INSERT: una fila de
  -- otro tenant que el de la sesión se rechaza igual que una sesión inexistente. Sin contexto de
  -- tenant (el dueño de la tabla, en una migración o en las pruebas) no hay RLS que eludir.
  IF app.current_tenant_id() IS NOT NULL AND NEW.tenant_id <> app.current_tenant_id() THEN
    RAISE EXCEPTION 'La sesión de caja % no existe en el tenant del movimiento', NEW.session_id
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT s.status, s.opening_pyg, s.opening_usd_minor
    INTO v_status, v_opening_pyg, v_opening_usd
    FROM app.cash_sessions s
   WHERE s.id = NEW.session_id AND s.tenant_id = NEW.tenant_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La sesión de caja % no existe en el tenant del movimiento', NEW.session_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_status <> 'open' THEN
    RAISE EXCEPTION 'La sesión de caja % está cerrada: no admite movimientos', NEW.session_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.direction = 'out' THEN
    SELECT CASE NEW.currency WHEN 'PYG' THEN v_opening_pyg ELSE v_opening_usd END
           + COALESCE(sum(CASE m.direction WHEN 'in' THEN m.amount_minor ELSE -m.amount_minor END), 0)
      INTO v_balance
      FROM app.cash_movements m
     WHERE m.session_id = NEW.session_id AND m.tenant_id = NEW.tenant_id
       AND m.currency = NEW.currency;
    IF v_balance < NEW.amount_minor THEN
      RAISE EXCEPTION 'La salida de % % deja negativo el efectivo de la sesión de caja % (hay %)',
        NEW.amount_minor, NEW.currency, NEW.session_id, v_balance
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER trg_cash_movement_guard
  BEFORE INSERT ON app.cash_movements
  FOR EACH ROW EXECUTE FUNCTION app.guard_cash_movement();

-- Solo se agrega, también para el dueño de la tabla (como `sale_cogs_entries`, 0053).
CREATE TRIGGER trg_cash_movements_immutable
  BEFORE UPDATE OR DELETE ON app.cash_movements
  FOR EACH ROW EXECUTE FUNCTION app.guard_append_only();

-- ---------------------------------------------------------------------
-- 4. La sesión: nace abierta, se cierra una vez y con el esperado real
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_cash_session() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_expected_pyg bigint;
  v_expected_usd bigint;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'open' THEN
      RAISE EXCEPTION 'Una sesión de caja nace abierta: el arqueo se registra al cerrarla'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status <> 'open' THEN
    RAISE EXCEPTION 'La sesión de caja % ya está cerrada y no se modifica', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> 'closed' THEN
    RAISE EXCEPTION 'Una sesión de caja abierta solo cambia para cerrarse'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.id, NEW.tenant_id, NEW.opening_pyg, NEW.opening_usd_minor, NEW.opened_at, NEW.opened_by)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.opening_pyg, OLD.opening_usd_minor, OLD.opened_at, OLD.opened_by) THEN
    RAISE EXCEPTION 'La apertura de la sesión de caja % no cambia', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  -- El esperado es el fondo más TODOS los movimientos de la sesión (SECURITY DEFINER: aunque RLS
  -- le ocultara alguno a quien cierra), por moneda.
  SELECT OLD.opening_pyg
         + COALESCE(sum(CASE m.direction WHEN 'in' THEN m.amount_minor ELSE -m.amount_minor END)
                      FILTER (WHERE m.currency = 'PYG'), 0),
         OLD.opening_usd_minor
         + COALESCE(sum(CASE m.direction WHEN 'in' THEN m.amount_minor ELSE -m.amount_minor END)
                      FILTER (WHERE m.currency = 'USD'), 0)
    INTO v_expected_pyg, v_expected_usd
    FROM app.cash_movements m
   WHERE m.session_id = OLD.id AND m.tenant_id = OLD.tenant_id;

  IF NEW.expected_pyg IS DISTINCT FROM v_expected_pyg
     OR NEW.expected_usd_minor IS DISTINCT FROM v_expected_usd THEN
    RAISE EXCEPTION 'El efectivo esperado de la sesión de caja % no coincide con sus movimientos', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER trg_cash_session_guard
  BEFORE INSERT OR UPDATE ON app.cash_sessions
  FOR EACH ROW EXECUTE FUNCTION app.guard_cash_session();

-- Una sesión no se borra, tampoco el dueño de la tabla.
CREATE TRIGGER trg_cash_session_no_delete
  BEFORE DELETE ON app.cash_sessions
  FOR EACH ROW EXECUTE FUNCTION app.guard_append_only();

REVOKE ALL ON FUNCTION app.guard_cash_movement() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.guard_cash_session() FROM PUBLIC;

-- ---------------------------------------------------------------------
-- 5. Permisos y RLS
-- ---------------------------------------------------------------------
-- El default de 0010 da UPDATE y DELETE a joda_api.
REVOKE DELETE ON app.cash_sessions FROM joda_api;
REVOKE UPDATE, DELETE ON app.cash_movements FROM joda_api;

ALTER TABLE app.cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.cash_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE app.cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.cash_movements FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.cash_sessions AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON app.cash_movements AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY cash_sessions_read ON app.cash_sessions
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND (SELECT app.has_permission('accounting.cashbox:read')));
CREATE POLICY cash_sessions_insert ON app.cash_sessions
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.cashbox:write'))
    AND opened_by = app.current_user_id());
CREATE POLICY cash_sessions_update ON app.cash_sessions
  FOR UPDATE USING ((SELECT app.has_permission('accounting.cashbox:write')))
  WITH CHECK (
    (SELECT app.has_permission('accounting.cashbox:write'))
    AND closed_by = app.current_user_id());

CREATE POLICY cash_movements_read ON app.cash_movements
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND (SELECT app.has_permission('accounting.cashbox:read')));
CREATE POLICY cash_movements_insert ON app.cash_movements
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.cashbox:write'))
    AND created_by = app.current_user_id());

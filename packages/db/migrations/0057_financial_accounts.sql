-- =====================================================================
-- 0057_financial_accounts.sql  (WP-T01; RN-TES-01…07, RN-CAJ-02/04)
--
-- LAS CUENTAS DE DINERO Y SU ÚNICO LEDGER. Hasta acá el dinero vivía solo en
-- la caja (`cash_movements`, 0054). Esta migración crea las cuentas
-- financieras (efectivo, banco, billetera, tarjeta, deuda, otra), un ledger
-- único que solo se agrega (`account_movements`) y su saldo proyectado
-- (`account_balances`). La caja de C22 pasa a ser dos cuentas de efectivo
-- (guaraníes y dólares) sobre ESE MISMO ledger: no hay dos libros que
-- puedan divergir.
--
-- 1. `app.financial_accounts`: tipo, moneda (PYG o USD), cuenta del plan
--    contable (activo, o pasivo para tarjeta y deuda), `is_cashbox` para las
--    dos de la caja, y archivo sin borrado. Tipo y moneda no cambian.
-- 2. `app.account_movements`: `direction` es SIEMPRE el sentido del dinero
--    respecto de la cuenta (`in` entra, `out` sale), con los cuatro campos
--    de RN-DIN-04. El signo del saldo lo pone UNA función,
--    `app.account_balance_delta` (espejo de `balanceDelta` en
--    `packages/domain/src/accounting/accounts.ts`): en activo el saldo es
--    entradas − salidas; en tarjeta y deuda el saldo es LO QUE SE DEBE
--    (salidas − entradas), así que pagar es una entrada.
-- 3. `app.account_balances`: proyección mantenida por trigger. `joda_api`
--    solo la lee. Las cuentas de la caja nunca quedan negativas; las demás
--    pueden (sobregiro, saldo a favor, saldo de corte) (RN-TES-04). La vista
--    `v_account_balance_drift` tiene que estar siempre vacía.
-- 4. La caja (RN-TES-05): una cuenta de caja solo se mueve con una sesión
--    abierta. Al abrir, la diferencia entre el fondo contado y el saldo, y
--    al cerrar la diferencia del arqueo, las escribe la propia base
--    (`kind` `cash_opening` y `cash_count`): después de abrir el saldo es el
--    fondo, mientras está abierta es el esperado y al cerrar es lo contado.
--    Esas dos filas no entran en el esperado de la sesión. Como todo
--    movimiento llevan los cuatro campos: una diferencia en dólares exige el
--    tipo de cambio al abrir o al cerrar, y abrir con un fondo distinto del
--    saldo exige además una nota.
-- 5. EXPAND/CONTRACT. Los movimientos de `cash_movements` se copian (mismo
--    id) a `account_movements` y las diferencias de las sesiones viejas se
--    reconstruyen. `cash_movements` queda congelada (sin INSERT) y la borra
--    WP-C22d. Sesiones y arqueos no cambian. Una diferencia vieja en dólares
--    se valúa con el último cambio declarado en la sesión o, si no tuvo, en el
--    tenant; sin ninguno la migración falla y pide
--    `app.backfill_usd_fx_rate` (ver packages/db/README.md).
-- 6. RLS: cuentas, saldos y extractos se leen con `accounting.account:read`
--    (dueño y encargado) y se escriben con `accounting.account:write`
--    (dueño). La caja sigue con `accounting.cashbox:*` y ve solo los
--    movimientos de sesiones. El vendedor no lee ninguna de las tres tablas:
--    para elegir cuenta al cobrar (WP-T04) tiene
--    `app.list_collection_accounts()`, sin saldos.
--
-- Orden de bloqueos: la sesión de caja, después la cuenta, después su saldo.
-- Quien mueva DOS cuentas (transferencias, WP-T03) inserta en orden
-- ascendente de `account_id`.
--
-- No crea asientos: contabilizar es de WP-H01.
-- =====================================================================
SET search_path = app, public;

-- El backfill lee tablas con FORCE ROW LEVEL SECURITY: un rol sujeto a RLS
-- vería cero filas y migraría nada en silencio. Falla cerrado.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r
                  WHERE r.rolname = current_user AND (r.rolsuper OR r.rolbypassrls)) THEN
    RAISE EXCEPTION '0057 necesita un rol que no esté sujeto a RLS para copiar la caja';
  END IF;
END $$;

-- Nadie escribe la caja mientras se copia.
LOCK TABLE app.cash_sessions, app.cash_movements IN SHARE ROW EXCLUSIVE MODE;

-- ---------------------------------------------------------------------
-- 0. La convención de signo, en un solo lugar
-- ---------------------------------------------------------------------
CREATE FUNCTION app.account_is_liability(p_account_type text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT p_account_type IN ('credit_card', 'debt')
$$;

-- Cuánto cambia el SALDO de una cuenta con un movimiento. En un pasivo el saldo
-- es lo que se debe: una salida lo sube y una entrada (un pago) lo baja.
CREATE FUNCTION app.account_balance_delta(p_account_type text, p_direction text, p_amount bigint)
RETURNS bigint
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE WHEN (p_direction = 'in') <> app.account_is_liability(p_account_type)
              THEN p_amount ELSE -p_amount END
$$;

-- ---------------------------------------------------------------------
-- 1. Cuentas
-- ---------------------------------------------------------------------
CREATE TABLE app.financial_accounts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES app.tenants(id) ON DELETE RESTRICT,
  name             text NOT NULL,
  account_type     text NOT NULL,
  currency         app.currency_code NOT NULL,
  chart_account_id uuid NOT NULL,
  -- Las dos cuentas de la caja (una por moneda), que solo se mueven con una sesión abierta.
  is_cashbox       boolean NOT NULL DEFAULT false,
  archived_at      timestamptz,
  archived_by      uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- NULL solo en las cuentas de caja que crea el sistema.
  created_by       uuid DEFAULT app.current_user_id(),
  CONSTRAINT financial_accounts_id_tenant_key UNIQUE (id, tenant_id),
  CONSTRAINT financial_accounts_chart_account_id_fkey
    FOREIGN KEY (chart_account_id, tenant_id)
    REFERENCES app.chart_of_accounts (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT financial_accounts_created_by_fkey
    FOREIGN KEY (created_by, tenant_id) REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT financial_accounts_archived_by_fkey
    FOREIGN KEY (archived_by, tenant_id) REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT financial_account_type CHECK (
    account_type IN ('cash', 'bank', 'wallet', 'credit_card', 'debt', 'other')),
  CONSTRAINT financial_account_currency CHECK (currency IN ('PYG', 'USD')),
  CONSTRAINT financial_account_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT financial_account_cashbox_is_cash CHECK (NOT is_cashbox OR account_type = 'cash'),
  CONSTRAINT financial_account_cashbox_not_archived CHECK (NOT is_cashbox OR archived_at IS NULL),
  CONSTRAINT financial_account_archive_complete CHECK ((archived_at IS NULL) = (archived_by IS NULL))
);
CREATE UNIQUE INDEX financial_accounts_name ON app.financial_accounts (tenant_id, lower(btrim(name)));
CREATE UNIQUE INDEX financial_accounts_one_cashbox
  ON app.financial_accounts (tenant_id, currency) WHERE is_cashbox;

COMMENT ON TABLE app.financial_accounts IS
  'Cuentas de dinero (WP-T01): efectivo, banco, billetera, tarjeta, deuda u otra. Se archivan, no se borran.';

-- ---------------------------------------------------------------------
-- 2. Saldo proyectado
-- ---------------------------------------------------------------------
CREATE TABLE app.account_balances (
  account_id    uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES app.tenants(id) ON DELETE RESTRICT,
  -- En la unidad menor de la moneda de la cuenta. En tarjeta y deuda, lo que se debe.
  balance_minor bigint NOT NULL DEFAULT 0,
  CONSTRAINT account_balances_account_id_fkey
    FOREIGN KEY (account_id, tenant_id)
    REFERENCES app.financial_accounts (id, tenant_id) ON DELETE RESTRICT
);

COMMENT ON TABLE app.account_balances IS
  'Proyección de account_movements (WP-T01): solo la escribe el trigger. Σ movimientos = saldo.';

-- ---------------------------------------------------------------------
-- 3. El ledger de dinero
-- ---------------------------------------------------------------------
CREATE TABLE app.account_movements (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES app.tenants(id) ON DELETE RESTRICT,
  account_id           uuid NOT NULL,
  -- Solo en las cuentas de caja.
  session_id           uuid,
  -- WP-T03 (transferencias) y WP-T02 (categorías) amplían esta lista o agregan columnas.
  kind                 text NOT NULL DEFAULT 'regular',
  direction            text NOT NULL,
  currency             app.currency_code NOT NULL,
  amount_minor         app.minor_amount NOT NULL,
  fx_rate_to_pyg       app.fx_rate NOT NULL,
  amount_pyg           app.pyg NOT NULL,
  concept              text NOT NULL,
  reverses_movement_id uuid,
  -- Cuándo ocurrió (para el extracto) y cuándo se registró.
  occurred_at          timestamptz NOT NULL DEFAULT now(),
  created_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid NOT NULL DEFAULT app.current_user_id(),
  CONSTRAINT account_movements_id_tenant_key UNIQUE (id, tenant_id),
  CONSTRAINT account_movements_account_id_fkey
    FOREIGN KEY (account_id, tenant_id)
    REFERENCES app.financial_accounts (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT account_movements_session_id_fkey
    FOREIGN KEY (session_id, tenant_id) REFERENCES app.cash_sessions (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT account_movements_reverses_movement_id_fkey
    FOREIGN KEY (reverses_movement_id, tenant_id)
    REFERENCES app.account_movements (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT account_movements_created_by_fkey
    FOREIGN KEY (created_by, tenant_id) REFERENCES app.staff_users (id, tenant_id) ON DELETE RESTRICT,
  CONSTRAINT account_movement_kind CHECK (
    kind IN ('regular', 'opening_balance', 'adjustment', 'reversal', 'cash_opening', 'cash_count')),
  CONSTRAINT account_movement_direction CHECK (direction IN ('in', 'out')),
  CONSTRAINT account_movement_currency CHECK (currency IN ('PYG', 'USD')),
  CONSTRAINT account_movement_amount_positive CHECK (amount_minor > 0),
  -- RN-DIN-04, sin excepciones: también las diferencias de apertura y de arqueo.
  CONSTRAINT account_movement_pyg_snapshot CHECK (
    CASE
      WHEN currency = 'PYG' THEN fx_rate_to_pyg = 1 AND amount_pyg = amount_minor
      ELSE amount_pyg = app.round_pyg(amount_minor::numeric * fx_rate_to_pyg / 100)
    END),
  CONSTRAINT account_movement_concept_length CHECK (length(btrim(concept)) BETWEEN 1 AND 200),
  CONSTRAINT account_movement_reversal_has_target CHECK (
    (kind = 'reversal') = (reverses_movement_id IS NOT NULL)),
  CONSTRAINT account_movement_session_by_kind CHECK (
        (kind NOT IN ('cash_opening', 'cash_count') OR session_id IS NOT NULL)
    AND (kind NOT IN ('opening_balance', 'adjustment') OR session_id IS NULL))
);
CREATE INDEX account_movements_statement
  ON app.account_movements (account_id, occurred_at DESC, id DESC);
CREATE INDEX account_movements_session
  ON app.account_movements (session_id, created_at, id) WHERE session_id IS NOT NULL;
-- Un movimiento se anula una sola vez, y una cuenta tiene un solo saldo inicial.
CREATE UNIQUE INDEX account_movements_reversed_once
  ON app.account_movements (reverses_movement_id) WHERE reverses_movement_id IS NOT NULL;
CREATE UNIQUE INDEX account_movements_one_opening_balance
  ON app.account_movements (account_id) WHERE kind = 'opening_balance';

COMMENT ON TABLE app.account_movements IS
  'Ledger de dinero (WP-T01): filas que solo se agregan; corregir es el movimiento inverso.';

-- Toda cuenta nace con su fila de saldo en cero.
CREATE FUNCTION app.init_account_balance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  INSERT INTO app.account_balances (account_id, tenant_id) VALUES (NEW.id, NEW.tenant_id);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_financial_account_balance
  AFTER INSERT ON app.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION app.init_account_balance();

-- Las dos cuentas de la caja de un tenant, con su cuenta contable (0007; el seed trae el plan
-- completo, acá solo se asegura que existan esas dos). Idempotente.
CREATE FUNCTION app.ensure_cashbox_accounts(p_tenant uuid, p_actor uuid) RETURNS void
LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
DECLARE
  r       record;
  v_chart uuid;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('PYG', '1.1.01.001', 'Caja en guaraníes', 'Caja (guaraníes)'),
      ('USD', '1.1.01.002', 'Caja en dólares', 'Caja (dólares)')
    ) AS t(currency, code, chart_name, account_name)
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM app.financial_accounts a
                           WHERE a.tenant_id = p_tenant AND a.is_cashbox AND a.currency = r.currency);
    INSERT INTO app.chart_of_accounts (tenant_id, code, name, account_type, is_postable, parent_id)
    VALUES (p_tenant, r.code, r.chart_name, 'asset', true,
            (SELECT c.id FROM app.chart_of_accounts c
              WHERE c.tenant_id = p_tenant AND c.code = '1.1.01'))
    ON CONFLICT (tenant_id, code) DO NOTHING;
    SELECT c.id INTO STRICT v_chart
      FROM app.chart_of_accounts c WHERE c.tenant_id = p_tenant AND c.code = r.code;
    INSERT INTO app.financial_accounts
      (tenant_id, name, account_type, currency, chart_account_id, is_cashbox, created_by)
    VALUES (
      p_tenant,
      -- Si alguien ya usó el nombre, la caja no se queda sin cuenta.
      r.account_name || CASE WHEN EXISTS (
          SELECT 1 FROM app.financial_accounts a
           WHERE a.tenant_id = p_tenant AND lower(btrim(a.name)) = lower(r.account_name))
        THEN ' ' || left(gen_random_uuid()::text, 8) ELSE '' END,
      'cash', r.currency::app.currency_code, v_chart, true, p_actor)
    ON CONFLICT (tenant_id, currency) WHERE is_cashbox DO NOTHING;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION app.ensure_cashbox_accounts(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.init_account_balance() FROM PUBLIC;

-- Lo que la apertura y el cierre declaran cuando hay diferencia con el saldo.
ALTER TABLE app.cash_sessions
  ADD COLUMN opening_note           text,
  ADD COLUMN opening_fx_rate_to_pyg app.fx_rate,
  ADD COLUMN closing_fx_rate_to_pyg app.fx_rate,
  ADD CONSTRAINT cash_session_opening_note_length
    CHECK (opening_note IS NULL OR length(btrim(opening_note)) BETWEEN 1 AND 500),
  ADD CONSTRAINT cash_session_closing_fx_only_closed
    CHECK (status = 'closed' OR closing_fx_rate_to_pyg IS NULL);

-- ---------------------------------------------------------------------
-- 4. Backfill: la caja de C22, copiada al ledger
-- ---------------------------------------------------------------------
SELECT app.ensure_cashbox_accounts(t.id, NULL)
  FROM app.tenants t
 WHERE EXISTS (SELECT 1 FROM app.cash_sessions s WHERE s.tenant_id = t.id)
    OR EXISTS (SELECT 1 FROM app.chart_of_accounts c
                WHERE c.tenant_id = t.id AND c.code = '1.1.01.001');

-- Los movimientos registrados, con su mismo id y sus cuatro campos.
INSERT INTO app.account_movements
  (id, tenant_id, account_id, session_id, kind, direction, currency, amount_minor,
   fx_rate_to_pyg, amount_pyg, concept, occurred_at, created_at, created_by)
SELECT m.id, m.tenant_id, a.id, m.session_id, 'regular', m.direction, m.currency, m.amount_minor,
       m.fx_rate_to_pyg, m.amount_pyg, m.concept, m.created_at, m.created_at, m.created_by
  FROM app.cash_movements m
  JOIN app.financial_accounts a
    ON a.tenant_id = m.tenant_id AND a.is_cashbox AND a.currency = m.currency;

-- Un cambio escrito con separador de miles («7.300») se leería como 7,3: se rechaza.
DO $$
DECLARE
  v_rate numeric := NULLIF(current_setting('app.backfill_usd_fx_rate', true), '')::numeric;
BEGIN
  IF v_rate < 1000 OR v_rate >= 1000000 THEN
    RAISE EXCEPTION '0057: app.backfill_usd_fx_rate = % no es un cambio verosímil: guaraníes por dólar, sin separador de miles', v_rate;
  END IF;
END $$;

-- Las diferencias de las sesiones que ya existen: al abrir, fondo − contado del arqueo anterior
-- (0 en la primera); al cerrar, contado − esperado. La abierta, si hay, es la última.
CREATE TEMPORARY TABLE t01_differences ON COMMIT DROP AS
WITH ordered AS (
  SELECT s.*,
         lag(s.counted_pyg) OVER w AS previous_pyg,
         lag(s.counted_usd_minor) OVER w AS previous_usd
    FROM app.cash_sessions s
  WINDOW w AS (PARTITION BY s.tenant_id
               ORDER BY (s.status = 'open'), s.opened_at, s.closed_at, s.id)
), differences AS (
  SELECT o.tenant_id, o.id AS session_id, 'cash_opening' AS kind, c.currency,
         c.opening - COALESCE(c.previous, 0) AS diff,
         o.opened_at AS at, o.opened_by AS by,
         'Ajuste al abrir la caja (fondo contado)' AS concept
    FROM ordered o
   CROSS JOIN LATERAL (VALUES ('PYG', o.opening_pyg::bigint, o.previous_pyg::bigint),
                              ('USD', o.opening_usd_minor::bigint, o.previous_usd::bigint))
         AS c(currency, opening, previous)
  UNION ALL
  SELECT o.tenant_id, o.id, 'cash_count', c.currency, c.counted - c.expected,
         o.closed_at, o.closed_by, 'Diferencia de arqueo de caja'
    FROM ordered o
   CROSS JOIN LATERAL (VALUES ('PYG', o.counted_pyg::bigint, o.expected_pyg::bigint),
                              ('USD', o.counted_usd_minor::bigint, o.expected_usd_minor::bigint))
         AS c(currency, counted, expected)
   WHERE o.status = 'closed'
)
SELECT d.*,
       -- Nunca un cambio inventado: uno que alguien ya declaró, o el que indique quien migra.
       CASE d.currency WHEN 'PYG' THEN 1 ELSE COALESCE(
         (SELECT m.fx_rate_to_pyg::numeric FROM app.cash_movements m
           WHERE m.session_id = d.session_id AND m.currency = 'USD'
           ORDER BY m.created_at DESC, m.id DESC LIMIT 1),
         (SELECT m.fx_rate_to_pyg::numeric FROM app.cash_movements m
           WHERE m.tenant_id = d.tenant_id AND m.currency = 'USD'
           ORDER BY m.created_at DESC, m.id DESC LIMIT 1),
         NULLIF(current_setting('app.backfill_usd_fx_rate', true), '')::numeric)
       END AS rate
  FROM differences d
 WHERE d.diff <> 0;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM t01_differences WHERE rate IS NULL) THEN
    RAISE EXCEPTION '0057: hay diferencias de caja en dólares sin ningún tipo de cambio registrado: indicá app.backfill_usd_fx_rate (packages/db/README.md)';
  END IF;
END $$;

INSERT INTO app.account_movements
  (tenant_id, account_id, session_id, kind, direction, currency, amount_minor,
   fx_rate_to_pyg, amount_pyg, concept, occurred_at, created_at, created_by)
SELECT d.tenant_id, a.id, d.session_id, d.kind,
       CASE WHEN d.diff > 0 THEN 'in' ELSE 'out' END, d.currency::app.currency_code, abs(d.diff),
       d.rate,
       CASE d.currency WHEN 'PYG' THEN abs(d.diff)
            ELSE app.round_pyg(abs(d.diff)::numeric * d.rate / 100) END,
       d.concept, d.at, d.at, d.by
  FROM t01_differences d
  JOIN app.financial_accounts a
    ON a.tenant_id = d.tenant_id AND a.is_cashbox AND a.currency = d.currency;

UPDATE app.account_balances b
   SET balance_minor = s.total
  FROM (SELECT m.account_id,
               sum(app.account_balance_delta(a.account_type, m.direction, m.amount_minor))::bigint AS total
          FROM app.account_movements m
          JOIN app.financial_accounts a ON a.id = m.account_id
         GROUP BY m.account_id) s
 WHERE b.account_id = s.account_id;

-- No se perdió nada: cada movimiento viejo está, y el saldo de la caja es el último contado (o,
-- con la sesión abierta, su efectivo esperado).
DO $$
BEGIN
  IF (SELECT count(*) FROM app.account_movements WHERE kind = 'regular')
     <> (SELECT count(*) FROM app.cash_movements) THEN
    RAISE EXCEPTION '0057: no se copiaron todos los movimientos de caja';
  END IF;
  IF EXISTS (
    WITH last_session AS (
      SELECT DISTINCT ON (s.tenant_id) s.*
        FROM app.cash_sessions s
       ORDER BY s.tenant_id, (s.status = 'open') DESC, s.opened_at DESC, s.closed_at DESC, s.id DESC
    )
    SELECT 1
      FROM last_session s
     CROSS JOIN (VALUES ('PYG'), ('USD')) AS c(currency)
      LEFT JOIN app.financial_accounts a
        ON a.tenant_id = s.tenant_id AND a.is_cashbox AND a.currency = c.currency
      LEFT JOIN app.account_balances b ON b.account_id = a.id
     WHERE b.balance_minor IS DISTINCT FROM
           CASE WHEN s.status = 'closed' THEN
             CASE c.currency WHEN 'PYG' THEN s.counted_pyg::bigint ELSE s.counted_usd_minor::bigint END
           ELSE
             CASE c.currency WHEN 'PYG' THEN s.opening_pyg::bigint ELSE s.opening_usd_minor::bigint END
             + (SELECT COALESCE(sum(CASE m.direction WHEN 'in' THEN m.amount_minor
                                                     ELSE -m.amount_minor END), 0)::bigint
                  FROM app.cash_movements m
                 WHERE m.session_id = s.id AND m.currency = c.currency)
           END
  ) THEN
    RAISE EXCEPTION '0057: el saldo de las cuentas de caja no coincide con las sesiones';
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 5. Quién puede escribir, comprobado ANTES de leer (mismo motivo que 0054 §3a)
-- ---------------------------------------------------------------------
CREATE FUNCTION app.caller_bypasses_rls() RETURNS boolean
LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles r
     WHERE r.rolname = COALESCE(NULLIF(current_setting('role', true), 'none'), session_user::text)
       AND (r.rolsuper OR r.rolbypassrls))
$$;
CREATE FUNCTION app.account_writer_allowed() RETURNS boolean
LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT app.caller_bypasses_rls()
      OR (app.has_permission('accounting.account:write')
          AND app.has_permission('accounting.account:read')) IS TRUE
$$;
REVOKE ALL ON FUNCTION app.caller_bypasses_rls() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.account_writer_allowed() FROM PUBLIC;

-- ---------------------------------------------------------------------
-- 6. La cuenta: contable coherente, tipo y moneda fijos, archivo con saldo cero
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_financial_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_type     text;
  v_postable boolean;
  v_active   boolean;
  v_balance  bigint;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.is_cashbox THEN
    -- Las de la caja las crea el sistema: al abrir la primera sesión, el seed o una migración.
    IF NOT (app.caller_bypasses_rls() OR (pg_trigger_depth() > 1 AND app.cash_writer_allowed())) THEN
      RAISE EXCEPTION 'Sin permiso para escribir en las cuentas'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF NOT app.account_writer_allowed() THEN
    RAISE EXCEPTION 'Sin permiso para escribir en las cuentas'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF app.current_tenant_id() IS NOT NULL AND NEW.tenant_id <> app.current_tenant_id() THEN
    RAISE EXCEPTION 'La cuenta % no existe en el tenant', NEW.id USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.tenant_id, NEW.currency, NEW.is_cashbox, NEW.created_at, NEW.created_by)
       IS DISTINCT FROM
       (OLD.id, OLD.tenant_id, OLD.currency, OLD.is_cashbox, OLD.created_at, OLD.created_by)
       -- El tipo se corrige solo sin cambiar de naturaleza: pasar de un activo a una deuda
       -- invertiría el signo de todo el historial.
       OR app.account_is_liability(NEW.account_type)
          IS DISTINCT FROM app.account_is_liability(OLD.account_type) THEN
      RAISE EXCEPTION 'La naturaleza, la moneda y el origen de la cuenta % no cambian', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    -- Cuándo y quién archivó no se reescriben: solo se reactiva.
    IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NOT NULL
       AND (NEW.archived_at, NEW.archived_by) IS DISTINCT FROM (OLD.archived_at, OLD.archived_by) THEN
      RAISE EXCEPTION 'El archivo de la cuenta % no se reescribe', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN
      IF app.current_user_id() IS NOT NULL AND NEW.archived_by IS DISTINCT FROM app.current_user_id() THEN
        RAISE EXCEPTION 'La cuenta % se archiva a nombre de quien la archiva', OLD.id
          USING ERRCODE = 'check_violation';
      END IF;
      SELECT b.balance_minor INTO v_balance
        FROM app.account_balances b WHERE b.account_id = OLD.id FOR UPDATE;
      IF NOT FOUND OR v_balance <> 0 THEN
        RAISE EXCEPTION 'La cuenta % tiene saldo: no se archiva', OLD.id
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    IF NEW.chart_account_id = OLD.chart_account_id THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT c.account_type::text, c.is_postable, c.is_active
    INTO v_type, v_postable, v_active
    FROM app.chart_of_accounts c
   WHERE c.id = NEW.chart_account_id AND c.tenant_id = NEW.tenant_id;
  IF NOT FOUND OR NOT v_postable OR NOT v_active
     OR v_type <> (CASE WHEN app.account_is_liability(NEW.account_type)
                        THEN 'liability' ELSE 'asset' END) THEN
    RAISE EXCEPTION 'La cuenta contable % no corresponde a una cuenta de tipo %',
      NEW.chart_account_id, NEW.account_type USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION app.guard_financial_account() FROM PUBLIC;

CREATE TRIGGER trg_financial_account_guard
  BEFORE INSERT OR UPDATE ON app.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION app.guard_financial_account();
CREATE TRIGGER trg_financial_account_no_delete
  BEFORE DELETE ON app.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION app.guard_append_only();

-- ---------------------------------------------------------------------
-- 7. El movimiento: sesión, cuenta e inverso
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_account_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status   text;
  v_account  record;
  v_original record;
BEGIN
  -- Antes de leer nada: quién escribe.
  IF NEW.kind IN ('cash_opening', 'cash_count') THEN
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

  -- Orden de bloqueo: la sesión, después la cuenta, después su saldo.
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

  IF NEW.kind = 'reversal' THEN
    SELECT m.account_id, m.session_id, m.kind, m.direction, m.currency, m.amount_minor,
           m.fx_rate_to_pyg, m.amount_pyg
      INTO v_original
      FROM app.account_movements m
     WHERE m.id = NEW.reverses_movement_id AND m.tenant_id = NEW.tenant_id;
    IF NOT FOUND OR v_original.account_id <> NEW.account_id THEN
      RAISE EXCEPTION 'El movimiento que se anula no es de la cuenta %', NEW.account_id
        USING ERRCODE = 'check_violation';
    END IF;
    IF v_original.kind IN ('reversal', 'cash_opening', 'cash_count') THEN
      RAISE EXCEPTION 'Un movimiento de tipo % no se anula', v_original.kind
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

-- La proyección. AFTER, no BEFORE: con un INSERT de varias filas, o un ON CONFLICT que no inserta,
-- un BEFORE aplicaría saldo de filas que todavía no existen.
CREATE FUNCTION app.apply_account_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_type    text;
  v_cashbox boolean;
  v_balance bigint;
BEGIN
  SELECT a.account_type, a.is_cashbox, b.balance_minor INTO v_type, v_cashbox, v_balance
    FROM app.account_balances b
    JOIN app.financial_accounts a ON a.id = b.account_id
   WHERE b.account_id = NEW.account_id AND b.tenant_id = NEW.tenant_id
     FOR UPDATE OF b;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La cuenta % no tiene saldo proyectado', NEW.account_id
      USING ERRCODE = 'check_violation';
  END IF;
  v_balance := v_balance + app.account_balance_delta(v_type, NEW.direction, NEW.amount_minor);
  -- El efectivo de la caja no puede faltar; las demás cuentas sí pueden quedar negativas
  -- (sobregiro, saldo a favor). Sin la cifra del saldo: un mensaje no es un canal de lectura.
  IF v_cashbox AND v_balance < 0 THEN
    RAISE EXCEPTION 'La salida de % % deja negativo el efectivo de la sesión de caja %',
      NEW.amount_minor, NEW.currency, NEW.session_id USING ERRCODE = 'check_violation';
  END IF;
  UPDATE app.account_balances SET balance_minor = v_balance WHERE account_id = NEW.account_id;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.guard_account_movement() FROM PUBLIC;
REVOKE ALL ON FUNCTION app.apply_account_movement() FROM PUBLIC;

CREATE TRIGGER trg_account_movement_guard
  BEFORE INSERT ON app.account_movements
  FOR EACH ROW EXECUTE FUNCTION app.guard_account_movement();
CREATE TRIGGER trg_account_movement_apply
  AFTER INSERT ON app.account_movements
  FOR EACH ROW EXECUTE FUNCTION app.apply_account_movement();
CREATE TRIGGER trg_account_movements_immutable
  BEFORE UPDATE OR DELETE ON app.account_movements
  FOR EACH ROW EXECUTE FUNCTION app.guard_append_only();

-- ---------------------------------------------------------------------
-- 8. La sesión de caja, sobre el ledger único
-- ---------------------------------------------------------------------
-- Igual que en 0054, salvo de dónde suma el esperado.
CREATE OR REPLACE FUNCTION app.guard_cash_session() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_expected_pyg bigint;
  v_expected_usd bigint;
BEGIN
  IF NOT app.cash_writer_allowed() THEN
    RAISE EXCEPTION 'Sin permiso para escribir en la caja'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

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
  IF (NEW.id, NEW.tenant_id, NEW.opening_pyg, NEW.opening_usd_minor, NEW.opened_at, NEW.opened_by,
      NEW.opening_note, NEW.opening_fx_rate_to_pyg)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.opening_pyg, OLD.opening_usd_minor, OLD.opened_at, OLD.opened_by,
      OLD.opening_note, OLD.opening_fx_rate_to_pyg) THEN
    RAISE EXCEPTION 'La apertura de la sesión de caja % no cambia', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT OLD.opening_pyg
         + COALESCE(sum(CASE m.direction WHEN 'in' THEN m.amount_minor ELSE -m.amount_minor END)
                      FILTER (WHERE m.currency = 'PYG'), 0),
         OLD.opening_usd_minor
         + COALESCE(sum(CASE m.direction WHEN 'in' THEN m.amount_minor ELSE -m.amount_minor END)
                      FILTER (WHERE m.currency = 'USD'), 0)
    INTO v_expected_pyg, v_expected_usd
    FROM app.account_movements m
   WHERE m.session_id = OLD.id AND m.tenant_id = OLD.tenant_id
     AND m.kind NOT IN ('cash_opening', 'cash_count');

  IF NEW.expected_pyg IS DISTINCT FROM v_expected_pyg
     OR NEW.expected_usd_minor IS DISTINCT FROM v_expected_usd THEN
    RAISE EXCEPTION 'El efectivo esperado de la sesión de caja % no coincide con sus movimientos', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

-- Abrir y cerrar dejan el saldo de las cuentas de caja igual a lo contado.
CREATE FUNCTION app.settle_cash_session_accounts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  r        record;
  v_opened boolean := TG_OP = 'INSERT';
  v_diff   bigint;
  v_rate   numeric;
BEGIN
  IF v_opened THEN
    PERFORM app.ensure_cashbox_accounts(NEW.tenant_id, NEW.opened_by);
  END IF;

  -- Mismo orden que un movimiento: la sesión (ya tomada), las cuentas y después sus saldos.
  PERFORM 1 FROM app.financial_accounts a
    WHERE a.tenant_id = NEW.tenant_id AND a.is_cashbox ORDER BY a.id FOR SHARE;
  -- Sin las dos cuentas el arqueo quedaría fuera del ledger: falla cerrado.
  IF (SELECT count(*) FROM app.financial_accounts a
        JOIN app.account_balances b ON b.account_id = a.id
       WHERE a.tenant_id = NEW.tenant_id AND a.is_cashbox) <> 2 THEN
    RAISE EXCEPTION 'El tenant no tiene las dos cuentas de la caja con su saldo'
      USING ERRCODE = 'check_violation';
  END IF;

  FOR r IN
    SELECT a.id, a.currency, b.balance_minor
      FROM app.financial_accounts a
      JOIN app.account_balances b ON b.account_id = a.id
     WHERE a.tenant_id = NEW.tenant_id AND a.is_cashbox
     ORDER BY a.id
       FOR UPDATE OF b
  LOOP
    IF v_opened THEN
      v_diff := CASE r.currency WHEN 'PYG' THEN NEW.opening_pyg ELSE NEW.opening_usd_minor END
                - r.balance_minor;
    ELSE
      IF r.balance_minor IS DISTINCT FROM
         (CASE r.currency WHEN 'PYG' THEN NEW.expected_pyg ELSE NEW.expected_usd_minor END)::bigint THEN
        RAISE EXCEPTION 'El saldo de la cuenta de caja % no coincide con el efectivo esperado', r.id
          USING ERRCODE = 'check_violation';
      END IF;
      v_diff := CASE r.currency WHEN 'PYG' THEN NEW.counted_pyg ELSE NEW.counted_usd_minor END
                - r.balance_minor;
    END IF;
    CONTINUE WHEN v_diff = 0;

    IF v_opened AND NEW.opening_note IS NULL THEN
      RAISE EXCEPTION 'El fondo de apertura difiere del saldo de la caja: la nota es obligatoria'
        USING ERRCODE = 'check_violation';
    END IF;
    v_rate := CASE WHEN r.currency = 'PYG' THEN 1
                   WHEN v_opened THEN NEW.opening_fx_rate_to_pyg
                   ELSE NEW.closing_fx_rate_to_pyg END;
    IF v_rate IS NULL THEN
      RAISE EXCEPTION 'La diferencia en dólares de la caja exige el tipo de cambio'
        USING ERRCODE = 'check_violation';
    END IF;

    INSERT INTO app.account_movements
      (tenant_id, account_id, session_id, kind, direction, currency, amount_minor,
       fx_rate_to_pyg, amount_pyg, concept, occurred_at, created_at, created_by)
    VALUES (
      NEW.tenant_id, r.id, NEW.id,
      CASE WHEN v_opened THEN 'cash_opening' ELSE 'cash_count' END,
      CASE WHEN v_diff > 0 THEN 'in' ELSE 'out' END, r.currency, abs(v_diff),
      v_rate,
      CASE r.currency WHEN 'PYG' THEN abs(v_diff)
           ELSE app.round_pyg(abs(v_diff)::numeric * v_rate / 100) END,
      CASE WHEN v_opened THEN 'Ajuste al abrir la caja (fondo contado)'
           ELSE 'Diferencia de arqueo de caja' END,
      CASE WHEN v_opened THEN NEW.opened_at ELSE NEW.closed_at END,
      CASE WHEN v_opened THEN NEW.opened_at ELSE NEW.closed_at END,
      CASE WHEN v_opened THEN NEW.opened_by ELSE NEW.closed_by END);
  END LOOP;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.settle_cash_session_accounts() FROM PUBLIC;

CREATE TRIGGER trg_cash_session_settle
  AFTER INSERT OR UPDATE ON app.cash_sessions
  FOR EACH ROW EXECUTE FUNCTION app.settle_cash_session_accounts();

-- ---------------------------------------------------------------------
-- 9. `cash_movements` queda congelada (la borra WP-C22d)
-- ---------------------------------------------------------------------
DROP TRIGGER trg_cash_movement_guard ON app.cash_movements;
DROP FUNCTION app.guard_cash_movement();
DROP POLICY cash_movements_insert ON app.cash_movements;
REVOKE INSERT ON app.cash_movements FROM joda_api;

CREATE FUNCTION app.guard_retired_cash_movements() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'cash_movements está retirada: el dinero se registra en account_movements'
    USING ERRCODE = 'check_violation';
END $$;
REVOKE ALL ON FUNCTION app.guard_retired_cash_movements() FROM PUBLIC;
CREATE TRIGGER trg_cash_movements_retired
  BEFORE INSERT ON app.cash_movements
  FOR EACH ROW EXECUTE FUNCTION app.guard_retired_cash_movements();

COMMENT ON TABLE app.cash_movements IS
  'Retirada por 0057 (WP-T01): copia histórica congelada de account_movements. La borra WP-C22d.';

-- ---------------------------------------------------------------------
-- 10. Permisos y RLS
-- ---------------------------------------------------------------------
REVOKE DELETE ON app.financial_accounts FROM joda_api;
REVOKE INSERT, UPDATE, DELETE ON app.account_balances FROM joda_api;
REVOKE UPDATE, DELETE ON app.account_movements FROM joda_api;

ALTER TABLE app.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.financial_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE app.account_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.account_balances FORCE ROW LEVEL SECURITY;
ALTER TABLE app.account_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.account_movements FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.financial_accounts AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON app.account_balances AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY tenant_isolation ON app.account_movements AS RESTRICTIVE
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

CREATE POLICY financial_accounts_read ON app.financial_accounts
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND (SELECT app.has_permission('accounting.account:read')));
CREATE POLICY financial_accounts_insert ON app.financial_accounts
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.account:write'))
    AND created_by = app.current_user_id()
    AND NOT is_cashbox);
CREATE POLICY financial_accounts_update ON app.financial_accounts
  FOR UPDATE USING ((SELECT app.has_permission('accounting.account:write')))
  WITH CHECK ((SELECT app.has_permission('accounting.account:write')));

CREATE POLICY account_balances_read ON app.account_balances
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND (SELECT app.has_permission('accounting.account:read')));

-- La caja ve los movimientos de sus sesiones; el extracto completo, quien lee cuentas.
CREATE POLICY account_movements_read ON app.account_movements
  FOR SELECT USING (
    current_setting('app.audience', true) = 'staff'
    AND ((SELECT app.has_permission('accounting.account:read'))
         OR (session_id IS NOT NULL AND (SELECT app.has_permission('accounting.cashbox:read')))));
CREATE POLICY account_movements_insert_cashbox ON app.account_movements
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.cashbox:write'))
    AND session_id IS NOT NULL AND kind = 'regular'
    AND created_by = app.current_user_id());
CREATE POLICY account_movements_insert_manage ON app.account_movements
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.account:write'))
    AND kind IN ('opening_balance', 'adjustment', 'reversal')
    -- El inverso de un movimiento de caja pide además el permiso de caja.
    AND (session_id IS NULL OR (SELECT app.has_permission('accounting.cashbox:write')))
    AND created_by = app.current_user_id());

-- ---------------------------------------------------------------------
-- 11. La lista sin saldos para cobrar (WP-T04) y el control de deriva
-- ---------------------------------------------------------------------
-- El vendedor no lee `financial_accounts`: elige la cuenta destino de acá. Sin saldos, sin plan
-- contable, solo activas y solo donde se puede cobrar (no tarjeta ni deuda).
CREATE FUNCTION app.list_collection_accounts()
RETURNS TABLE (account_id uuid, name text, account_type text, currency app.currency_code,
               is_cashbox boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp AS $$
  SELECT a.id, a.name, a.account_type, a.currency, a.is_cashbox
    FROM app.financial_accounts a
   WHERE a.tenant_id = app.current_tenant_id()
     AND current_setting('app.audience', true) = 'staff'
     AND (app.has_permission('sales.order:write') OR app.has_permission('accounting.account:read'))
     AND a.archived_at IS NULL
     AND NOT app.account_is_liability(a.account_type)
   ORDER BY a.is_cashbox DESC, a.name, a.id
$$;
REVOKE ALL ON FUNCTION app.list_collection_accounts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.list_collection_accounts() TO joda_api;

-- Saldo proyectado contra Σ movimientos: tiene que devolver cero filas.
CREATE VIEW app.v_account_balance_drift WITH (security_invoker = true) AS
SELECT a.id AS account_id, a.tenant_id, b.balance_minor,
       COALESCE(sum(app.account_balance_delta(a.account_type, m.direction, m.amount_minor)), 0)::bigint
         AS movements_minor
  FROM app.financial_accounts a
  LEFT JOIN app.account_balances b ON b.account_id = a.id
  LEFT JOIN app.account_movements m ON m.account_id = a.id
 GROUP BY a.id, a.tenant_id, b.balance_minor
HAVING b.balance_minor IS DISTINCT FROM
       COALESCE(sum(app.account_balance_delta(a.account_type, m.direction, m.amount_minor)), 0)::bigint;
REVOKE INSERT, UPDATE, DELETE ON app.v_account_balance_drift FROM joda_api;

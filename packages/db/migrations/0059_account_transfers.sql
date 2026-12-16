-- =====================================================================
-- 0059_account_transfers.sql  (WP-T03; RN-TES-09)
--
-- LAS TRANSFERENCIAS ENTRE CUENTAS PROPIAS.
--
-- Una transferencia son DOS movimientos del ledger de dinero (`account_movements`,
-- 0057) ligados por `transfer_id`: la salida del origen y la entrada al destino.
-- Pagar una tarjeta o una deuda es una transferencia hacia esa cuenta (el signo
-- lo pone `app.account_balance_delta`: una entrada en un pasivo baja lo que se
-- debe). No hay tabla de cabecera: el vínculo ES la columna, y la base garantiza
-- que nunca quede una pata sola.
--
-- 1. `account_movements.transfer_id` y el tipo `transfer`. Una transferencia no
--    lleva categoría (RN-TES-08): `account_movement_has_category` pasa a
--    `(transfer_id IS NULL) = (category_id IS NOT NULL)`, y
--    `set_account_movement_category` devuelve sin asignar a las patas.
-- 2. Un disparador de restricción DIFERIDO (`trg_account_transfer_complete`,
--    al `COMMIT`) exige que cada `transfer_id` tenga exactamente dos patas, una
--    de salida y otra de entrada, en cuentas distintas del mismo tenant, con la
--    misma fecha y el mismo `amount_pyg`; en la misma moneda, además, el mismo
--    importe y el mismo cambio. En una transferencia entre monedas el importe en
--    dólares y su cambio fijan el snapshot en guaraníes de las dos patas. Una
--    transferencia que anula a otra son dos patas `reversal` que anulan, una a
--    una, las dos patas de UNA transferencia.
-- 3. La pata de una transferencia no se anula sola (`guard_account_movement`):
--    el inverso se registra siempre con sus dos patas juntas. Las patas se
--    insertan en orden ascendente de `account_id`: dos transferencias cruzadas
--    no se interbloquean. OJO: que la sesión de caja se bloquee ANTES de la
--    primera pata lo hace el SERVICIO (la API), no la base; la base solo
--    impone el orden entre cuentas. Quien escriba patas por otro camino (WP-T04,
--    WP-T05, el ETL) tiene que tomar la sesión primero, como la API.
--    La regla de la fecha la pone la API (`resolveTransferDate`: ninguna es
--    futura y la de la caja es la de ahora); la base solo exige
--    `occurred_at <= created_at` (`created_at` lo pone el servicio) y, en la
--    caja, `occurred_at = created_at`. No es una cota contra un reloj.
-- 4. Permiso NUEVO `accounting.transfer:write` (dueño y encargado; lo siembra
--    `seed_roles`): transferir es de los dos, pero administrar y ajustar cuentas
--    sigue siendo solo del dueño. La política de INSERT es angosta (solo
--    `transfer` y el inverso de una transferencia, con su lectura) y la caja
--    pide además `accounting.cashbox:write`. El vendedor no transfiere.
--    `account_movements_insert_manage` deja de cubrir los inversos de patas.
--
-- CAPAS REDUNDANTES, A PROPÓSITO. El permiso de quien transfiere lo comprueban la
-- política de INSERT y el guarda; el tenant de la pata, la política y el guarda; el
-- orden de las patas, el guarda y el índice único `(transfer_id, account_id)`; la
-- fecha, el CHECK y la API. Cada capa tiene su prueba con la otra apagada (invariantes
-- 339 y 340), porque quitar una sin que ninguna prueba falle deja un solo muro.
--
-- No crea asientos: contabilizar es de WP-H01.
--
-- DESPLIEGUE. Toma `ACCESS EXCLUSIVE` sobre `account_movements` y bloquea antes
-- `cash_sessions` (el mismo orden que la aplicación). Aplicarla sola, con
-- `psql --single-transaction`, y con la caja sin movimientos en curso.
-- =====================================================================
SET search_path = app, public;

-- Mismo orden que la aplicación: la sesión de caja antes que el movimiento.
LOCK TABLE app.cash_sessions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE app.account_movements IN ACCESS EXCLUSIVE MODE;

-- ---------------------------------------------------------------------
-- 1. El vínculo y el tipo
-- ---------------------------------------------------------------------
ALTER TABLE app.account_movements ADD COLUMN transfer_id uuid;

ALTER TABLE app.account_movements
  DROP CONSTRAINT account_movement_kind,
  DROP CONSTRAINT account_movement_has_category;

ALTER TABLE app.account_movements
  ADD CONSTRAINT account_movement_kind CHECK (
    kind IN ('regular', 'opening_balance', 'adjustment', 'reversal', 'cash_opening', 'cash_count',
             'transfer')),
  -- Las patas de una transferencia (y las de su inverso) no llevan categoría; todo lo demás, sí.
  ADD CONSTRAINT account_movement_has_category CHECK (
    (transfer_id IS NULL) = (category_id IS NOT NULL)),
  -- `transfer` siempre tiene vínculo; el inverso, si anula una pata; ningún otro tipo.
  ADD CONSTRAINT account_movement_transfer_kind CHECK (
        (kind <> 'transfer' OR transfer_id IS NOT NULL)
    AND (transfer_id IS NULL OR kind IN ('transfer', 'reversal'))),
  -- Nunca una fecha futura, y la caja se mueve en el momento: su sesión es de ahora.
  ADD CONSTRAINT account_movement_transfer_date CHECK (
        transfer_id IS NULL
        OR (occurred_at <= created_at AND (session_id IS NULL OR occurred_at = created_at)));

-- Dos patas de una misma transferencia no comparten cuenta.
CREATE UNIQUE INDEX account_movements_transfer_account
  ON app.account_movements (transfer_id, account_id) WHERE transfer_id IS NOT NULL;

COMMENT ON COLUMN app.account_movements.transfer_id IS
  'Liga las dos patas de una transferencia (WP-T03), y las dos de la que la anula.';

-- ---------------------------------------------------------------------
-- 2. Quién transfiere, comprobado ANTES de leer (mismo motivo que 0057 §5)
-- ---------------------------------------------------------------------
CREATE FUNCTION app.transfer_writer_allowed() RETURNS boolean
LANGUAGE sql STABLE SET search_path = app, pg_temp AS $$
  SELECT app.caller_bypasses_rls()
      OR (app.has_permission('accounting.transfer:write')
          AND app.has_permission('accounting.account:read')) IS TRUE
$$;
REVOKE ALL ON FUNCTION app.transfer_writer_allowed() FROM PUBLIC;

-- ---------------------------------------------------------------------
-- 3. El guarda del movimiento, con las patas
-- ---------------------------------------------------------------------
-- Igual que en 0057 salvo: quién escribe una pata, el orden de las patas y que la pata de una
-- transferencia no se anula sola.
CREATE OR REPLACE FUNCTION app.guard_account_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status   text;
  v_account  record;
  v_original record;
BEGIN
  -- Antes de leer nada: quién escribe.
  IF NEW.transfer_id IS NOT NULL THEN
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

  IF NEW.kind = 'reversal' THEN
    SELECT m.account_id, m.session_id, m.kind, m.direction, m.currency, m.amount_minor,
           m.fx_rate_to_pyg, m.amount_pyg, m.transfer_id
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
-- 4. La categoría: las patas no llevan
-- ---------------------------------------------------------------------
-- Igual que en 0058 salvo el primer bloque. Corre después de `trg_account_movement_guard`.
CREATE OR REPLACE FUNCTION app.set_account_movement_category() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  -- Los que no elige nadie: van siempre, y solos, a «Saldos y ajustes».
  v_balance_kind boolean :=
    NEW.kind IN ('opening_balance', 'adjustment', 'cash_opening', 'cash_count');
  v_category record;
  v_original uuid;
  v_code     text;
BEGIN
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
-- 5. Nunca una pata sola
-- ---------------------------------------------------------------------
-- Diferido: corre al `COMMIT`, cuando las dos patas ya están. Falla CERRADO: lo que no puede leer,
-- lo rechaza. Lee con el rol del guarda (no con el del llamador), así ve las dos patas aunque quien
-- escribe no lea el extracto.
CREATE FUNCTION app.check_account_transfer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_out  record;
  v_in   record;
  v_rows int;
  v_same_currency boolean;
  v_originals int;
BEGIN
  SELECT count(*) INTO v_rows
    FROM app.account_movements m
   WHERE m.transfer_id = NEW.transfer_id AND m.tenant_id = NEW.tenant_id;
  IF v_rows <> 2 THEN
    RAISE EXCEPTION 'La transferencia % tiene % patas: tienen que ser dos', NEW.transfer_id, v_rows
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT m.* INTO v_out FROM app.account_movements m
   WHERE m.transfer_id = NEW.transfer_id AND m.tenant_id = NEW.tenant_id AND m.direction = 'out';
  SELECT m.* INTO v_in FROM app.account_movements m
   WHERE m.transfer_id = NEW.transfer_id AND m.tenant_id = NEW.tenant_id AND m.direction = 'in';
  IF v_out.id IS NULL OR v_in.id IS NULL THEN
    RAISE EXCEPTION 'La transferencia % necesita una salida y una entrada', NEW.transfer_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF v_out.account_id = v_in.account_id THEN
    RAISE EXCEPTION 'La transferencia % no puede ser de una cuenta a sí misma', NEW.transfer_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF (v_out.kind, v_out.occurred_at, v_out.created_at, v_out.created_by)
     IS DISTINCT FROM
     (v_in.kind, v_in.occurred_at, v_in.created_at, v_in.created_by) THEN
    RAISE EXCEPTION 'Las dos patas de la transferencia % no coinciden en tipo, fecha o autor',
      NEW.transfer_id USING ERRCODE = 'check_violation';
  END IF;
  -- Lo que sale de una cuenta es lo que entra a la otra, en guaraníes de ese día; y en la misma
  -- moneda, el mismo importe y el mismo cambio.
  v_same_currency := v_out.currency = v_in.currency;
  IF v_out.amount_pyg <> v_in.amount_pyg
     OR (v_same_currency AND (v_out.amount_minor <> v_in.amount_minor
                              OR v_out.fx_rate_to_pyg <> v_in.fx_rate_to_pyg)) THEN
    RAISE EXCEPTION 'Las dos patas de la transferencia % no mueven lo mismo', NEW.transfer_id
      USING ERRCODE = 'check_violation';
  END IF;
  -- La caja entera o ninguna: las patas con sesión comparten la sesión.
  IF v_out.session_id IS NOT NULL AND v_in.session_id IS NOT NULL
     AND v_out.session_id <> v_in.session_id THEN
    RAISE EXCEPTION 'Las dos patas de la transferencia % son de sesiones de caja distintas',
      NEW.transfer_id USING ERRCODE = 'check_violation';
  END IF;

  IF v_out.kind NOT IN ('transfer', 'reversal') THEN
    RAISE EXCEPTION 'Las patas de la transferencia % no son de transferencia', NEW.transfer_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_out.kind = 'reversal' THEN
    -- Anula UNA transferencia, pata por pata: sus dos patas originales, ni una más ni una menos.
    SELECT count(DISTINCT o.id) INTO v_originals
      FROM app.account_movements o
     WHERE o.tenant_id = NEW.tenant_id AND o.kind = 'transfer'
       AND o.id IN (v_out.reverses_movement_id, v_in.reverses_movement_id)
       AND o.transfer_id = (SELECT o2.transfer_id FROM app.account_movements o2
                             WHERE o2.id = v_out.reverses_movement_id AND o2.tenant_id = NEW.tenant_id);
    IF v_originals <> 2 THEN
      RAISE EXCEPTION 'La transferencia % tiene que anular las dos patas de una misma transferencia',
        NEW.transfer_id USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.check_account_transfer() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER trg_account_transfer_complete
  AFTER INSERT ON app.account_movements
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.transfer_id IS NOT NULL)
  EXECUTE FUNCTION app.check_account_transfer();

-- ---------------------------------------------------------------------
-- 6. Políticas
-- ---------------------------------------------------------------------
-- El inverso de una pata es de las transferencias: por esta política ya no pasa.
DROP POLICY account_movements_insert_manage ON app.account_movements;
CREATE POLICY account_movements_insert_manage ON app.account_movements
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.account:write'))
    AND kind IN ('opening_balance', 'adjustment', 'reversal')
    AND transfer_id IS NULL
    -- El inverso de un movimiento de caja pide además el permiso de caja.
    AND (session_id IS NULL OR (SELECT app.has_permission('accounting.cashbox:write')))
    AND created_by = app.current_user_id());

-- Transferir: dueño y encargado. Quien escribe también lee (INSERT ... RETURNING evalúa la lectura).
CREATE POLICY account_movements_insert_transfer ON app.account_movements
  FOR INSERT WITH CHECK (
    (SELECT app.has_permission('accounting.transfer:write'))
    AND (SELECT app.has_permission('accounting.account:read'))
    AND transfer_id IS NOT NULL AND kind IN ('transfer', 'reversal')
    -- Una pata de la caja pide además el permiso de caja.
    AND (session_id IS NULL OR (SELECT app.has_permission('accounting.cashbox:write')))
    AND created_by = app.current_user_id());

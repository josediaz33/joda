-- =====================================================================
-- 0056_last_owner_and_active_sessions.sql  (WP-C24, RF-SEG-03, RF-SEG-06)
--
-- Dos guardas de invariante sobre la administración de usuarios. Ninguna
-- decide nada de negocio: a quién se le asigna qué rol, quién puede
-- administrar y qué se responde lo decide `apps/api` (modules/settings).
--
-- 1. EL ÚLTIMO DUEÑO (WP-B11c, decidido por José el 2026-10-02). Ningún
--    tenant se queda sin al menos un usuario ACTIVO con el rol de sistema
--    `owner`. 0033 protege el rol (no se borra, no se renombra, sus permisos
--    no se tocan desde la API) pero no la asignación: quien tiene
--    `settings.user:write` borraba la fila de `staff_user_roles` del único
--    dueño, también la suya, y el tenant quedaba sin quien administre.
--
--    Por qué en la base y no solo en la API: una guarda que cuenta dueños y
--    después borra es vulnerable a la carrera. Con dos dueños, dos
--    peticiones concurrentes que quitan uno cada una ven, cada una, «queda
--    otro», y quitan los dos. Acá, cada cambio que reduce los dueños activos
--    toma un candado de transacción por tenant (`pg_advisory_xact_lock`) y
--    recién entonces cuenta, en una sentencia nueva: en READ COMMITTED (el
--    nivel de la API) esa sentencia ve lo que confirmó quien tuvo el candado
--    antes, así que la segunda petición ve cero y se rechaza. Es un trigger
--    AFTER: la fila propia ya está borrada (o actualizada) cuando cuenta.
--
--    Qué reduce los dueños activos, y por eso dispara:
--      · DELETE de una fila de `staff_user_roles` del rol `owner` (también
--        la que borra una cascada desde `staff_users`);
--      · UPDATE de esa fila que la saca del rol o la pasa a otro usuario;
--      · UPDATE de `staff_users.is_active` de true a false de un dueño.
--    La asignación de un usuario INACTIVO no cuenta: quitársela no cambia
--    cuántos dueños activos hay, y se permite. Que esté inactivo (o que no
--    tenga el rol, al desactivarlo) se lee DESPUÉS de tomar el candado: sin
--    eso, tres transacciones concurrentes (una que quita la asignación de un
--    inactivo sin candado, una que lo reactiva y una que quita al otro dueño
--    contándolo) dejaban el tenant sin dueño activo.
--
--    En REPEATABLE READ la sentencia nueva no ve lo confirmado después del
--    comienzo de la transacción y el candado no alcanza: quitar una
--    asignación de dueño o desactivar a cualquiera falla cerrado con
--    40001 (serialization_failure), para que quien llame reintente en READ
--    COMMITTED. SERIALIZABLE queda cubierto por SSI. Falla cerrado también si
--    no puede leer el rol `owner` del tenant (.claude/rules/database.md).
--
--    SECURITY DEFINER (invariante 29): una función de invariante que lee
--    tablas no decide con lo que RLS le deja ver a quien dispara el trigger.
--
--    Error: 23514 (check_violation) con `CONSTRAINT = 'staff_last_owner'`,
--    que la API traduce a un mensaje en español.
--
-- 2. UNA SESIÓN NACE SOLO PARA UN USUARIO ACTIVO DE SU TENANT. Al desactivar
--    a un usuario, la API revoca sus sesiones vivas (motivo
--    `user_deactivated`, 0055) en la misma transacción. Sin esta guarda, un
--    login concurrente (que lee `is_active` antes de abrir su transacción)
--    podía crear una sesión justo después de la baja, y esa sesión vivía las
--    8 h de la ventana. BEFORE INSERT en `staff_sessions` con `FOR SHARE`
--    sobre la fila del usuario: si la baja va primero, el login espera su
--    commit y vuelve a evaluar `is_active` (falso: rechaza); si el login va
--    primero, la baja espera y su revocación, en una sentencia posterior, ve
--    la sesión nueva y la revoca. Error: 23514 con
--    `CONSTRAINT = 'staff_session_active_user'`; el login lo responde como
--    credenciales inválidas.
--
-- LO QUE NO SE TOCA. La escritura de `staff_users` sigue siendo por tenant
-- (`tenant_access` de 0010): exigir `settings.user:write` ahí rompe la
-- inscripción del segundo factor, que escribe la fila propia; queda como
-- WP-C24b. Las políticas de `roles`, `role_permissions` y `staff_user_roles`
-- (0033) no cambian.
--
-- Revertir: `DROP TRIGGER trg_staff_user_roles_last_owner ON
-- app.staff_user_roles; DROP TRIGGER trg_staff_users_last_owner ON
-- app.staff_users; DROP FUNCTION app.guard_last_owner(); DROP TRIGGER
-- trg_staff_sessions_active_user ON app.staff_sessions; DROP FUNCTION
-- app.guard_session_active_user();`. Sin datos que migrar.
-- =====================================================================
SET search_path = app, public;

-- ---------------------------------------------------------------------
-- 1. El último dueño.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_last_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_tenant     uuid;
  v_user       uuid;
  v_owner_role uuid;
  v_active     boolean;
  v_remaining  bigint;
BEGIN
  IF TG_TABLE_NAME = 'staff_user_roles' THEN
    -- Un UPDATE que deja la fila igual en usuario y rol no quita nada.
    IF TG_OP = 'UPDATE'
       AND NEW.role_id = OLD.role_id AND NEW.staff_user_id = OLD.staff_user_id THEN
      RETURN NULL;
    END IF;
    v_tenant := OLD.tenant_id;
    v_user := OLD.staff_user_id;
  ELSE
    -- staff_users: el WHEN del trigger ya filtró «activo → inactivo».
    v_tenant := OLD.tenant_id;
    v_user := OLD.id;
  END IF;

  SELECT r.id INTO v_owner_role
    FROM app.roles r
   WHERE r.tenant_id = v_tenant AND r.code = 'owner' AND r.is_system;
  IF NOT FOUND THEN
    RAISE EXCEPTION
      'No se pudo leer el rol de dueño del tenant %: el cambio de roles se rechaza', v_tenant
      USING ERRCODE = 'check_violation', CONSTRAINT = 'staff_last_owner';
  END IF;

  -- Única salida antes del candado: depende solo del rol de la fila vieja y del
  -- rol `owner` del tenant, que no cambian (0033).
  IF TG_TABLE_NAME = 'staff_user_roles' THEN
    IF OLD.role_id <> v_owner_role THEN
      RETURN NULL;
    END IF;
  END IF;

  IF current_setting('transaction_isolation') = 'repeatable read' THEN
    RAISE EXCEPTION
      'Quitar un dueño o desactivar a alguien exige READ COMMITTED o SERIALIZABLE: en REPEATABLE READ no se ven los cambios concurrentes'
      USING ERRCODE = 'serialization_failure';
  END IF;

  -- Un candado por tenant serializa a todos los que pueden reducir dueños, y se
  -- toma ANTES de las salidas que leen datos que otra transacción cambia: «el
  -- usuario está inactivo» o «no tiene el rol de dueño» dejan de ser ciertos si
  -- mientras tanto se lo reactiva o se le asigna el rol, y un tercero que quita
  -- a otro dueño lo contaría como activo. Con el candado puesto, ese tercero
  -- espera este commit. Las sentencias que siguen toman una foto nueva en READ
  -- COMMITTED, posterior al commit de quien tuvo el candado antes.
  PERFORM pg_advisory_xact_lock(hashtextextended('app.last_owner:' || v_tenant::text, 0));

  IF TG_TABLE_NAME = 'staff_user_roles' THEN
    -- La asignación de un usuario inactivo no cuenta como dueño activo. Si
    -- la fila del usuario ya no está (la borró la misma transacción y esto
    -- es la cascada), se lo trata como activo: falla cerrado.
    SELECT su.is_active INTO v_active FROM app.staff_users su WHERE su.id = v_user;
    IF FOUND AND NOT v_active THEN
      RETURN NULL;
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM app.staff_user_roles sur
                    WHERE sur.staff_user_id = v_user AND sur.role_id = v_owner_role) THEN
      RETURN NULL;
    END IF;
  END IF;

  SELECT count(*) INTO v_remaining
    FROM app.staff_user_roles sur
    JOIN app.staff_users su ON su.id = sur.staff_user_id
   WHERE sur.role_id = v_owner_role
     AND su.is_active;

  IF v_remaining = 0 THEN
    RAISE EXCEPTION
      'El tenant % se quedaría sin un dueño activo: el usuario % es el último', v_tenant, v_user
      USING ERRCODE = 'check_violation', CONSTRAINT = 'staff_last_owner';
  END IF;

  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION app.guard_last_owner() FROM PUBLIC;

CREATE TRIGGER trg_staff_user_roles_last_owner
  AFTER DELETE OR UPDATE ON app.staff_user_roles
  FOR EACH ROW EXECUTE FUNCTION app.guard_last_owner();

CREATE TRIGGER trg_staff_users_last_owner
  AFTER UPDATE OF is_active ON app.staff_users
  FOR EACH ROW
  WHEN (OLD.is_active AND NOT NEW.is_active)
  EXECUTE FUNCTION app.guard_last_owner();

-- ---------------------------------------------------------------------
-- 2. Una sesión nace solo para un usuario activo de su tenant.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_session_active_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  -- FOR SHARE choca con el UPDATE de una baja concurrente: espera su commit
  -- y vuelve a evaluar `is_active` sobre la versión nueva de la fila.
  PERFORM 1
     FROM app.staff_users su
    WHERE su.id = NEW.staff_user_id
      AND su.tenant_id = NEW.tenant_id
      AND su.is_active
      FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION
      'El usuario % no está activo en el tenant %: no se le abre una sesión',
      NEW.staff_user_id, NEW.tenant_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'staff_session_active_user';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app.guard_session_active_user() FROM PUBLIC;

CREATE TRIGGER trg_staff_sessions_active_user
  BEFORE INSERT ON app.staff_sessions
  FOR EACH ROW EXECUTE FUNCTION app.guard_session_active_user();

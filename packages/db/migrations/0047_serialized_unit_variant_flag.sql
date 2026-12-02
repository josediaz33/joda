-- =====================================================================
-- 0047_serialized_unit_variant_flag.sql — WP-B20 (RN-SER-02; hallazgo de la
-- revisión cruzada de #98, WP-C08d)
--
-- UNA UNIDAD SERIALIZADA SOLO EXISTE EN UNA VARIANTE CON `is_serialized = true`,
-- Y UNA VARIANTE CON UNIDADES NO DEJA DE SERLO. Hasta acá lo hacía cumplir el
-- servicio (`updateVariant` bloquea los lotes de la variante y cuenta; el alta de
-- unidades lee el flag), y esa guarda tiene huecos que la base no tiene:
--   a. corre con la visibilidad de quien llama: sin permisos de inventario sobre
--      los lotes (roles a medida, WP-C24) el `FOR UPDATE` no toma nada;
--   b. no ve un lote que nace después con sus unidades (la recepción, WP-C15) ni
--      las del ETL;
--   c. no cubre una carga directa a la base;
--   d. lee `is_serialized` ANTES de tomar el bloqueo (la lectura de `updateVariant`).
-- Es un invariante, no lógica de negocio (ADR-026, que reemplazó a ADR-017): va
-- en la base, con dos triggers.
--
-- 1. `trg_serial_unit_variant_flag` (BEFORE INSERT OR UPDATE OF variant_id, tenant_id
--    ON serialized_units). Lee la variante de la unidad (la del tenant de la unidad)
--    con `FOR SHARE` y rechaza si no está serializada. Falla cerrado: una variante
--    que no se ve o no existe en ese tenant también rechaza. NO dispara en cualquier
--    UPDATE (cambiar el estado, la garantía o la nota de una unidad no la toca): solo
--    cuando la fila cambia de variante o de tenant, que es cuando el invariante puede
--    dejar de cumplirse. Así la venta, la devolución y el pago no toman un bloqueo
--    de más sobre la variante.
--
-- 2. `trg_variant_serialized_unregistered` (BEFORE UPDATE OF is_serialized ON
--    product_variants, `WHEN` solo al apagarlo). Rechaza si la variante tiene
--    unidades, de cualquier estado (RN-SER-03: una unidad vendida o devuelta sigue
--    siendo un número de serie con historia). Encender no tiene el problema.
--
-- POR QUÉ `FOR SHARE` Y NO `FOR KEY SHARE`. La comprobación de la FK
-- `serialized_units.variant_id` ya toma `FOR KEY SHARE` sobre la variante, pero ese
-- bloqueo NO choca con un `UPDATE` que no toca la clave (apagar `is_serialized` es
-- uno): no ordena nada. `FOR SHARE` choca con `FOR NO KEY UPDATE` y con `FOR UPDATE`.
-- Con eso, las dos mitades se serializan sin depender de nadie más:
--   · el alta toma la variante antes de decidir; si el `UPDATE` que apaga ya la tiene
--     modificada y sin confirmar, el alta ESPERA, y al confirmarse relee la fila (READ
--     COMMITTED: `FOR SHARE` reevalúa la fila actual) y ve el flag apagado: rechaza;
--   · si el alta llegó primero, el `UPDATE` espera a que confirme (el trigger corre
--     después de tomar el bloqueo de la fila) y su conteo, que usa una sentencia
--     nueva, ve la unidad: rechaza.
-- Ningún bloqueo se toma sobre una fila que el llamador ya no tenga bloqueada por el
-- orden de RN-RES-07 (variante antes que lotes: el camino de la API ya tiene la
-- variante en `FOR UPDATE`, que contiene a `FOR SHARE`), así que no agrega aristas
-- al grafo de bloqueos. Eso vale con el modo actual de la API (`FOR UPDATE`, RN-RES-07): si
-- WP-C18b lo cambiara a `FOR NO KEY UPDATE`, el `FOR SHARE` de este trigger SÍ choca con él
-- (el `KEY SHARE` de la FK no chocaba), y un camino que inserte una unidad sin haber tomado
-- antes la variante podría interbloquearse con otro de orden invertido: habría que repasarlos.
-- Hoy un camino con el orden invertido se interbloquea con o sin este trigger (verificado).
-- Una nota más: el apagado asume READ COMMITTED (el valor por omisión de Postgres, que
-- `withTenantTx` no cambia): en REPEATABLE READ o SERIALIZABLE, la consulta de unidades usaría el
-- snapshot de la transacción y podría no ver una unidad confirmada en el medio; quien escriba
-- por fuera de la API (ETL, psql) no abre esas transacciones sobre estas tablas. Las pruebas de concurrencia con dos conexiones están en
-- `packages/db/test/integration/serialized_unit_flag_locks.test.ts`.
--
-- Las dos funciones son SECURITY DEFINER con `search_path` fijo (como las de 0018):
-- tienen que ver las unidades y la variante de TODO el tenant sin importar qué le
-- deje ver RLS a quien dispara el trigger (un vendedor, un rol a medida). Cada
-- búsqueda filtra por el tenant de la fila que dispara (una fila de otro tenant da
-- el mismo rechazo que una inexistente). `REVOKE ALL FROM PUBLIC`: son funciones de
-- disparador, nadie las llama.
--
-- No cambia datos ni esquema. Las variantes que HOY estén apagadas con unidades (la
-- guarda del servicio tenía huecos) no las toca ningún trigger: la consulta de
-- `packages/db/checks/serialized_units_variant_coherence.sql` las lista, y se corre
-- antes del corte (WP-F02) para corregirlas a mano.
-- =====================================================================
SET search_path = app, public;

-- ---------------------------------------------------------------------
-- 1. La variante de una unidad serializada está serializada.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.assert_serial_unit_variant_serialized() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_is_serialized boolean;
BEGIN
  SELECT v.is_serialized INTO v_is_serialized
    FROM app.product_variants v
   WHERE v.id = NEW.variant_id
     AND v.tenant_id = NEW.tenant_id
     FOR SHARE OF v;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Variante % no encontrada en el tenant de la unidad: no se puede verificar que esté serializada',
      NEW.variant_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- `is_serialized` es NOT NULL y el "no encontrado" ya se rechazó: esta
  -- comparación nunca ve un NULL por falta de visibilidad.
  IF NOT v_is_serialized THEN
    RAISE EXCEPTION
      'La variante % no es serializada (is_serialized = false): no puede tener la unidad con número de serie %',
      NEW.variant_id, NEW.serial_number
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app.assert_serial_unit_variant_serialized() FROM PUBLIC;

CREATE TRIGGER trg_serial_unit_variant_flag
  BEFORE INSERT OR UPDATE OF variant_id, tenant_id ON app.serialized_units
  FOR EACH ROW EXECUTE FUNCTION app.assert_serial_unit_variant_serialized();

-- ---------------------------------------------------------------------
-- 2. Una variante con unidades registradas no deja de ser serializada.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_variant_serialized_unregistered() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  -- La fila ya está bloqueada (el trigger corre después de tomarla): un alta en
  -- vuelo que tenga la variante en `FOR SHARE` se esperó, y esta consulta, que es
  -- una sentencia nueva, ve lo que ella confirmó.
  IF EXISTS (
    SELECT 1 FROM app.serialized_units u
     WHERE u.variant_id = OLD.id
       AND u.tenant_id = OLD.tenant_id
  ) THEN
    RAISE EXCEPTION
      'La variante % tiene unidades con número de serie registradas: no se puede dejar de serializar',
      OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app.guard_variant_serialized_unregistered() FROM PUBLIC;

CREATE TRIGGER trg_variant_serialized_unregistered
  BEFORE UPDATE OF is_serialized ON app.product_variants
  FOR EACH ROW
  WHEN (OLD.is_serialized AND NOT NEW.is_serialized)
  EXECUTE FUNCTION app.guard_variant_serialized_unregistered();

-- =====================================================================
-- 0052_sourcing_conversion_guards.sql  (WP-C16b)
--
-- Convertir un escenario de sourcing en orden de compra (RF-SRC-05) deja el
-- ORIGEN registrado en `sourcing_scenarios.converted_to_po_id`. Esta
-- migración agrega dos guardas de invariante sobre esa columna, para que el
-- registro del origen no dependa solo de que la API lo respete, y una
-- columna de orden en las líneas (expand, sin tocar lo existente).
--
-- 0. `sourcing_scenario_lines.position`. Las líneas no tenían un orden: leerlas
--    por `id` (un uuid aleatorio) las devolvía mezcladas, y la orden de compra
--    que sale de un escenario las copia en el orden en que se cargaron, como
--    `purchase_order_lines.position`. `NOT NULL DEFAULT 0`: las filas ya
--    existentes quedan todas en 0 y la API desempata por `id`.
--
-- 1. UNA ORDEN ES ORIGEN DE A LO SUMO UN ESCENARIO. Índice único parcial
--    sobre `converted_to_po_id`. Sin él, dos conversiones concurrentes que
--    se salten el bloqueo de la fila del escenario (otro cliente, un SQL a
--    mano) podrían apuntar dos escenarios a la misma orden y el rastro de
--    «de qué escenario salió esta compra» sería ambiguo.
--
-- 2. EL ORIGEN SE ESCRIBE UNA SOLA VEZ (ADR-026, igual que los asientos de
--    0020). `converted_to_po_id` pasa de NULL a una orden y de ahí no se
--    mueve: ni a otra orden ni de vuelta a NULL. Es una guarda de
--    invariante, no lógica de negocio: qué escenario se convierte y con qué
--    líneas lo decide `apps/api` y `packages/domain`.
--
-- LO QUE NO SE TOCA. Borrar una orden que es origen de un escenario sigue
-- fallando por la FK compuesta (`NO ACTION`, 0023): la orden no se borra,
-- se cancela, y el escenario conserva su rastro. La API traduce ese error a
-- un 409 con un mensaje claro. Esta migración no toca RLS ni los permisos de
-- `market.sourcing:*` (0032). Borrar un escenario convertido sigue
-- permitido por la base (0032); la API lo rechaza (decisión provisional de
-- WP-C16b, `docs/decisiones-provisionales.md`), y no se bloquea acá porque
-- un `DELETE` en cascada desde `tenants` no se distingue de uno manual.
--
-- Revertir: `ALTER TABLE app.sourcing_scenario_lines DROP COLUMN position` (expand/contract:
-- solo después de un deploy que ya no la lea), `DROP TRIGGER trg_scenario_conversion_write_once ...; DROP
-- FUNCTION app.guard_scenario_conversion_write_once(); DROP INDEX
-- app.sourcing_scenarios_converted_po_key;`.
-- =====================================================================
SET search_path = app, public;

ALTER TABLE app.sourcing_scenario_lines
  ADD COLUMN position int NOT NULL DEFAULT 0 CHECK (position >= 0);

CREATE UNIQUE INDEX sourcing_scenarios_converted_po_key
  ON app.sourcing_scenarios (converted_to_po_id)
  WHERE converted_to_po_id IS NOT NULL;

CREATE FUNCTION app.guard_scenario_conversion_write_once() RETURNS trigger
LANGUAGE plpgsql SET search_path = app, pg_temp AS $$
BEGIN
  -- Falla cerrado: una vez puesto, ni se cambia ni se limpia.
  RAISE EXCEPTION 'El origen de un escenario convertido no se reescribe (orden %)',
    OLD.converted_to_po_id
    USING ERRCODE = 'check_violation';
END $$;
-- No es SECURITY DEFINER: lee solo OLD y NEW, ninguna tabla (el invariante 29 la admite por nombre).
-- Nadie la ejecuta salvo el propio disparador.
REVOKE ALL ON FUNCTION app.guard_scenario_conversion_write_once() FROM PUBLIC;

CREATE TRIGGER trg_scenario_conversion_write_once
  BEFORE UPDATE OF converted_to_po_id ON app.sourcing_scenarios
  FOR EACH ROW
  WHEN (OLD.converted_to_po_id IS NOT NULL
        AND OLD.converted_to_po_id IS DISTINCT FROM NEW.converted_to_po_id)
  EXECUTE FUNCTION app.guard_scenario_conversion_write_once();

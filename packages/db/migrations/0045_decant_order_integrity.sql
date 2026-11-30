-- =====================================================================
-- 0045_decant_order_integrity.sql — WP-C13c (RN-EST-03, RN-FRA-03; B-5 de la
-- revisión de #124)
--
-- CANCELAR UNA ORDEN DE FRACCIONAMIENTO NO DEBE PODER DEJAR EL LEDGER Y LA
-- ORDEN CONTRADICIÉNDOSE, NI LA LÍNEA DE VENTA DE UNA ORDEN APUNTAR A OTRO
-- PEDIDO. Hasta acá la base no impedía ninguna de las dos cosas: el estado de
-- `decant_work_orders` era una columna libre (lo ordenaba solo la API) y
-- `sale_order_line_id` y `sale_order_id` eran dos columnas independientes.
--
-- 1. LA LÍNEA ES DEL PEDIDO DE LA ORDEN (B-5). WP-C19b suma el costo de la
--    ejecución al pedido de LA LÍNEA; 0039 solo ataba la línea al tenant. Ahora
--    la FK es `(sale_order_line_id, sale_order_id, tenant_id)` contra
--    `sale_order_lines (id, sale_order_id, tenant_id)` (con el UNIQUE que esa
--    referencia pide: `id` ya es único, el UNIQUE solo habilita la FK) y un
--    CHECK impide una línea sin pedido (una FK compuesta con una columna NULL
--    no se evalúa: sin el CHECK la línea quedaba atada a nada). La FK de 0039
--    `(sale_order_line_id, tenant_id)` queda subsumida y se retira; la de
--    `sale_order_id` a `sale_orders` (0006) se queda. `ON DELETE RESTRICT`,
--    como antes: la línea de una venta con orden de fraccionamiento no se
--    borra por cascada. Una orden sin línea (decants para stock, C13b) no se
--    toca: ambas columnas pueden ser NULL.
--
-- 2. EL ESTADO DE UNA ORDEN (`trg_decant_wo_status_guard`, BEFORE UPDATE OF
--    status, SECURITY DEFINER). Dos invariantes, los dos de RN-EST-03:
--      a. `done` y `cancelled` son terminales: una orden ejecutada o cancelada
--         no cambia de estado. Una ejecutada tiene movimientos en el ledger y
--         NO se cancela (el líquido fraccionado no vuelve a granel, caso borde
--         13); una cancelada ya soltó sus reservas y no se reactiva (replanificar
--         es una orden nueva: el índice único parcial de 0039 lo permite).
--      b. una orden con movimientos en el ledger no se cancela. La ejecución es
--         atómica (todo o nada, RN-FRA-03), así que una orden `pending` o
--         `in_progress` no tiene movimientos; si alguno apareciera por otro
--         camino, cancelarla dejaría consumo sin orden que lo respalde. Falla
--         cerrado: el disparador es SECURITY DEFINER para ver el ledger entero
--         aunque quien cancela no pueda leer movimientos (RLS le ocultaría las
--         filas y la guarda no vería nada).
--    No decide cuándo cancelar ni qué soltar (eso es de la API, RN-FRA-03):
--    solo impide los estados imposibles. Lo demás de la transición
--    (`pending → in_progress → done`, o a `cancelled` desde las dos primeras)
--    lo ordena el dominio (`transitionDecantWorkOrder`).
--
-- No cambia: quién escribe `decant_work_orders` (solo `tenant_isolation`), el
-- índice único `decant_wo_one_active_per_line` (0039). Ninguna columna nueva ni
-- dato que migrar: una fila existente cuya línea no fuera del pedido de su orden
-- (la API no puede producirla) hace fallar esta migración a propósito, y se
-- corrige a mano antes.
-- =====================================================================
SET search_path = app, public;

-- ---------------------------------------------------------------------
-- 1. La línea de la orden es del pedido de la orden.
-- ---------------------------------------------------------------------
ALTER TABLE app.sale_order_lines
  ADD CONSTRAINT sale_order_lines_id_order_tenant_key UNIQUE (id, sale_order_id, tenant_id);

ALTER TABLE app.decant_work_orders
  ADD CONSTRAINT decant_wo_line_requires_order
  CHECK (sale_order_line_id IS NULL OR sale_order_id IS NOT NULL);

ALTER TABLE app.decant_work_orders
  ADD CONSTRAINT decant_wo_line_of_order_fkey
  FOREIGN KEY (sale_order_line_id, sale_order_id, tenant_id)
  REFERENCES app.sale_order_lines (id, sale_order_id, tenant_id)
  ON DELETE RESTRICT;

ALTER TABLE app.decant_work_orders
  DROP CONSTRAINT decant_work_orders_sale_order_line_id_fkey;

-- ---------------------------------------------------------------------
-- 2. El estado de una orden.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.guard_decant_work_order_status() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status IN ('done', 'cancelled') THEN
    RAISE EXCEPTION 'La orden de fraccionamiento % está % y su estado no cambia', OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status = 'cancelled' AND EXISTS (
    SELECT 1 FROM app.inventory_movements m
     WHERE m.tenant_id = OLD.tenant_id
       AND m.reference_type = 'decant_work_order'
       AND m.reference_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'La orden de fraccionamiento % ya tiene movimientos en el ledger y no se cancela', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app.guard_decant_work_order_status() FROM PUBLIC;

CREATE TRIGGER trg_decant_wo_status_guard
  BEFORE UPDATE OF status ON app.decant_work_orders
  FOR EACH ROW EXECUTE FUNCTION app.guard_decant_work_order_status();

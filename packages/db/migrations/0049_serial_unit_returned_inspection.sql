-- =====================================================================
-- 0049_serial_unit_returned_inspection.sql — WP-C21d (caso borde 14, RN-SER-05,
-- RN-VTA-03; hallazgo B-4 de la revisión de #125)
--
-- UNA UNIDAD SERIALIZADA DEVUELTA NO ES STOCK VENDIBLE HASTA QUE LA INSPECCIÓN LA
-- LIBERE. Anular una venta (WP-C21) deja el reloj en `returned` y repone el saldo de
-- su lote con un `return_in`. La unidad no se puede vender (la venta exige
-- `available`), pero `v_stock_available` suma `inventory_balances` y no mira el
-- estado de la unidad: el reloj seguía contando como disponible en el admin, en las
-- reservas y en `in_stock` del catálogo público. Decisión de José, 2026-12-02:
-- una unidad `returned` NO suma al disponible hasta que la inspección la libera.
--
-- 1. `v_stock_available` y `v_catalog_variants`: el disponible descuenta las
--    unidades de la variante que están en el saldo de un lote pero no se pueden
--    vender (`returned`, `quarantine`, `damaged`, `refurbished`). Una unidad solo
--    se vende `available` (RN-VTA-04), así que «vendible» y «cuenta como
--    disponible» tienen que ser lo mismo. `sold` no se descuenta (su salida ya bajó
--    el saldo) ni `reserved` (ningún código lo escribe: la reserva de una unidad vive
--    en `stock_reservations`, y descontarla dos veces la sacaría de más). `on_hand`
--    sigue siendo el saldo físico del ledger (`v_balance_drift` no cambia); la vista
--    gana la columna `held` con las unidades descontadas. La fórmula queda escrita
--    dos veces, como desde 0022; el invariante 66 y el 243 verifican que coincidan.
--
-- 2. `trg_serial_unit_status_transition` (BEFORE UPDATE OF status, SECURITY DEFINER
--    como todo disparador de invariante, invariante 29): el estado
--    `returned` es una sala de espera, no un destino. Se entra solo desde `sold`
--    (lo hace la anulación de una venta) y se sale solo hacia `available`,
--    `quarantine`, `damaged` o `refurbished` (lo decide la inspección): nunca
--    de vuelta a `sold` ni a `reserved`. Es un invariante de la fila, no lógica
--    de negocio: qué destino le toca a cada unidad lo decide quien inspecciona.
--    NO mira los demás estados (`available → sold` y el resto de las transiciones
--    de una unidad siguen sin guarda). Un INSERT directo con cualquier estado
--    tampoco se controla (el ETL puede cargar una unidad ya devuelta).
--
-- 3. `trg_movement_reversal_lot_returnable` (BEFORE INSERT de una devolución que
--    declara `reverses_movement_id`): un lote `quarantine`, `damaged` o `depleted`
--    no recibe mercadería devuelta. Hasta acá la anulación repone su saldo sin mirar
--    el estado (la base solo rechazaba el sellado abierto para decantar, RN-LOT-03),
--    y como el disponible suma todos los saldos, una devolución a un lote que no se
--    vende lo hacía contar como vendible. Decisión provisional de WP-C21d (ver
--    docs/decisiones-provisionales.md): se rechaza; la alternativa, devolver a otro
--    lote, es una decisión de negocio que no está tomada. Solo vale para las
--    devoluciones que revierten una salida: un `return_in` suelto no lo limita.
--
-- Expand-safe: una columna nueva al final de una vista, dos disparadores y ningún
-- dato que migrar. Las vistas conservan dueño, GRANT y `security_invoker`
-- (CREATE OR REPLACE VIEW no los toca; el ALTER se repite por seguridad).
-- =====================================================================
SET search_path = app, public;

-- ---------------------------------------------------------------------
-- 1. Disponible: saldo − reservas vivas − unidades retenidas.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW app.v_stock_available AS
SELECT
  b.tenant_id,
  b.variant_id,
  sum(b.on_hand) AS on_hand,
  COALESCE(r.reserved, 0) AS reserved,
  sum(b.on_hand) - COALESCE(r.reserved, 0) - COALESCE(h.held, 0) AS available,
  COALESCE(h.held, 0) AS held
FROM app.inventory_balances b
LEFT JOIN LATERAL (
  SELECT sum(sr.qty) AS reserved
    FROM app.stock_reservations sr
   WHERE sr.variant_id = b.variant_id
     AND sr.released_at IS NULL
     AND sr.expires_at > now()
) r ON true
LEFT JOIN LATERAL (
  SELECT count(*)::numeric AS held
    FROM app.serialized_units u
   WHERE u.variant_id = b.variant_id
     AND u.tenant_id = b.tenant_id
     AND u.lot_id IS NOT NULL
     AND u.status IN ('returned', 'quarantine', 'damaged', 'refurbished')
) h ON true
GROUP BY b.tenant_id, b.variant_id, r.reserved, h.held;

ALTER VIEW app.v_stock_available SET (security_invoker = true);

-- Mismas columnas, orden y tipos que en 0022. Corre como su dueño (lee
-- `serialized_units` sin pasar por RLS, igual que lee saldos y reservas): el
-- storefront nunca toca las tablas, solo esta vista.
CREATE OR REPLACE VIEW public.v_catalog_variants AS
SELECT
  v.id,
  v.tenant_id,
  v.product_id,
  v.sku,
  v.variant_type,
  v.uom,
  v.size_ml,
  v.price_pyg,
  v.compare_at_pyg,
  -- Se expone disponibilidad booleana, nunca la cantidad exacta: el stock
  -- es información competitiva. Misma fórmula que app.v_stock_available
  -- (saldo − reservas vivas − unidades retenidas). Invariantes 66 y 243.
  (COALESCE(s.available, 0) > 0) AS in_stock
FROM app.product_variants v
JOIN app.products p ON p.id = v.product_id
LEFT JOIN LATERAL (
  SELECT sum(b.on_hand) - COALESCE((
           SELECT sum(sr.qty)
             FROM app.stock_reservations sr
            WHERE sr.variant_id = v.id
              AND sr.released_at IS NULL
              AND sr.expires_at > now()
         ), 0) - COALESCE((
           SELECT count(*)
             FROM app.serialized_units u
            WHERE u.variant_id = v.id
              AND u.tenant_id = v.tenant_id
              AND u.lot_id IS NOT NULL
              AND u.status IN ('returned', 'quarantine', 'damaged', 'refurbished')
         ), 0) AS available
    FROM app.inventory_balances b
   WHERE b.variant_id = v.id
) s ON true
WHERE v.online_visible
  AND p.status = 'active'
  AND p.published_at IS NOT NULL;

-- ---------------------------------------------------------------------
-- 2. `returned` es una sala de espera: se entra desde `sold`, se sale a un
--    destino de la inspección.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.assert_serial_unit_status_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
BEGIN
  IF NEW.status = 'returned' AND OLD.status <> 'sold' THEN
    RAISE EXCEPTION 'Una unidad serializada solo pasa a returned desde sold (estado actual: %)', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'returned'
     AND NEW.status NOT IN ('available', 'quarantine', 'damaged', 'refurbished') THEN
    RAISE EXCEPTION 'Una unidad serializada devuelta solo sale de returned hacia available, quarantine, damaged o refurbished (destino pedido: %)', NEW.status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app.assert_serial_unit_status_transition() FROM PUBLIC;

CREATE TRIGGER trg_serial_unit_status_transition
  BEFORE UPDATE OF status ON app.serialized_units
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION app.assert_serial_unit_status_transition();

-- ---------------------------------------------------------------------
-- 3. Un lote que no se vende no recibe la mercadería de una anulación.
--    SECURITY DEFINER: el estado del lote se lee sin importar lo que RLS le
--    deje ver a quien anula (el vendedor no lee lotes). Falla cerrado.
-- ---------------------------------------------------------------------
CREATE FUNCTION app.assert_reversal_lot_returnable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp AS $$
DECLARE
  v_status app.lot_status;
BEGIN
  SELECT l.status INTO v_status
    FROM app.inventory_lots l
   WHERE l.id = NEW.lot_id
     AND l.tenant_id = NEW.tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El lote de la devolución no existe en el tenant del movimiento'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_status IN ('quarantine', 'damaged', 'depleted') THEN
    RAISE EXCEPTION 'El lote % está en estado %: no recibe mercadería devuelta', NEW.lot_id, v_status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION app.assert_reversal_lot_returnable() FROM PUBLIC;

CREATE TRIGGER trg_movement_reversal_lot_returnable
  BEFORE INSERT ON app.inventory_movements
  FOR EACH ROW
  WHEN (NEW.reverses_movement_id IS NOT NULL)
  EXECUTE FUNCTION app.assert_reversal_lot_returnable();

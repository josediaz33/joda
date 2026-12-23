-- =====================================================================
-- invariants.sql — cada prueba INTENTA una operación inválida y espera
-- que la base la rechace. Un invariante que nunca se probó es una creencia.
-- Se ejecuta después de smoke_business_flow.sql.
-- =====================================================================
SET search_path = app, public;

CREATE TEMP TABLE results (n int, nombre text, esperado text, resultado text);

CREATE OR REPLACE FUNCTION pg_temp.expect_fail(
  p_n int, p_nombre text, p_sql text
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
    INSERT INTO results VALUES (p_n, p_nombre, 'rechazo', 'FALLO — fue aceptado');
  EXCEPTION WHEN others THEN
    INSERT INTO results VALUES (p_n, p_nombre, 'rechazo',
      'OK — ' || left(replace(SQLERRM, E'\n', ' '), 62));
  END;
END $$;

-- WP-B08: a diferencia de expect_fail (que INTENTA algo inválido y espera
-- el rechazo), esto verifica una PROPIEDAD del esquema directamente — no
-- hay ninguna operación que "intentar". Misma tabla `results`, mismo
-- conteo, para no duplicar el mecanismo de reporte.
CREATE OR REPLACE FUNCTION pg_temp.expect_true(
  p_n int, p_nombre text, p_condition boolean
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_condition THEN
    INSERT INTO results VALUES (p_n, p_nombre, 'verdadero', 'OK — condición cumplida');
  ELSE
    INSERT INTO results VALUES (p_n, p_nombre, 'verdadero', 'FALLO — condición no se cumplió');
  END IF;
END $$;

-- WP-B09: como expect_fail, pero el rechazo solo cuenta si su mensaje
-- coincide con `p_pattern` (LIKE). Cuando varios triggers pueden rechazar
-- la misma operación, "hubo un error" no prueba que el que se quería
-- probar haya funcionado: es exactamente como `trg_movement_uom` enmascaró
-- la falla abierta de `assert_sealed_lot_not_open` desde WP-B01.
CREATE OR REPLACE FUNCTION pg_temp.expect_fail_like(
  p_n int, p_nombre text, p_sql text, p_pattern text
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
    INSERT INTO results VALUES (p_n, p_nombre, 'rechazo', 'FALLO — fue aceptado');
  EXCEPTION WHEN others THEN
    IF SQLERRM LIKE p_pattern THEN
      INSERT INTO results VALUES (p_n, p_nombre, 'rechazo',
        'OK — ' || left(replace(SQLERRM, E'\n', ' '), 62));
    ELSE
      INSERT INTO results VALUES (p_n, p_nombre, 'rechazo',
        'FALLO — rechazado por otro motivo: ' || left(replace(SQLERRM, E'\n', ' '), 900));
    END IF;
  END;
END $$;

-- 1 ─ El ledger no se edita
SELECT pg_temp.expect_fail(1, 'UPDATE sobre inventory_movements',
  $$UPDATE app.inventory_movements SET qty = 999 WHERE id = 1$$);

-- 2 ─ El ledger no se borra
SELECT pg_temp.expect_fail(2, 'DELETE sobre inventory_movements',
  $$DELETE FROM app.inventory_movements WHERE id = 1$$);

-- 3 ─ No se puede vender lo que no hay (sobreventa)
SELECT pg_temp.expect_fail(3, 'Sobreventa: 200 ml de un lote con 114,65',
  $$INSERT INTO app.inventory_movements
      (tenant_id, lot_id, variant_id, qty, uom, movement_type)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '99999999-0000-0000-0000-000000000002',
            '55555555-0000-0000-0000-000000000002', -200, 'ml', 'sale')$$);

-- 4 ─ Signo incoherente con el tipo de movimiento
SELECT pg_temp.expect_fail(4, 'Venta con cantidad positiva',
  $$INSERT INTO app.inventory_movements
      (tenant_id, lot_id, variant_id, qty, uom, movement_type)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '99999999-0000-0000-0000-000000000002',
            '55555555-0000-0000-0000-000000000002', 5, 'ml', 'sale')$$);

-- 5 ─ Unidad de medida incompatible con el lote
SELECT pg_temp.expect_fail(5, 'Movimiento en unidades sobre lote en ml',
  $$INSERT INTO app.inventory_movements
      (tenant_id, lot_id, variant_id, qty, uom, movement_type)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '99999999-0000-0000-0000-000000000002',
            '55555555-0000-0000-0000-000000000002', -1, 'unit', 'sale')$$);

-- 6 ─ Un frasco abierto para decantar no se vende sellado
SELECT pg_temp.expect_fail(6, 'Venta de sellado desde lote abierto',
  $$INSERT INTO app.inventory_movements
      (tenant_id, lot_id, variant_id, qty, uom, movement_type)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '99999999-0000-0000-0000-000000000001',
            '55555555-0000-0000-0000-000000000001', -1, 'unit', 'sale')$$);

-- 7 ─ Asiento descuadrado (se detecta al COMMIT, no antes)
SELECT pg_temp.expect_fail(7, 'Asiento con debe <> haber',
  $$DO $x$
    BEGIN
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-0000000000ff',
              '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 99, current_date,
              'draft', 'Asiento descuadrado a propósito');
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-0000000000ff', id, 100000, 0
        FROM app.chart_of_accounts WHERE code = '1.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-0000000000ff', id, 0, 70000
        FROM app.chart_of_accounts WHERE code = '4.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      SET CONSTRAINTS app.trg_journal_balanced IMMEDIATE;
    END $x$
  $$);

-- 8 ─ Una línea contable no puede ser débito y crédito a la vez
-- Sobre un BORRADOR (WP-B14): desde 0020 una línea nueva en el asiento
-- contabilizado del smoke la rechaza el guard antes de que el CHECK llegue
-- a evaluarse, y este invariante probaría otra cosa. Por eso además exige
-- el nombre del CHECK en el mensaje.
SELECT pg_temp.expect_fail_like(8, 'Línea con debe y haber simultáneos',
  $$DO $x$
    BEGIN
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-000000000008',
              '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 88, current_date,
              'draft', 'Borrador para el invariante 8');
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-000000000008', id, 5000, 5000
        FROM app.chart_of_accounts WHERE code = '1.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
    END $x$
  $$,
  '%line_is_debit_xor_credit%');

-- 9 ─ Un asiento contabilizado no se modifica
SELECT pg_temp.expect_fail(9, 'Editar línea de asiento ya contabilizado',
  $$UPDATE app.journal_lines SET debit_pyg = 1
     WHERE entry_id = 'f0000000-0000-0000-0000-000000000001'$$);

-- 10 ─ Webhook de pago duplicado (Bancard reintenta)
SELECT pg_temp.expect_fail(10, 'Evento de pago repetido',
  $$INSERT INTO app.payment_events
      (tenant_id, provider, external_event_id, payload)
    VALUES ('11111111-1111-1111-1111-111111111111', 'bancard', 'EVT-889231-01',
            '{"replay":true}')$$);

-- 11 ─ Coherencia de vertical: un reloj no puede tener detalles de perfume
SELECT pg_temp.expect_fail(11, 'perfume_details sobre un producto watch',
  $$DO $x$
    BEGIN
      INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
      VALUES ('44444444-0000-0000-0000-00000000bbbb',
              '11111111-1111-1111-1111-111111111111', 'watch', 'seiko-skx', 'Seiko SKX', 'draft');
      INSERT INTO app.perfume_details
        (tenant_id, product_id, concentration, nominal_volume_ml, olfactory_family)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '44444444-0000-0000-0000-00000000bbbb', 'edp', 100, 'Acuática');
    END $x$
  $$);

-- 12 ─ Una seña no puede aplicarse por más de lo recibido
SELECT pg_temp.expect_fail(12, 'Seña sobre-aplicada',
  $$DO $x$
    BEGIN
      INSERT INTO app.customer_deposits
        (id, tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('ab000000-0000-0000-0000-000000000001',
              '11111111-1111-1111-1111-111111111111',
              'aaaaaaaa-0000-0000-0000-000000000001', 500000, 800000);
    END $x$
  $$);

-- 13 ─ Las capas de costo tienen que cuadrar con el costo del movimiento
SELECT pg_temp.expect_fail(13, 'Asignación de costo que no cuadra',
  $$DO $x$
    DECLARE v_mov bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', -1, 'ml', 'sale', 11972)
      RETURNING id INTO v_mov;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111',
              v_mov, '99999999-0000-0000-0000-000000000002', 1, 5000, 5000);
      SET CONSTRAINTS app.trg_cost_allocation_matches IMMEDIATE;
    END $x$
  $$);

-- 14 ─ Una nota de crédito sin documento de referencia
SELECT pg_temp.expect_fail(14, 'Nota de crédito huérfana',
  $$INSERT INTO app.fiscal_documents (tenant_id, doc_type, status, total_pyg)
    VALUES ('11111111-1111-1111-1111-111111111111', 'nota_credito', 'draft', 0)$$);

-- 15 ─ Un documento fiscal aprobado sin CDC
SELECT pg_temp.expect_fail(15, 'Documento aprobado sin CDC',
  $$INSERT INTO app.fiscal_documents (tenant_id, doc_type, status, total_pyg)
    VALUES ('11111111-1111-1111-1111-111111111111', 'factura', 'approved', 0)$$);

-- 16 ─ Total de pedido incoherente con sus componentes
SELECT pg_temp.expect_fail(16, 'Total de pedido que no cierra',
  $$INSERT INTO app.sale_orders
      (tenant_id, channel_id, code, subtotal_pyg, discount_pyg, shipping_pyg, total_pyg)
    VALUES ('11111111-1111-1111-1111-111111111111',
            'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-BAD',
            100000, 0, 0, 999999)$$);

-- 17 ─ Variante bajo pedido sin granel de origen
SELECT pg_temp.expect_fail(17, 'made_to_order sin source_variant_id',
  $$INSERT INTO app.product_variants
      (tenant_id, product_id, sku, variant_type, uom, size_ml, price_pyg, production_mode)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '44444444-4444-4444-4444-444444444444', 'LAY-DEC-5-BAD',
            'decant', 'ml', 5, 140000, 'made_to_order')$$);

-- 18 ─ Auditoría inmutable
SELECT pg_temp.expect_fail(18, 'DELETE sobre audit_log',
  $$DO $x$
    BEGIN
      INSERT INTO app.audit_log (tenant_id, audience, action, entity)
      VALUES ('11111111-1111-1111-1111-111111111111', 'staff', 'test', 'x');
      DELETE FROM app.audit_log WHERE action = 'test';
    END $x$
  $$);

-- 19 ─ Una sesión de personal revocada siempre lleva su motivo (WP-C03)
SELECT pg_temp.expect_fail(19, 'staff_sessions con revoked_at sin revoked_reason',
  $$INSERT INTO app.staff_sessions (tenant_id, staff_user_id, expires_at, revoked_at)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '22222222-2222-2222-2222-222222222222',
            now() + interval '8 hours', now())$$);

-- 20 ─ ... y viceversa: un motivo sin revoked_at tampoco entra (WP-C03)
SELECT pg_temp.expect_fail(20, 'staff_sessions con revoked_reason sin revoked_at',
  $$INSERT INTO app.staff_sessions (tenant_id, staff_user_id, expires_at, revoked_reason)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '22222222-2222-2222-2222-222222222222',
            now() + interval '8 hours', 'logout')$$);

-- 21 ─ Un usuario no puede quedar "inscripto" en MFA sin secreto guardado
-- (WP-C04). El fixture de smoke_business_flow.sql ya deja a este staff_user
-- con mfa_enrolled = true y un mfa_secret_encrypted no nulo — el ataque es
-- borrarle el secreto sin des-inscribirlo.
SELECT pg_temp.expect_fail(21, 'staff_users con mfa_enrolled = true y mfa_secret_encrypted NULL',
  $$UPDATE app.staff_users
       SET mfa_secret_encrypted = NULL
     WHERE id = '22222222-2222-2222-2222-222222222222'$$);

-- 22 ─ Toda tabla de app.* tiene RLS habilitado, salvo las dos excepciones
-- documentadas (WP-B08, packages/db/migrations/0014_rls_sweep.sql). Motivado
-- por el hallazgo de la revisión cruzada de WP-C09: product_media no tenía
-- tenant_id, quedó fuera del aislamiento por RLS durante todo ese WP, y
-- nadie lo notó hasta la revisión — esto es lo que hace que no se repita
-- por olvido. `tenants`/`permissions` son las únicas dos justificadas por
-- escrito (ver el encabezado de esa migración); una tabla nueva sin RLS y
-- sin agregarse a esa lista hace fallar esto, a propósito.
SELECT pg_temp.expect_true(22,
  'Toda tabla de app.* tiene RLS, salvo tenants/permissions (justificadas)',
  NOT EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'app'
       AND c.relkind = 'r'
       AND NOT c.relrowsecurity
       AND c.relname NOT IN ('tenants', 'permissions')
  ));

-- 23 ─ Toda tabla de app.* con RLS tiene una política `tenant_isolation`
-- declarada AS RESTRICTIVE, salvo las mismas dos excepciones del 22 (WP-B10,
-- packages/db/migrations/0016_rls_tenant_isolation_restrictive.sql). Las
-- permisivas `tenant_access*` de esa migración son `USING (true)`: seguras
-- SOLO porque la restrictiva las recorta con AND. Una tabla nueva que copie
-- la permisiva sin la restrictiva — o una `tenant_isolation` creada
-- PERMISSIVE, el default de Postgres, que es exactamente el defecto que
-- corrigió B10 — queda abierta, y esto falla a propósito.
SELECT pg_temp.expect_true(23,
  'Toda tabla de app.* con RLS tiene tenant_isolation RESTRICTIVE, salvo tenants/permissions',
  NOT EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'app'
       AND c.relkind = 'r'
       AND c.relrowsecurity
       AND c.relname NOT IN ('tenants', 'permissions')
       AND NOT EXISTS (
         SELECT 1
           FROM pg_policy p
          WHERE p.polrelid = c.oid
            AND p.polname = 'tenant_isolation'
            AND NOT p.polpermissive
            AND p.polcmd = '*')
  ));

-- 24 ─ Una línea contable no puede quedar en un tenant distinto del de su
-- asiento (WP-B10, 0017_guard_posted_journal_fail_closed.sql). Con
-- SECURITY DEFINER, guard_posted_journal ve asientos de todos los tenants y
-- la FK entry_id no evalúa RLS: el tenant se verifica explícitamente. Sobre
-- un asiento en BORRADOR, para que el rechazo no venga de la regla de
-- asiento contabilizado.
SELECT pg_temp.expect_fail(24, 'Línea de asiento movida a otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('24242424-0000-0000-0000-000000000024', 'tenant-inv-24', 'Inv 24 SA', 'Inv 24');
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-000000000024',
              '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 98, current_date,
              'draft', 'Borrador para el invariante 24');
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-000000000024', id, 1000, 0
        FROM app.chart_of_accounts WHERE code = '1.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      -- Segunda línea para que el borrador cuadre: si el guard no rechazara,
      -- el fallo tiene que verse como FALLO de este invariante, no como un
      -- asiento descuadrado al COMMIT de todo el script.
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-000000000024', id, 0, 1000
        FROM app.chart_of_accounts WHERE code = '4.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      UPDATE app.journal_lines SET tenant_id = '24242424-0000-0000-0000-000000000024'
       WHERE entry_id = 'f0000000-0000-0000-0000-000000000024';
    END $x$
  $$);

-- 25 ─ El guard de asiento contabilizado FALLA CERRADO (WP-B10, 0017): si no
-- encuentra el asiento de la línea, rechaza — nunca compara contra un NULL.
-- Borrar el asiento contabilizado del smoke borra sus líneas por cascada,
-- con el asiento ya inexistente: antes de 0017 eso daba v_status NULL y
-- pasaba (el asiento contabilizado desaparecía entero).
SELECT pg_temp.expect_fail(25, 'Borrar un asiento contabilizado (cascada a sus líneas)',
  $$DELETE FROM app.journal_entries WHERE id = 'f0000000-0000-0000-0000-000000000001'$$);

-- 26 ─ Una línea no se saca de un asiento contabilizado (WP-B10, 0017). La
-- versión de 0009 miraba solo el asiento de NEW en un UPDATE: mover la
-- línea a un borrador pasaba.
SELECT pg_temp.expect_fail(26, 'Mover una línea fuera de un asiento contabilizado',
  $$DO $x$
    BEGIN
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-000000000026',
              '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 97, current_date,
              'draft', 'Borrador para el invariante 26');
      UPDATE app.journal_lines SET entry_id = 'f0000000-0000-0000-0000-000000000026'
       WHERE entry_id = 'f0000000-0000-0000-0000-000000000001';
    END $x$
  $$);

-- 27 ─ Una línea nueva no se cuelga de un asiento de otro tenant (WP-B10,
-- 0017). La FK entry_id no evalúa RLS y el trigger de 0009 no cubría
-- INSERT: una línea del tenant B apuntando a un asiento del tenant A
-- pasaba. Mismo rechazo que un asiento inexistente.
SELECT pg_temp.expect_fail(27, 'Línea nueva de un tenant sobre el asiento de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('27272727-0000-0000-0000-000000000027', 'tenant-inv-27', 'Inv 27 SA', 'Inv 27');
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '27272727-0000-0000-0000-000000000027', 'f0000000-0000-0000-0000-000000000001', id, 1000, 0
        FROM app.chart_of_accounts WHERE code = '1.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      -- Par compensado: sin el guard, el fallo tiene que verse como FALLO
      -- de este invariante, no como un asiento descuadrado al COMMIT.
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '27272727-0000-0000-0000-000000000027', 'f0000000-0000-0000-0000-000000000001', id, 0, 1000
        FROM app.chart_of_accounts WHERE code = '4.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
    END $x$
  $$);

-- ─────────────────────────────────────────────────────────────────────
-- WP-B09 (0018_invariant_triggers_security_definer.sql): funciones de
-- disparador SECURITY DEFINER, que fallan cerrado y verifican el tenant.
-- ─────────────────────────────────────────────────────────────────────

-- 28 ─ Toda función de disparador de app.* fija `search_path = app,
-- pg_temp`. Sin search_path propio, la función resuelve nombres con el de
-- quien la dispara (hallazgo de WP-C10: `joda_api` no tiene `app` en el
-- suyo) y, si es SECURITY DEFINER, busca primero en `pg_temp`, donde quien
-- la dispara puede sombrear una tabla.
SELECT pg_temp.expect_true(28,
  'Toda función de disparador de app.* tiene search_path = app, pg_temp',
  NOT EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'app'
       AND p.prorettype = 'trigger'::regtype
       AND NOT ('search_path=app, pg_temp' = ANY (COALESCE(p.proconfig, '{}')))
  ));

-- 29 ─ Toda función de disparador de app.* es SECURITY DEFINER, salvo las
-- que no leen ninguna tabla (`guard_po_no_return_to_draft`, WP-B11,
-- `guard_system_roles`, WP-B11c, `guard_so_no_return_to_draft`, WP-B11d, y
-- `guard_po_line_no_reparent`, 0036, `guard_receipt_draft_only`, 0050, y `guard_scenario_conversion_write_once`, 0052: leen solo OLD y NEW). Una función de
-- invariante SECURITY INVOKER lee con
-- los permisos de quien dispara el trigger: si RLS le oculta la fila, decide
-- sobre un NULL (el defecto de B10 y de B09). Una función nueva que lea
-- tablas y no esté en esta lista hace fallar esto.
SELECT pg_temp.expect_true(29,
  'Toda función de disparador de app.* es SECURITY DEFINER, salvo set_updated_at/guard_append_only/guard_po_no_return_to_draft/guard_system_roles/guard_so_no_return_to_draft/guard_po_line_no_reparent/guard_receipt_draft_only/guard_scenario_conversion_write_once',
  NOT EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'app'
       AND p.prorettype = 'trigger'::regtype
       AND NOT p.prosecdef
       AND p.proname NOT IN ('set_updated_at', 'guard_append_only',
                             'guard_po_no_return_to_draft', 'guard_system_roles',
                             'guard_so_no_return_to_draft', 'guard_po_line_no_reparent',
                             'guard_receipt_draft_only', 'guard_scenario_conversion_write_once')
  ));

-- 30 ─ El dueño de toda función SECURITY DEFINER de app.* elude RLS. Una
-- SECURITY DEFINER corre como su dueño; si el dueño no es superusuario ni
-- BYPASSRLS, FORCE ROW LEVEL SECURITY lo filtra igual que a `joda_api`, y
-- las funciones de invariantes vuelven a decidir sobre lo que RLS les deja
-- ver. Depende del rol que corre las migraciones en cada entorno.
SELECT pg_temp.expect_true(30,
  'El dueño de toda función SECURITY DEFINER de app.* elude RLS',
  NOT EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      JOIN pg_roles r     ON r.oid = p.proowner
     WHERE n.nspname = 'app'
       AND p.prosecdef
       AND NOT (r.rolsuper OR r.rolbypassrls)
  ));

-- 31 ─ El lote de un movimiento es del tenant del movimiento. Con
-- SECURITY DEFINER el trigger ve lotes de todos los tenants y la FK lot_id
-- no evalúa RLS: sin esta verificación, un movimiento del tenant B movía
-- el saldo de un lote del tenant A.
SELECT pg_temp.expect_fail_like(31, 'Movimiento de un tenant sobre el lote de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('31313131-0000-0000-0000-000000000031', 'tenant-inv-31', 'Inv 31 SA', 'Inv 31');
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('31313131-0000-0000-0000-000000000031',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', 1, 'ml', 'adjustment');
    END $x$
  $$,
  'Lote % no encontrado en el tenant del movimiento%');

-- 32 ─ La variante de un movimiento es del tenant del movimiento. Lote
-- propio, variante ajena: `trg_movement_uom` pasa, y lo que rechaza es
-- `assert_sealed_lot_not_open`, que decide sobre el tipo de la variante.
SELECT pg_temp.expect_fail_like(32, 'Movimiento con la variante de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('32323232-0000-0000-0000-000000000032', 'tenant-inv-32', 'Inv 32 SA', 'Inv 32');
      INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
      VALUES ('32323232-0000-0000-0000-0000000000a1',
              '32323232-0000-0000-0000-000000000032', 'accessory', 'inv-32', 'Inv 32', 'draft');
      INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg)
      VALUES ('32323232-0000-0000-0000-0000000000b1',
              '32323232-0000-0000-0000-000000000032',
              '32323232-0000-0000-0000-0000000000a1', 'INV-32', 'bulk', 'ml', 0);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000002',
              '32323232-0000-0000-0000-0000000000b1', 1, 'ml', 'adjustment');
    END $x$
  $$,
  'Variante % no encontrada en el tenant del movimiento%');

-- 33 ─ La proyección de saldo verifica el tenant POR SÍ SOLA. Se
-- deshabilitan los dos BEFORE INSERT que hoy rechazan antes, para que lo
-- único que pueda frenar el movimiento sea `project_lot_balance`: ningún
-- trigger puede depender de que otro haya corrido antes. El DISABLE se
-- revierte con el resto del bloque cuando el rechazo aborta la
-- subtransacción. Desde 0023 (WP-B08c) la FK compuesta de lote también
-- rechaza el cruce, y corre antes (los triggers AFTER van en orden
-- alfabético y los de FK empiezan con "RI_"): se deshabilitan todos y se
-- rehabilita solo el que se prueba.
SELECT pg_temp.expect_fail_like(33, 'project_lot_balance sola: saldo de un lote de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('33333333-0000-0000-0000-000000000033', 'tenant-inv-33', 'Inv 33 SA', 'Inv 33');
      ALTER TABLE app.inventory_movements DISABLE TRIGGER ALL;
      ALTER TABLE app.inventory_movements ENABLE TRIGGER trg_project_balance;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('33333333-0000-0000-0000-000000000033',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', 1, 'ml', 'adjustment');
      ALTER TABLE app.inventory_movements ENABLE TRIGGER ALL;
    END $x$
  $$,
  'No existe fila de saldo para el lote % en el tenant del movimiento');

-- 34 ─ LA TRAMPA DE B09: `assert_sealed_lot_not_open` falla cerrado POR SÍ
-- SOLO, sin `trg_movement_uom` delante (que desde WP-B01 enmascaraba su
-- falla abierta) ni `trg_project_balance` detrás. Una venta del lote de
-- granel de OTRO tenant: sin la verificación de tenant, el lote es granel
-- (no sellado) y el trigger la dejaba pasar.
SELECT pg_temp.expect_fail_like(34, 'assert_sealed_lot_not_open solo: venta sobre el lote de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('34343434-0000-0000-0000-000000000034', 'tenant-inv-34', 'Inv 34 SA', 'Inv 34');
      ALTER TABLE app.inventory_movements DISABLE TRIGGER trg_movement_uom;
      ALTER TABLE app.inventory_movements DISABLE TRIGGER trg_project_balance;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('34343434-0000-0000-0000-000000000034',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', -1, 'ml', 'sale');
      ALTER TABLE app.inventory_movements ENABLE TRIGGER trg_movement_uom;
      ALTER TABLE app.inventory_movements ENABLE TRIGGER trg_project_balance;
    END $x$
  $$,
  'Lote % no encontrado en el tenant del movimiento%');

-- 35 ─ El movimiento de una capa de costo es del tenant de la capa. La
-- capa es del tenant 35, con un lote propio del 35, colgada de un
-- movimiento del tenant real; los importes cuadran, así que lo único que
-- puede rechazarla es la verificación de tenant del movimiento.
-- Desde 0023 (WP-B08c) la FK compuesta rechaza el cruce al insertar la
-- capa, antes que este trigger diferido: se deshabilitan las FKs de la
-- tabla para probar la función sola.
SELECT pg_temp.expect_fail_like(35, 'Capa de costo de un tenant sobre el movimiento de otro',
  $$DO $x$
    DECLARE v_mov bigint;
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('35353535-0000-0000-0000-000000000035', 'tenant-inv-35', 'Inv 35 SA', 'Inv 35');
      INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
      VALUES ('35353535-0000-0000-0000-0000000000a1',
              '35353535-0000-0000-0000-000000000035', 'accessory', 'inv-35', 'Inv 35', 'draft');
      INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg)
      VALUES ('35353535-0000-0000-0000-0000000000b1',
              '35353535-0000-0000-0000-000000000035',
              '35353535-0000-0000-0000-0000000000a1', 'INV-35', 'unit', 'unit', 0);
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('35353535-0000-0000-0000-0000000000c1',
              '35353535-0000-0000-0000-000000000035',
              '35353535-0000-0000-0000-0000000000b1', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', -1, 'ml', 'sale', 11972)
      RETURNING id INTO v_mov;
      ALTER TABLE app.movement_cost_allocations DISABLE TRIGGER ALL;
      ALTER TABLE app.movement_cost_allocations ENABLE TRIGGER trg_cost_allocation_matches;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('35353535-0000-0000-0000-000000000035',
              v_mov, '35353535-0000-0000-0000-0000000000c1', 1, 11972, 11972);
      SET CONSTRAINTS app.trg_cost_allocation_matches IMMEDIATE;
    END $x$
  $$,
  'Movimiento % no encontrado en el tenant de la capa de costo%');

-- 36 ─ El lote de una capa de costo es del tenant de la capa. Capa y
-- movimiento del tenant real, lote ajeno; los importes cuadran.
-- Desde 0023 (WP-B08c) la FK compuesta rechaza el cruce al insertar la
-- capa, antes que este trigger diferido: se deshabilitan las FKs de la
-- tabla para probar la función sola.
SELECT pg_temp.expect_fail_like(36, 'Capa de costo sobre el lote de otro tenant',
  $$DO $x$
    DECLARE v_mov bigint;
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('36363636-0000-0000-0000-000000000036', 'tenant-inv-36', 'Inv 36 SA', 'Inv 36');
      INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
      VALUES ('36363636-0000-0000-0000-0000000000a1',
              '36363636-0000-0000-0000-000000000036', 'accessory', 'inv-36', 'Inv 36', 'draft');
      INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg)
      VALUES ('36363636-0000-0000-0000-0000000000b1',
              '36363636-0000-0000-0000-000000000036',
              '36363636-0000-0000-0000-0000000000a1', 'INV-36', 'unit', 'unit', 0);
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('36363636-0000-0000-0000-0000000000c1',
              '36363636-0000-0000-0000-000000000036',
              '36363636-0000-0000-0000-0000000000b1', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', -1, 'ml', 'sale', 11972)
      RETURNING id INTO v_mov;
      ALTER TABLE app.movement_cost_allocations DISABLE TRIGGER ALL;
      ALTER TABLE app.movement_cost_allocations ENABLE TRIGGER trg_cost_allocation_matches;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111',
              v_mov, '36363636-0000-0000-0000-0000000000c1', 1, 11972, 11972);
      SET CONSTRAINTS app.trg_cost_allocation_matches IMMEDIATE;
    END $x$
  $$,
  'Lote % no encontrado en el tenant de la capa de costo%');

-- 37 ─ Mover una línea de un borrador a otro verifica el cuadre de LOS DOS
-- asientos. `assert_entry_balanced` (0007) miraba solo el asiento de NEW.
-- Secuencia: A cuadra y se verifica; B nace con solo el debe; se mueve el
-- haber de A a B. B queda cuadrado, A descuadrado — y el único evento que
-- nombra a A es el UPDATE, por su OLD.
SELECT pg_temp.expect_fail_like(37, 'Mover una línea entre borradores descuadra el de origen',
  $$DO $x$
    DECLARE v_credit_line bigint;
    BEGIN
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-00000000037a',
              '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 96, current_date,
              'draft', 'Borrador A del invariante 37'),
             ('f0000000-0000-0000-0000-00000000037b',
              '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 95, current_date,
              'draft', 'Borrador B del invariante 37');
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-00000000037a',
             id, 1000, 0
        FROM app.chart_of_accounts WHERE code = '1.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-00000000037a',
             id, 0, 1000
        FROM app.chart_of_accounts WHERE code = '4.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111'
      RETURNING id INTO v_credit_line;
      SET CONSTRAINTS app.trg_journal_balanced IMMEDIATE;
      SET CONSTRAINTS app.trg_journal_balanced DEFERRED;
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-00000000037b',
             id, 1000, 0
        FROM app.chart_of_accounts WHERE code = '1.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      UPDATE app.journal_lines SET entry_id = 'f0000000-0000-0000-0000-00000000037b'
       WHERE id = v_credit_line;
      SET CONSTRAINTS app.trg_journal_balanced IMMEDIATE;
    END $x$
  $$,
  'Asiento f0000000-0000-0000-0000-00000000037a descuadrado%');

-- 38 ─ RN-LOT-03 no se elude declarando otra variante. Hallazgo de la
-- revisión cruzada de B09: el trigger decidía con `NEW.variant_id`, que
-- pone quien inserta. Un sellado en `open_for_decant` que conserva saldo:
-- la venta que declara la variante de GRANEL pasaba. El lote tiene saldo,
-- así que el único que puede rechazarla es el guard del frasco abierto.
-- (Desde WP-C11 la apertura nunca deja saldo, y un sellado abierto es de
-- una sola unidad — el 79 —; este lote sale de un UPDATE manual del estado
-- sin la salida de la unidad. El guard tiene que rechazar igual, por sí
-- solo: no depende de que la apertura se haya hecho bien.)
SELECT pg_temp.expect_fail_like(38, 'Venta de un sellado abierto declarando la variante de granel',
  $$DO $x$
    BEGIN
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000038',
              '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-000000000001', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000038',
              '55555555-0000-0000-0000-000000000001', 1, 'unit', 'purchase_receipt');
      UPDATE app.inventory_lots SET status = 'open_for_decant'
       WHERE id = '99999999-0000-0000-0000-000000000038';
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000038',
              '55555555-0000-0000-0000-000000000002', -1, 'unit', 'sale');
    END $x$
  $$,
  'El lote 99999999-0000-0000-0000-000000000038 está abierto para decantar%');

-- 39 ─ Un lote cuya variante es de otro tenant no mueve. Desde 0023
-- (WP-B08c) ese lote ya no se puede crear: la FK compuesta lo rechaza (el
-- 67 y cross_tenant_fks.test.ts lo prueban). Acá se lo fabrica con las
-- FKs deshabilitadas, para probar que el guard del frasco abierto, que
-- busca la variante del lote en el tenant del movimiento, sigue fallando
-- cerrado por sí solo ante un dato corrupto.
SELECT pg_temp.expect_fail_like(39, 'Movimiento sobre un lote cuya variante es de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('39393939-0000-0000-0000-000000000039', 'tenant-inv-39', 'Inv 39 SA', 'Inv 39');
      INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
      VALUES ('39393939-0000-0000-0000-0000000000a1',
              '39393939-0000-0000-0000-000000000039', 'accessory', 'inv-39', 'Inv 39', 'draft');
      INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg)
      VALUES ('39393939-0000-0000-0000-0000000000b1',
              '39393939-0000-0000-0000-000000000039',
              '39393939-0000-0000-0000-0000000000a1', 'INV-39', 'unit', 'unit', 0);
      ALTER TABLE app.inventory_lots DISABLE TRIGGER ALL;
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000039',
              '11111111-1111-1111-1111-111111111111',
              '39393939-0000-0000-0000-0000000000b1', 1, 'unit', 0, 'PYG', 1, 0, 0);
      ALTER TABLE app.inventory_lots ENABLE TRIGGER ALL;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000039',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'adjustment');
    END $x$
  $$,
  'Variante del lote % no encontrada en el tenant del movimiento%');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B13 (0019_has_permission_session_bound.sql): has_permission exige una
-- sesión válida, y ninguna SECURITY DEFINER busca primero en pg_temp.
-- ─────────────────────────────────────────────────────────────────────

-- 40 ─ Toda función SECURITY DEFINER de app.* fija `search_path = app,
-- pg_temp`. Con `app, public` (lo que tenían has_permission y las dos
-- búsquedas de login), `pg_temp` se busca PRIMERO y una tabla temporal
-- sombrea a la real: verificado como `joda_api` en WP-B10 sobre
-- has_permission. El 28 cubre las de disparador; este, todas.
SELECT pg_temp.expect_true(40,
  'Toda función SECURITY DEFINER de app.* tiene search_path = app, pg_temp',
  NOT EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'app'
       AND p.prosecdef
       AND NOT ('search_path=app, pg_temp' = ANY (COALESCE(p.proconfig, '{}')))
  ));

-- 41 a 46 ─ has_permission con el owner del smoke, que TIENE el permiso
-- por rol. Cada bloque fija el contexto como withTenantTx y rechaza con
-- 'concedido' si has_permission da true: en 41–45 ese rechazo es un FALLO
-- (se concedió lo que no debía), así que se busca el rechazo 'denegado'.
-- El 46 es el control positivo, al revés. Las sesiones se crean dentro del
-- bloque y se revierten con él.

-- 41 ─ Sin app.session_id no hay permiso, aunque el user_id tenga el rol.
-- Es exactamente el caso del error de aplicación que fija un user_id.
SELECT pg_temp.expect_fail_like(41, 'has_permission sin app.session_id',
  $$DO $x$
    BEGIN
      PERFORM set_config('app.user_id', '22222222-2222-2222-2222-222222222222', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', '', true);
      IF app.has_permission('accounting.journal:read') THEN
        RAISE EXCEPTION 'concedido';
      END IF;
      RAISE EXCEPTION 'denegado';
    END $x$
  $$,
  'denegado');

-- 42 ─ Una sesión revocada no concede permisos.
SELECT pg_temp.expect_fail_like(42, 'has_permission con una sesión revocada',
  $$DO $x$
    BEGIN
      INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at, revoked_at, revoked_reason)
      VALUES ('5e550000-0000-0000-0000-000000000042', '11111111-1111-1111-1111-111111111111',
              '22222222-2222-2222-2222-222222222222', now() + interval '8 hours', now(), 'logout');
      PERFORM set_config('app.user_id', '22222222-2222-2222-2222-222222222222', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', '5e550000-0000-0000-0000-000000000042', true);
      IF app.has_permission('accounting.journal:read') THEN
        RAISE EXCEPTION 'concedido';
      END IF;
      RAISE EXCEPTION 'denegado';
    END $x$
  $$,
  'denegado');

-- 43 ─ Una sesión vencida no concede permisos.
SELECT pg_temp.expect_fail_like(43, 'has_permission con una sesión vencida',
  $$DO $x$
    BEGIN
      INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at)
      VALUES ('5e550000-0000-0000-0000-000000000043', '11111111-1111-1111-1111-111111111111',
              '22222222-2222-2222-2222-222222222222', now() - interval '1 second');
      PERFORM set_config('app.user_id', '22222222-2222-2222-2222-222222222222', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', '5e550000-0000-0000-0000-000000000043', true);
      IF app.has_permission('accounting.journal:read') THEN
        RAISE EXCEPTION 'concedido';
      END IF;
      RAISE EXCEPTION 'denegado';
    END $x$
  $$,
  'denegado');

-- 44 ─ La sesión de OTRO usuario no concede los permisos de este: el
-- user_id equivocado necesita una sesión viva de ESE usuario, no una
-- cualquiera.
SELECT pg_temp.expect_fail_like(44, 'has_permission con la sesión de otro usuario',
  $$DO $x$
    BEGIN
      INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name)
      VALUES ('22222222-0000-0000-0000-000000000044', '11111111-1111-1111-1111-111111111111',
              'sub-inv-44', 'inv44@joda.test', 'Invariante 44');
      INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at)
      VALUES ('5e550000-0000-0000-0000-000000000044', '11111111-1111-1111-1111-111111111111',
              '22222222-0000-0000-0000-000000000044', now() + interval '8 hours');
      PERFORM set_config('app.user_id', '22222222-2222-2222-2222-222222222222', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', '5e550000-0000-0000-0000-000000000044', true);
      IF app.has_permission('accounting.journal:read') THEN
        RAISE EXCEPTION 'concedido';
      END IF;
      RAISE EXCEPTION 'denegado';
    END $x$
  $$,
  'denegado');

-- 45 ─ Una sesión del usuario en OTRO tenant no concede permisos en este.
-- Desde 0023 (WP-B08c) esa sesión no se puede crear: la FK compuesta
-- staff_user_id → staff_users exige el mismo tenant. Se la fabrica con las
-- FKs deshabilitadas para probar que has_permission sigue verificando el
-- tenant de la sesión por sí sola.
SELECT pg_temp.expect_fail_like(45, 'has_permission con una sesión de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('45454545-0000-0000-0000-000000000045', 'tenant-inv-45', 'Inv 45 SA', 'Inv 45');
      ALTER TABLE app.staff_sessions DISABLE TRIGGER ALL;
      INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at)
      VALUES ('5e550000-0000-0000-0000-000000000045', '45454545-0000-0000-0000-000000000045',
              '22222222-2222-2222-2222-222222222222', now() + interval '8 hours');
      ALTER TABLE app.staff_sessions ENABLE TRIGGER ALL;
      PERFORM set_config('app.user_id', '22222222-2222-2222-2222-222222222222', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', '5e550000-0000-0000-0000-000000000045', true);
      IF app.has_permission('accounting.journal:read') THEN
        RAISE EXCEPTION 'concedido';
      END IF;
      RAISE EXCEPTION 'denegado';
    END $x$
  $$,
  'denegado');

-- 46 ─ Control positivo: sesión viva, del usuario y del tenant → concede.
-- Sin esto, 41–45 pasarían igual con un has_permission que siempre diera
-- false.
SELECT pg_temp.expect_fail_like(46, 'has_permission con una sesión válida (control positivo)',
  $$DO $x$
    BEGIN
      INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at)
      VALUES ('5e550000-0000-0000-0000-000000000046', '11111111-1111-1111-1111-111111111111',
              '22222222-2222-2222-2222-222222222222', now() + interval '8 hours');
      PERFORM set_config('app.user_id', '22222222-2222-2222-2222-222222222222', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', '5e550000-0000-0000-0000-000000000046', true);
      IF app.has_permission('accounting.journal:read') THEN
        RAISE EXCEPTION 'concedido';
      END IF;
      RAISE EXCEPTION 'denegado';
    END $x$
  $$,
  'concedido');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B14 (0020_journal_immutability.sql, RN-CTB-06): inmutabilidad
-- contable completa. `posted` y `reversed` no se tocan; draft → posted;
-- posted → reversed solo con una reversión contabilizada; reversed es
-- terminal.
-- ─────────────────────────────────────────────────────────────────────

-- Asiento contabilizado por el flujo real: nace en borrador, recibe un par
-- de líneas cuadrado y pasa a posted. Si `p_reverses` no es NULL, es la
-- reversión de ese asiento (las líneas van invertidas).
CREATE OR REPLACE FUNCTION pg_temp.post_test_entry(
  p_id uuid, p_entry_no bigint, p_reverses uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO app.journal_entries
    (id, tenant_id, period_id, entry_no, entry_date, status, memo, reverses_id)
  VALUES (p_id, '11111111-1111-1111-1111-111111111111',
          'ffffffff-0000-0000-0000-000000000001', p_entry_no, current_date,
          'draft', 'Asiento de prueba de WP-B14', p_reverses);
  INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
  SELECT '11111111-1111-1111-1111-111111111111', p_id, id,
         CASE WHEN p_reverses IS NULL THEN 1000 ELSE 0 END,
         CASE WHEN p_reverses IS NULL THEN 0 ELSE 1000 END
    FROM app.chart_of_accounts WHERE code = '1.1.01.001'
     AND tenant_id = '11111111-1111-1111-1111-111111111111';
  INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
  SELECT '11111111-1111-1111-1111-111111111111', p_id, id,
         CASE WHEN p_reverses IS NULL THEN 0 ELSE 1000 END,
         CASE WHEN p_reverses IS NULL THEN 1000 ELSE 0 END
    FROM app.chart_of_accounts WHERE code = '4.1.01.001'
     AND tenant_id = '11111111-1111-1111-1111-111111111111';
  UPDATE app.journal_entries SET status = 'posted', posted_at = now() WHERE id = p_id;
END $$;

-- 47 ─ Un asiento contabilizado no recibe líneas nuevas. Hallazgo de la
-- segunda revisión cruzada de B10: el guard de 0017 en INSERT solo miraba
-- el tenant, y un par compensado pasaba (cuadra, nada más lo frenaba).
SELECT pg_temp.expect_fail_like(47, 'Línea nueva (par compensado) en un asiento contabilizado',
  $$DO $x$
    BEGIN
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-000000000001', id, 1000, 0
        FROM app.chart_of_accounts WHERE code = '1.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-000000000001', id, 0, 1000
        FROM app.chart_of_accounts WHERE code = '4.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
    END $x$
  $$,
  'El asiento ya está contabilizado%');

-- 48 ─ posted no vuelve a draft. Verificado en la misma revisión de B10:
-- reabrir, editar y volver a contabilizar no dejaba rastro.
SELECT pg_temp.expect_fail_like(48, 'Reabrir un asiento contabilizado (posted → draft)',
  $$UPDATE app.journal_entries SET status = 'draft'
     WHERE id = 'f0000000-0000-0000-0000-000000000001'$$,
  'El asiento ya está contabilizado%');

-- 49 ─ Un asiento contabilizado no se edita, aunque el estado no cambie.
SELECT pg_temp.expect_fail_like(49, 'Editar el memo de un asiento contabilizado',
  $$UPDATE app.journal_entries SET memo = 'editado'
     WHERE id = 'f0000000-0000-0000-0000-000000000001'$$,
  'El asiento ya está contabilizado%');

-- 50 ─ posted → reversed exige una reversión contabilizada que lo
-- referencie. Sin ninguna reversión, se rechaza.
SELECT pg_temp.expect_fail_like(50, 'Marcar revertido un asiento sin reversión',
  $$UPDATE app.journal_entries SET status = 'reversed'
     WHERE id = 'f0000000-0000-0000-0000-000000000001'$$,
  '%no tiene un asiento de reversión contabilizado%');

-- 51 ─ ... y una reversión todavía en borrador no alcanza.
SELECT pg_temp.expect_fail_like(51, 'Marcar revertido con la reversión todavía en borrador',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000510', 510);
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo, reverses_id)
      VALUES ('f0000000-0000-0000-0000-000000000511', '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 511, current_date, 'draft',
              'Reversión en borrador', 'f0000000-0000-0000-0000-000000000510');
      UPDATE app.journal_entries SET status = 'reversed'
       WHERE id = 'f0000000-0000-0000-0000-000000000510';
    END $x$
  $$,
  '%no tiene un asiento de reversión contabilizado%');

-- 52 ─ Control positivo: el flujo correcto de reversión funciona. Sin
-- esto, 50/51 pasarían igual con un trigger que rechazara toda reversión.
SELECT pg_temp.expect_fail_like(52, 'Reversión por el flujo correcto (control positivo)',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000520', 520);
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000521', 521,
                                      'f0000000-0000-0000-0000-000000000520');
      UPDATE app.journal_entries SET status = 'reversed'
       WHERE id = 'f0000000-0000-0000-0000-000000000520';
      SET CONSTRAINTS app.trg_journal_balanced IMMEDIATE;
      IF (SELECT status FROM app.journal_entries
           WHERE id = 'f0000000-0000-0000-0000-000000000520') = 'reversed' THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
    END $x$
  $$,
  'aceptado');

-- 53 ─ reversed es terminal.
SELECT pg_temp.expect_fail_like(53, 'Sacar un asiento de reversed',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000530', 530);
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000531', 531,
                                      'f0000000-0000-0000-0000-000000000530');
      UPDATE app.journal_entries SET status = 'reversed'
       WHERE id = 'f0000000-0000-0000-0000-000000000530';
      UPDATE app.journal_entries SET status = 'posted'
       WHERE id = 'f0000000-0000-0000-0000-000000000530';
    END $x$
  $$,
  '%está revertido: es definitivo');

-- 54 ─ Las líneas de un asiento revertido tampoco se tocan. 0017 solo
-- bloqueaba 'posted': las de un 'reversed' se editaban como un borrador.
SELECT pg_temp.expect_fail_like(54, 'Editar una línea de un asiento revertido',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000540', 540);
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000541', 541,
                                      'f0000000-0000-0000-0000-000000000540');
      UPDATE app.journal_entries SET status = 'reversed'
       WHERE id = 'f0000000-0000-0000-0000-000000000540';
      UPDATE app.journal_lines SET memo = 'editada'
       WHERE entry_id = 'f0000000-0000-0000-0000-000000000540';
    END $x$
  $$,
  'El asiento ya está contabilizado%');

-- 55 ─ Un asiento nace en borrador.
SELECT pg_temp.expect_fail_like(55, 'Crear un asiento directamente en posted',
  $$INSERT INTO app.journal_entries
      (tenant_id, period_id, entry_no, entry_date, status, memo, posted_at)
    VALUES ('11111111-1111-1111-1111-111111111111',
            'ffffffff-0000-0000-0000-000000000001', 550, current_date,
            'posted', 'Nacido contabilizado', now())$$,
  'Un asiento nace en borrador%');

-- 56 ─ Un borrador no pasa a reversed.
SELECT pg_temp.expect_fail_like(56, 'Borrador directo a reversed',
  $$DO $x$
    BEGIN
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-000000000560', '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 560, current_date, 'draft', 'Borrador 56');
      UPDATE app.journal_entries SET status = 'reversed'
       WHERE id = 'f0000000-0000-0000-0000-000000000560';
    END $x$
  $$,
  'Un borrador no se revierte%');

-- 57 ─ Un asiento contabilizado no se borra, ni siquiera sin líneas (el
-- invariante 25 cubre el que tiene líneas).
SELECT pg_temp.expect_fail_like(57, 'Borrar un asiento contabilizado sin líneas',
  $$DO $x$
    BEGIN
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-000000000570', '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 570, current_date, 'draft', 'Asiento 57');
      UPDATE app.journal_entries SET status = 'posted', posted_at = now()
       WHERE id = 'f0000000-0000-0000-0000-000000000570';
      DELETE FROM app.journal_entries WHERE id = 'f0000000-0000-0000-0000-000000000570';
    END $x$
  $$,
  '%no está en borrador: no se borra, se reversa');

-- 58 ─ Una reversión apunta a un asiento del MISMO tenant. La FK
-- reverses_id no evalúa RLS.
SELECT pg_temp.expect_fail_like(58, 'Reversión de un asiento de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('58585858-0000-0000-0000-000000000058', 'tenant-inv-58', 'Inv 58 SA', 'Inv 58');
      INSERT INTO app.accounting_periods (id, tenant_id, code, starts_on, ends_on)
      VALUES ('58585858-0000-0000-0000-0000000000f1', '58585858-0000-0000-0000-000000000058',
              '2026-09', '2026-09-01', '2026-09-30');
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('58585858-0000-0000-0000-0000000000e1', '58585858-0000-0000-0000-000000000058',
              '58585858-0000-0000-0000-0000000000f1', 1, current_date, 'draft', 'Ajeno');
      UPDATE app.journal_entries SET status = 'posted', posted_at = now()
       WHERE id = '58585858-0000-0000-0000-0000000000e1';
      INSERT INTO app.journal_entries
        (tenant_id, period_id, entry_no, entry_date, status, memo, reverses_id)
      VALUES ('11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 580, current_date, 'draft',
              'Reversión cruzada', '58585858-0000-0000-0000-0000000000e1');
    END $x$
  $$,
  'Asiento a revertir % no encontrado en el tenant del asiento');

-- 59 ─ Solo se revierte un asiento contabilizado.
SELECT pg_temp.expect_fail_like(59, 'Reversión de un borrador',
  $$DO $x$
    BEGIN
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-000000000590', '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 590, current_date, 'draft', 'Borrador 59');
      INSERT INTO app.journal_entries
        (tenant_id, period_id, entry_no, entry_date, status, memo, reverses_id)
      VALUES ('11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 591, current_date, 'draft',
              'Reversión de un borrador', 'f0000000-0000-0000-0000-000000000590');
    END $x$
  $$,
  'Solo se revierte un asiento contabilizado%');

-- 60 ─ El tenant de un asiento no cambia: sus líneas quedarían colgadas de
-- un asiento de otro tenant.
SELECT pg_temp.expect_fail_like(60, 'Mover un borrador a otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('60606060-0000-0000-0000-000000000060', 'tenant-inv-60', 'Inv 60 SA', 'Inv 60');
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-000000000600', '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 600, current_date, 'draft', 'Borrador 60');
      UPDATE app.journal_entries SET tenant_id = '60606060-0000-0000-0000-000000000060'
       WHERE id = 'f0000000-0000-0000-0000-000000000600';
    END $x$
  $$,
  'El tenant de un asiento no cambia');

-- 61 ─ CONSECUENCIA DELIBERADA (0017, escrita en 0020): un borrador con
-- líneas no se borra de un golpe. La cascada borra las líneas con el
-- asiento ya inexistente, y el guard, que falla cerrado, no distingue esa
-- línea huérfana de una colgada de un asiento de otro tenant.
SELECT pg_temp.expect_fail_like(61, 'Borrar de un golpe un borrador con líneas (deliberado)',
  $$DO $x$
    BEGIN
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-000000000610', '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 610, current_date, 'draft', 'Borrador 61');
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-000000000610', id, 1000, 0
        FROM app.chart_of_accounts WHERE code = '1.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      DELETE FROM app.journal_entries WHERE id = 'f0000000-0000-0000-0000-000000000610';
    END $x$
  $$,
  'Asiento % no encontrado en el tenant de la línea%');

-- 62 ─ ... y el camino correcto, primero las líneas y después el asiento,
-- funciona (control positivo del 61).
SELECT pg_temp.expect_fail_like(62, 'Borrar un borrador: primero las líneas, después el asiento',
  $$DO $x$
    BEGIN
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo)
      VALUES ('f0000000-0000-0000-0000-000000000620', '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 620, current_date, 'draft', 'Borrador 62');
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-000000000620', id, 1000, 0
        FROM app.chart_of_accounts WHERE code = '1.1.01.001'
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      DELETE FROM app.journal_lines WHERE entry_id = 'f0000000-0000-0000-0000-000000000620';
      DELETE FROM app.journal_entries WHERE id = 'f0000000-0000-0000-0000-000000000620';
      SET CONSTRAINTS app.trg_journal_balanced IMMEDIATE;
      IF NOT EXISTS (SELECT 1 FROM app.journal_entries
                      WHERE id = 'f0000000-0000-0000-0000-000000000620') THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B12 (0021_app_views_security_invoker.sql): las vistas de app.* se
-- evalúan con los permisos de quien consulta; las de public no.
-- ─────────────────────────────────────────────────────────────────────

-- 63 ─ Toda vista de app.* es security_invoker, sin excepciones desde
-- WP-B12b (0022), y ninguna de public lo es.
-- Una vista de app.* sin security_invoker corre como su dueño, que elude
-- RLS, y le muestra a `joda_api` filas de todos los tenants (demostrado
-- con v_trial_balance en la revisión de B10). Las de public son la
-- excepción deliberada: corren como su dueño para que `joda_readonly` vea
-- el catálogo publicado. "Arreglarlas" dejaría al storefront sin catálogo.
SELECT pg_temp.expect_true(63,
  'Toda vista de app.* es security_invoker; ninguna de public.v_catalog_* lo es',
  NOT EXISTS (
    SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relkind = 'v'
       AND (   (n.nspname = 'app'
                AND NOT ('security_invoker=true' = ANY (COALESCE(c.reloptions, '{}'))))
            OR (n.nspname = 'public' AND c.relname LIKE 'v\_catalog\_%'
                AND 'security_invoker=true' = ANY (COALESCE(c.reloptions, '{}'))))
  ));

-- 64 ─ Revertir un asiento deja el balance como estaba (RN-CTB-06). Hasta
-- 0021, v_trial_balance contaba solo 'posted': el original, ya 'reversed',
-- desaparecía, la reversión quedaba sola, y el saldo de la cuenta cambiaba
-- en el importe invertido en vez de volver al de antes.
SELECT pg_temp.expect_fail_like(64, 'Revertir un asiento deja el balance como estaba',
  $$DO $x$
    DECLARE v_before numeric; v_after numeric;
    BEGIN
      SELECT COALESCE(sum(balance_pyg), 0) INTO v_before
        FROM app.v_trial_balance
       WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND account_code = '1.1.01.001';
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000640', 640);
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000641', 641,
                                      'f0000000-0000-0000-0000-000000000640');
      UPDATE app.journal_entries SET status = 'reversed'
       WHERE id = 'f0000000-0000-0000-0000-000000000640';
      SELECT COALESCE(sum(balance_pyg), 0) INTO v_after
        FROM app.v_trial_balance
       WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND account_code = '1.1.01.001';
      IF v_after = v_before THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'balance cambió: antes=% después=%', v_before, v_after;
    END $x$
  $$,
  'aceptado');

-- 65 ─ Una reversión en un período posterior NO reescribe el período del
-- original. Hallazgo de la revisión cruzada de B12, fijado como
-- comportamiento correcto: el período original conserva el asiento (un
-- período cerrado no se reescribe) y la reversión impacta en el suyo. La
-- compensación vale en el total, no por período. Con el filtro viejo
-- ('posted' solo), el original desaparecía retroactivamente de su período.
SELECT pg_temp.expect_fail_like(65, 'Reversión en otro período: cada asiento queda en el suyo',
  $$DO $x$
    DECLARE v_orig numeric; v_rev numeric;
    BEGIN
      INSERT INTO app.accounting_periods (id, tenant_id, code, starts_on, ends_on)
      VALUES ('ffffffff-0000-0000-0000-000000000065', '11111111-1111-1111-1111-111111111111',
              '2026-10', '2026-10-01', '2026-10-31');
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000650', 650);
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo, reverses_id)
      VALUES ('f0000000-0000-0000-0000-000000000651', '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000065', 651, current_date, 'draft',
              'Reversión en octubre', 'f0000000-0000-0000-0000-000000000650');
      INSERT INTO app.journal_lines (tenant_id, entry_id, account_id, debit_pyg, credit_pyg)
      SELECT '11111111-1111-1111-1111-111111111111', 'f0000000-0000-0000-0000-000000000651', id,
             CASE code WHEN '1.1.01.001' THEN 0 ELSE 1000 END,
             CASE code WHEN '1.1.01.001' THEN 1000 ELSE 0 END
        FROM app.chart_of_accounts WHERE code IN ('1.1.01.001', '4.1.01.001')
         AND tenant_id = '11111111-1111-1111-1111-111111111111';
      UPDATE app.journal_entries SET status = 'posted', posted_at = now()
       WHERE id = 'f0000000-0000-0000-0000-000000000651';
      UPDATE app.journal_entries SET status = 'reversed'
       WHERE id = 'f0000000-0000-0000-0000-000000000650';
      SELECT COALESCE(sum(balance_pyg), 0) INTO v_rev
        FROM app.v_trial_balance
       WHERE period_id = 'ffffffff-0000-0000-0000-000000000065' AND account_code = '1.1.01.001';
      SELECT COALESCE(sum(jl.debit_pyg - jl.credit_pyg), 0) INTO v_orig
        FROM app.journal_lines jl JOIN app.chart_of_accounts c ON c.id = jl.account_id
       WHERE jl.entry_id = 'f0000000-0000-0000-0000-000000000650' AND c.code = '1.1.01.001';
      IF v_orig = 1000 AND v_rev = -1000
         AND EXISTS (SELECT 1 FROM app.v_trial_balance
                      WHERE period_id = 'ffffffff-0000-0000-0000-000000000001'
                        AND account_code = '1.1.01.001') THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'inesperado: original=% reversión en su período=%', v_orig, v_rev;
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B12b (0022_stock_available_invoker.sql): v_catalog_variants calcula
-- la disponibilidad desde su propia fuente, no desde v_stock_available.
-- ─────────────────────────────────────────────────────────────────────

-- 66 ─ La fórmula "saldo − reservas vivas" está escrita dos veces (0022):
-- in_stock de v_catalog_variants coincide con available > 0 de
-- v_stock_available para toda variante publicada. Corre como superusuario,
-- que ve todos los tenants por las dos vistas. El smoke no deja ninguna
-- variante publicada con stock, y "coinciden" sobre un catálogo todo en
-- falso no prueba nada: el bloque le da dos frascos al sellado, compara,
-- los reserva (una reserva viva y una vencida, que no cuenta), y vuelve a
-- comparar. El RAISE final revierte todo.
SELECT pg_temp.expect_fail_like(66,
  'in_stock de v_catalog_variants coincide con v_stock_available',
  $$DO $x$
    DECLARE v_disagree int; v_in_stock_before boolean; v_in_stock_after boolean;
    BEGIN
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000660', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-000000000001', 2, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000660',
              '55555555-0000-0000-0000-000000000001', 2, 'unit', 'purchase_receipt');
      SELECT in_stock INTO v_in_stock_before
        FROM public.v_catalog_variants WHERE id = '55555555-0000-0000-0000-000000000001';
      SELECT count(*) INTO v_disagree
        FROM public.v_catalog_variants c
        LEFT JOIN app.v_stock_available s ON s.variant_id = c.id
       WHERE c.in_stock IS DISTINCT FROM (COALESCE(s.available, 0) > 0);
      -- Una viva de 1 y una vencida de 5: queda 1 disponible solo si las
      -- dos fórmulas ignoran la vencida.
      INSERT INTO app.stock_reservations (tenant_id, variant_id, qty, reason, expires_at) VALUES
        ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-000000000001',
         1, 'manual_hold', now() + interval '1 hour'),
        ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-000000000001',
         5, 'manual_hold', now() - interval '1 hour');
      SELECT v_disagree + count(*) INTO v_disagree
        FROM public.v_catalog_variants c
        LEFT JOIN app.v_stock_available s ON s.variant_id = c.id
       WHERE c.in_stock IS DISTINCT FROM (COALESCE(s.available, 0) > 0);
      SELECT v_in_stock_before AND in_stock INTO v_in_stock_before
        FROM public.v_catalog_variants WHERE id = '55555555-0000-0000-0000-000000000001';
      -- Otra viva de 1: disponible 0, agotado para las dos.
      INSERT INTO app.stock_reservations (tenant_id, variant_id, qty, reason, expires_at) VALUES
        ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-000000000001',
         1, 'manual_hold', now() + interval '1 hour');
      SELECT in_stock INTO v_in_stock_after
        FROM public.v_catalog_variants WHERE id = '55555555-0000-0000-0000-000000000001';
      SELECT v_disagree + count(*) INTO v_disagree
        FROM public.v_catalog_variants c
        LEFT JOIN app.v_stock_available s ON s.variant_id = c.id
       WHERE c.in_stock IS DISTINCT FROM (COALESCE(s.available, 0) > 0);
      IF v_disagree = 0 AND v_in_stock_before AND NOT v_in_stock_after THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'inesperado: desacuerdos=% antes=% después=%',
        v_disagree, v_in_stock_before, v_in_stock_after;
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B08c (0023_cross_tenant_fks.sql): coherencia entre filas
-- relacionadas. FKs con tenant, variante del movimiento = variante del
-- lote, RN-LOT-03 extendida a cualquier movimiento, y un lote sellado
-- abierto es terminal.
-- ─────────────────────────────────────────────────────────────────────

-- 67 ─ Toda FK entre dos tablas con tenant_id verifica el tenant. Para
-- cada FK, su columna de referencia (la primera) tiene que estar en una FK
-- de la misma tabla, al mismo destino, que incluya tenant_id. Así pasan
-- las `(product_id, kind)` de las tablas de detalle, que tienen al lado su
-- `(product_id, tenant_id)`. Una FK nueva de una sola columna lo rompe.
-- El conteo mínimo evita que pase porque la consulta no encuentra nada.
SELECT pg_temp.expect_true(67,
  'Toda FK entre tablas con tenant_id incluye tenant_id',
  NOT EXISTS (
    SELECT 1
      FROM pg_constraint c
      JOIN pg_attribute ct ON ct.attrelid = c.conrelid  AND ct.attname = 'tenant_id'
      JOIN pg_attribute tt ON tt.attrelid = c.confrelid AND tt.attname = 'tenant_id'
     WHERE c.contype = 'f'
       AND c.connamespace = 'app'::regnamespace
       AND c.conkey[1] <> ct.attnum
       AND NOT EXISTS (
         SELECT 1 FROM pg_constraint c2
          WHERE c2.contype = 'f'
            AND c2.conrelid = c.conrelid
            AND c2.confrelid = c.confrelid
            AND c.conkey[1] = ANY (c2.conkey)
            AND ct.attnum = ANY (c2.conkey))
  )
  AND (SELECT count(*) FROM pg_constraint c
         JOIN pg_attribute ct ON ct.attrelid = c.conrelid AND ct.attname = 'tenant_id'
        WHERE c.contype = 'f' AND c.connamespace = 'app'::regnamespace
          AND ct.attnum = ANY (c.conkey) AND cardinality(c.conkey) > 1) >= 103);

-- 68 ─ La variante de un movimiento es la de su lote. Fue la puerta del
-- bloqueante de B09. Sobre el granel (no sellado, así el guard de RN-LOT-03
-- no interviene), con la uom del lote y otra variante del mismo tenant:
-- lo único que puede rechazarlo es la FK compuesta lote+variante.
SELECT pg_temp.expect_fail_like(68, 'Movimiento que declara una variante distinta de la de su lote',
  $$INSERT INTO app.inventory_movements
      (tenant_id, lot_id, variant_id, qty, uom, movement_type)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '99999999-0000-0000-0000-000000000002',
            '55555555-0000-0000-0000-00000000a001', 1, 'ml', 'adjustment')$$,
  '%inventory_movements_lot_id_fkey%');

-- 69 y 70 ─ RN-LOT-03 extendida: un lote sellado abierto no admite NINGÚN
-- movimiento. Hasta 0023 solo rechazaba `sale`; un `waste` o un
-- `adjustment` sacaban frascos sellados de un lote abierto con saldo
-- (pregunta de la revisión de B09, decidida por José). Desde WP-C11 un
-- sellado abierto es de una sola unidad (el 79): el lote de este test tiene
-- una, y conserva su saldo porque el UPDATE de estado se hace sin la salida
-- de la unidad que haría la apertura.
SELECT pg_temp.expect_fail_like(69, 'waste sobre un lote sellado abierto con saldo',
  $$DO $x$
    BEGIN
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000069', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-000000000001', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000069',
              '55555555-0000-0000-0000-000000000001', 1, 'unit', 'purchase_receipt');
      UPDATE app.inventory_lots SET status = 'open_for_decant'
       WHERE id = '99999999-0000-0000-0000-000000000069';
      INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000069',
              '55555555-0000-0000-0000-000000000001', -1, 'unit', 'waste');
    END $x$
  $$,
  'El lote 99999999-0000-0000-0000-000000000069 está abierto para decantar: un sellado abierto no admite movimientos');

SELECT pg_temp.expect_fail_like(70, 'adjustment positivo sobre un lote sellado abierto',
  $$INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type)
    VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000001',
            '55555555-0000-0000-0000-000000000001', 1, 'unit', 'adjustment')$$,
  'El lote 99999999-0000-0000-0000-000000000001 está abierto para decantar: un sellado abierto no admite movimientos');

-- 71 ─ Un lote sellado abierto es terminal: volverlo a `available` es la
-- vía para eludir 69/70 (y abrir dos veces el mismo frasco, caso borde 5).
SELECT pg_temp.expect_fail_like(71, 'Lote sellado abierto vuelve a available',
  $$UPDATE app.inventory_lots SET status = 'available'
     WHERE id = '99999999-0000-0000-0000-000000000001'$$,
  'El lote 99999999-0000-0000-0000-000000000001 es un sellado abierto para decantar: su estado es terminal');

-- 72 ─ Control positivo: el granel hijo también está en `open_for_decant`
-- pero no es sellado. Se sigue moviendo y puede agotarse (RN-LOT-04).
SELECT pg_temp.expect_fail_like(72, 'El granel abierto se mueve y se agota',
  $$DO $x$
    BEGIN
      INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', -0.5, 'ml', 'waste');
      UPDATE app.inventory_lots SET status = 'depleted'
       WHERE id = '99999999-0000-0000-0000-000000000002';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 73 ─ El caso de la revisión de B09: un lote propio que apunta a una
-- variante de otro tenant. Hasta 0023 se creaba igual.
SELECT pg_temp.expect_fail_like(73, 'Lote con la variante de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('73737373-0000-0000-0000-000000000073', 'tenant-inv-73', 'Inv 73 SA', 'Inv 73');
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000073', '73737373-0000-0000-0000-000000000073',
              '55555555-0000-0000-0000-000000000001', 1, 'unit', 0, 'PYG', 1, 0, 0);
    END $x$
  $$,
  '%inventory_lots_variant_id_fkey%');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B09b (0024_revoke_balances_write.sql): la API no escribe la
-- proyección de saldos.
-- ─────────────────────────────────────────────────────────────────────

-- 74 ─ joda_api no tiene INSERT, UPDATE ni DELETE sobre inventory_balances,
-- y sí SELECT. La proyección la escriben solo los triggers SECURITY
-- DEFINER; un saldo se corrige con un movimiento de ajuste.
SELECT pg_temp.expect_true(74,
  'joda_api solo lee inventory_balances',
  has_table_privilege('joda_api', 'app.inventory_balances', 'SELECT')
  AND NOT has_table_privilege('joda_api', 'app.inventory_balances', 'INSERT')
  AND NOT has_table_privilege('joda_api', 'app.inventory_balances', 'UPDATE')
  AND NOT has_table_privilege('joda_api', 'app.inventory_balances', 'DELETE'));

-- ─────────────────────────────────────────────────────────────────────
-- WP-B14b (0025_single_reversal.sql): un asiento se revierte una sola vez.
-- ─────────────────────────────────────────────────────────────────────

-- 75 ─ Una segunda reversión contabilizada del mismo asiento se rechaza.
-- Hasta 0025 pasaba, y v_trial_balance sobre-revertía el saldo (H2 de la
-- revisión de B12).
SELECT pg_temp.expect_fail_like(75, 'Segunda reversión contabilizada del mismo asiento',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000750', 750);
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000751', 751,
                                      'f0000000-0000-0000-0000-000000000750');
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000752', 752,
                                      'f0000000-0000-0000-0000-000000000750');
    END $x$
  $$,
  '%journal_entries_single_reversal%');

-- 76 ─ Control positivo: dos BORRADORES de reversión del mismo asiento
-- conviven (no impactan el balance), el primero se contabiliza, y el
-- original pasa a reversed.
SELECT pg_temp.expect_fail_like(76, 'Dos borradores de reversión conviven; uno se contabiliza',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000760', 760);
      INSERT INTO app.journal_entries
        (id, tenant_id, period_id, entry_no, entry_date, status, memo, reverses_id)
      VALUES ('f0000000-0000-0000-0000-000000000761', '11111111-1111-1111-1111-111111111111',
              'ffffffff-0000-0000-0000-000000000001', 761, current_date, 'draft',
              'Borrador de reversión que sobra', 'f0000000-0000-0000-0000-000000000760');
      PERFORM pg_temp.post_test_entry('f0000000-0000-0000-0000-000000000762', 762,
                                      'f0000000-0000-0000-0000-000000000760');
      UPDATE app.journal_entries SET status = 'reversed'
       WHERE id = 'f0000000-0000-0000-0000-000000000760';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- 0026_public_usage_readonly.sql y scripts/lib/tasks.mjs: el esquema
-- public conserva USAGE después de un db:reset.
-- ─────────────────────────────────────────────────────────────────────

-- 77 ─ joda_readonly (storefront) y joda_api tienen USAGE sobre public.
-- CI corre db:reset antes de db:test, así que esto también vigila el
-- reset: si vuelve a recrear public sin el default, joda_api lo pierde.
SELECT pg_temp.expect_true(77,
  'joda_readonly y joda_api tienen USAGE sobre el esquema public',
  has_schema_privilege('joda_readonly', 'public', 'USAGE')
  AND has_schema_privilege('joda_api', 'public', 'USAGE'));

-- ─────────────────────────────────────────────────────────────────────
-- WP-B16 (0027_revoke_views_write.sql): la API no escribe a través de una
-- vista ni lee una vista materializada.
-- ─────────────────────────────────────────────────────────────────────

-- 78 ─ joda_api no escribe ninguna vista de app.* ni lee ninguna vista
-- materializada de app.*. El ALTER DEFAULT PRIVILEGES de 0010 no distingue
-- vistas de tablas: toda vista o materializada nueva nace con INSERT,
-- UPDATE, DELETE y SELECT para joda_api, y esta prueba es lo que obliga a
-- la migración que la crea a revocar lo que sobra.
--   · Vistas: la ESCRITURA. Hoy es inocuo (ninguna es actualizable); una
--     vista simple sobre inventory_balances reabriría B09b.
--   · Materializadas: la LECTURA. RLS no se aplica a una vista
--     materializada, así que una legible por joda_api muestra las filas de
--     todos los tenants. No admiten escritura, por eso solo se mira SELECT.
-- El alcance es app porque ahí aplica el default de 0010: las vistas de
-- public no lo reciben (joda_readonly las lee, joda_api no tiene nada).
-- Mira el estado real de los privilegios, no el default: no se esquiva
-- cambiando el rol que crea la vista. has_any_column_privilege ve también
-- el privilegio por columna, que has_table_privilege no ve; DELETE no
-- existe por columna, así que usa has_table_privilege. Si falla, el nombre
-- lista las culpables. La condición EXISTS impide pasar en vacío si
-- dejara de haber vistas en app.
WITH v AS (
  SELECT c.oid, c.relname, c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relkind IN ('v', 'm')
), con_acceso AS (
  SELECT relname || CASE relkind WHEN 'v' THEN ' (escritura)' ELSE ' (lectura)' END AS descripcion
    FROM v
   WHERE (relkind = 'v'
          AND (has_any_column_privilege('joda_api', oid, 'INSERT')
               OR has_any_column_privilege('joda_api', oid, 'UPDATE')
               OR has_table_privilege('joda_api', oid, 'DELETE')))
      OR (relkind = 'm' AND has_any_column_privilege('joda_api', oid, 'SELECT'))
)
SELECT pg_temp.expect_true(78,
  'joda_api no escribe ninguna vista de app.* ni lee ninguna vista materializada'
    || COALESCE(' — con acceso: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM con_acceso), ''),
  EXISTS (SELECT 1 FROM v WHERE relkind = 'v') AND NOT EXISTS (SELECT 1 FROM con_acceso));

-- WP-C11 (0028_sealed_open_single_unit.sql): apertura de frasco. Un
-- sellado abierto es de una sola unidad, y un producto tiene un solo
-- granel.
-- ─────────────────────────────────────────────────────────────────────

-- 79 ─ Un lote sellado de varias unidades no pasa a `open_for_decant`.
-- Es el caso borde 21: marcarlo abierto entero dejaba los otros frascos
-- cerrados sin poder venderse (RN-LOT-03) y el granel heredaba el costo del
-- lote entero, no el de un frasco. La apertura separa primero la unidad.
SELECT pg_temp.expect_fail_like(79, 'Lote sellado de tres unidades pasa a open_for_decant',
  $$DO $x$
    BEGIN
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000078', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-000000000001', 3, 'unit', 0, 'PYG', 1, 0, 0);
      UPDATE app.inventory_lots SET status = 'open_for_decant'
       WHERE id = '99999999-0000-0000-0000-000000000078';
    END $x$
  $$,
  'El lote 99999999-0000-0000-0000-000000000078 es un sellado abierto de %');

-- 80 ─ Tampoco nace abierto con varias unidades: el INSERT directo con el
-- estado ya en `open_for_decant` es la otra vía.
SELECT pg_temp.expect_fail_like(80, 'Lote sellado de tres unidades nace en open_for_decant',
  $$INSERT INTO app.inventory_lots
      (id, tenant_id, variant_id, status, qty_initial, uom, unit_cost_minor, currency,
       fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
    VALUES ('99999999-0000-0000-0000-000000000079', '11111111-1111-1111-1111-111111111111',
            '55555555-0000-0000-0000-000000000001', 'open_for_decant', 3, 'unit', 0,
            'PYG', 1, 0, 0)$$,
  'El lote 99999999-0000-0000-0000-000000000079 es un sellado abierto de %');

-- 81 ─ Y un sellado ya abierto no crece: cambiar `qty_initial` del lote de
-- la apertura del smoke (una unidad) a tres lo dejaría abierto de varias.
SELECT pg_temp.expect_fail_like(81, 'Un sellado abierto pasa de una unidad a tres',
  $$UPDATE app.inventory_lots SET qty_initial = 3
     WHERE id = '99999999-0000-0000-0000-000000000001'$$,
  'El lote 99999999-0000-0000-0000-000000000001 es un sellado abierto de %');

-- 82 ─ Control positivo: un sellado de UNA unidad se abre, y el granel hijo
-- de 125 ml también está en `open_for_decant` sin ser sellado. Es lo que
-- hace la apertura de WP-C11 (RN-LOT-02); si esto se rechazara, el
-- invariante rompería el caso feliz.
SELECT pg_temp.expect_fail_like(82, 'Un sellado de una unidad se abre, y su granel también',
  $$DO $x$
    BEGIN
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000081', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-000000000001', 1, 'unit', 0, 'PYG', 1, 0, 0);
      UPDATE app.inventory_lots SET status = 'open_for_decant'
       WHERE id = '99999999-0000-0000-0000-000000000081';
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, parent_lot_id, status, qty_initial, uom, unit_cost_minor,
         currency, fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000082', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-000000000002', '99999999-0000-0000-0000-000000000081',
              'open_for_decant', 125, 'ml', 0, 'PYG', 1, 0, 0);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 83 ─ Falla cerrado: si no encuentra la variante del lote en su tenant,
-- rechaza, en vez de no poder decidir y dejar pasar (docs/data-model.md
-- §4.2). El lote con la variante de OTRO tenant se fabrica con los
-- triggers y las FKs deshabilitados (desde 0023 la FK compuesta ya no lo
-- deja crear, como en el 39) y se vuelven a habilitar antes del UPDATE.
SELECT pg_temp.expect_fail_like(83, 'Abrir un lote cuya variante es de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('82828282-0000-0000-0000-000000000082', 'tenant-inv-82', 'Inv 82 SA', 'Inv 82');
      INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
      VALUES ('82828282-0000-0000-0000-0000000000a1',
              '82828282-0000-0000-0000-000000000082', 'accessory', 'inv-82', 'Inv 82', 'draft');
      INSERT INTO app.product_variants
        (id, tenant_id, product_id, sku, variant_type, uom, size_ml, price_pyg)
      VALUES ('82828282-0000-0000-0000-0000000000b1',
              '82828282-0000-0000-0000-000000000082',
              '82828282-0000-0000-0000-0000000000a1', 'INV-82', 'sealed', 'unit', 100, 0);
      ALTER TABLE app.inventory_lots DISABLE TRIGGER ALL;
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000083',
              '11111111-1111-1111-1111-111111111111',
              '82828282-0000-0000-0000-0000000000b1', 1, 'unit', 0, 'PYG', 1, 0, 0);
      ALTER TABLE app.inventory_lots ENABLE TRIGGER ALL;
      UPDATE app.inventory_lots SET status = 'open_for_decant'
       WHERE id = '99999999-0000-0000-0000-000000000083';
    END $x$
  $$,
  'Variante del lote 99999999-0000-0000-0000-000000000083 no encontrada en su tenant%');

-- 84 ─ Un producto es un solo líquido: una segunda variante de granel del
-- mismo producto se rechaza. La apertura necesita saber a qué granel va el
-- frasco, y lo impone la base, no la búsqueda.
SELECT pg_temp.expect_fail_like(84, 'Segunda variante de granel del mismo producto',
  $$INSERT INTO app.product_variants
      (tenant_id, product_id, sku, variant_type, uom, price_pyg)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '44444444-4444-4444-4444-444444444444', 'LAY-BULK-2', 'bulk', 'ml', 0)$$,
  '%product_variants_one_bulk_per_product%');

-- 85 ─ Control positivo del 84: otro producto sí puede tener su propio
-- granel. El índice es por producto, no global.
SELECT pg_temp.expect_fail_like(85, 'Otro producto tiene su propia variante de granel',
  $$DO $x$
    BEGIN
      INSERT INTO app.product_variants
        (tenant_id, product_id, sku, variant_type, uom, price_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '44444444-0000-0000-0000-00000000aaaa', 'INSUMOS-BULK', 'bulk', 'ml', 0);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');


-- ─────────────────────────────────────────────────────────────────────
-- WP-C12 (0029_serialized_unit_lot_variant.sql): la variante de una unidad
-- serializada es la de su lote, y el serial es único por tenant.
-- ─────────────────────────────────────────────────────────────────────

-- Desde WP-B20 (0047) una unidad solo existe en una variante con is_serialized = true.
-- Las pruebas de acá en adelante cuelgan sus unidades de las variantes `a001` y `a002` (insumos del
-- smoke, no serializados): las marcan serializadas una sola vez, acá, antes de la primera.
-- Es válido: no tienen unidades todavía y su uom es `unit` (CHECK de 0003).
UPDATE app.product_variants SET is_serialized = true
 WHERE id IN ('55555555-0000-0000-0000-00000000a001', '55555555-0000-0000-0000-00000000a002');

-- 86 ─ Una unidad serializada no puede declarar otra variante que la de su
-- lote. Mismo defecto que el 68 para los movimientos: la variante la
-- declaraba quien inserta, y la unidad quedaba asociada al costo y al
-- saldo de un lote de otra variante. Lo único que puede rechazarlo es la
-- FK compuesta lote+variante.
SELECT pg_temp.expect_fail_like(86, 'Unidad serializada con una variante distinta de la de su lote',
  $$INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '55555555-0000-0000-0000-00000000a001',
            '99999999-0000-0000-0000-000000000001', 'SN-INV-85')$$,
  '%serialized_units_lot_id_fkey%');

-- 87 ─ Control positivo del 86: con la variante de su lote, y sin lote
-- (una unidad puede existir sin lote: MATCH SIMPLE no verifica nada con
-- `lot_id` NULL), la unidad se acepta.
SELECT pg_temp.expect_fail_like(87, 'Unidad serializada con la variante de su lote, y otra sin lote',
  $$DO $x$
    BEGIN
      INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001',
              '99999999-0000-0000-0000-0000000000a1', 'SN-INV-86'),
             ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', NULL, 'SN-INV-86-SIN-LOTE');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 88 ─ Un lote con unidades serializadas no cambia de variante: sin esto,
-- el 86 se eludía cambiando la variante del lote DESPUÉS de crear la
-- unidad. El lote es nuevo y sin movimientos, así que la FK de los
-- movimientos (0023) no interviene: la única barrera es la de la unidad.
SELECT pg_temp.expect_fail_like(88, 'Un lote con unidades serializadas cambia de variante',
  $$DO $x$
    BEGIN
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000087', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001',
              '99999999-0000-0000-0000-000000000087', 'SN-INV-87');
      UPDATE app.inventory_lots SET variant_id = '55555555-0000-0000-0000-00000000a002'
       WHERE id = '99999999-0000-0000-0000-000000000087';
    END $x$
  $$,
  '%serialized_units_lot_id_fkey%');

-- 89 ─ RN-SER-01: el número de serie es único por tenant.
SELECT pg_temp.expect_fail_like(89, 'Dos unidades con el mismo número de serie en el mismo tenant',
  $$INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '55555555-0000-0000-0000-00000000a001', 'SN-INV-88'),
           ('11111111-1111-1111-1111-111111111111',
            '55555555-0000-0000-0000-00000000a001', 'SN-INV-88')$$,
  '%serialized_units_tenant_id_serial_number_key%');

-- 90 ─ Control positivo del 89: el mismo número de serie en OTRO tenant se
-- acepta. La unicidad es por tenant, no global: dos negocios distintos
-- pueden vender un reloj con el mismo serial sin chocar entre sí.
SELECT pg_temp.expect_fail_like(90, 'El mismo número de serie en dos tenants distintos',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('89898989-0000-0000-0000-000000000089', 'tenant-inv-89', 'Inv 89 SA', 'Inv 89');
      INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
      VALUES ('89898989-0000-0000-0000-0000000000a1',
              '89898989-0000-0000-0000-000000000089', 'accessory', 'inv-89', 'Inv 89', 'draft');
      INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg, is_serialized)
      VALUES ('89898989-0000-0000-0000-0000000000b1',
              '89898989-0000-0000-0000-000000000089',
              '89898989-0000-0000-0000-0000000000a1', 'INV-89', 'unit', 'unit', 0, true);
      INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-89'),
             ('89898989-0000-0000-0000-000000000089',
              '89898989-0000-0000-0000-0000000000b1', 'SN-INV-89');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- WP-B11 (0030_write_permissions_sensitive_tables.sql): escribir en
-- suppliers, purchase_orders, inventory_lots, chart_of_accounts y
-- customer_deposits exige el permiso de escritura, no solo tenant.
-- Propiedades del catálogo y de la matriz sembrada; el comportamiento, con
-- cada rol conectado como joda_api, lo prueba write_permissions.test.ts.
--
-- WP-B11b (0032_write_permissions_sourcing_scenarios.sql) suma
-- sourcing_scenarios y su tabla hija sourcing_scenario_lines a los
-- invariantes 91 a 94, con una diferencia en el 93: esas dos tablas SÍ se
-- borran, con `market.sourcing:write`. Y el 91 exige además que la LECTURA de
-- las líneas pida `market.sourcing:read`: traen precios de proveedor.
-- ─────────────────────────────────────────────────────────────────────

-- Los invariantes 91 a 93 leen el TEXTO de las políticas (pg_get_expr): no
-- pueden probar que la política haga lo que dice, solo que no se la reemplazó
-- por una que ni lo intenta. Que lo haga lo prueba, con cada rol conectado
-- como joda_api, write_permissions.test.ts.

-- 91 ─ Toda política permisiva de escritura (INSERT, UPDATE, DELETE o ALL)
-- de esas siete tablas exige un permiso, y cada una tiene las de INSERT y
-- UPDATE. Con la `tenant_access_*` con `true` de 0016 la escritura vuelve a
-- pedir solo tenant; un `true OR has_permission(..)` tampoco cuenta como
-- exigir un permiso. Y la política de SELECT de las líneas de escenarios de
-- sourcing exige `market.sourcing:read` (WP-B11b). El nombre lista las
-- políticas culpables y las tablas a las que les falta la de INSERT o la de
-- UPDATE.
WITH sensibles(tabla) AS (
  VALUES ('suppliers'), ('purchase_orders'), ('inventory_lots'),
         ('chart_of_accounts'), ('customer_deposits'), ('sourcing_scenarios'),
         ('sourcing_scenario_lines')
), politicas AS (
  SELECT c.relname AS tabla, p.polname, p.polcmd,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '')
           || ' ' || COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN sensibles s ON s.tabla = c.relname
   WHERE n.nspname = 'app' AND p.polpermissive AND p.polcmd IN ('a', 'w', 'd', '*')
), sin_permiso AS (
  SELECT tabla || '.' || polname AS descripcion
    FROM politicas
   WHERE expresion NOT LIKE '%has_permission(%' OR expresion ~ '\mtrue\M'
), falta AS (
  SELECT s.tabla || CASE c.cmd WHEN 'a' THEN ' (INSERT)' ELSE ' (UPDATE)' END AS descripcion
    FROM sensibles s
   CROSS JOIN (VALUES ('a'::"char"), ('w'::"char")) AS c(cmd)
   WHERE NOT EXISTS (SELECT 1 FROM politicas p WHERE p.tabla = s.tabla AND p.polcmd = c.cmd)
), lectura_lineas AS (
  SELECT p.polname, pg_get_expr(p.polqual, p.polrelid) AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relname = 'sourcing_scenario_lines'
     AND p.polpermissive AND p.polcmd = 'r'
), lectura_sin_permiso AS (
  SELECT 'sourcing_scenario_lines.' || polname AS descripcion
    FROM lectura_lineas
   WHERE expresion NOT LIKE '%has_permission(''market.sourcing:read''%'
  UNION ALL
  SELECT 'sourcing_scenario_lines (sin política de SELECT)'
   WHERE NOT EXISTS (SELECT 1 FROM lectura_lineas)
)
SELECT pg_temp.expect_true(91,
  'Escribir en las tablas sensibles exige un permiso, no solo tenant; leer las líneas de sourcing, también'
    || COALESCE(' — sin permiso: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sin_permiso), '')
    || COALESCE(' — sin política: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM falta), '')
    || COALESCE(' — lectura sin permiso: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM lectura_sin_permiso), ''),
  NOT EXISTS (SELECT 1 FROM sin_permiso) AND NOT EXISTS (SELECT 1 FROM falta)
  AND NOT EXISTS (SELECT 1 FROM lectura_sin_permiso));

-- 92 ─ Ninguna política permisiva de esas tablas es FOR ALL. Un FOR ALL
-- también cubre SELECT: quien puede escribir leería la tabla entera aunque
-- no tenga el permiso de leer, y con él se abre la lectura de costos y
-- proveedores. Una política por comando. El nombre lista las culpables.
WITH for_all AS (
  SELECT c.relname || '.' || p.polname AS descripcion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app'
     AND c.relname IN ('suppliers', 'purchase_orders', 'inventory_lots',
                       'chart_of_accounts', 'customer_deposits', 'sourcing_scenarios',
                       'sourcing_scenario_lines', 'stock_reservations', 'decant_work_orders')
     AND p.polpermissive
     AND p.polcmd = '*'
)
SELECT pg_temp.expect_true(92,
  'Ninguna política de permiso de las tablas sensibles es FOR ALL'
    || COALESCE(' — FOR ALL: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM for_all), ''),
  NOT EXISTS (SELECT 1 FROM for_all));

-- 93 ─ Nadie borra lotes, señas, cuentas ni proveedores: sin política
-- permisiva de DELETE. En purchase_orders hay una sola, con
-- `market.purchase_order:write` Y el estado `draft` dentro de la política:
-- el DELETE directo de una orden enviada no pasa aunque quien lo intenta
-- tenga el permiso. Que `draft` signifique "nunca enviada" lo sostiene el
-- trigger de 0031 (invariantes 95-103), no esta política. En
-- sourcing_scenarios y sourcing_scenario_lines (WP-B11b) hay también una sola
-- por tabla, con `market.sourcing:write` y sin más condición: un escenario
-- es una simulación y se borra. El nombre lista las políticas de DELETE que
-- sobran, o avisa que la de órdenes o la de sourcing no es la esperada.
WITH borrado AS (
  SELECT c.relname AS tabla, p.polname,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app'
     AND c.relname IN ('suppliers', 'purchase_orders', 'inventory_lots',
                       'chart_of_accounts', 'customer_deposits', 'sourcing_scenarios',
                       'sourcing_scenario_lines', 'stock_reservations')
     AND p.polpermissive
     AND p.polcmd IN ('d', '*')
), sobran AS (
  SELECT tabla || '.' || polname AS descripcion
    FROM borrado
   WHERE tabla NOT IN ('purchase_orders', 'sourcing_scenarios', 'sourcing_scenario_lines')
), orden_ok AS (
  SELECT count(*) AS n
    FROM borrado
   WHERE tabla = 'purchase_orders'
     AND expresion LIKE '%market.purchase_order:write%'
     AND expresion LIKE '%(status = ''draft''%'
     AND expresion NOT LIKE '% OR %'
), sourcing_ok AS (
  SELECT count(DISTINCT tabla) AS n
    FROM borrado
   WHERE tabla IN ('sourcing_scenarios', 'sourcing_scenario_lines')
     AND expresion LIKE '%market.sourcing:write%'
     AND expresion NOT LIKE '% OR %'
     AND expresion NOT LIKE '% AND %'
)
SELECT pg_temp.expect_true(93,
  'Sin DELETE en lotes, señas, cuentas y proveedores; en órdenes de compra, solo borradores; en escenarios de sourcing y sus líneas, con su permiso'
    || COALESCE(' — DELETE que sobra: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sobran), '')
    || CASE WHEN (SELECT n FROM orden_ok) = 1
             AND (SELECT count(*) FROM borrado WHERE tabla = 'purchase_orders') = 1
            THEN '' ELSE ' — la política de DELETE de purchase_orders no es la esperada' END
    || CASE WHEN (SELECT n FROM sourcing_ok) = 2
             AND (SELECT count(*) FROM borrado WHERE tabla LIKE 'sourcing_scenario%') = 2
            THEN '' ELSE ' — la política de DELETE de sourcing_scenarios o de sus líneas no es la esperada' END,
  NOT EXISTS (SELECT 1 FROM sobran)
  AND (SELECT n FROM orden_ok) = 1
  AND (SELECT count(*) FROM borrado WHERE tabla = 'purchase_orders') = 1
  AND (SELECT n FROM sourcing_ok) = 2
  AND (SELECT count(*) FROM borrado WHERE tabla LIKE 'sourcing_scenario%') = 2);

-- 94 ─ En los roles sembrados (`is_system`, de cualquier tenant), todo
-- permiso de escritura de esas tablas viene con el de lectura de la MISMA
-- tabla. Con RLS, INSERT ... RETURNING y los UPDATE o DELETE que leen
-- columnas evalúan también la política de lectura: un rol que escribe sin
-- leer recibe 42501 en el INSERT de Prisma y cero filas en el UPDATE, sin un
-- error que explique por qué (el vendedor, que registra señas con
-- accounting.deposit:write y no tenía :read). Única excepción: depósito recibe
-- (market.purchase_order:receive) sin leer órdenes de compra. WP-C15 la dejó a
-- propósito (no se le da :read, que expone precios de compra): carga la
-- recepción en borrador con la orden que le muestra `receivable_order_lines`
-- (0050, sin precios) y la contabiliza quien lee las órdenes. Los roles que crea un
-- administrador no entran: validar el par al crearlos es de WP-C24.
-- Las filas de `roles`, `role_permissions` y `staff_user_roles` (WP-B11c) no
-- responden a la trampa: su SELECT es por tenant, porque la API lo lee para
-- resolver los permisos de cada sesión. El par existe porque quien administra
-- usuarios y roles tiene que ver la pantalla que los lista. Las de
-- `purchase_order_lines` (WP-B11d) sí: su lectura exige
-- `market.purchase_order:read`, con la misma excepción del depósito. Las cuentas financieras (T01) y
-- las categorías de movimiento (T02) entran: su política de escritura exige también la lectura.
WITH par(tabla, escribe, lee) AS (
  VALUES
    ('suppliers',         'market.supplier:write',         'market.supplier:read'),
    ('purchase_orders',   'market.purchase_order:write',   'market.purchase_order:read'),
    ('purchase_orders',   'market.purchase_order:approve', 'market.purchase_order:read'),
    ('purchase_orders',   'market.purchase_order:receive', 'market.purchase_order:read'),
    ('inventory_lots',    'market.purchase_order:receive', 'inventory.stock:read'),
    ('inventory_lots',    'inventory.decant:execute',      'inventory.stock:read'),
    ('inventory_lots',    'sales.order:refund',            'inventory.stock:read'),
    ('inventory_lots',    'inventory.stock:adjust',        'inventory.stock:read'),
    ('chart_of_accounts', 'accounting.journal:write',      'accounting.journal:read'),
    ('customer_deposits', 'accounting.deposit:write',      'accounting.deposit:read'),
    ('sourcing_scenarios', 'market.sourcing:write',         'market.sourcing:read'),
    ('sourcing_scenario_lines', 'market.sourcing:write',    'market.sourcing:read'),
    ('roles',              'settings.user:write',           'settings.user:read'),
    ('role_permissions',   'settings.user:write',           'settings.user:read'),
    ('staff_user_roles',   'settings.user:write',           'settings.user:read'),
    ('purchase_order_lines', 'market.purchase_order:write',   'market.purchase_order:read'),
    ('purchase_order_lines', 'market.purchase_order:approve', 'market.purchase_order:read'),
    ('purchase_order_lines', 'market.purchase_order:receive', 'market.purchase_order:read'),
    ('financial_accounts', 'accounting.account:write', 'accounting.account:read'),
    ('movement_categories', 'accounting.account:write', 'accounting.account:read')
), roles_sembrados AS (
  SELECT id, code, tenant_id FROM app.roles WHERE is_system
), escribe_sin_leer AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ') → ' || p.tabla
           || ' (' || p.escribe || ')' AS descripcion
    FROM roles_sembrados r
    JOIN app.role_permissions w ON w.role_id = r.id
    JOIN par p ON p.escribe = w.permission_code
   WHERE NOT EXISTS (SELECT 1 FROM app.role_permissions l
                      WHERE l.role_id = r.id AND l.permission_code = p.lee)
     AND NOT (r.code = 'deposito'
              AND p.tabla IN ('purchase_orders', 'purchase_order_lines')
              AND p.escribe = 'market.purchase_order:receive')
)
SELECT pg_temp.expect_true(94,
  'Ningún rol sembrado escribe en una tabla sensible sin poder leerla (salvo depósito en órdenes y sus líneas, WP-C15)'
    || COALESCE(' — escriben sin leer: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM escribe_sin_leer), ''),
  (SELECT count(*) FROM roles_sembrados) >= 4 AND NOT EXISTS (SELECT 1 FROM escribe_sin_leer));


-- WP-B11 (0031_purchase_order_no_return_to_draft.sql, ADR-026): una orden de
-- compra no vuelve a `draft` ni a `pending_approval` desde `approved` en
-- adelante. La política de DELETE de 0030 lee `status = 'draft'` como "nunca
-- enviada"; sin este guarda, un UPDATE a `draft` y un DELETE la eludían en
-- dos pasos, y pasando antes por `pending_approval`, en tres. Estos nueve
-- prueban el COMPORTAMIENTO del trigger, no el texto de ninguna política.
-- ─────────────────────────────────────────────────────────────────────

-- 95 ─ Una orden `approved` no vuelve a borrador.
SELECT pg_temp.expect_fail_like(95, 'Orden de compra approved vuelve a draft',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('95959595-0000-0000-0000-000000000095', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-95', 'approved', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now());
      UPDATE app.purchase_orders SET status = 'draft'
       WHERE id = '95959595-0000-0000-0000-000000000095';
    END $x$
  $$,
  'La orden de compra 95959595-0000-0000-0000-000000000095 está en approved y no puede volver a draft%');

-- 96 ─ Una orden `sent` no vuelve a borrador (el rodeo de la revisión de B11).
SELECT pg_temp.expect_fail_like(96, 'Orden de compra sent vuelve a draft',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('96969696-0000-0000-0000-000000000096', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-96', 'sent', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now());
      UPDATE app.purchase_orders SET status = 'draft'
       WHERE id = '96969696-0000-0000-0000-000000000096';
    END $x$
  $$,
  'La orden de compra 96969696-0000-0000-0000-000000000096 está en sent y no puede volver a draft%');

-- 97 ─ Una orden `partially_received` no vuelve a borrador.
SELECT pg_temp.expect_fail_like(97, 'Orden de compra partially_received vuelve a draft',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('97979797-0000-0000-0000-000000000097', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-97', 'partially_received', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now());
      UPDATE app.purchase_orders SET status = 'draft'
       WHERE id = '97979797-0000-0000-0000-000000000097';
    END $x$
  $$,
  'La orden de compra 97979797-0000-0000-0000-000000000097 está en partially_received y no puede volver a draft%');

-- 98 ─ Una orden `received` no vuelve a borrador. El terminal sigue siendo
-- del dominio (ADR-026): esto guarda solo la ENTRADA a `draft`.
SELECT pg_temp.expect_fail_like(98, 'Orden de compra received vuelve a draft',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('98989898-0000-0000-0000-000000000098', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-98', 'received', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now());
      UPDATE app.purchase_orders SET status = 'draft'
       WHERE id = '98989898-0000-0000-0000-000000000098';
    END $x$
  $$,
  'La orden de compra 98989898-0000-0000-0000-000000000098 está en received y no puede volver a draft%');

-- 99 ─ Una orden `cancelled` no vuelve a borrador.
SELECT pg_temp.expect_fail_like(99, 'Orden de compra cancelled vuelve a draft',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency, created_by)
      VALUES ('99999999-0000-0000-0000-000000000199', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-99', 'cancelled', 'USD',
              '22222222-2222-2222-2222-222222222222');
      UPDATE app.purchase_orders SET status = 'draft'
       WHERE id = '99999999-0000-0000-0000-000000000199';
    END $x$
  $$,
  'La orden de compra 99999999-0000-0000-0000-000000000199 está en cancelled y no puede volver a draft%');

-- 100 ─ Control positivo de 95-99: una orden en `pending_approval` SÍ vuelve
-- a borrador (la arista de la máquina de A08: el aprobador la devuelve a
-- corregir), y un borrador se edita sin salir de `draft`. Sin esto, un
-- trigger que rechazara todo `draft` pasaría los cinco anteriores.
SELECT pg_temp.expect_fail_like(100, 'Orden de compra pending_approval vuelve a draft',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency, created_by)
      VALUES ('10001000-0000-0000-0000-000000000100', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-100', 'pending_approval', 'USD',
              '22222222-2222-2222-2222-222222222222');
      UPDATE app.purchase_orders SET status = 'draft'
       WHERE id = '10001000-0000-0000-0000-000000000100';
      UPDATE app.purchase_orders SET status = 'draft', notes = 'corregida'
       WHERE id = '10001000-0000-0000-0000-000000000100';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');


-- 101 ─ Una orden `approved` no vuelve a `pending_approval`. Es el primer
-- paso del rodeo de tres: `approved → pending_approval → draft → DELETE`.
-- Guardar solo la entrada a `draft` lo dejaba abierto: `pending_approval` es
-- el otro estado previo a la aprobación, y desde él se llega a `draft`.
SELECT pg_temp.expect_fail_like(101, 'Orden de compra approved vuelve a pending_approval',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('10110110-0000-0000-0000-000000000101', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-101', 'approved', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now());
      UPDATE app.purchase_orders SET status = 'pending_approval'
       WHERE id = '10110110-0000-0000-0000-000000000101';
    END $x$
  $$,
  'La orden de compra 10110110-0000-0000-0000-000000000101 está en approved y no puede volver a pending_approval%');

-- 102 ─ Una orden `sent` no vuelve a `pending_approval`.
SELECT pg_temp.expect_fail_like(102, 'Orden de compra sent vuelve a pending_approval',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('10210210-0000-0000-0000-000000000102', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-102', 'sent', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now());
      UPDATE app.purchase_orders SET status = 'pending_approval'
       WHERE id = '10210210-0000-0000-0000-000000000102';
    END $x$
  $$,
  'La orden de compra 10210210-0000-0000-0000-000000000102 está en sent y no puede volver a pending_approval%');

-- 103 ─ Control positivo de 101 y 102: el camino hacia adelante sigue andando.
-- Un borrador pasa a `pending_approval` y de ahí a `approved` (con la
-- constancia de quién aprobó, que exige `po_approved_has_approver`). Sin
-- esto, un trigger que rechazara todo cambio de estado pasaría 95-102.
SELECT pg_temp.expect_fail_like(103, 'Orden de compra draft avanza a pending_approval y a approved',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency, created_by)
      VALUES ('10310310-0000-0000-0000-000000000103', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-103', 'draft', 'USD',
              '22222222-2222-2222-2222-222222222222');
      UPDATE app.purchase_orders SET status = 'pending_approval'
       WHERE id = '10310310-0000-0000-0000-000000000103';
      UPDATE app.purchase_orders
         SET status = 'approved',
             approved_by = '22222222-2222-2222-2222-222222222222', approved_at = now()
       WHERE id = '10310310-0000-0000-0000-000000000103';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');


-- WP-B11c (0033_write_permissions_roles.sql): escribir en `roles`,
-- `role_permissions` y `staff_user_roles` exige `settings.user:write`, y los
-- roles de sistema no se borran ni se renombran, por nadie. El 104 lee el
-- TEXTO de las políticas, con el límite de siempre: no prueba que hagan lo
-- que dicen (eso lo prueba, con cada rol como joda_api,
-- write_permissions.test.ts). Del 105 al 110, el trigger se prueba como
-- superusuario, que elude RLS: ese es el "por nadie".
-- ─────────────────────────────────────────────────────────────────────

-- 104 ─ En esas tres tablas, toda política permisiva de escritura (INSERT,
-- UPDATE, DELETE o ALL) exige `settings.user:write`, hay una por cada uno de
-- los tres comandos, y ninguna es FOR ALL. La lectura, en cambio, NO exige
-- permiso: la API lee `role_permissions` y `staff_user_roles` para resolver
-- los permisos de cada sesión, y el vendedor no tiene `settings.user:read`.
-- Una política de SELECT con `has_permission` rompería el login de todos, y
-- sin ninguna permisiva de lectura las tres tablas quedan vacías para
-- `joda_api`. El nombre lista las culpables.
WITH tablas(tabla) AS (
  VALUES ('roles'), ('role_permissions'), ('staff_user_roles')
), politicas AS (
  SELECT c.relname AS tabla, p.polname, p.polcmd,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '')
           || ' ' || COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN tablas t ON t.tabla = c.relname
   WHERE n.nspname = 'app' AND p.polpermissive
), sin_permiso AS (
  SELECT tabla || '.' || polname AS descripcion
    FROM politicas
   WHERE polcmd IN ('a', 'w', 'd', '*')
     AND (expresion NOT LIKE '%has_permission(''settings.user:write''%' OR expresion ~ '\mtrue\M')
), for_all AS (
  SELECT tabla || '.' || polname AS descripcion FROM politicas WHERE polcmd = '*'
), falta AS (
  SELECT t.tabla || CASE c.cmd WHEN 'a' THEN ' (INSERT)' WHEN 'w' THEN ' (UPDATE)'
                               ELSE ' (DELETE)' END AS descripcion
    FROM tablas t
   CROSS JOIN (VALUES ('a'::"char"), ('w'::"char"), ('d'::"char")) AS c(cmd)
   WHERE NOT EXISTS (SELECT 1 FROM politicas p WHERE p.tabla = t.tabla AND p.polcmd = c.cmd)
), lectura_cerrada AS (
  SELECT tabla || '.' || polname || ' (SELECT con permiso)' AS descripcion
    FROM politicas
   WHERE polcmd = 'r' AND expresion LIKE '%has_permission(%'
  UNION ALL
  SELECT t.tabla || ' (sin política de SELECT)'
    FROM tablas t
   WHERE NOT EXISTS (SELECT 1 FROM politicas p WHERE p.tabla = t.tabla AND p.polcmd = 'r')
)
SELECT pg_temp.expect_true(104,
  'Escribir roles, role_permissions y staff_user_roles exige settings.user:write; leerlos, solo tenant'
    || COALESCE(' — sin permiso: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sin_permiso), '')
    || COALESCE(' — FOR ALL: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM for_all), '')
    || COALESCE(' — sin política: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM falta), '')
    || COALESCE(' — lectura: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM lectura_cerrada), ''),
  NOT EXISTS (SELECT 1 FROM sin_permiso) AND NOT EXISTS (SELECT 1 FROM for_all)
  AND NOT EXISTS (SELECT 1 FROM falta) AND NOT EXISTS (SELECT 1 FROM lectura_cerrada));

-- 105 ─ El rol de sistema del dueño no se borra, ni siquiera como
-- superusuario: sin esto, quien pueda borrar roles puede borrar el de dueño.
SELECT pg_temp.expect_fail_like(105, 'Borrar el rol de sistema owner',
  $$DELETE FROM app.roles
     WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND code = 'owner'$$,
  'El rol de sistema "%" (owner) no se puede borrar%');

-- 106 ─ Un rol de sistema no cambia de nombre.
SELECT pg_temp.expect_fail_like(106, 'Renombrar (name) el rol de sistema owner',
  $$UPDATE app.roles SET name = 'Otro nombre'
     WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND code = 'owner'$$,
  'El rol de sistema "%" (owner) no se puede renombrar%');

-- 107 ─ Ni de código: el código es lo que el sistema usa para reconocerlo.
SELECT pg_temp.expect_fail_like(107, 'Renombrar (code) el rol de sistema owner',
  $$UPDATE app.roles SET code = 'otro-codigo'
     WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND code = 'owner'$$,
  'El rol de sistema "%" (owner) no se puede renombrar%');

-- 108 ─ La marca `is_system` no se baja. Sin esto, bajarla y borrar el rol
-- son dos pasos: el mismo rodeo que la revisión de B11 encontró con `draft`.
SELECT pg_temp.expect_fail_like(108, 'Bajar is_system del rol de sistema owner',
  $$UPDATE app.roles SET is_system = false
     WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND code = 'owner'$$,
  'La marca is_system del rol "%" (owner) no se puede cambiar%');

-- 109 ─ Ni se sube: un rol creado después no pasa a ser de sistema.
SELECT pg_temp.expect_fail_like(109, 'Subir is_system de un rol personalizado',
  $$DO $x$
    BEGIN
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('10910910-0000-0000-0000-000000000109',
              '11111111-1111-1111-1111-111111111111', 'inv-109', 'Rol 109');
      UPDATE app.roles SET is_system = true
       WHERE id = '10910910-0000-0000-0000-000000000109';
    END $x$
  $$,
  'La marca is_system del rol "Rol 109" (inv-109) no se puede cambiar%');

-- 110 ─ Control positivo de 105 a 109: un rol que no es de sistema SÍ cambia
-- de nombre y de código y SÍ se borra, y un rol de sistema SÍ admite un
-- UPDATE que no toca su nombre, su código ni su marca. Sin esto, un trigger
-- que rechazara todo cambio de `roles` pasaría los cinco anteriores.
SELECT pg_temp.expect_fail_like(110, 'Rol personalizado se renombra y se borra',
  $$DO $x$
    BEGIN
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('11011011-0000-0000-0000-000000000110',
              '11111111-1111-1111-1111-111111111111', 'inv-110', 'Rol 110');
      UPDATE app.roles SET name = 'Rol 110 renombrado', code = 'inv-110b'
       WHERE id = '11011011-0000-0000-0000-000000000110';
      UPDATE app.roles SET created_at = created_at
       WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND code = 'owner';
      DELETE FROM app.roles WHERE id = '11011011-0000-0000-0000-000000000110';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 111 ─ `joda_api` no escribe el catálogo global `permissions`: ni INSERT,
-- UPDATE, DELETE ni TRUNCATE sobre la tabla, ni INSERT o UPDATE sobre una
-- columna (`has_table_privilege` no ve los privilegios por columna), ni por
-- un GRANT a PUBLIC; y sigue leyéndolo. El catálogo lo carga el seed. Sin
-- esto, un DELETE de un vendedor del tenant A borraba por cascada las
-- `role_permissions` de TODOS los tenants (revisión cruzada de B11c).
SELECT pg_temp.expect_true(111,
  'joda_api lee el catálogo permissions y no lo escribe',
  has_table_privilege('joda_api', 'app.permissions', 'SELECT')
  AND NOT has_table_privilege('joda_api', 'app.permissions', 'INSERT')
  AND NOT has_table_privilege('joda_api', 'app.permissions', 'UPDATE')
  AND NOT has_table_privilege('joda_api', 'app.permissions', 'DELETE')
  AND NOT has_table_privilege('joda_api', 'app.permissions', 'TRUNCATE')
  AND NOT has_any_column_privilege('joda_api', 'app.permissions', 'INSERT')
  AND NOT has_any_column_privilege('joda_api', 'app.permissions', 'UPDATE'));

-- 112 ─ La política de INSERT de `roles` exige que el rol NO sea de sistema:
-- un administrador no fabrica roles imborrables (con `is_system` el trigger
-- impide borrarlos y renombrarlos). Lee el texto de la política; el
-- comportamiento, como joda_api, lo prueba write_permissions.test.ts.
WITH de_insert AS (
  SELECT COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relname = 'roles'
     AND p.polpermissive AND p.polcmd = 'a'
)
SELECT pg_temp.expect_true(112,
  'roles: la política de INSERT exige que el rol no sea de sistema',
  (SELECT count(*) FROM de_insert) = 1
  AND (SELECT count(*) FROM de_insert WHERE expresion LIKE '%NOT is_system%') = 1);

-- 113 ─ Las políticas de escritura de `role_permissions` excluyen los roles
-- de sistema: el INSERT y el UPDATE (el de destino también, para que no se
-- mueva una fila hacia uno) y el DELETE. Sus permisos son la matriz de
-- security-spec §2.1 y se cambian por el seed; sin esto, el dueño se vacía su
-- propio rol con un DELETE (revisión cruzada de B11c). Lee el texto de las
-- políticas; el comportamiento, como joda_api, lo prueba
-- write_permissions.test.ts.
WITH pol AS (
  SELECT p.polcmd,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '') AS usando,
         COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') AS chequea
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relname = 'role_permissions'
     AND p.polpermissive AND p.polcmd IN ('a', 'w', 'd', '*')
)
SELECT pg_temp.expect_true(113,
  'role_permissions: no se escribe un rol de sistema (INSERT, UPDATE y DELETE)',
  EXISTS (SELECT 1 FROM pol WHERE polcmd = 'a' AND chequea LIKE '%is_system%')
  AND EXISTS (SELECT 1 FROM pol WHERE polcmd = 'w'
                 AND usando LIKE '%is_system%' AND chequea LIKE '%is_system%')
  AND EXISTS (SELECT 1 FROM pol WHERE polcmd = 'd' AND usando LIKE '%is_system%')
  AND NOT EXISTS (SELECT 1 FROM pol WHERE polcmd = '*'));


-- WP-B11d (0034_write_permissions_children_ledger.sql): escribir en el
-- ledger, en las líneas de órdenes de compra, en las recepciones y borrar un
-- pedido de venta exige permiso. Los invariantes 114, 118 y 119 leen el TEXTO
-- de las políticas (pg_get_expr), con el límite de siempre: no prueban que
-- hagan lo que dicen, y el 114 no puede probar qué permiso va con qué tipo de
-- movimiento. Eso lo prueba, con cada rol como joda_api,
-- write_permissions.test.ts. El CHECK y la guarda se prueban acá por
-- comportamiento, como superusuario.
-- ─────────────────────────────────────────────────────────────────────

-- 114 ─ inventory_movements tiene UNA política de escritura, la de INSERT, con
-- permiso y sin `true`; ninguna de UPDATE, DELETE ni FOR ALL (el ledger es
-- append-only); y nombra todos los valores de `movement_type` y los seis
-- permisos del mapeo. Un valor de enum agregado después y no mapeado se
-- rechaza por RLS, pero este invariante falla para obligar a decidirlo a
-- propósito. El nombre lista las culpables.
WITH politicas AS (
  SELECT p.polname, p.polcmd,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '')
           || ' ' || COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relname = 'inventory_movements'
     AND p.polpermissive AND p.polcmd IN ('a', 'w', 'd', '*')
), de_insert AS (
  SELECT * FROM politicas WHERE polcmd = 'a'
), sobran AS (
  SELECT polname AS descripcion FROM politicas WHERE polcmd <> 'a'
), sin_permiso AS (
  SELECT polname AS descripcion FROM de_insert
   WHERE expresion NOT LIKE '%has_permission(%' OR expresion ~ '\mtrue\M'
), tipos_sin_cubrir AS (
  SELECT t::text AS descripcion
    FROM unnest(enum_range(NULL::app.movement_type)) AS t
   WHERE NOT EXISTS (SELECT 1 FROM de_insert i WHERE i.expresion LIKE '%''' || t::text || '''%')
), permisos_sin_usar AS (
  SELECT v.permiso AS descripcion
    FROM (VALUES ('sales.order:write'), ('inventory.stock:adjust'),
                 ('inventory.decant:execute'), ('market.purchase_order:receive'),
                 ('sales.order:refund'), ('market.purchase_order:write')) AS v(permiso)
   WHERE NOT EXISTS (SELECT 1 FROM de_insert i WHERE i.expresion LIKE '%''' || v.permiso || '''%')
)
SELECT pg_temp.expect_true(114,
  'Ledger: una sola política de escritura (INSERT), con permiso, que cubre todo movement_type'
    || COALESCE(' — sobran: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sobran), '')
    || COALESCE(' — sin permiso: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sin_permiso), '')
    || COALESCE(' — tipos sin cubrir: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM tipos_sin_cubrir), '')
    || COALESCE(' — permisos sin usar: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM permisos_sin_usar), ''),
  (SELECT count(*) FROM de_insert) = 1 AND NOT EXISTS (SELECT 1 FROM sobran)
  AND NOT EXISTS (SELECT 1 FROM sin_permiso) AND NOT EXISTS (SELECT 1 FROM tipos_sin_cubrir)
  AND NOT EXISTS (SELECT 1 FROM permisos_sin_usar));

-- 115 ─ Un transfer con un `reference_type` que no sea de la apertura o la
-- separación se rechaza: la política de `transfer_*` no puede depender de un
-- texto libre. Hay que rechazarlo por el CHECK y no por otra cosa.
SELECT pg_temp.expect_fail_like(115, 'Transfer con reference_type libre',
  $$INSERT INTO app.inventory_movements
      (tenant_id, lot_id, variant_id, qty, uom, movement_type, reference_type)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '99999999-0000-0000-0000-000000000002',
            '55555555-0000-0000-0000-000000000002', 1, 'ml', 'transfer_in', 'otro_texto')$$,
  '%movement_transfer_reference_type%');

-- 116 ─ Ni sin `reference_type`: un `IN` con NULL da NULL y un CHECK lo dejaría
-- pasar, así que el CHECK exige que no sea NULL.
SELECT pg_temp.expect_fail_like(116, 'Transfer sin reference_type',
  $$INSERT INTO app.inventory_movements
      (tenant_id, lot_id, variant_id, qty, uom, movement_type)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '99999999-0000-0000-0000-000000000002',
            '55555555-0000-0000-0000-000000000002', 1, 'ml', 'transfer_in')$$,
  '%movement_transfer_reference_type%');

-- 117 ─ Control positivo de 115 y 116: un transfer de la separación y uno de
-- la apertura SÍ entran, y un movimiento que no es transfer sigue aceptando
-- un `reference_type` libre (`sale_order`, `goods_receipt`...). Sin esto, un
-- CHECK que rechazara todo movimiento pasaría los dos anteriores.
SELECT pg_temp.expect_fail_like(117, 'Transfer de separación y apertura entran; otros tipos, texto libre',
  $$DO $x$
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, reference_type)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', 1, 'ml', 'transfer_in', 'lot_separation'),
             ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', 1, 'ml', 'transfer_in', 'lot_opening'),
             ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', 1, 'ml', 'adjustment', 'texto libre');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 118 ─ purchase_order_lines, goods_receipts y goods_receipt_lines: cada
-- política de escritura es la esperada (tabla, comando y permiso), no hay
-- ninguna otra (en particular, ningún DELETE en recepciones: se cancelan con
-- su estado) y ninguna es `true` ni FOR ALL. Además, el INSERT y el DELETE de
-- las líneas de órdenes exigen que la orden padre esté en `draft` (sin eso,
-- `:write` vaciaba una orden enviada), y su SELECT exige
-- `market.purchase_order:read` (sin eso, el vendedor veía los precios de
-- compra). El nombre lista las que faltan y las que sobran.
WITH esperadas(tabla, cmd, permiso) AS (
  VALUES
    ('purchase_order_lines', 'a'::"char", 'market.purchase_order:write'),
    ('purchase_order_lines', 'w',         'market.purchase_order:write'),
    ('purchase_order_lines', 'w',         'market.purchase_order:approve'),
    ('purchase_order_lines', 'w',         'market.purchase_order:receive'),
    ('purchase_order_lines', 'd',         'market.purchase_order:write'),
    ('goods_receipts',       'a',         'market.purchase_order:receive'),
    ('goods_receipts',       'w',         'market.purchase_order:receive'),
    ('goods_receipt_lines',  'a',         'market.purchase_order:receive'),
    ('goods_receipt_lines',  'w',         'market.purchase_order:receive')
), politicas AS (
  SELECT c.relname AS tabla, p.polname, p.polcmd,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '')
           || ' ' || COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND p.polpermissive AND p.polcmd IN ('a', 'w', 'd', '*')
     AND c.relname IN ('purchase_order_lines', 'goods_receipts', 'goods_receipt_lines')
), faltan AS (
  SELECT e.tabla || ' (' || e.cmd::text || ') ' || e.permiso AS descripcion
    FROM esperadas e
   WHERE NOT EXISTS (SELECT 1 FROM politicas p
                      WHERE p.tabla = e.tabla AND p.polcmd = e.cmd
                        AND p.expresion LIKE '%''' || e.permiso || '''%')
), sobran AS (
  SELECT p.tabla || '.' || p.polname AS descripcion
    FROM politicas p
   WHERE p.polcmd = '*' OR p.expresion ~ '\mtrue\M'
      OR NOT EXISTS (SELECT 1 FROM esperadas e WHERE e.tabla = p.tabla AND e.cmd = p.polcmd)
), sin_borrador AS (
  SELECT p.tabla || '.' || p.polname AS descripcion
    FROM politicas p
   WHERE p.tabla = 'purchase_order_lines' AND p.polcmd IN ('a', 'd')
     AND (p.expresion NOT LIKE '%purchase_orders%' OR p.expresion NOT LIKE '%''draft''%')
), lectura_lineas AS (
  SELECT p.polname, COALESCE(pg_get_expr(p.polqual, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relname = 'purchase_order_lines'
     AND p.polpermissive AND p.polcmd = 'r'
), lectura_sin_permiso AS (
  SELECT 'purchase_order_lines.' || polname AS descripcion
    FROM lectura_lineas
   WHERE expresion NOT LIKE '%has_permission(''market.purchase_order:read''%'
  UNION ALL
  SELECT 'purchase_order_lines (sin política de SELECT)'
   WHERE NOT EXISTS (SELECT 1 FROM lectura_lineas)
)
SELECT pg_temp.expect_true(118,
  'Líneas de órdenes de compra y recepciones: escribir exige su permiso, las líneas solo en borrador y leerlas, :read; las recepciones no se borran'
    || COALESCE(' — faltan: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM faltan), '')
    || COALESCE(' — sobran: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sobran), '')
    || COALESCE(' — sin exigir la orden en borrador: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sin_borrador), '')
    || COALESCE(' — lectura sin permiso: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM lectura_sin_permiso), ''),
  NOT EXISTS (SELECT 1 FROM faltan) AND NOT EXISTS (SELECT 1 FROM sobran)
  AND NOT EXISTS (SELECT 1 FROM sin_borrador) AND NOT EXISTS (SELECT 1 FROM lectura_sin_permiso));

-- 119 ─ sale_orders se borra solo con `sales.order:write` Y en borrador, con
-- el estado dentro de la política y ninguna otra condición (ningún `OR`), y
-- hay una sola política de DELETE. INSERT y UPDATE siguen solo por tenant
-- (ver 0034, "qué queda fuera"), así que no se exige permiso en ellos.
WITH borrado AS (
  SELECT COALESCE(pg_get_expr(p.polqual, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relname = 'sale_orders'
     AND p.polpermissive AND p.polcmd IN ('d', '*')
)
SELECT pg_temp.expect_true(119,
  'sale_orders: DELETE solo con sales.order:write y solo en borrador',
  (SELECT count(*) FROM borrado) = 1
  AND (SELECT count(*) FROM borrado
        WHERE expresion LIKE '%sales.order:write%'
          AND expresion LIKE '%(status = ''draft''%'
          AND expresion NOT LIKE '% OR %') = 1);

-- 120 ─ Un pedido `paid` no vuelve a borrador: sin esto, un UPDATE a `draft`
-- y un DELETE borraban una venta cobrada y desenganchaban su seña.
SELECT pg_temp.expect_fail_like(120, 'Pedido paid vuelve a draft',
  $$DO $x$
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status)
      VALUES ('11711711-0000-0000-0000-000000000117', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-117', 'paid');
      UPDATE app.sale_orders SET status = 'draft'
       WHERE id = '11711711-0000-0000-0000-000000000117';
    END $x$
  $$,
  'El pedido 11711711-0000-0000-0000-000000000117 está en paid y no puede volver a draft%');

-- 121 ─ Ni uno `cancelled`.
SELECT pg_temp.expect_fail_like(121, 'Pedido cancelled vuelve a draft',
  $$DO $x$
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status)
      VALUES ('11811811-0000-0000-0000-000000000118', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-118', 'cancelled');
      UPDATE app.sale_orders SET status = 'draft'
       WHERE id = '11811811-0000-0000-0000-000000000118';
    END $x$
  $$,
  'El pedido 11811811-0000-0000-0000-000000000118 está en cancelled y no puede volver a draft%');

-- 122 ─ Ni uno `awaiting_payment`, el único estado al que se llega desde
-- `draft`: no hay un análogo de `pending_approval` de la orden de compra, y
-- este es el control de que tampoco se vuelve de ahí.
SELECT pg_temp.expect_fail_like(122, 'Pedido awaiting_payment vuelve a draft',
  $$DO $x$
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status)
      VALUES ('11911911-0000-0000-0000-000000000119', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-119', 'awaiting_payment');
      UPDATE app.sale_orders SET status = 'draft'
       WHERE id = '11911911-0000-0000-0000-000000000119';
    END $x$
  $$,
  'El pedido 11911911-0000-0000-0000-000000000119 está en awaiting_payment y no puede volver a draft%');

-- 123 ─ Control positivo de 120 a 122: un borrador se edita sin salir de
-- `draft`, y recorre el camino feliz de la máquina de A09 hasta `delivered`
-- y `refunded`. Sin esto, un trigger que rechazara todo cambio de estado
-- pasaría los tres anteriores.
SELECT pg_temp.expect_fail_like(123, 'Pedido draft se edita y avanza por la máquina',
  $$DO $x$
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status)
      VALUES ('12012012-0000-0000-0000-000000000120', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-120', 'draft');
      UPDATE app.sale_orders SET status = 'draft', notes = 'editado'
       WHERE id = '12012012-0000-0000-0000-000000000120';
      UPDATE app.sale_orders SET status = 'awaiting_payment'
       WHERE id = '12012012-0000-0000-0000-000000000120';
      UPDATE app.sale_orders SET status = 'paid'
       WHERE id = '12012012-0000-0000-0000-000000000120';
      UPDATE app.sale_orders SET status = 'preparing'
       WHERE id = '12012012-0000-0000-0000-000000000120';
      UPDATE app.sale_orders SET status = 'ready'
       WHERE id = '12012012-0000-0000-0000-000000000120';
      UPDATE app.sale_orders SET status = 'shipped'
       WHERE id = '12012012-0000-0000-0000-000000000120';
      UPDATE app.sale_orders SET status = 'delivered'
       WHERE id = '12012012-0000-0000-0000-000000000120';
      UPDATE app.sale_orders SET status = 'refunded'
       WHERE id = '12012012-0000-0000-0000-000000000120';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 124 ─ Un pedido con una seña enganchada no se borra: la FK
-- `customer_deposits.sale_order_id` es RESTRICT y no SET NULL. Una seña existe
-- antes del cobro, así que un borrador puede tener una; con SET NULL, borrarlo
-- la desenganchaba en silencio (revisión cruzada de B11d). Para borrarlo hay
-- que desvincularla a propósito. Rechaza como superusuario: es la FK, no RLS.
SELECT pg_temp.expect_fail_like(124, 'Borrar un borrador con una seña enganchada',
  $$DO $x$
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status)
      VALUES ('12412412-0000-0000-0000-000000000124', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-124', 'draft');
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, sale_order_id)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              100000, '12412412-0000-0000-0000-000000000124');
      DELETE FROM app.sale_orders WHERE id = '12412412-0000-0000-0000-000000000124';
    END $x$
  $$,
  '%customer_deposits_sale_order_id_fkey%');

-- 125 ─ Control positivo de 124: un borrador SIN seña se borra, y uno con la
-- seña ya desvinculada también. Sin esto, una FK que rechazara todo borrado
-- de pedidos pasaría el anterior.
SELECT pg_temp.expect_fail_like(125, 'Borrar un borrador sin seña, o con la seña desvinculada',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status)
      VALUES ('12512512-0000-0000-0000-000000000125', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-125', 'draft'),
             ('12512512-0000-0000-0000-000000000126', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-126', 'draft');
      DELETE FROM app.sale_orders WHERE id = '12512512-0000-0000-0000-000000000125';
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, sale_order_id)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              100000, '12512512-0000-0000-0000-000000000126')
      RETURNING id INTO v_deposit;
      UPDATE app.customer_deposits SET sale_order_id = NULL WHERE id = v_deposit;
      DELETE FROM app.sale_orders WHERE id = '12512512-0000-0000-0000-000000000126';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 126 ─ Una línea de orden de compra no cambia de orden. Las políticas de
-- INSERT y DELETE de `purchase_order_lines` (0034) exigen la orden padre en
-- `draft`; la de UPDATE no mira el estado, y un UPDATE de `purchase_order_id`
-- hacía lo que ellas prohíben: mover la línea de una orden enviada a un
-- borrador la dejaba VACÍA, y mover una de un borrador a una orden enviada le
-- AGREGABA una (revisión cruzada de B11b/c/d, 0036). Una política de UPDATE no
-- puede comparar OLD con NEW; `trg_po_line_no_reparent` sí. Rechaza como
-- superusuario: es el trigger, no RLS.
SELECT pg_temp.expect_fail_like(126, 'Mover una línea de una orden de compra enviada a un borrador',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('12612612-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-126A', 'sent', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now());
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency, created_by)
      VALUES ('12612612-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-126B', 'draft', 'USD',
              '22222222-2222-2222-2222-222222222222');
      INSERT INTO app.purchase_order_lines
        (id, tenant_id, purchase_order_id, variant_id, qty_ordered, uom, unit_price_minor)
      VALUES ('12612612-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111',
              '12612612-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001',
              2, 'unit', 5000);
      UPDATE app.purchase_order_lines
         SET purchase_order_id = '12612612-0000-0000-0000-000000000002'
       WHERE id = '12612612-0000-0000-0000-0000000000a1';
    END $x$
  $$,
  'La línea 12612612-0000-0000-0000-0000000000a1 pertenece a la orden de compra 12612612-0000-0000-0000-000000000001 y no puede pasar a la orden 12612612-0000-0000-0000-000000000002%');

-- 127 ─ Control positivo de 126: lo que SÍ se edita en una línea de una orden
-- enviada pasa. La recepción actualiza `qty_received` (el precio y la
-- cantidad pedida se congelan desde 0050, invariante 253), y un UPDATE que reenvía la misma
-- `purchase_order_id` no es un cambio de orden. Sin esto, un trigger que
-- rechazara todo UPDATE de líneas pasaría el anterior.
SELECT pg_temp.expect_fail_like(127, 'Editar una línea de una orden enviada sin cambiarla de orden',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('12712712-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-127', 'sent', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now());
      INSERT INTO app.purchase_order_lines
        (id, tenant_id, purchase_order_id, variant_id, qty_ordered, uom, unit_price_minor)
      VALUES ('12712712-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111',
              '12712712-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001',
              2, 'unit', 5000);
      UPDATE app.purchase_order_lines SET qty_received = 1
       WHERE id = '12712712-0000-0000-0000-0000000000a1';
      UPDATE app.purchase_order_lines SET purchase_order_id = '12712712-0000-0000-0000-000000000001'
       WHERE id = '12712712-0000-0000-0000-0000000000a1';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- WP-B11f (0037_read_permission_ledger_costs.sql): leer el ledger y sus capas de
-- costo exige `inventory.stock:read`, como los lotes. Los invariantes 128 y 129
-- leen el TEXTO de las políticas y la matriz sembrada, con el límite de siempre:
-- no prueban que la política haga lo que dice. Eso lo prueba, conectado como
-- joda_api con cada rol, write_permissions.test.ts.
-- ─────────────────────────────────────────────────────────────────────

-- 128 ─ Cada política permisiva que cubre el SELECT de `inventory_movements` y
-- de `movement_cost_allocations` exige `inventory.stock:read`, sin `true` y sin
-- una rama `OR` que la abra (por ejemplo, a las filas `sale`, como sugería la
-- fila de WP-B11f: son las que traen el costo de lo que el vendedor vendió), y
-- ninguna es FOR ALL; y cada tabla tiene al menos una. Con la `tenant_access`
-- de 0014 o la `tenant_access_select` de 0034, el vendedor leía el costo de
-- cada movimiento y, sumando las capas, el mismo total. El nombre lista las
-- culpables y las tablas sin política de lectura.
WITH ledger(tabla) AS (
  VALUES ('inventory_movements'), ('movement_cost_allocations')
), lectura AS (
  SELECT c.relname AS tabla, p.polname, p.polcmd,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN ledger l ON l.tabla = c.relname
   WHERE n.nspname = 'app' AND p.polpermissive AND p.polcmd IN ('r', '*')
), sin_permiso AS (
  SELECT tabla || '.' || polname AS descripcion
    FROM lectura
   WHERE polcmd = '*'
      OR expresion NOT LIKE '%has_permission(''inventory.stock:read''%'
      OR expresion ~ '\mtrue\M'
      OR expresion LIKE '% OR %'
), sin_politica AS (
  SELECT l.tabla || ' (sin política de SELECT)' AS descripcion
    FROM ledger l
   WHERE NOT EXISTS (SELECT 1 FROM lectura x WHERE x.tabla = l.tabla)
)
SELECT pg_temp.expect_true(128,
  'Leer el ledger y sus capas de costo exige inventory.stock:read, sin true ni rama OR'
    || COALESCE(' — sin permiso: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sin_permiso), '')
    || COALESCE(' — sin política: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sin_politica), ''),
  NOT EXISTS (SELECT 1 FROM sin_permiso) AND NOT EXISTS (SELECT 1 FROM sin_politica));

-- 129 ─ La trampa de la lectura del ledger. En los roles sembrados
-- (`is_system`, de cualquier tenant), todo permiso que escribe un movimiento
-- viene con `inventory.stock:read`: `INSERT ... RETURNING` evalúa también la
-- política de lectura, y un rol que escribe sin leer recibe 42501 en el
-- `create` de Prisma. Única excepción, registrada para WP-C19: el vendedor
-- escribe el movimiento `sale` (`sales.order:write`) sin poder leerlo, a
-- propósito (es el costo de lo que vendió); lo registra SIN `RETURNING`. Si
-- C19 la resuelve de otro modo, se quita de acá. Los roles que crea un
-- administrador no entran: validar el par al crearlos es de WP-C24. Los seis
-- permisos son los de la política de INSERT (invariante 114).
WITH escribe(permiso) AS (
  VALUES ('sales.order:write'), ('inventory.stock:adjust'), ('inventory.decant:execute'),
         ('market.purchase_order:receive'), ('sales.order:refund'),
         ('market.purchase_order:write')
), roles_sembrados AS (
  SELECT id, code, tenant_id FROM app.roles WHERE is_system
), escribe_sin_leer AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ') → ' || e.permiso AS descripcion
    FROM roles_sembrados r
    JOIN app.role_permissions w ON w.role_id = r.id
    JOIN escribe e ON e.permiso = w.permission_code
   WHERE NOT EXISTS (SELECT 1 FROM app.role_permissions l
                      WHERE l.role_id = r.id AND l.permission_code = 'inventory.stock:read')
     AND NOT (r.code = 'vendedor' AND e.permiso = 'sales.order:write')
)
SELECT pg_temp.expect_true(129,
  'Ningún rol sembrado escribe un movimiento sin poder leerlo (salvo el vendedor con sale, WP-C19)'
    || COALESCE(' — escriben sin leer: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM escribe_sin_leer), ''),
  (SELECT count(*) FROM roles_sembrados) >= 4 AND NOT EXISTS (SELECT 1 FROM escribe_sin_leer));

-- 130 ─ El vendedor sembrado no tiene `inventory.stock:read`. Es lo que hace
-- que la decisión de José (el vendedor no obtiene el costo de un movimiento ni
-- de un lote) sea cierta: con ese permiso, 128 se cumpliría y el vendedor
-- leería igual el ledger, los lotes y las capas. Si el negocio decide darle
-- otra vista del stock, es un permiso nuevo, no este.
WITH vendedores AS (
  SELECT id FROM app.roles WHERE is_system AND code = 'vendedor'
)
SELECT pg_temp.expect_true(130,
  'El vendedor sembrado no tiene inventory.stock:read: no lee costos de lotes ni del ledger',
  (SELECT count(*) FROM vendedores) >= 1
  AND NOT EXISTS (SELECT 1 FROM app.role_permissions rp
                    JOIN vendedores v ON v.id = rp.role_id
                   WHERE rp.permission_code = 'inventory.stock:read'));

-- 131 ─ El mensaje del disparador de las capas de costo no dice el costo a
-- quien no puede leerlo. Rechaza una capa que no cuadra con `Capas de costo del
-- movimiento N no cuadran: asignado=X declarado=Y`, y Y es el costo del
-- movimiento: con una capa de 1 sobre un movimiento ajeno, el vendedor lo leía
-- en el error aunque ya no pudiera leer el ledger (0037). Acá no hay sesión de
-- staff (`has_permission` da falso), así que el rechazo tiene que ser el sin
-- cifras, y con ese texto exacto: sin `%` al final, un mensaje con montos
-- agregados no coincide. El control con permiso, que sí los trae, lo prueba
-- write_permissions.test.ts.
SELECT pg_temp.expect_fail_like(131, 'Capa que no cuadra, sin permiso de lectura: el rechazo no trae los montos',
  $$DO $x$
    DECLARE
      v_mov bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', 1, 'ml', 'adjustment', 5000)
      RETURNING id INTO v_mov;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_mov,
              '99999999-0000-0000-0000-000000000002', 1, 1, 1);
      SET CONSTRAINTS app.trg_cost_allocation_matches IMMEDIATE;
    END $x$
  $$,
  'Capas de costo del movimiento % no cuadran con el costo del movimiento');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B17 (0038_variant_online_visible_types.sql, RN-CAT-02): solo `sealed`,
-- `decant` y `unit` se publican en la tienda. El CHECK es una lista blanca;
-- el motivo del rechazo se pide por nombre de constraint, porque estas filas
-- cumplen los demás CHECK de la tabla (tamaño, unidad de medida): lo único
-- que las puede rechazar es la visibilidad.
-- ─────────────────────────────────────────────────────────────────────

-- 132 ─ Un tester no se publica. Frasco de exhibición, con su `size_ml`.
SELECT pg_temp.expect_fail_like(132, 'Variante tester con online_visible = true',
  $$INSERT INTO app.product_variants
      (tenant_id, product_id, sku, variant_type, uom, size_ml, price_pyg, online_visible)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '44444444-4444-4444-4444-444444444444', 'INV-132-TESTER', 'tester', 'unit', 125, 0, true)$$,
  '%product_variants_online_visible_type_check%');

-- 133 ─ Un insumo no se publica.
SELECT pg_temp.expect_fail_like(133, 'Variante supply con online_visible = true',
  $$INSERT INTO app.product_variants
      (tenant_id, product_id, sku, variant_type, uom, price_pyg, online_visible)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '44444444-0000-0000-0000-00000000aaaa', 'INV-133-SUPPLY', 'supply', 'unit', 0, true)$$,
  '%product_variants_online_visible_type_check%');

-- 134 ─ Un granel no se publica. Se prueba en un producto sin granel
-- (`44444444-0000-0000-0000-00000000aaaa`): en el de Layton el índice único
-- del 84 también lo rechazaría, y un rechazo por otro motivo no prueba el CHECK.
SELECT pg_temp.expect_fail_like(134, 'Variante bulk con online_visible = true',
  $$INSERT INTO app.product_variants
      (tenant_id, product_id, sku, variant_type, uom, price_pyg, online_visible)
    VALUES ('11111111-1111-1111-1111-111111111111',
            '44444444-0000-0000-0000-00000000aaaa', 'INV-134-BULK', 'bulk', 'ml', 0, true)$$,
  '%product_variants_online_visible_type_check%');

-- 135 ─ Encender el flag de una variante que ya existe también se rechaza: el
-- CHECK vale en el UPDATE, no solo al insertar. Es el caso que antes cubría la
-- normalización de `updateVariant` (el granel de Layton, que el smoke dejó en
-- `false`), y el que reabre cualquier UPDATE directo o el procedimiento de
-- publicación de WP-C08g.
SELECT pg_temp.expect_fail_like(135, 'UPDATE online_visible = true sobre el granel existente',
  $$UPDATE app.product_variants SET online_visible = true
     WHERE id = '55555555-0000-0000-0000-000000000002'$$,
  '%product_variants_online_visible_type_check%');

-- 136 ─ Control positivo de 132 a 135: las tres variantes que sí se publican
-- aceptan el flag. Sin él, un CHECK que rechazara todo `online_visible = true`
-- pasaría las cuatro pruebas de arriba.
SELECT pg_temp.expect_fail_like(136, 'Sellado, decant y unit aceptan online_visible = true',
  $$DO $x$
    BEGIN
      INSERT INTO app.product_variants
        (tenant_id, product_id, sku, variant_type, uom, size_ml, price_pyg, online_visible)
      VALUES
        ('11111111-1111-1111-1111-111111111111',
         '44444444-4444-4444-4444-444444444444', 'INV-136-SEALED', 'sealed', 'unit', 50, 0, true),
        ('11111111-1111-1111-1111-111111111111',
         '44444444-4444-4444-4444-444444444444', 'INV-136-DECANT', 'decant', 'ml', 5, 0, true);
      INSERT INTO app.product_variants
        (tenant_id, product_id, sku, variant_type, uom, price_pyg, online_visible)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '44444444-0000-0000-0000-00000000aaaa', 'INV-136-UNIT', 'unit', 'unit', 0, true);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B18 (0039_decant_plan_lots_and_cost_layer_permission.sql, H1 y H3 de la
-- revisión de WP-C13): el vendedor planifica un decant sin leer lotes, y una
-- línea de venta tiene una sola orden de fraccionamiento activa.
--
-- 137 a 139 miran la forma (el seed y la firma); 140 a 145 ejercen la función
-- conectados como `joda_api` (`SET LOCAL ROLE`, la credencial del runtime y no
-- el superusuario que elude RLS), con una sesión de staff viva creada dentro
-- del propio bloque y revertida con él; 146 y 147 prueban el índice. El
-- comportamiento completo, con el vendedor, el depósito y un tenant vecino
-- con sus propios lotes, lo prueba `decant_plan_lots.test.ts`.
--
-- Cada bloque termina en una excepción (`aceptado` si la condición se cumplió):
-- así se revierte todo lo que creó, incluido el `SET LOCAL ROLE`, que de otro
-- modo dejaría al resto del archivo corriendo como `joda_api`.
-- ─────────────────────────────────────────────────────────────────────

-- Un usuario de staff del tenant (por defecto, el del smoke) con el rol de ese
-- código y una sesión viva. El id de usuario es `b1800000-…-<n>` y el de la
-- sesión `b1850000-…-<n>`.
CREATE OR REPLACE FUNCTION pg_temp.b18_actor(
  p_role text, p_n int, p_tenant uuid DEFAULT '11111111-1111-1111-1111-111111111111'
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_user uuid := ('b1800000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
  v_session uuid := ('b1850000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
BEGIN
  INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name)
  VALUES (v_user, p_tenant, 'sub-b18-' || p_n, 'b18-' || p_n || '@joda.test', 'Actor B18 ' || p_n);
  INSERT INTO app.staff_user_roles (staff_user_id, role_id, tenant_id)
  SELECT v_user, r.id, r.tenant_id FROM app.roles r WHERE r.tenant_id = p_tenant AND r.code = p_role;
  INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at)
  VALUES (v_session, p_tenant, v_user, now() + interval '8 hours');
END $$;

-- 137 ─ `inventory.decant:plan` está en el catálogo y en los cuatro roles de
-- sistema de cada tenant, y en ningún otro rol: ni un rol de sistema que no
-- esté en la lista ni uno personalizado. Sin él en el vendedor, vender un
-- decant vuelve a necesitar `inventory.stock:read`; en un rol de más, la
-- planificación se abre a quien no debe. El nombre lista las culpables.
WITH roles_sistema AS (
  SELECT id, code, tenant_id FROM app.roles WHERE is_system
), tiene AS (
  SELECT rp.role_id FROM app.role_permissions rp
   WHERE rp.permission_code = 'inventory.decant:plan'
), faltan AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ')' AS descripcion
    FROM roles_sistema r
   WHERE r.code IN ('owner', 'manager', 'vendedor', 'deposito')
     AND r.id NOT IN (SELECT role_id FROM tiene)
), sobran AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ')' AS descripcion
    FROM app.roles r
    JOIN tiene t ON t.role_id = r.id
   WHERE NOT (r.is_system AND r.code IN ('owner', 'manager', 'vendedor', 'deposito'))
)
SELECT pg_temp.expect_true(137,
  'inventory.decant:plan está en el catálogo y solo en owner, manager, vendedor y deposito'
    || COALESCE(' — faltan: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM faltan), '')
    || COALESCE(' — sobran: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sobran), ''),
  EXISTS (SELECT 1 FROM app.permissions WHERE code = 'inventory.decant:plan')
  AND (SELECT count(*) FROM roles_sistema) >= 4
  AND NOT EXISTS (SELECT 1 FROM faltan) AND NOT EXISTS (SELECT 1 FROM sobran));

-- 138 ─ El vendedor sembrado planifica, pero no ejecuta ni lee lotes:
-- `plan` no es una puerta de atrás hacia `inventory.decant:execute` (la política
-- de `inventory_movements` del consumo del granel, 0034) ni hacia
-- `inventory.stock:read` (el 130). Si se le diera uno de los dos para
-- planificar, volverían los costos de lote al vendedor.
WITH vendedores AS (
  SELECT id FROM app.roles WHERE is_system AND code = 'vendedor'
)
SELECT pg_temp.expect_true(138,
  'El vendedor sembrado tiene inventory.decant:plan y no tiene inventory.decant:execute',
  (SELECT count(*) FROM vendedores) >= 1
  AND NOT EXISTS (SELECT 1 FROM vendedores v
                   WHERE NOT EXISTS (SELECT 1 FROM app.role_permissions rp
                                      WHERE rp.role_id = v.id
                                        AND rp.permission_code = 'inventory.decant:plan'))
  AND NOT EXISTS (SELECT 1 FROM app.role_permissions rp
                    JOIN vendedores v ON v.id = rp.role_id
                   WHERE rp.permission_code = 'inventory.decant:execute'));

-- 139 ─ La función de los lotes candidatos: una sola, SECURITY DEFINER con
-- `search_path` fijo, que devuelve exactamente `lot_id`, `available` y
-- `opened_at` (ningún costo ni proveedor), que no se puede ejecutar por PUBLIC
-- ni por `joda_readonly` (el storefront) y sí por `joda_api`. El 30 y el 40
-- ya cubren el dueño y el `search_path` de toda SECURITY DEFINER; acá se pide
-- por nombre para que borrarla o ensancharla no pase desapercibido.
WITH f AS (
  SELECT p.oid, p.prosecdef, p.provolatile, p.proconfig, p.proacl, p.proowner,
         p.proargnames, p.proargmodes, p.proallargtypes
    FROM pg_proc p
   WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'list_decant_plan_lots'
)
SELECT pg_temp.expect_true(139,
  'list_decant_plan_lots: SECURITY DEFINER, devuelve solo lot_id/available/opened_at, solo joda_api la ejecuta',
  (SELECT count(*) FROM f) = 1
  AND (SELECT bool_and(prosecdef) FROM f)
  AND (SELECT bool_and('search_path=app, pg_temp' = ANY (COALESCE(proconfig, '{}'))) FROM f)
  AND (SELECT bool_and(provolatile = 's') FROM f)
  AND (SELECT bool_and(proargnames = ARRAY['p_variant_id', 'lot_id', 'available', 'opened_at']
                       AND proargmodes = ARRAY['i', 't', 't', 't']::"char"[]
                       AND proallargtypes = ARRAY['uuid'::regtype::oid, 'uuid'::regtype::oid,
                                                  'app.qty'::regtype::oid,
                                                  'timestamptz'::regtype::oid])
         FROM f)
  AND NOT EXISTS (SELECT 1 FROM f,
                    aclexplode(COALESCE(f.proacl, acldefault('f', f.proowner))) a
                   WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')
  AND (SELECT bool_and(has_function_privilege('joda_api', oid, 'EXECUTE')) FROM f)
  AND NOT (SELECT bool_or(has_function_privilege('joda_readonly', oid, 'EXECUTE')) FROM f));

-- 140 ─ Control positivo y la razón de ser de la función: el vendedor, conectado
-- como `joda_api` y SIN `inventory.stock:read`, no lee ningún lote
-- (`inventory_lots` le da cero filas) y aun así la función le entrega el granel
-- abierto del tenant con su cantidad y su fecha de apertura, los mismos valores
-- que tiene el lote, y con exactamente esas tres columnas.
SELECT pg_temp.expect_fail_like(140, 'El vendedor planifica sin leer lotes: la función le entrega lot_id, disponible y apertura',
  $$DO $x$
    DECLARE
      v_bulk constant uuid := '55555555-0000-0000-0000-000000000002';
      v_lot constant uuid := '99999999-0000-0000-0000-000000000002';
      v_opened timestamptz;
      v_hand numeric;
      v_direct int;
      v_rows int;
      v_keys text;
      v_got_lot text;
      v_got_available numeric;
      v_got_opened timestamptz;
    BEGIN
      SELECT l.opened_at INTO v_opened FROM app.inventory_lots l WHERE l.id = v_lot;
      SELECT b.on_hand INTO v_hand FROM app.inventory_balances b WHERE b.lot_id = v_lot;
      PERFORM pg_temp.b18_actor('vendedor', 140);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000140', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000140', true);
      SELECT count(*) INTO v_direct FROM app.inventory_lots;
      SELECT count(*), min(f.lot_id::text), min(f.available), min(f.opened_at)
        INTO v_rows, v_got_lot, v_got_available, v_got_opened
        FROM app.list_decant_plan_lots(v_bulk) f;
      SELECT string_agg(k, ',' ORDER BY k) INTO v_keys
        FROM (SELECT DISTINCT jsonb_object_keys(to_jsonb(f)) AS k
                FROM app.list_decant_plan_lots(v_bulk) f) s;
      IF v_direct = 0 AND v_rows = 1 AND v_got_lot = v_lot::text
         AND v_got_available = v_hand AND v_got_opened = v_opened
         AND v_keys = 'available,lot_id,opened_at' THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO directo=% filas=% lote=% disponible=% (esperado %) apertura=% columnas=%',
        v_direct, v_rows, v_got_lot, v_got_available, v_hand, v_got_opened, v_keys;
    END $x$
  $$,
  'aceptado');

-- 141 ─ Sin `inventory.decant:plan` la función RECHAZA, no devuelve un vacío:
-- un vacío es indistinguible de «no hay granel», el engaño de H1. Un rol que
-- lee lotes y ejecuta decants (y no puede planificar) es el vecino más
-- plausible.
SELECT pg_temp.expect_fail_like(141, 'Sin inventory.decant:plan la función rechaza (42501), no devuelve un vacío',
  $$DO $x$
    BEGIN
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('b1860000-0000-0000-0000-000000000141', '11111111-1111-1111-1111-111111111111',
              'b18-sin-plan', 'Sin plan');
      INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
      VALUES ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000000141',
              'inventory.stock:read'),
             ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000000141',
              'inventory.decant:execute');
      PERFORM pg_temp.b18_actor('b18-sin-plan', 141);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000141', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000141', true);
      PERFORM * FROM app.list_decant_plan_lots('55555555-0000-0000-0000-000000000002');
      RAISE EXCEPTION 'devolvió filas o un vacío';
    END $x$
  $$,
  'Falta el permiso inventory.decant:plan%');

-- 142 ─ Sin sesión de staff vigente tampoco: aunque el usuario tenga el
-- permiso, una audiencia que no es `staff`, una sesión que no existe o ningún
-- `app.session_id` rechazan las tres. Es lo que distingue a la función de una
-- lectura abierta a quien sabe un `user_id`.
SELECT pg_temp.expect_fail_like(142, 'Sin sesión de staff vigente la función rechaza: audiencia system, sesión inexistente y sin sesión',
  $$DO $x$
    DECLARE
      v_ctx record;
      v_rechazos int := 0;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 142);
      SET LOCAL ROLE joda_api;
      FOR v_ctx IN
        SELECT * FROM (VALUES
          ('system', 'b1850000-0000-0000-0000-000000000142'),
          ('staff',  'b1850000-0000-0000-0000-0000000f0142'),
          ('staff',  '')
        ) AS t(audience, session_id)
      LOOP
        PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000142', true),
                set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
                set_config('app.audience', v_ctx.audience, true),
                set_config('app.session_id', v_ctx.session_id, true);
        BEGIN
          PERFORM * FROM app.list_decant_plan_lots('55555555-0000-0000-0000-000000000002');
        EXCEPTION WHEN insufficient_privilege THEN
          IF SQLERRM LIKE 'Falta el permiso inventory.decant:plan%' THEN
            v_rechazos := v_rechazos + 1;
          END IF;
        END;
      END LOOP;
      IF v_rechazos = 3 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 3 contextos rechazaron', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- 143 ─ Sin tenant en el contexto: rechaza. Una SECURITY DEFINER ve las filas
-- de todos los tenants; sin tenant, «filtrar por el tenant de la sesión» no
-- filtraría nada.
SELECT pg_temp.expect_fail_like(143, 'Sin tenant en el contexto la función rechaza (42501), no devuelve lotes',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 143);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000143', true),
              set_config('app.tenant_id', '', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000143', true);
      PERFORM * FROM app.list_decant_plan_lots('55555555-0000-0000-0000-000000000002');
      RAISE EXCEPTION 'devolvió filas o un vacío';
    END $x$
  $$,
  'No hay tenant en el contexto%');

-- 144 ─ Una sombra en `pg_temp` no cambia nada. En una SECURITY DEFINER sin
-- `search_path` fijo, `pg_temp` se busca primero (verificado como `joda_api`
-- en WP-B10 sobre has_permission). Con tablas temporales falsas de
-- `role_permissions`, `staff_user_roles`, `inventory_lots`,
-- `inventory_balances` y `product_variants`, y `pg_temp` primero en el
-- `search_path` de la sesión: (a) quien NO tiene el permiso sigue rechazado
-- aunque la sombra se lo otorgue, y (b) quien lo tiene sigue recibiendo los
-- lotes reales aunque la sombra diga que no hay ninguno.
SELECT pg_temp.expect_fail_like(144, 'Una sombra en pg_temp no otorga el permiso ni cambia los lotes que la función devuelve',
  $$DO $x$
    DECLARE
      v_denegado boolean := false;
      v_rows int;
    BEGIN
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('b1860000-0000-0000-0000-000000000144', '11111111-1111-1111-1111-111111111111',
              'b18-sin-plan-144', 'Sin plan 144');
      PERFORM pg_temp.b18_actor('b18-sin-plan-144', 144);
      PERFORM pg_temp.b18_actor('vendedor', 1440);
      SET LOCAL ROLE joda_api;
      CREATE TEMP TABLE role_permissions (LIKE app.role_permissions);
      CREATE TEMP TABLE staff_user_roles (LIKE app.staff_user_roles);
      CREATE TEMP TABLE inventory_lots (LIKE app.inventory_lots);
      CREATE TEMP TABLE inventory_balances (LIKE app.inventory_balances);
      CREATE TEMP TABLE product_variants (LIKE app.product_variants);
      INSERT INTO pg_temp.role_permissions (tenant_id, role_id, permission_code)
      VALUES ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000000144',
              'inventory.decant:plan');
      PERFORM set_config('search_path', 'pg_temp, app, public', true);
      PERFORM set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true);
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000144', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000144', true);
      BEGIN
        PERFORM * FROM app.list_decant_plan_lots('55555555-0000-0000-0000-000000000002');
      EXCEPTION WHEN insufficient_privilege THEN
        v_denegado := true;
      END;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000001440', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000001440', true);
      SELECT count(*) INTO v_rows
        FROM app.list_decant_plan_lots('55555555-0000-0000-0000-000000000002');
      IF v_denegado AND v_rows = 1 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO denegado=% filas=% (esperado true y 1)', v_denegado, v_rows;
    END $x$
  $$,
  'aceptado');

-- 145 ─ La función filtra por el tenant de la sesión: el dueño de OTRO tenant,
-- con todos los permisos, no obtiene los lotes de una variante que no es suya.
-- Un rechazo, no un vacío ni los lotes ajenos (una SECURITY DEFINER ve los
-- de todos los tenants).
SELECT pg_temp.expect_fail_like(145, 'El dueño de otro tenant no obtiene los lotes de una variante ajena',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('18181818-0000-0000-0000-000000000145', 'tenant-inv-145', 'Inv 145 SA', 'Inv 145');
      PERFORM app.seed_roles('18181818-0000-0000-0000-000000000145');
      PERFORM pg_temp.b18_actor('owner', 145, '18181818-0000-0000-0000-000000000145');
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000145', true),
              set_config('app.tenant_id', '18181818-0000-0000-0000-000000000145', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000145', true);
      PERFORM * FROM app.list_decant_plan_lots('55555555-0000-0000-0000-000000000002');
      RAISE EXCEPTION 'devolvió filas o un vacío';
    END $x$
  $$,
  'La variante % no existe en el tenant de la sesión');

-- 146 ─ Una línea de venta tiene una sola orden de fraccionamiento activa
-- (H3): el smoke ya tiene una `done` para la línea `cccccccc-…-0a`, y una
-- segunda, sea cual sea su estado salvo `cancelled`, la rechaza el índice
-- único parcial y no otra barrera. La `Idempotency-Key` no lo garantiza: la
-- elige el cliente.
SELECT pg_temp.expect_fail_like(146, 'Segunda orden activa para la misma línea de venta',
  $$INSERT INTO app.decant_work_orders
      (tenant_id, source_lot_id, target_variant_id, sale_order_id, sale_order_line_id,
       qty_units, ml_per_unit, ml_expected, waste_expected)
    VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
            '55555555-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000001',
            'cccccccc-0000-0000-0000-00000000000a', 1, 10.000, 10.000, 0.200)$$,
  '%decant_wo_one_active_per_line%');

-- 147 ─ Control positivo de 146: cancelar la orden permite replanificar la
-- línea, y las órdenes sin línea (decants para stock, C13b) conviven: un NULL
-- no choca en un índice único. Sin esto, un índice que rechazara todo
-- segundo insert, o que dejara una sola orden sin línea, pasaría el 146.
SELECT pg_temp.expect_fail_like(147, 'Replanificar una línea tras cancelar su orden, y órdenes sin línea',
  $$DO $x$
    BEGIN
      -- Una línea propia con su orden pendiente: la `done` de la línea `…0a` ya no se cancela
      -- (WP-C13c, 0045: una orden ejecutada es terminal), así que el control positivo cancela
      -- una orden que sí se puede cancelar.
      INSERT INTO app.sale_order_lines (id, tenant_id, sale_order_id, variant_id, qty, uom,
                                        unit_price_pyg, line_total_pyg, vat_rate, vat_pyg)
      VALUES ('cccccccc-0000-0000-0000-000000000147',
              '11111111-1111-1111-1111-111111111111',
              'cccccccc-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000003',
              1, 'ml', 245000, 245000, 'iva_10', app.vat_from_gross(245000, 'iva_10'));
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, sale_order_id, sale_order_line_id,
         qty_units, ml_per_unit, ml_expected, waste_expected)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000001',
              'cccccccc-0000-0000-0000-000000000147', 1, 10.000, 10.000, 0.200);
      UPDATE app.decant_work_orders SET status = 'cancelled'
       WHERE sale_order_line_id = 'cccccccc-0000-0000-0000-000000000147';
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, sale_order_id, sale_order_line_id,
         qty_units, ml_per_unit, ml_expected, waste_expected)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000001',
              'cccccccc-0000-0000-0000-000000000147', 1, 10.000, 10.000, 0.200);
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected,
         waste_expected)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200),
             ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B11e (misma migración): las capas de costo de una salida exigen el
-- permiso del movimiento al que pertenecen, y solo se atan a un movimiento de
-- la transacción de quien las escribe. Como el 114 para el ledger, estos dos
-- leen el TEXTO de la política y de la función: no prueban que hagan lo que
-- dicen. Eso lo prueba, conectado como joda_api con cada rol,
-- `write_permissions.test.ts`. Acá no se puede: los bloques de este archivo
-- corren dentro de una subtransacción (el `EXCEPTION` de expect_*), y un
-- movimiento insertado en una subtransacción no es «de esta transacción» para
-- la función (su `xmin` es el de la subtransacción; falla cerrado).
-- ─────────────────────────────────────────────────────────────────────

-- 148 ─ movement_cost_allocations tiene UNA política de escritura, la de
-- INSERT, que consulta el permiso del movimiento por la función y no es
-- `true`; ninguna de UPDATE, DELETE ni FOR ALL (las capas son append-only); y
-- la política de INSERT no se queda en un `has_permission` suelto que
-- ignore el tipo del movimiento. Con la `tenant_access_insert` (`true`) de
-- 0037 el vendedor registraba capas sobre cualquier movimiento. El nombre
-- lista las culpables.
WITH politicas AS (
  SELECT p.polname, p.polcmd,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '')
           || ' ' || COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') AS expresion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relname = 'movement_cost_allocations'
     AND p.polpermissive AND p.polcmd IN ('a', 'w', 'd', '*')
), de_insert AS (
  SELECT * FROM politicas WHERE polcmd = 'a'
), sobran AS (
  SELECT polname AS descripcion FROM politicas WHERE polcmd <> 'a'
), sin_funcion AS (
  SELECT polname AS descripcion FROM de_insert
   WHERE expresion NOT LIKE '%can_allocate_cost_to_movement(movement_id)%'
      OR expresion ~ '\mtrue\M'
)
SELECT pg_temp.expect_true(148,
  'Capas de costo: una sola política de escritura (INSERT), por el permiso del movimiento y sin true'
    || COALESCE(' — sobran: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sobran), '')
    || COALESCE(' — sin la función: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sin_funcion), ''),
  (SELECT count(*) FROM de_insert) = 1 AND NOT EXISTS (SELECT 1 FROM sobran)
  AND NOT EXISTS (SELECT 1 FROM sin_funcion));

-- 149 ─ La función que decide la política nombra todos los valores de
-- `movement_type` y los seis permisos del mapeo (el mismo del 114), pide que el
-- movimiento sea de esta transacción (`xmin`), filtra por el tenant de la
-- sesión, rechaza lo que no mapea (`ELSE false`) y solo la ejecuta `joda_api`.
-- Un valor de enum agregado después y no mapeado se rechaza (falla cerrado),
-- pero este invariante falla para obligar a decidirlo a propósito. Lleva su propia
-- copia de los seis permisos: NO compara contra la política del movimiento (un
-- cambio en 0034 no lo dispara); que el mapeo de las capas coincida con el del
-- movimiento, tipo por tipo, lo prueban los casos de write_permissions.test.ts.
-- El nombre lista las culpables.
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig, p.proacl, p.proowner, p.prosrc
    FROM pg_proc p
   WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'can_allocate_cost_to_movement'
), tipos_sin_cubrir AS (
  SELECT t::text AS descripcion
    FROM unnest(enum_range(NULL::app.movement_type)) AS t, f
   WHERE f.prosrc NOT LIKE '%WHEN ''' || t::text || '''%'
), permisos_sin_usar AS (
  SELECT v.permiso AS descripcion
    FROM (VALUES ('sales.order:write'), ('inventory.stock:adjust'),
                 ('inventory.decant:execute'), ('market.purchase_order:receive'),
                 ('sales.order:refund'), ('market.purchase_order:write')) AS v(permiso), f
   WHERE f.prosrc NOT LIKE '%has_permission(''' || v.permiso || '''%'
)
SELECT pg_temp.expect_true(149,
  'La función de las capas cubre todo movement_type y los seis permisos, exige un movimiento de esta transacción y del tenant'
    || COALESCE(' — tipos sin cubrir: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM tipos_sin_cubrir), '')
    || COALESCE(' — permisos sin usar: '
                || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM permisos_sin_usar), ''),
  (SELECT count(*) FROM f) = 1
  AND (SELECT bool_and(prosecdef) FROM f)
  AND (SELECT bool_and('search_path=app, pg_temp' = ANY (COALESCE(proconfig, '{}'))) FROM f)
  AND NOT EXISTS (SELECT 1 FROM tipos_sin_cubrir)
  AND NOT EXISTS (SELECT 1 FROM permisos_sin_usar)
  AND (SELECT bool_and(prosrc LIKE '%m.xmin = pg_catalog.pg_current_xact_id()%') FROM f)
  AND (SELECT bool_and(prosrc LIKE '%m.tenant_id = app.current_tenant_id()%') FROM f)
  AND (SELECT bool_and(prosrc ~ 'ELSE\s+false') FROM f)
  AND NOT EXISTS (SELECT 1 FROM f,
                    aclexplode(COALESCE(f.proacl, acldefault('f', f.proowner))) a
                   WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')
  AND (SELECT bool_and(has_function_privilege('joda_api', oid, 'EXECUTE')) FROM f));

-- ─────────────────────────────────────────────────────────────────────
-- WP-C18a (0040_stock_reservation_lot_unit_variant.sql): la variante de una
-- reserva es la de su lote y la de su unidad serializada. Mismo patrón que el
-- 68 (movimientos) y el 86 (unidades), ahora para `stock_reservations`.
--
-- Los intentos de 150 a 157 corren conectados como `joda_api` (`SET LOCAL
-- ROLE`, la credencial del runtime y no el superusuario, que elude RLS) con el
-- contexto de tenant fijado como lo hace `withTenantTx`; los datos de partida
-- de cada bloque se crean antes, como superusuario, porque después de `SET
-- LOCAL ROLE` ya no se puede. El 158 corre como superusuario a propósito: no
-- hay política de DELETE, y como `joda_api` el borrado daría cero filas. El
-- nombre de la restricción que rechaza va en el patrón, porque "hubo un
-- error" no prueba que haya sido la FK de esta migración. Cada bloque termina
-- en una excepción: así se revierte todo lo que creó, incluido el `SET LOCAL
-- ROLE`, que de otro modo dejaría al resto del archivo corriendo como
-- `joda_api`. Los datos de partida salen del smoke: dos variantes de insumo
-- del tenant real (`…a001` con el lote `…a1`, y `…a002`).
-- ─────────────────────────────────────────────────────────────────────

-- Un dueño con sesión viva en el tenant (por defecto, el del smoke) y la
-- conexión convertida en `joda_api` con el contexto que fija la API. Se llama
-- ANTES de tocar nada como joda_api: después de `SET LOCAL ROLE` ya no se
-- pueden crear usuarios ni sesiones. El id de usuario es `b1800000-…-<n>`.
CREATE OR REPLACE FUNCTION pg_temp.c18a_as_api(
  p_n int, p_tenant uuid DEFAULT '11111111-1111-1111-1111-111111111111'
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.b18_actor('owner', p_n, p_tenant);
  SET LOCAL ROLE joda_api;
  -- Como la API: sin `app` en el search_path (una política que dependiera de él fallaría).
  SET LOCAL search_path = public;
  PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-' || lpad(p_n::text, 12, '0'), true),
          set_config('app.tenant_id', p_tenant::text, true),
          set_config('app.audience', 'staff', true),
          set_config('app.session_id', 'b1850000-0000-0000-0000-' || lpad(p_n::text, 12, '0'), true);
END $$;

-- Un segundo tenant con una variante, un lote y una unidad serializada propios
-- (`c18a0001-…`). Se crea como superusuario, ANTES de `c18a_as_api`.
CREATE OR REPLACE FUNCTION pg_temp.c18a_peer_tenant() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO app.tenants (id, slug, legal_name, trade_name)
  VALUES ('c18a0001-0000-0000-0000-000000000000', 'tenant-c18a', 'C18a SA', 'C18a');
  INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
  VALUES ('c18a0001-0000-0000-0000-0000000000a1', 'c18a0001-0000-0000-0000-000000000000',
          'accessory', 'c18a', 'C18a', 'draft');
  INSERT INTO app.product_variants
    (id, tenant_id, product_id, sku, variant_type, uom, price_pyg, is_serialized)
  VALUES ('c18a0001-0000-0000-0000-0000000000b1', 'c18a0001-0000-0000-0000-000000000000',
          'c18a0001-0000-0000-0000-0000000000a1', 'C18A', 'unit', 'unit', 0, true);
  INSERT INTO app.inventory_lots
    (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
     fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
  VALUES ('c18a0001-0000-0000-0000-0000000000c1', 'c18a0001-0000-0000-0000-000000000000',
          'c18a0001-0000-0000-0000-0000000000b1', 1, 'unit', 0, 'PYG', 1, 0, 0);
  INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
  VALUES ('c18a0001-0000-0000-0000-0000000000d1', 'c18a0001-0000-0000-0000-000000000000',
          'c18a0001-0000-0000-0000-0000000000b1', 'SN-C18A-PEER');
  -- Desde 0041 escribir una reserva exige permiso (`sales.order:write` para
  -- `checkout`): el vecino necesita un dueño con sesión viva propia, o la
  -- política rechazaría su intento antes de que llegue a la FK que se prueba.
  PERFORM app.seed_roles('c18a0001-0000-0000-0000-000000000000');
  INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name)
  VALUES ('c18a0001-0000-0000-0000-0000000000e1', 'c18a0001-0000-0000-0000-000000000000',
          'sub-c18a-peer', 'c18a-peer@joda.test', 'Dueño vecino C18a');
  INSERT INTO app.staff_user_roles (staff_user_id, role_id, tenant_id)
  SELECT 'c18a0001-0000-0000-0000-0000000000e1', r.id, r.tenant_id
    FROM app.roles r WHERE r.tenant_id = 'c18a0001-0000-0000-0000-000000000000' AND r.code = 'owner';
  INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at)
  VALUES ('c18a0001-0000-0000-0000-0000000000e2', 'c18a0001-0000-0000-0000-000000000000',
          'c18a0001-0000-0000-0000-0000000000e1', now() + interval '8 hours');
END $$;

-- 150 ─ (a) Una reserva no puede declarar otra variante que la de su lote. La
-- variante la declaraba quien inserta, y la reserva quedaba descontando el
-- disponible de una variante y apuntando al lote de otra. Antes de 0040 la FK
-- del lote era `(lot_id, tenant_id)` y esto se aceptaba. Lo único que puede
-- rechazarlo es la FK compuesta lote+variante.
SELECT pg_temp.expect_fail_like(150, 'Reserva con un lote de otra variante, como joda_api',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.c18a_as_api(150);
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, lot_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a002',
              '99999999-0000-0000-0000-0000000000a1', 1, 'checkout', now() + interval '1 hour');
      RAISE EXCEPTION 'FALLO: la reserva con un lote de otra variante fue aceptada';
    END $x$
  $$,
  '%stock_reservations_lot_id_fkey%');

-- 151 ─ (b) Lo mismo con la unidad serializada: la reserva de una variante no
-- puede apuntar a la unidad de otra. La unidad se crea sin lote (puede existir
-- sin lote), así que la única barrera es la FK compuesta unidad+variante, que
-- necesita el UNIQUE (id, variant_id, tenant_id) de `serialized_units`.
SELECT pg_temp.expect_fail_like(151, 'Reserva con una unidad serializada de otra variante, como joda_api',
  $$DO $x$
    BEGIN
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('c18a0000-0000-0000-0000-000000000151', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-151');
      PERFORM pg_temp.c18a_as_api(151);
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a002',
              'c18a0000-0000-0000-0000-000000000151', 1, 'checkout', now() + interval '1 hour');
      RAISE EXCEPTION 'FALLO: la reserva con una unidad de otra variante fue aceptada';
    END $x$
  $$,
  '%stock_reservations_serial_unit_id_fkey%');

-- 152 ─ Control positivo de la regla "la reserva es por variante por defecto":
-- sin lote y sin unidad (MATCH SIMPLE no verifica nada con las dos en NULL), la
-- reserva se acepta, la lee quien la escribió y cuenta en el disponible de la
-- variante (`v_stock_available`, RN-RES-03). Sin este control, un cambio que
-- volviera obligatorio el lote o la unidad pasaría todos los rechazos de arriba.
SELECT pg_temp.expect_fail_like(152, 'Reserva por variante, sin lote ni unidad, como joda_api',
  $$DO $x$
    DECLARE
      v_leida int;
      v_reservada numeric;
    BEGIN
      PERFORM pg_temp.c18a_as_api(152);
      INSERT INTO app.stock_reservations
        (id, tenant_id, variant_id, qty, reason, expires_at)
      VALUES ('c18a0000-0000-0000-0000-000000000152', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 3, 'checkout', now() + interval '1 hour');
      SELECT count(*) INTO v_leida
        FROM app.stock_reservations WHERE id = 'c18a0000-0000-0000-0000-000000000152';
      SELECT reserved INTO v_reservada
        FROM app.v_stock_available WHERE variant_id = '55555555-0000-0000-0000-00000000a001';
      IF v_leida = 1 AND v_reservada = 3 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO leida=% reservada=% (esperado 1 y 3)', v_leida, v_reservada;
    END $x$
  $$,
  'aceptado');

-- 153 ─ Control positivo de los rechazos 150 y 151: con el lote de SU variante,
-- con la unidad de SU variante y con las dos juntas (una unidad del lote), la
-- reserva se acepta. Un reloj serializado reserva su unidad; un plan de decant
-- reserva el lote de granel elegido.
SELECT pg_temp.expect_fail_like(153, 'Reserva con el lote y la unidad de su variante, como joda_api',
  $$DO $x$
    DECLARE
      v_filas int;
    BEGIN
      -- Dos unidades: desde 0041 una unidad tiene a lo sumo una reserva sin liberar.
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, lot_id, serial_number)
      VALUES ('c18a0000-0000-0000-0000-000000000153', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001',
              '99999999-0000-0000-0000-0000000000a1', 'SN-INV-153'),
             ('c18a0000-0000-0000-0000-00000000153b', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001',
              '99999999-0000-0000-0000-0000000000a1', 'SN-INV-153B');
      PERFORM pg_temp.c18a_as_api(153);
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, lot_id, serial_unit_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              '99999999-0000-0000-0000-0000000000a1', NULL, 1, 'checkout',
              now() + interval '1 hour'),
             ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              NULL, 'c18a0000-0000-0000-0000-000000000153', 1, 'checkout',
              now() + interval '1 hour'),
             ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              '99999999-0000-0000-0000-0000000000a1',
              'c18a0000-0000-0000-0000-00000000153b', 1, 'checkout',
              now() + interval '1 hour');
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas = 3 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO filas=% (esperado 3)', v_filas;
    END $x$
  $$,
  'aceptado');

-- 154 ─ (d) Un lote de OTRO tenant no sirve a una reserva, en ninguna de las
-- dos direcciones. Una FK no evalúa RLS (0023): son las FK de la tabla las que
-- cierran el cruce. Este invariante prueba el comportamiento, no la forma de
-- la FK: no detecta que el reemplazo de la de 0023 pierda `tenant_id`, porque
-- la FK de la variante, `(variant_id, tenant_id)`, ya ata el tenant, y la FK
-- del lote `(lot_id, variant_id)` rechazaría igual por la variante. El guardia
-- de que toda FK entre tablas con `tenant_id` lo incluya es el invariante 67.
--   · Con el contexto del tenant real, una reserva propia que apunta a la
--     variante y al lote del vecino (coherentes entre sí). La rechaza una FK
--     de la tabla, la del lote o la de la variante: cuál dispara primero
--     depende del orden de creación de los triggers de las FKs, y a este
--     intento le da igual.
--   · Con el contexto del vecino, una reserva del vecino (variante suya) que
--     apunta a un lote del tenant real. La rechaza la FK del lote (la
--     variante del reservante es válida): por tenant y por variante a la vez,
--     que acá no se distinguen. (Desde 0041 la política de escritura de la
--     tabla exige permiso, así que cada intento corre con un dueño con sesión
--     viva en SU tenant; sin eso lo rechazaría la política antes que la FK.)
SELECT pg_temp.expect_fail_like(154, 'Reserva con un lote de otro tenant, como joda_api',
  $$DO $x$
    DECLARE
      v_intento record;
      v_constraint text;
      v_rechazos int := 0;
    BEGIN
      PERFORM pg_temp.c18a_peer_tenant();
      PERFORM pg_temp.c18a_as_api(154);
      FOR v_intento IN
        SELECT * FROM (VALUES
          ('el tenant real reserva el lote del vecino', '11111111-1111-1111-1111-111111111111',
           $q$INSERT INTO app.stock_reservations
                (tenant_id, variant_id, lot_id, qty, reason, expires_at)
              VALUES ('11111111-1111-1111-1111-111111111111',
                      'c18a0001-0000-0000-0000-0000000000b1',
                      'c18a0001-0000-0000-0000-0000000000c1', 1, 'checkout',
                      now() + interval '1 hour')$q$,
           ARRAY['stock_reservations_lot_id_fkey', 'stock_reservations_variant_id_fkey']),
          ('el vecino reserva un lote del tenant real', 'c18a0001-0000-0000-0000-000000000000',
           $q$INSERT INTO app.stock_reservations
                (tenant_id, variant_id, lot_id, qty, reason, expires_at)
              VALUES ('c18a0001-0000-0000-0000-000000000000',
                      'c18a0001-0000-0000-0000-0000000000b1',
                      '99999999-0000-0000-0000-0000000000a1', 1, 'checkout',
                      now() + interval '1 hour')$q$,
           ARRAY['stock_reservations_lot_id_fkey'])
        ) AS t(que, tenant, sentencia, restricciones)
      LOOP
        PERFORM set_config('app.tenant_id', v_intento.tenant, true),
                set_config('app.user_id', CASE WHEN v_intento.tenant = 'c18a0001-0000-0000-0000-000000000000' THEN 'c18a0001-0000-0000-0000-0000000000e1' ELSE 'b1800000-0000-0000-0000-000000000154' END, true),
                set_config('app.session_id', CASE WHEN v_intento.tenant = 'c18a0001-0000-0000-0000-000000000000' THEN 'c18a0001-0000-0000-0000-0000000000e2' ELSE 'b1850000-0000-0000-0000-000000000154' END, true);
        BEGIN
          EXECUTE v_intento.sentencia;
        EXCEPTION WHEN foreign_key_violation THEN
          GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
          IF v_constraint = ANY (v_intento.restricciones) THEN
            v_rechazos := v_rechazos + 1;
          END IF;
        END;
      END LOOP;
      IF v_rechazos = 2 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 2 reservas cruzadas fueron rechazadas por su FK', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- 155 ─ (d) Lo mismo con la unidad serializada de otro tenant, en las dos
-- direcciones. En la segunda la variante del reservante es válida, así que
-- la rechaza la FK de la unidad. Como el 154, prueba el comportamiento y no
-- detecta la pérdida de `tenant_id` en esa FK (la variante ya ata el tenant);
-- ese guardia es el invariante 67.
SELECT pg_temp.expect_fail_like(155, 'Reserva con una unidad serializada de otro tenant, como joda_api',
  $$DO $x$
    DECLARE
      v_intento record;
      v_constraint text;
      v_rechazos int := 0;
    BEGIN
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('c18a0000-0000-0000-0000-000000000155', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-155');
      PERFORM pg_temp.c18a_peer_tenant();
      PERFORM pg_temp.c18a_as_api(155);
      FOR v_intento IN
        SELECT * FROM (VALUES
          ('el tenant real reserva la unidad del vecino', '11111111-1111-1111-1111-111111111111',
           $q$INSERT INTO app.stock_reservations
                (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
              VALUES ('11111111-1111-1111-1111-111111111111',
                      'c18a0001-0000-0000-0000-0000000000b1',
                      'c18a0001-0000-0000-0000-0000000000d1', 1, 'checkout',
                      now() + interval '1 hour')$q$,
           ARRAY['stock_reservations_serial_unit_id_fkey', 'stock_reservations_variant_id_fkey']),
          ('el vecino reserva una unidad del tenant real', 'c18a0001-0000-0000-0000-000000000000',
           $q$INSERT INTO app.stock_reservations
                (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
              VALUES ('c18a0001-0000-0000-0000-000000000000',
                      'c18a0001-0000-0000-0000-0000000000b1',
                      'c18a0000-0000-0000-0000-000000000155', 1, 'checkout',
                      now() + interval '1 hour')$q$,
           ARRAY['stock_reservations_serial_unit_id_fkey'])
        ) AS t(que, tenant, sentencia, restricciones)
      LOOP
        PERFORM set_config('app.tenant_id', v_intento.tenant, true),
                set_config('app.user_id', CASE WHEN v_intento.tenant = 'c18a0001-0000-0000-0000-000000000000' THEN 'c18a0001-0000-0000-0000-0000000000e1' ELSE 'b1800000-0000-0000-0000-000000000155' END, true),
                set_config('app.session_id', CASE WHEN v_intento.tenant = 'c18a0001-0000-0000-0000-000000000000' THEN 'c18a0001-0000-0000-0000-0000000000e2' ELSE 'b1850000-0000-0000-0000-000000000155' END, true);
        BEGIN
          EXECUTE v_intento.sentencia;
        EXCEPTION WHEN foreign_key_violation THEN
          GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
          IF v_constraint = ANY (v_intento.restricciones) THEN
            v_rechazos := v_rechazos + 1;
          END IF;
        END;
      END LOOP;
      IF v_rechazos = 2 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 2 reservas cruzadas fueron rechazadas por su FK', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- 156 ─ Una reserva ya creada tampoco se mueve a una variante distinta de la
-- de su lote o de su unidad: sin esto, los rechazos 150 y 151 se eludían
-- insertando la reserva coherente y cambiando después `variant_id`, `lot_id`
-- o `serial_unit_id` con un UPDATE. Cuatro intentos, y cada uno tiene que
-- caer en la FK que corresponde.
SELECT pg_temp.expect_fail_like(156, 'Un UPDATE no mueve una reserva a otra variante que la de su lote o su unidad, como joda_api',
  $$DO $x$
    DECLARE
      v_intento record;
      v_constraint text;
      v_rechazos int := 0;
    BEGIN
      -- La segunda unidad (156b) no tiene reserva: el cuarto intento mueve a ella
      -- una reserva de otra variante, y el índice de 0041 (una reserva sin
      -- liberar por unidad) saltaría antes que la FK si fuera la 156.
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('c18a0000-0000-0000-0000-000000000156', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-156'),
             ('c18a0000-0000-0000-0000-00000000156b', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-156B');
      PERFORM pg_temp.c18a_as_api(156);
      INSERT INTO app.stock_reservations
        (id, tenant_id, variant_id, lot_id, qty, reason, expires_at)
      VALUES ('c18a0000-0000-0000-0000-0000000001a6', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001',
              '99999999-0000-0000-0000-0000000000a1', 1, 'checkout', now() + interval '1 hour');
      INSERT INTO app.stock_reservations
        (id, tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
      VALUES ('c18a0000-0000-0000-0000-0000000001b6', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001',
              'c18a0000-0000-0000-0000-000000000156', 1, 'checkout', now() + interval '1 hour');
      INSERT INTO app.stock_reservations
        (id, tenant_id, variant_id, qty, reason, expires_at)
      VALUES ('c18a0000-0000-0000-0000-0000000001c6', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a002', 1, 'checkout', now() + interval '1 hour');

      FOR v_intento IN
        SELECT * FROM (VALUES
          ('la variante de una reserva con lote',
           $q$UPDATE app.stock_reservations SET variant_id = '55555555-0000-0000-0000-00000000a002'
               WHERE id = 'c18a0000-0000-0000-0000-0000000001a6'$q$,
           'stock_reservations_lot_id_fkey'),
          ('la variante de una reserva con unidad',
           $q$UPDATE app.stock_reservations SET variant_id = '55555555-0000-0000-0000-00000000a002'
               WHERE id = 'c18a0000-0000-0000-0000-0000000001b6'$q$,
           'stock_reservations_serial_unit_id_fkey'),
          ('el lote de una reserva de otra variante',
           $q$UPDATE app.stock_reservations SET lot_id = '99999999-0000-0000-0000-0000000000a1'
               WHERE id = 'c18a0000-0000-0000-0000-0000000001c6'$q$,
           'stock_reservations_lot_id_fkey'),
          ('la unidad de una reserva de otra variante',
           $q$UPDATE app.stock_reservations SET serial_unit_id = 'c18a0000-0000-0000-0000-00000000156b'
               WHERE id = 'c18a0000-0000-0000-0000-0000000001c6'$q$,
           'stock_reservations_serial_unit_id_fkey')
        ) AS t(que, sentencia, restriccion)
      LOOP
        BEGIN
          EXECUTE v_intento.sentencia;
        EXCEPTION WHEN foreign_key_violation THEN
          GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
          IF v_constraint = v_intento.restriccion THEN
            v_rechazos := v_rechazos + 1;
          END IF;
        END;
      END LOOP;
      IF v_rechazos = 4 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 4 cambios fueron rechazados por su FK', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- 157 ─ Efecto lateral buscado, como el 88 para las unidades: un lote o una
-- unidad con reservas no cambia de variante. Sin esto, el 150 y el 151 se
-- eludían cambiando la variante del lote o de la unidad DESPUÉS de reservar.
-- Lote y unidad nuevos, sin movimientos ni unidades: la única barrera es la
-- de la reserva. La fila de la reserva queda aunque se libere (`released_at`
-- no la borra), así que el lote o la unidad que reservó ya no cambia de
-- variante nunca.
SELECT pg_temp.expect_fail_like(157, 'Un lote o una unidad con reservas cambia de variante, como joda_api',
  $$DO $x$
    DECLARE
      v_intento record;
      v_constraint text;
      v_rechazos int := 0;
    BEGIN
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('c18a0000-0000-0000-0000-0000000000f7', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('c18a0000-0000-0000-0000-000000000157', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-157');
      PERFORM pg_temp.c18a_as_api(157);
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, lot_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              'c18a0000-0000-0000-0000-0000000000f7', 1, 'checkout', now() + interval '1 hour');
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              'c18a0000-0000-0000-0000-000000000157', 1, 'checkout', now() + interval '1 hour');

      FOR v_intento IN
        SELECT * FROM (VALUES
          ('el lote',
           $q$UPDATE app.inventory_lots SET variant_id = '55555555-0000-0000-0000-00000000a002'
               WHERE id = 'c18a0000-0000-0000-0000-0000000000f7'$q$,
           'stock_reservations_lot_id_fkey'),
          ('la unidad',
           $q$UPDATE app.serialized_units SET variant_id = '55555555-0000-0000-0000-00000000a002'
               WHERE id = 'c18a0000-0000-0000-0000-000000000157'$q$,
           'stock_reservations_serial_unit_id_fkey')
        ) AS t(que, sentencia, restriccion)
      LOOP
        BEGIN
          EXECUTE v_intento.sentencia;
        EXCEPTION WHEN foreign_key_violation THEN
          GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
          IF v_constraint = v_intento.restriccion THEN
            v_rechazos := v_rechazos + 1;
          END IF;
        END;
      END LOOP;
      IF v_rechazos = 2 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 2 cambios de variante fueron rechazados por la FK de la reserva', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- 158 ─ Las FKs nuevas conservan la acción de las que reemplazan, ON DELETE
-- RESTRICT: borrar un lote o una unidad con reservas se rechaza, no se lleva
-- la reserva por delante (un CASCADE borraría en silencio el compromiso con un
-- cliente que ya pagó). Como superusuario a propósito: `inventory_lots` no
-- tiene política de DELETE, así que como joda_api el borrado daría cero filas
-- por RLS y no probaría la FK; RESTRICT no depende de RLS.
SELECT pg_temp.expect_fail_like(158, 'Borrar un lote o una unidad con reservas se rechaza (RESTRICT)',
  $$DO $x$
    DECLARE
      v_intento record;
      v_constraint text;
      v_rechazos int := 0;
    BEGIN
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('c18a0000-0000-0000-0000-0000000000f8', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('c18a0000-0000-0000-0000-000000000158', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-158');
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, lot_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              'c18a0000-0000-0000-0000-0000000000f8', 1, 'checkout', now() + interval '1 hour');
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              'c18a0000-0000-0000-0000-000000000158', 1, 'checkout', now() + interval '1 hour');

      FOR v_intento IN
        SELECT * FROM (VALUES
          ('el lote',
           $q$DELETE FROM app.inventory_lots WHERE id = 'c18a0000-0000-0000-0000-0000000000f8'$q$,
           'stock_reservations_lot_id_fkey'),
          ('la unidad',
           $q$DELETE FROM app.serialized_units WHERE id = 'c18a0000-0000-0000-0000-000000000158'$q$,
           'stock_reservations_serial_unit_id_fkey')
        ) AS t(que, sentencia, restriccion)
      LOOP
        BEGIN
          EXECUTE v_intento.sentencia;
        EXCEPTION WHEN foreign_key_violation THEN
          GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
          IF v_constraint = v_intento.restriccion THEN
            v_rechazos := v_rechazos + 1;
          END IF;
        END;
      END LOOP;
      IF v_rechazos = 2 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 2 borrados fueron rechazados por RESTRICT', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- WP-C18b (0041_stock_reservations_runtime.sql): el TTL por tenant, una
-- reserva sin liberar por unidad serializada, la función del job de
-- liberación, los permisos de escritura de `stock_reservations` y los lotes
-- candidatos de un decant sin las reservas. Además, `stock_reservations` entra
-- en el 92 (ninguna política de permiso es FOR ALL) y en el 93 (nadie borra).
--
-- Los intentos corren conectados como `joda_api` (`SET LOCAL ROLE`, la
-- credencial del runtime y no el superusuario, que elude RLS) con el contexto
-- que fija `withTenantTx`; los datos de partida se crean antes, como
-- superusuario, porque después de `SET LOCAL ROLE` ya no se puede. Cada
-- bloque termina en una excepción: así se revierte todo lo que creó, incluido
-- el `SET LOCAL ROLE`.
-- ─────────────────────────────────────────────────────────────────────

-- 159 ─ El TTL por tenant: 24 horas por defecto y solo de 1 a 720. Sin el
-- CHECK, un 0 vencería toda reserva en el acto y un valor enorme dejaría el
-- stock apartado para siempre; sin el default, un tenant nuevo no tendría TTL.
SELECT pg_temp.expect_fail_like(159, 'tenants.reservation_ttl_hours: 24 por defecto y solo de 1 a 720 horas, como joda_api',
  $$DO $x$
    DECLARE
      v_default int;
      v_valor int;
      v_filas int;
      v_rechazos int := 0;
      v_aceptados int := 0;
    BEGIN
      PERFORM pg_temp.c18a_as_api(159);
      SELECT reservation_ttl_hours INTO v_default
        FROM app.tenants WHERE id = '11111111-1111-1111-1111-111111111111';
      FOREACH v_valor IN ARRAY ARRAY[0, -1, 721] LOOP
        BEGIN
          UPDATE app.tenants SET reservation_ttl_hours = v_valor
           WHERE id = '11111111-1111-1111-1111-111111111111';
        EXCEPTION WHEN check_violation THEN
          v_rechazos := v_rechazos + 1;
        END;
      END LOOP;
      FOREACH v_valor IN ARRAY ARRAY[1, 720] LOOP
        UPDATE app.tenants SET reservation_ttl_hours = v_valor
         WHERE id = '11111111-1111-1111-1111-111111111111';
        GET DIAGNOSTICS v_filas = ROW_COUNT;
        v_aceptados := v_aceptados + v_filas;
      END LOOP;
      IF v_default = 24 AND v_rechazos = 3 AND v_aceptados = 2 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO default=% rechazos=% aceptados=% (esperado 24, 3 y 2)',
        v_default, v_rechazos, v_aceptados;
    END $x$
  $$,
  'aceptado');

-- 160 ─ Una unidad serializada tiene a lo sumo UNA reserva sin liberar (dos
-- borradores pueden elegir el mismo reloj, RN-VTA-06: al crear no se reserva).
-- La segunda se rechaza por el índice único parcial, con su nombre; otra
-- unidad reserva sin problema, y una vez liberada la primera la misma unidad
-- admite una nueva (una reserva liberada no se reactiva: se crea otra, RN-RES-04).
SELECT pg_temp.expect_fail_like(160, 'Una unidad serializada tiene a lo sumo una reserva sin liberar, como joda_api',
  $$DO $x$
    DECLARE
      v_constraint text;
      v_rechazada boolean := false;
      v_total int;
    BEGIN
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('c4100000-0000-0000-0000-000000000160', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-160'),
             ('c4100000-0000-0000-0000-00000000160b', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-160B');
      PERFORM pg_temp.c18a_as_api(160);
      INSERT INTO app.stock_reservations
        (id, tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
      VALUES ('c4100000-0000-0000-0000-000000001601', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'c4100000-0000-0000-0000-000000000160',
              1, 'order_pending_payment', now() + interval '1 hour');
      BEGIN
        INSERT INTO app.stock_reservations
          (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
        VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
                'c4100000-0000-0000-0000-000000000160', 1, 'order_pending_payment',
                now() + interval '2 hours');
      EXCEPTION WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
        v_rechazada := v_constraint = 'stock_reservations_one_open_per_serial_unit';
      END;
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              'c4100000-0000-0000-0000-00000000160b', 1, 'order_pending_payment',
              now() + interval '1 hour');
      UPDATE app.stock_reservations SET released_at = now()
       WHERE id = 'c4100000-0000-0000-0000-000000001601';
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              'c4100000-0000-0000-0000-000000000160', 1, 'order_pending_payment',
              now() + interval '1 hour');
      SELECT count(*) INTO v_total FROM app.stock_reservations
       WHERE serial_unit_id IN ('c4100000-0000-0000-0000-000000000160',
                                'c4100000-0000-0000-0000-00000000160b');
      IF v_rechazada AND v_total = 3 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO segunda rechazada por el índice=% reservas=% (esperado true y 3)',
        v_rechazada, v_total;
    END $x$
  $$,
  'aceptado');

-- 161 ─ Una reserva de una unidad serializada es de UNA unidad (RN-VTA-04). Con
-- `qty = 2` se rechaza por su CHECK; la reserva por variante de varias unidades
-- (sin unidad serializada) y la de una unidad con `qty = 1` se aceptan: el
-- CHECK no toca la reserva por variante.
SELECT pg_temp.expect_fail_like(161, 'Una reserva de unidad serializada es de qty = 1, como joda_api',
  $$DO $x$
    DECLARE
      v_constraint text;
      v_rechazada boolean := false;
      v_filas int;
    BEGIN
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('c4100000-0000-0000-0000-000000000161', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-161');
      PERFORM pg_temp.c18a_as_api(161);
      BEGIN
        INSERT INTO app.stock_reservations
          (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
        VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
                'c4100000-0000-0000-0000-000000000161', 2, 'order_pending_payment',
                now() + interval '1 hour');
      EXCEPTION WHEN check_violation THEN
        GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
        v_rechazada := v_constraint = 'stock_reservations_serial_unit_qty_one';
      END;
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              'c4100000-0000-0000-0000-000000000161', 1, 'order_pending_payment',
              now() + interval '1 hour'),
             ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              NULL, 3, 'order_pending_payment', now() + interval '1 hour');
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_rechazada AND v_filas = 2 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO qty=2 rechazada por su CHECK=% aceptadas=% (esperado true y 2)',
        v_rechazada, v_filas;
    END $x$
  $$,
  'aceptado');

-- 162 ─ La función del job de liberación: una sola, SECURITY DEFINER con
-- `search_path` fijo, que devuelve un conjunto de `uuid` (ids de tenant y nada
-- más: ni una fila compuesta ni una columna extra), que recibe solo el instante
-- hasta el que busca, y que no se puede ejecutar por PUBLIC ni por
-- `joda_readonly` (el storefront). El 30 y el 40 ya cubren el dueño y el
-- `search_path` de toda SECURITY DEFINER; acá se pide por nombre para que
-- ensancharla (devolver más columnas) no pase desapercibido.
WITH f AS (
  SELECT p.oid, p.prosecdef, p.provolatile, p.proconfig, p.proacl, p.proowner,
         p.proretset, p.prorettype, p.pronargs, p.proargtypes
    FROM pg_proc p
   WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'tenants_with_expired_reservations'
)
SELECT pg_temp.expect_true(162,
  'tenants_with_expired_reservations: SECURITY DEFINER, devuelve solo uuid (ids de tenant), solo joda_api la ejecuta',
  (SELECT count(*) FROM f) = 1
  AND (SELECT bool_and(prosecdef) FROM f)
  AND (SELECT bool_and('search_path=app, pg_temp' = ANY (COALESCE(proconfig, '{}'))) FROM f)
  AND (SELECT bool_and(provolatile = 's') FROM f)
  AND (SELECT bool_and(proretset AND prorettype = 'uuid'::regtype
                       AND pronargs = 1 AND proargtypes::text = 'timestamptz'::regtype::oid::text)
         FROM f)
  AND NOT EXISTS (SELECT 1 FROM f,
                    aclexplode(COALESCE(f.proacl, acldefault('f', f.proowner))) a
                   WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')
  AND (SELECT bool_and(has_function_privilege('joda_api', oid, 'EXECUTE')) FROM f)
  AND NOT (SELECT bool_or(has_function_privilege('joda_readonly', oid, 'EXECUTE')) FROM f));

-- 163 ─ La función entrega exactamente los tenants con reservas SIN LIBERAR
-- vencidas al instante pedido, conectada como `joda_api` y sin tenant en el
-- contexto (como la llama el job). El tenant real tiene una vencida sin
-- liberar; el vecino tiene una viva y una vencida ya liberada, y no figura.
-- Con un instante anterior al vencimiento no figura nadie: lo que cuenta es el
-- instante que pasa el llamador.
SELECT pg_temp.expect_fail_like(163, 'tenants_with_expired_reservations devuelve los tenants con reservas vencidas sin liberar, como joda_api',
  $$DO $x$
    DECLARE
      v_ids uuid[];
      v_antes int;
    BEGIN
      PERFORM pg_temp.c18a_peer_tenant();
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, qty, reason, expires_at, released_at)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
              1, 'order_pending_payment', now() - interval '1 hour', NULL),
             ('c18a0001-0000-0000-0000-000000000000', 'c18a0001-0000-0000-0000-0000000000b1',
              1, 'order_pending_payment', now() + interval '1 hour', NULL),
             ('c18a0001-0000-0000-0000-000000000000', 'c18a0001-0000-0000-0000-0000000000b1',
              1, 'order_pending_payment', now() - interval '2 hours', now() - interval '1 hour');
      SET LOCAL ROLE joda_api;
      SET LOCAL search_path = public;
      PERFORM set_config('app.user_id', '', true), set_config('app.tenant_id', '', true),
              set_config('app.audience', 'system', true), set_config('app.session_id', '', true);
      SELECT array_agg(t) INTO v_ids FROM app.tenants_with_expired_reservations(now()) t;
      SELECT count(*) INTO v_antes
        FROM app.tenants_with_expired_reservations(now() - interval '3 hours');
      IF v_ids = ARRAY['11111111-1111-1111-1111-111111111111'::uuid] AND v_antes = 0 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO ids=% antes=% (esperado solo el tenant real y 0)', v_ids, v_antes;
    END $x$
  $$,
  'aceptado');

-- 164 ─ Con un tenant en el contexto la función RECHAZA (42501): lista a todos
-- los tenants, y una petición de un tenant no tiene por qué saber cuáles
-- tienen reservas vencidas. Solo el job la llama, antes de fijar un tenant.
SELECT pg_temp.expect_fail_like(164, 'tenants_with_expired_reservations rechaza dentro del contexto de un tenant, como joda_api',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.c18a_as_api(164);
      PERFORM * FROM app.tenants_with_expired_reservations(now());
      RAISE EXCEPTION 'devolvió filas o un vacío';
    END $x$
  $$,
  'Esta función lista todos los tenants%');

-- 165 ─ Sin instante (NULL) rechaza (22004), no devuelve nada: un `NULL` que
-- pasara en silencio daría un vacío indistinguible de «no hay vencidas».
SELECT pg_temp.expect_fail_like(165, 'tenants_with_expired_reservations rechaza un instante nulo, como joda_api',
  $$DO $x$
    BEGIN
      SET LOCAL ROLE joda_api;
      SET LOCAL search_path = public;
      PERFORM set_config('app.tenant_id', '', true), set_config('app.audience', 'system', true);
      PERFORM * FROM app.tenants_with_expired_reservations(NULL);
      RAISE EXCEPTION 'devolvió filas o un vacío';
    END $x$
  $$,
  'Falta el instante%');

-- 166 ─ Escribir una reserva exige el permiso de su `reason`. El vendedor
-- reserva por una venta (`checkout`, `order_pending_payment`) y planifica un
-- decant (`decant_hold`); el depósito planifica pero no vende; `deposit_hold`
-- y `manual_hold` no los escribe nadie todavía, ni el dueño. Antes de 0041
-- bastaba el tenant: cualquier sesión agotaba el disponible de una variante.
--
-- Los cuatro roles de sistema solos NO distinguen `sales.order:write` de
-- `sales.order:read` (ninguno lee pedidos sin escribirlos) ni la rama
-- `inventory.decant:execute` de la de `:plan` (todos tienen `plan`), y un
-- mapeo equivocado quedaba en verde: un rol a medida de solo lectura (WP-C24)
-- reservaría y liberaría stock. Por eso la matriz suma tres roles a medida,
-- creados acá adentro (y revertidos con el bloque): solo lee pedidos, solo
-- ejecuta decants y solo lee stock.
SELECT pg_temp.expect_fail_like(166, 'Escribir una reserva exige el permiso de su reason, como joda_api',
  $$DO $x$
    DECLARE
      v_caso record;
      v_resultado boolean;
      v_discrepancias text := '';
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 1661);
      PERFORM pg_temp.b18_actor('deposito', 1662);
      PERFORM pg_temp.b18_actor('owner', 1663);
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('b1860000-0000-0000-0000-000000001664', '11111111-1111-1111-1111-111111111111',
              'b18-166-lee-ventas', 'Solo lee pedidos'),
             ('b1860000-0000-0000-0000-000000001665', '11111111-1111-1111-1111-111111111111',
              'b18-166-solo-ejecuta', 'Solo ejecuta decants'),
             ('b1860000-0000-0000-0000-000000001666', '11111111-1111-1111-1111-111111111111',
              'b18-166-lee-stock', 'Solo lee stock');
      INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
      VALUES ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000001664', 'sales.order:read'),
             ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000001665', 'inventory.decant:execute'),
             ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000001666', 'inventory.stock:read');
      PERFORM pg_temp.b18_actor('b18-166-lee-ventas', 1664);
      PERFORM pg_temp.b18_actor('b18-166-solo-ejecuta', 1665);
      PERFORM pg_temp.b18_actor('b18-166-lee-stock', 1666);
      SET LOCAL ROLE joda_api;
      SET LOCAL search_path = public;
      FOR v_caso IN
        SELECT * FROM (VALUES
          ('vendedor',  1661, 'order_pending_payment', true),
          ('vendedor',  1661, 'checkout',              true),
          ('vendedor',  1661, 'decant_hold',           true),
          ('vendedor',  1661, 'manual_hold',           false),
          ('deposito',  1662, 'decant_hold',           true),
          ('deposito',  1662, 'checkout',              false),
          ('deposito',  1662, 'order_pending_payment', false),
          ('owner',     1663, 'deposit_hold',          false),
          ('owner',     1663, 'manual_hold',           false),
          ('lee-ventas',   1664, 'checkout',              false),
          ('lee-ventas',   1664, 'order_pending_payment', false),
          ('lee-ventas',   1664, 'decant_hold',           false),
          ('solo-ejecuta', 1665, 'decant_hold',           true),
          ('solo-ejecuta', 1665, 'checkout',              false),
          ('lee-stock',    1666, 'decant_hold',           false)
        ) AS t(rol, n, motivo, debe_aceptar)
      LOOP
        PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-' || lpad(v_caso.n::text, 12, '0'), true),
                set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
                set_config('app.audience', 'staff', true),
                set_config('app.session_id', 'b1850000-0000-0000-0000-' || lpad(v_caso.n::text, 12, '0'), true);
        BEGIN
          EXECUTE format($q$INSERT INTO app.stock_reservations
                              (tenant_id, variant_id, qty, reason, expires_at)
                            VALUES ('11111111-1111-1111-1111-111111111111',
                                    '55555555-0000-0000-0000-00000000a001', 1, %L, now() + interval '1 hour')$q$,
                         v_caso.motivo);
          v_resultado := true;
        EXCEPTION WHEN insufficient_privilege THEN
          v_resultado := false;
        END;
        IF v_resultado <> v_caso.debe_aceptar THEN
          v_discrepancias := v_discrepancias || v_caso.rol || '/' || v_caso.motivo || ' ';
        END IF;
      END LOOP;
      IF v_discrepancias = '' THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO el permiso no coincide en: %', v_discrepancias;
    END $x$
  $$,
  'aceptado');

-- 167 ─ Liberar una reserva (UPDATE) exige el mismo permiso que escribirla, y el
-- job libera con la audiencia `system`, que no tiene sesión de staff ni
-- permisos: la política le abre UNA cosa, un UPDATE sobre una reserva sin
-- liberar cuya fila nueva queda liberada. No inserta, no deja una reserva sin
-- liberar (un UPDATE que no fija `released_at`, como `SET qty = 5`, se rechaza
-- por ESO y no por tocar `qty`) y no toca una ya liberada. Un UPDATE sin
-- permiso afecta cero filas, sin error (la política lo oculta).
--
-- Lo que esta prueba NO verifica, porque la política no lo impide: que el
-- UPDATE que libera deje intactas las demás columnas (`SET qty = 5,
-- released_at = now()` pasa), ni que quien tiene el permiso del `reason` no
-- reescriba `qty` o `expires_at` ni ponga `released_at` en `NULL`. Cerrarlo es
-- un trigger de invariante: WP-B21(2).
SELECT pg_temp.expect_fail_like(167, 'Liberar exige el permiso del reason; el job (system) solo libera lo sin liberar, como joda_api',
  $$DO $x$
    DECLARE
      v_filas int;
      v_error text;
      v_malos text := '';
    BEGIN
      INSERT INTO app.stock_reservations
        (id, tenant_id, variant_id, qty, reason, expires_at, released_at)
      VALUES ('c4100000-0000-0000-0000-000000001671', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'order_pending_payment', now() + interval '1 hour', NULL),
             ('c4100000-0000-0000-0000-000000001672', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'order_pending_payment', now() + interval '1 hour', NULL),
             ('c4100000-0000-0000-0000-000000001673', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'decant_hold', now() + interval '1 hour', NULL),
             ('c4100000-0000-0000-0000-000000001674', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'order_pending_payment', now() - interval '1 hour', NULL),
             ('c4100000-0000-0000-0000-000000001675', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'order_pending_payment', now() - interval '2 hours', now() - interval '1 hour'),
             ('c4100000-0000-0000-0000-000000001676', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'order_pending_payment', now() + interval '1 hour', NULL),
             ('c4100000-0000-0000-0000-000000001677', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'order_pending_payment', now() + interval '1 hour', NULL),
             ('c4100000-0000-0000-0000-000000001678', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'decant_hold', now() + interval '1 hour', NULL);
      PERFORM pg_temp.b18_actor('vendedor', 1671);
      PERFORM pg_temp.b18_actor('deposito', 1672);
      -- Dos roles a medida (WP-C24), para lo que los de sistema no distinguen: uno que solo
      -- LEE pedidos y uno que solo ejecuta decants.
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('b1860000-0000-0000-0000-000000001677', '11111111-1111-1111-1111-111111111111',
              'b18-167-lee-ventas', 'Solo lee pedidos'),
             ('b1860000-0000-0000-0000-000000001678', '11111111-1111-1111-1111-111111111111',
              'b18-167-solo-ejecuta', 'Solo ejecuta decants');
      INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
      VALUES ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000001677', 'sales.order:read'),
             ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000001678', 'inventory.decant:execute');
      PERFORM pg_temp.b18_actor('b18-167-lee-ventas', 1677);
      PERFORM pg_temp.b18_actor('b18-167-solo-ejecuta', 1678);
      SET LOCAL ROLE joda_api;
      SET LOCAL search_path = public;

      -- El vendedor libera la reserva de una venta (control positivo).
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000001671', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000001671', true);
      UPDATE app.stock_reservations SET released_at = now()
       WHERE id = 'c4100000-0000-0000-0000-000000001671';
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas <> 1 THEN v_malos := v_malos || 'vendedor-libera-venta=' || v_filas || ' '; END IF;

      -- El depósito no libera la reserva de una venta (no tiene sales.order:write)...
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000001672', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000001672', true);
      UPDATE app.stock_reservations SET released_at = now()
       WHERE id = 'c4100000-0000-0000-0000-000000001672';
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas <> 0 THEN v_malos := v_malos || 'deposito-libera-venta=' || v_filas || ' '; END IF;
      -- ... pero sí la de su fraccionamiento.
      UPDATE app.stock_reservations SET released_at = now()
       WHERE id = 'c4100000-0000-0000-0000-000000001673';
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas <> 1 THEN v_malos := v_malos || 'deposito-libera-decant=' || v_filas || ' '; END IF;

      -- Un rol que solo LEE pedidos no libera la reserva de una venta (sales.order:read no es
      -- :write)...
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000001677', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000001677', true);
      UPDATE app.stock_reservations SET released_at = now()
       WHERE id = 'c4100000-0000-0000-0000-000000001677';
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas <> 0 THEN v_malos := v_malos || 'lee-ventas-libera-venta=' || v_filas || ' '; END IF;
      -- ... y uno que solo ejecuta decants sí libera la de su fraccionamiento (la rama :execute).
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000001678', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000001678', true);
      UPDATE app.stock_reservations SET released_at = now()
       WHERE id = 'c4100000-0000-0000-0000-000000001678';
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas <> 1 THEN v_malos := v_malos || 'solo-ejecuta-libera-decant=' || v_filas || ' '; END IF;

      -- El job (system, sin sesión): libera una vencida sin liberar...
      PERFORM set_config('app.user_id', '', true), set_config('app.audience', 'system', true),
              set_config('app.session_id', '', true);
      UPDATE app.stock_reservations SET released_at = now()
       WHERE id = 'c4100000-0000-0000-0000-000000001674';
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas <> 1 THEN v_malos := v_malos || 'system-libera=' || v_filas || ' '; END IF;
      -- ... no reactiva una ya liberada ...
      UPDATE app.stock_reservations SET released_at = NULL
       WHERE id = 'c4100000-0000-0000-0000-000000001675';
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas <> 0 THEN v_malos := v_malos || 'system-reactiva=' || v_filas || ' '; END IF;
      -- ... no edita una sin liberar sin liberarla (se rechaza porque `released_at`
      -- sigue nulo, no porque toque `qty`: la política no mira esa columna) ...
      BEGIN
        UPDATE app.stock_reservations SET qty = 5 WHERE id = 'c4100000-0000-0000-0000-000000001676';
        v_malos := v_malos || 'system-edita-sin-liberar ';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
      -- ... y no inserta.
      BEGIN
        INSERT INTO app.stock_reservations (tenant_id, variant_id, qty, reason, expires_at)
        VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-00000000a001',
                1, 'order_pending_payment', now() + interval '1 hour');
        v_malos := v_malos || 'system-inserta ';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;

      IF v_malos = '' THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO %', v_malos;
    END $x$
  $$,
  'aceptado');

-- 168 ─ Nadie borra una reserva: ni el dueño. Una liberada o vencida conserva su
-- fila (el lote o la unidad a la que apuntó no cambia de variante, 156/157, y
-- el historial de qué se prometió sigue ahí). Sin política de DELETE, el DELETE
-- afecta cero filas, sin error; la fila sigue ahí.
SELECT pg_temp.expect_fail_like(168, 'Ningún rol borra una reserva, ni el dueño, como joda_api',
  $$DO $x$
    DECLARE
      v_filas int;
      v_quedan int;
    BEGIN
      INSERT INTO app.stock_reservations (id, tenant_id, variant_id, qty, reason, expires_at, released_at)
      VALUES ('c4100000-0000-0000-0000-000000001681', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'order_pending_payment',
              now() - interval '1 hour', now() - interval '30 minutes');
      PERFORM pg_temp.c18a_as_api(168);
      DELETE FROM app.stock_reservations WHERE id = 'c4100000-0000-0000-0000-000000001681';
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      SELECT count(*) INTO v_quedan FROM app.stock_reservations
       WHERE id = 'c4100000-0000-0000-0000-000000001681';
      IF v_filas = 0 AND v_quedan = 1 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO borradas=% quedan=% (esperado 0 y 1)', v_filas, v_quedan;
    END $x$
  $$,
  'aceptado');

-- 169 ─ `list_decant_plan_lots` descuenta las reservas VIVAS atadas al lote (0041),
-- que es lo que evita que dos planes vean el mismo granel. Una vencida, una
-- liberada y una sin lote no se descuentan; un lote sin nada libre deja de ser
-- candidato. El vendedor (sin `inventory.stock:read`) la llama como siempre.
SELECT pg_temp.expect_fail_like(169, 'list_decant_plan_lots descuenta las reservas vivas atadas al lote, como joda_api',
  $$DO $x$
    DECLARE
      v_bulk constant uuid := '55555555-0000-0000-0000-000000000002';
      v_lot constant uuid := '99999999-0000-0000-0000-000000000002';
      v_hand numeric;
      v_libre numeric;
      v_sin_reservas numeric;
      v_con_reserva numeric;
      v_filas_al_agotar int;
    BEGIN
      SELECT b.on_hand INTO v_hand FROM app.inventory_balances b WHERE b.lot_id = v_lot;
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, lot_id, qty, reason, expires_at, released_at)
      VALUES ('11111111-1111-1111-1111-111111111111', v_bulk, v_lot, 10.2, 'decant_hold',
              now() + interval '1 hour', NULL),
             ('11111111-1111-1111-1111-111111111111', v_bulk, v_lot, 50, 'decant_hold',
              now() - interval '1 hour', NULL),
             ('11111111-1111-1111-1111-111111111111', v_bulk, v_lot, 20, 'decant_hold',
              now() + interval '1 hour', now()),
             ('11111111-1111-1111-1111-111111111111', v_bulk, NULL, 30, 'checkout',
              now() + interval '1 hour', NULL);
      PERFORM pg_temp.b18_actor('vendedor', 169);
      SET LOCAL ROLE joda_api;
      SET LOCAL search_path = public;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000169', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000169', true);
      SELECT f.available INTO v_con_reserva FROM app.list_decant_plan_lots(v_bulk) f WHERE f.lot_id = v_lot;
      v_libre := v_hand - 10.2;
      -- Lo que queda libre se reserva por completo: el lote deja de ser candidato.
      INSERT INTO app.stock_reservations
        (tenant_id, variant_id, lot_id, qty, reason, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', v_bulk, v_lot, v_libre, 'decant_hold',
              now() + interval '1 hour');
      SELECT count(*) INTO v_filas_al_agotar FROM app.list_decant_plan_lots(v_bulk);
      IF v_con_reserva = v_libre AND v_filas_al_agotar = 0 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO disponible=% (esperado %) filas al agotar=% (esperado 0)',
        v_con_reserva, v_libre, v_filas_al_agotar;
    END $x$
  $$,
  'aceptado');

-- 170 ─ Los índices que usa la API al decidir: las reservas vivas atadas a un
-- lote (apertura de frasco, plan de decant) y las de un origen (soltar las de
-- un pedido o de una orden de fraccionamiento), y el único parcial por unidad
-- serializada. Los tres son parciales sobre `released_at IS NULL`: sin ese
-- predicado crecerían con el histórico de reservas liberadas.
SELECT pg_temp.expect_true(170,
  'Índices parciales de stock_reservations: una sin liberar por unidad (único), por lote y por origen',
  (SELECT count(*) FROM pg_indexes
    WHERE schemaname = 'app' AND tablename = 'stock_reservations'
      AND indexname = 'stock_reservations_one_open_per_serial_unit'
      AND indexdef LIKE 'CREATE UNIQUE INDEX%(serial_unit_id)%released_at IS NULL%') = 1
  AND (SELECT count(*) FROM pg_indexes
        WHERE schemaname = 'app' AND tablename = 'stock_reservations'
          AND indexname = 'reservations_lot_live'
          AND indexdef LIKE '%(lot_id)%released_at IS NULL%') = 1
  AND (SELECT count(*) FROM pg_indexes
        WHERE schemaname = 'app' AND tablename = 'stock_reservations'
          AND indexname = 'reservations_reference_live'
          AND indexdef LIKE '%(reference_type, reference_id)%released_at IS NULL%') = 1);

-- ─────────────────────────────────────────────────────────────────────
-- WP-C19 (0042_sale_confirmation.sql): la unidad serializada de un movimiento
-- es de la variante del movimiento, y los lotes que una venta puede consumir
-- le llegan al vendedor por una función acotada que además los bloquea.
--
-- 171 y 172 son la FK, escritas como lo hace la confirmación de una venta:
-- el vendedor, conectado como `joda_api` (`SET LOCAL ROLE`, la credencial del
-- runtime y no el superusuario), inserta el movimiento `sale` SIN `RETURNING`
-- (0037). 173 mira la forma de la función; 174 a 176 la ejercen como
-- `joda_api`. Que la función toma el bloqueo de los lotes no se puede probar
-- acá (los bloques corren en subtransacciones y un solo hilo): lo prueba
-- `apps/api/src/modules/sales/confirm.integration.test.ts` con dos conexiones.
-- ─────────────────────────────────────────────────────────────────────

-- 171 ─ Un movimiento no puede llevar la unidad serializada de OTRA variante.
-- La unidad es de la variante `SUP-VIAL`; el movimiento declara el lote y la
-- variante `SUP-ATOM`. Antes de 0042 la FK solo ataba unidad y tenant y el
-- movimiento se aceptaba, con el costo y el saldo de una variante y la unidad
-- de otra. Lo único que puede rechazarlo es la FK compuesta.
SELECT pg_temp.expect_fail_like(171, 'Movimiento sale con la unidad serializada de otra variante',
  $$DO $x$
    BEGIN
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('b1710000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-171');
      PERFORM pg_temp.b18_actor('vendedor', 171);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000171', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000171', true);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, serial_unit_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a2',
              '55555555-0000-0000-0000-00000000a002', 'b1710000-0000-0000-0000-000000000001',
              -1, 'unit', 'sale', 2500);
      RAISE EXCEPTION 'se aceptó el movimiento';
    END $x$
  $$,
  '%inventory_movements_serial_unit_id_fkey%');

-- 172 ─ Control positivo del 171: con la variante de la unidad, y sin unidad,
-- el vendedor registra su movimiento `sale` (sin `RETURNING`: no lee el ledger).
SELECT pg_temp.expect_fail_like(172, 'Movimiento sale con la unidad de su propia variante, y otro sin unidad',
  $$DO $x$
    DECLARE
      v_filas int;
    BEGIN
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('b1720000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-172');
      PERFORM pg_temp.b18_actor('vendedor', 172);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000172', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000172', true);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, serial_unit_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 'b1720000-0000-0000-0000-000000000001',
              -1, 'unit', 'sale', 4500),
             ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a2',
              '55555555-0000-0000-0000-00000000a002', NULL, -1, 'unit', 'sale', 2500);
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas = 2 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO filas=%', v_filas;
    END $x$
  $$,
  'aceptado');

-- 173 ─ La función de los lotes que una venta consume: una sola, SECURITY
-- DEFINER y VOLATILE (toma bloqueos de fila: una STABLE no puede), con
-- `search_path` fijo, que devuelve exactamente esas seis columnas (ningún
-- proveedor, moneda, tipo de cambio ni costo total), que no se puede ejecutar
-- por PUBLIC ni por `joda_readonly` (el storefront) y sí por `joda_api`. El 30
-- y el 40 ya cubren el dueño y el `search_path` de toda SECURITY DEFINER; acá
-- se pide por nombre para que borrarla o ensancharla no pase desapercibido.
WITH f AS (
  SELECT p.oid, p.prosecdef, p.provolatile, p.proconfig, p.proacl, p.proowner,
         p.proargnames, p.proargmodes
    FROM pg_proc p
   WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'list_sale_allocation_lots'
)
SELECT pg_temp.expect_true(173,
  'list_sale_allocation_lots: SECURITY DEFINER volátil, devuelve solo seis columnas, solo joda_api la ejecuta',
  (SELECT count(*) FROM f) = 1
  AND (SELECT bool_and(prosecdef) FROM f)
  AND (SELECT bool_and('search_path=app, pg_temp' = ANY (COALESCE(proconfig, '{}'))) FROM f)
  AND (SELECT bool_and(provolatile = 'v') FROM f)
  AND (SELECT bool_and(proargnames = ARRAY['p_variant_ids', 'lot_id', 'variant_id', 'received_at',
                                           'expiry_at', 'on_hand', 'unit_landed_cost_pyg']
                       AND proargmodes = ARRAY['i', 't', 't', 't', 't', 't', 't']::"char"[])
         FROM f)
  AND NOT EXISTS (SELECT 1 FROM f,
                    aclexplode(COALESCE(f.proacl, acldefault('f', f.proowner))) a
                   WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE')
  AND (SELECT bool_and(has_function_privilege('joda_api', oid, 'EXECUTE')) FROM f)
  AND NOT (SELECT bool_or(has_function_privilege('joda_readonly', oid, 'EXECUTE')) FROM f));

-- 174 ─ Control positivo y la razón de ser de la función: el vendedor,
-- conectado como `joda_api` y SIN `inventory.stock:read`, no lee ningún lote
-- (`inventory_lots` le da cero filas) y aun así la función le entrega el lote
-- de la variante con su saldo y su costo unitario, los mismos valores que
-- tiene el lote.
SELECT pg_temp.expect_fail_like(174, 'El vendedor vende sin leer lotes: la función le entrega el lote, el saldo y el costo unitario',
  $$DO $x$
    DECLARE
      v_variant constant uuid := '55555555-0000-0000-0000-00000000a001';
      v_lot constant uuid := '99999999-0000-0000-0000-0000000000a1';
      v_hand numeric;
      v_cost bigint;
      v_direct int;
      v_rows int;
      v_got_lot text;
      v_got_hand numeric;
      v_got_cost bigint;
    BEGIN
      SELECT b.on_hand INTO v_hand FROM app.inventory_balances b WHERE b.lot_id = v_lot;
      SELECT l.unit_landed_cost_pyg INTO v_cost FROM app.inventory_lots l WHERE l.id = v_lot;
      PERFORM pg_temp.b18_actor('vendedor', 174);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000174', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000174', true);
      SELECT count(*) INTO v_direct FROM app.inventory_lots;
      SELECT count(*), min(f.lot_id::text), min(f.on_hand), min(f.unit_landed_cost_pyg)
        INTO v_rows, v_got_lot, v_got_hand, v_got_cost
        FROM app.list_sale_allocation_lots(ARRAY[v_variant, v_variant]) f;
      IF v_direct = 0 AND v_rows = 1 AND v_got_lot = v_lot::text
         AND v_got_hand = v_hand AND v_got_cost = v_cost AND v_cost = 4500 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO directo=% filas=% lote=% saldo=% (esperado %) costo=% (esperado %)',
        v_direct, v_rows, v_got_lot, v_got_hand, v_hand, v_got_cost, v_cost;
    END $x$
  $$,
  'aceptado');

-- 175 ─ La función RECHAZA, no devuelve un vacío, cuando falta el permiso, la
-- sesión de staff o el tenant: un vacío es indistinguible de «no hay stock».
-- Los cuatro contextos: el depósito (lee lotes, no vende), el vendedor con
-- audiencia `system`, con una sesión que no existe, y sin tenant.
SELECT pg_temp.expect_fail_like(175, 'La función rechaza (42501) sin sales.order:write, sin sesión de staff y sin tenant',
  $$DO $x$
    DECLARE
      v_ctx record;
      v_rechazos int := 0;
    BEGIN
      PERFORM pg_temp.b18_actor('deposito', 1750);
      PERFORM pg_temp.b18_actor('vendedor', 1751);
      SET LOCAL ROLE joda_api;
      FOR v_ctx IN
        SELECT * FROM (VALUES
          (1750, 'staff',  'b1850000-0000-0000-0000-000000001750', '11111111-1111-1111-1111-111111111111'),
          (1751, 'system', 'b1850000-0000-0000-0000-000000001751', '11111111-1111-1111-1111-111111111111'),
          (1751, 'staff',  'b1850000-0000-0000-0000-0000000f1751', '11111111-1111-1111-1111-111111111111'),
          (1751, 'staff',  'b1850000-0000-0000-0000-000000001751', '')
        ) AS t(n, audience, session_id, tenant_id)
      LOOP
        PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-00000000' || v_ctx.n, true),
                set_config('app.tenant_id', v_ctx.tenant_id, true),
                set_config('app.audience', v_ctx.audience, true),
                set_config('app.session_id', v_ctx.session_id, true);
        BEGIN
          PERFORM * FROM app.list_sale_allocation_lots(ARRAY['55555555-0000-0000-0000-00000000a001'::uuid]);
        EXCEPTION WHEN insufficient_privilege THEN
          IF SQLERRM LIKE 'Falta el permiso sales.order:write%'
             OR SQLERRM LIKE 'No hay tenant en el contexto%' THEN
            v_rechazos := v_rechazos + 1;
          END IF;
        END;
      END LOOP;
      IF v_rechazos = 4 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 4 contextos rechazaron', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- 176 ─ La función filtra por el tenant de la sesión: el dueño de OTRO
-- tenant, con todos los permisos, no obtiene los lotes de una variante que no
-- es suya, y una lista con una variante propia y una ajena tampoco devuelve
-- nada de ninguna. Un rechazo, no un vacío ni los lotes ajenos (una SECURITY
-- DEFINER ve los de todos los tenants).
SELECT pg_temp.expect_fail_like(176, 'El dueño de otro tenant no obtiene los lotes de una variante ajena',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('18181818-0000-0000-0000-000000000176', 'tenant-inv-176', 'Inv 176 SA', 'Inv 176');
      PERFORM app.seed_roles('18181818-0000-0000-0000-000000000176');
      PERFORM pg_temp.b18_actor('owner', 176, '18181818-0000-0000-0000-000000000176');
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000176', true),
              set_config('app.tenant_id', '18181818-0000-0000-0000-000000000176', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000176', true);
      PERFORM * FROM app.list_sale_allocation_lots(ARRAY['55555555-0000-0000-0000-00000000a001'::uuid]);
      RAISE EXCEPTION 'devolvió filas o un vacío';
    END $x$
  $$,
  'Una de las variantes no existe en el tenant de la sesión');

-- 177 a 179 ─ La línea de venta de una salida (`inventory_movements.
-- sale_order_line_id`, misma migración). 177 la FK compuesta: una salida del
-- tenant real no apunta a la línea de OTRO tenant (el destino es una copia de
-- la línea 0a en un tenant vecino, creada sin FKs ni disparadores). 178 el
-- control positivo, como `joda_api` con el vendedor: la salida con la línea
-- de su tenant se acepta. 179 el ledger sigue inmutable con la columna nueva.

-- 177 ─ Lo único que puede rechazar la línea ajena es la FK compuesta.
SELECT pg_temp.expect_fail_like(177, 'Salida sale con la línea de venta de otro tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('18181818-0000-0000-0000-000000000177', 'tenant-inv-177', 'Inv 177 SA', 'Inv 177');
      SET LOCAL session_replication_role = replica;
      INSERT INTO app.sale_order_lines
      SELECT (jsonb_populate_record(NULL::app.sale_order_lines,
                to_jsonb(l) || jsonb_build_object('id', 'b1770000-0000-0000-0000-000000000001',
                                                  'tenant_id', '18181818-0000-0000-0000-000000000177'))).*
        FROM app.sale_order_lines l
       WHERE l.id = 'cccccccc-0000-0000-0000-00000000000a';
      SET LOCAL session_replication_role = origin;
      PERFORM pg_temp.b18_actor('vendedor', 177);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000177', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000177', true);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, sale_order_line_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 'b1770000-0000-0000-0000-000000000001',
              -1, 'unit', 'sale', 4500);
      RAISE EXCEPTION 'se aceptó la salida';
    END $x$
  $$,
  '%inventory_movements_sale_order_line_id_fkey%');

-- 178 ─ Control positivo del 177: con la línea de su propio tenant (y sin
-- línea) el vendedor registra la salida, sin `RETURNING` (0037).
SELECT pg_temp.expect_fail_like(178, 'Salida sale con la línea de venta de su tenant, y otra sin línea',
  $$DO $x$
    DECLARE
      v_filas int;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 178);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000178', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000178', true);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, sale_order_line_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 'cccccccc-0000-0000-0000-00000000000a',
              -1, 'unit', 'sale', 4500),
             ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a2',
              '55555555-0000-0000-0000-00000000a002', NULL, -1, 'unit', 'sale', 2500);
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas = 2 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO filas=%', v_filas;
    END $x$
  $$,
  'aceptado');

-- 179 ─ El ledger sigue inmutable con la columna nueva: ni ligar a una línea
-- una salida ya escrita ni soltarla se puede hacer con UPDATE (corregir es
-- insertar un movimiento de ajuste). Lo rechaza `trg_movements_immutable`,
-- incluso para el superusuario.
SELECT pg_temp.expect_fail_like(179, 'UPDATE de sale_order_line_id sobre una salida ya escrita',
  $$DO $x$
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, sale_order_line_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 'cccccccc-0000-0000-0000-00000000000a',
              -1, 'unit', 'sale', 4500);
      UPDATE app.inventory_movements SET sale_order_line_id = NULL
       WHERE sale_order_line_id = 'cccccccc-0000-0000-0000-00000000000a'
         AND note IS NULL AND total_cost_pyg = 4500 AND qty = -1;
      RAISE EXCEPTION 'se aceptó el UPDATE';
    END $x$
  $$,
  '%es append-only%');

-- ─────────────────────────────────────────────────────────────────────
-- WP-C21 (0043_sale_reversal_link.sql): anular una venta inserta un
-- `return_in` por cada salida `sale`, y la base exige que sea el ESPEJO de la
-- salida que revierte: mismo lote, variante, unidad, pedido, línea y costo,
-- cantidad opuesta y las mismas capas; y que una salida se revierta una vez.
-- Los casos que fallan usan el patrón de siempre (se inserta la salida y su
-- capa y se intenta la devolución); los que dependen de los constraint
-- triggers diferidos los fuerzan con `SET CONSTRAINTS ... IMMEDIATE`.
-- ─────────────────────────────────────────────────────────────────────

-- 180 ─ Control positivo: la devolución que es el espejo exacto de la salida,
-- con sus capas copiadas, pasa los tres controles (el espejo, el cuadre de
-- totales y el espejo de capas al cierre). Se rechaza a propósito al final
-- para no dejar filas.
SELECT pg_temp.expect_fail_like(180, 'Devolución espejo de la salida, con las mismas capas (control positivo)',
  $$DO $x$
    DECLARE
      v_sale bigint;
      v_rev bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg,
         reference_type, reference_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500,
              'sale_order', 'b1800000-0000-0000-0000-000000000180')
      RETURNING id INTO v_sale;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_sale,
              '99999999-0000-0000-0000-0000000000a1', 1, 4500, 4500);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg,
         reference_type, reference_id, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500,
              'sale_order', 'b1800000-0000-0000-0000-000000000180', v_sale)
      RETURNING id INTO v_rev;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_rev,
              '99999999-0000-0000-0000-0000000000a1', 1, 4500, 4500);
      SET CONSTRAINTS app.trg_cost_allocation_matches,
                      app.trg_movement_reversal_layers_mirror IMMEDIATE;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 181 ─ Una devolución de OTRA cantidad no es el espejo: la salida fue de 1
-- unidad y la devolución, de 2 (aunque el costo coincida).
SELECT pg_temp.expect_fail_like(181, 'Devolución con una cantidad distinta de la salida que revierte',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 2, 'unit', 'return_in', 4500, v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- 182 ─ Ni de OTRO costo: mismo lote y cantidad, un guaraní de más. Una
-- reversión que no devuelve el costo exacto descuadra el COGS.
SELECT pg_temp.expect_fail_like(182, 'Devolución con un costo distinto del de la salida que revierte',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4501, v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- 183 ─ Solo una devolución (`return_in`) revierte: un ajuste con
-- `reverses_movement_id` no es una anulación de venta.
SELECT pg_temp.expect_fail_like(183, 'Un movimiento que no es return_in declarando que revierte una salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'adjustment', v_sale);
      RAISE EXCEPTION 'se aceptó el movimiento';
    END $x$
  $$,
  '%tiene que ser una devolución%');

-- 184 ─ Solo se revierte una salida por venta: una devolución no revierte
-- una recepción ni un ajuste.
SELECT pg_temp.expect_fail_like(184, 'Una devolución declarando que revierte un movimiento que no es una salida por venta',
  $$DO $x$
    DECLARE
      v_adj bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'adjustment')
      RETURNING id INTO v_adj;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', v_adj);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%Solo se revierte una salida por venta%');

-- 185 ─ Una salida se revierte UNA vez. La segunda devolución, idéntica a la
-- primera, la rechaza el índice único parcial: es la base la que impide la
-- doble anulación aunque quien escriba no pase por el estado del pedido.
SELECT pg_temp.expect_fail_like(185, 'Segunda devolución de la misma salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale);
      RAISE EXCEPTION 'se aceptó la segunda devolución';
    END $x$
  $$,
  '%inventory_movements_single_reversal%');

-- 186 ─ Las capas de la devolución son las de la salida: aquí la capa de la
-- devolución suma el mismo total (cuadra con el movimiento, así que
-- `trg_cost_allocation_matches` la deja pasar) pero con otro costo unitario.
-- Lo único que la rechaza es el espejo de capas, al cierre.
SELECT pg_temp.expect_fail_like(186, 'Devolución con capas de costo distintas de las de la salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
      v_rev bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_sale,
              '99999999-0000-0000-0000-0000000000a1', 1, 4500, 4500);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale)
      RETURNING id INTO v_rev;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_rev,
              '99999999-0000-0000-0000-0000000000a1', 1, 4499, 4500);
      SET CONSTRAINTS app.trg_cost_allocation_matches,
                      app.trg_movement_reversal_layers_mirror IMMEDIATE;
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no son las de la salida que revierte%');

-- 187 ─ Una devolución SIN capas tampoco pasa: `trg_cost_allocation_matches`
-- solo corre al insertar una capa, así que un movimiento con costo y sin
-- capas lo evadiría. El espejo de capas va sobre el movimiento.
SELECT pg_temp.expect_fail_like(187, 'Devolución sin capas de costo cuando la salida las tenía',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_sale,
              '99999999-0000-0000-0000-0000000000a1', 1, 4500, 4500);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale);
      SET CONSTRAINTS app.trg_cost_allocation_matches,
                      app.trg_movement_reversal_layers_mirror IMMEDIATE;
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no son las de la salida que revierte%');

-- 188 ─ La salida a revertir es del tenant de la devolución. Una devolución
-- del tenant 188, con lote y variante propios, que apunta a una salida del
-- tenant real: la función no la encuentra en SU tenant.
SELECT pg_temp.expect_fail_like(188, 'Devolución de un tenant que revierte la salida de otro tenant',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('18818818-0000-0000-0000-000000000188', 'tenant-inv-188', 'Inv 188 SA', 'Inv 188');
      INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
      VALUES ('18818818-0000-0000-0000-0000000000a1',
              '18818818-0000-0000-0000-000000000188', 'accessory', 'inv-188', 'Inv 188', 'draft');
      INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg)
      VALUES ('18818818-0000-0000-0000-0000000000b1',
              '18818818-0000-0000-0000-000000000188',
              '18818818-0000-0000-0000-0000000000a1', 'INV-188', 'unit', 'unit', 0);
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('18818818-0000-0000-0000-0000000000c1',
              '18818818-0000-0000-0000-000000000188',
              '18818818-0000-0000-0000-0000000000b1', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('18818818-0000-0000-0000-000000000188', '18818818-0000-0000-0000-0000000000c1',
              '18818818-0000-0000-0000-0000000000b1', 1, 'unit', 'return_in', 4500, v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no existe en el tenant de la devolución%');

-- 189 ─ La forma de lo anterior, para que borrarlo o ensancharlo no pase
-- desapercibido: el índice único parcial, la FK compuesta con el tenant, los
-- dos disparadores (el diferido es de constraint) y sus funciones, SECURITY
-- DEFINER con `search_path` fijo y sin ejecución por PUBLIC.
SELECT pg_temp.expect_true(189,
  'Reversión de ventas: índice único, FK con tenant, y los dos disparadores con sus funciones',
  (SELECT count(*) FROM pg_indexes
    WHERE schemaname = 'app' AND tablename = 'inventory_movements'
      AND indexname = 'inventory_movements_single_reversal'
      AND indexdef LIKE 'CREATE UNIQUE INDEX%(reverses_movement_id)%WHERE%reverses_movement_id IS NOT NULL%') = 1
  AND (SELECT count(*) FROM pg_constraint c
        WHERE c.conname = 'inventory_movements_reverses_movement_id_fkey'
          AND c.contype = 'f'
          AND c.conrelid = 'app.inventory_movements'::regclass
          AND pg_get_constraintdef(c.oid) LIKE
              'FOREIGN KEY (reverses_movement_id, tenant_id) REFERENCES%inventory_movements(id, tenant_id)%') = 1
  AND (SELECT count(*) FROM pg_trigger t
        WHERE t.tgrelid = 'app.inventory_movements'::regclass
          AND t.tgname = 'trg_movement_reversal_mirrors'
          AND NOT t.tgisinternal AND NOT t.tgdeferrable) = 1
  AND (SELECT count(*) FROM pg_trigger t
        WHERE t.tgrelid = 'app.inventory_movements'::regclass
          AND t.tgname = 'trg_movement_reversal_layers_mirror'
          AND NOT t.tgisinternal AND t.tgdeferrable AND t.tginitdeferred) = 1
  AND (SELECT count(*) FROM pg_proc p
        WHERE p.pronamespace = 'app'::regnamespace
          AND p.proname IN ('assert_movement_reversal_mirrors', 'assert_reversal_layers_mirror')
          AND p.prosecdef
          AND 'search_path=app, pg_temp' = ANY (COALESCE(p.proconfig, '{}'))
          AND NOT has_function_privilege('public', p.oid, 'EXECUTE')) = 2);

-- ─────────────────────────────────────────────────────────────────────
-- WP-C21, ronda 1 de la revisión: un invariante negativo por CADA campo que el
-- espejo compara y por cada forma de capa distinta. Todos parten de la misma
-- salida (1 unidad del lote a1, costo 4.500) y cambian UNA cosa en la
-- devolución; así, si alguien saca una comparación de
-- `assert_movement_reversal_mirrors` o debilita el espejo de capas, falla el
-- invariante de ese campo y no otro. 181 y 182 ya cubren la cantidad y el costo.
-- ─────────────────────────────────────────────────────────────────────

-- 190 ─ Otro LOTE de la misma variante. Un lote hermano de la variante `a001`:
-- la FK (lote, variante) lo deja pasar, y solo el espejo ve que no es el lote
-- de la salida.
SELECT pg_temp.expect_fail_like(190, 'Devolución a otro lote de la misma variante',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('b1900000-0000-0000-0000-0000000000c1', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', 'b1900000-0000-0000-0000-0000000000c1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- 191 ─ Otra VARIANTE (con el lote de esa variante: la FK compuesta de lote y
-- variante ya obliga a que vayan juntos, así que el campo se prueba como par).
SELECT pg_temp.expect_fail_like(191, 'Devolución con el lote y la variante de otra variante',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a2',
              '55555555-0000-0000-0000-00000000a002', 1, 'unit', 'return_in', 4500, v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- 192 ─ La UNIDAD SERIALIZADA: la salida llevaba una unidad y la devolución, otra
-- de la misma variante.
SELECT pg_temp.expect_fail_like(192, 'Devolución con otra unidad serializada que la de la salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('b1920000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-192A'),
             ('b1920000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-192B');
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, serial_unit_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 'b1920000-0000-0000-0000-000000000001',
              -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, serial_unit_id, qty, uom, movement_type, total_cost_pyg,
         reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 'b1920000-0000-0000-0000-000000000002',
              1, 'unit', 'return_in', 4500, v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- 193 ─ Y SIN unidad cuando la salida la llevaba (el `IS DISTINCT FROM` ve el NULL).
SELECT pg_temp.expect_fail_like(193, 'Devolución sin la unidad serializada que llevaba la salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('b1930000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-193');
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, serial_unit_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 'b1930000-0000-0000-0000-000000000001',
              -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- 194 ─ La UNIDAD DE MEDIDA: la salida fue en unidades y la devolución en ml. Va
-- antes que `trg_movement_uom` (por nombre), así que lo rechaza el espejo y no
-- la coherencia con el lote.
SELECT pg_temp.expect_fail_like(194, 'Devolución en otra unidad de medida que la de la salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'ml', 'return_in', 4500, v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- 195 ─ El TIPO de referencia.
SELECT pg_temp.expect_fail_like(195, 'Devolución con otro reference_type que el de la salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg,
         reference_type, reference_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500,
              'sale_order', 'b1950000-0000-0000-0000-000000000001')
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg,
         reference_type, reference_id, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500,
              'goods_receipt', 'b1950000-0000-0000-0000-000000000001', v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- 196 ─ El PEDIDO (`reference_id`): la devolución apunta a otro pedido.
SELECT pg_temp.expect_fail_like(196, 'Devolución con otro reference_id que el de la salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg,
         reference_type, reference_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500,
              'sale_order', 'b1960000-0000-0000-0000-000000000001')
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg,
         reference_type, reference_id, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500,
              'sale_order', 'b1960000-0000-0000-0000-000000000002', v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- 197 ─ La LÍNEA de venta: la salida es de la línea `…0a` y la devolución, de
-- ninguna (el `IS DISTINCT FROM` ve el NULL).
SELECT pg_temp.expect_fail_like(197, 'Devolución sin la línea de venta que llevaba la salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, sale_order_line_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 'cccccccc-0000-0000-0000-00000000000a',
              -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale);
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no es el espejo de la salida%');

-- ── El espejo de CAPAS. Siempre la misma salida de 6.000 con la capa A
-- (1 u., costo 2.000) dos veces y la capa B (2 u., costo 1.000, total 2.000), y
-- una devolución cuyas capas suman lo mismo (el cuadre de totales las deja
-- pasar) pero NO son las de la salida.

-- 198 ─ Una capa de OTRO lote.
SELECT pg_temp.expect_fail_like(198, 'Devolución con una capa de otro lote que la de la salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
      v_rev bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_sale,
              '99999999-0000-0000-0000-0000000000a1', 1, 4500, 4500);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale)
      RETURNING id INTO v_rev;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_rev,
              '99999999-0000-0000-0000-0000000000a2', 1, 4500, 4500);
      SET CONSTRAINTS app.trg_cost_allocation_matches,
                      app.trg_movement_reversal_layers_mirror IMMEDIATE;
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no son las de la salida que revierte%');

-- 199 ─ Una capa de OTRA CANTIDAD: mismo lote, costo unitario y total, 2 unidades
-- en vez de 1.
SELECT pg_temp.expect_fail_like(199, 'Devolución con una capa de otra cantidad que la de la salida',
  $$DO $x$
    DECLARE
      v_sale bigint;
      v_rev bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_sale,
              '99999999-0000-0000-0000-0000000000a1', 1, 4500, 4500);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale)
      RETURNING id INTO v_rev;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_rev,
              '99999999-0000-0000-0000-0000000000a1', 2, 4500, 4500);
      SET CONSTRAINTS app.trg_cost_allocation_matches,
                      app.trg_movement_reversal_layers_mirror IMMEDIATE;
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no son las de la salida que revierte%');

-- 200 ─ Una capa SOBRANTE: la devolución trae las de la salida más una de costo
-- cero. El total cuadra; solo el sentido «capas de la devolución que no están
-- en la salida» del espejo la ve.
SELECT pg_temp.expect_fail_like(200, 'Devolución con una capa de más que la salida no tenía',
  $$DO $x$
    DECLARE
      v_sale bigint;
      v_rev bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500)
      RETURNING id INTO v_sale;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_sale,
              '99999999-0000-0000-0000-0000000000a1', 1, 4500, 4500);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500, v_sale)
      RETURNING id INTO v_rev;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_rev,
              '99999999-0000-0000-0000-0000000000a1', 1, 4500, 4500),
             ('11111111-1111-1111-1111-111111111111', v_rev,
              '99999999-0000-0000-0000-0000000000a1', 1, 0, 0);
      SET CONSTRAINTS app.trg_cost_allocation_matches,
                      app.trg_movement_reversal_layers_mirror IMMEDIATE;
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no son las de la salida que revierte%');

-- 201 ─ El espejo de capas es de MULTICONJUNTO (`EXCEPT ALL`), no de conjunto: la
-- salida tiene las capas A, A y B; la devolución, A, B y B. Con `EXCEPT` a secas
-- los dos conjuntos {A, B} son iguales y pasaría. A (1 u., 2.000 c/u) y B
-- (2 u., 1.000 c/u) pesan lo mismo, así que los totales cuadran.
SELECT pg_temp.expect_fail_like(201, 'Devolución con las mismas capas pero repetidas distinto (multiconjunto)',
  $$DO $x$
    DECLARE
      v_sale bigint;
      v_rev bigint;
    BEGIN
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 6000)
      RETURNING id INTO v_sale;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_sale,
              '99999999-0000-0000-0000-0000000000a1', 1, 2000, 2000),
             ('11111111-1111-1111-1111-111111111111', v_sale,
              '99999999-0000-0000-0000-0000000000a1', 1, 2000, 2000),
             ('11111111-1111-1111-1111-111111111111', v_sale,
              '99999999-0000-0000-0000-0000000000a1', 2, 1000, 2000);
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 6000, v_sale)
      RETURNING id INTO v_rev;
      INSERT INTO app.movement_cost_allocations
        (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_rev,
              '99999999-0000-0000-0000-0000000000a1', 1, 2000, 2000),
             ('11111111-1111-1111-1111-111111111111', v_rev,
              '99999999-0000-0000-0000-0000000000a1', 2, 1000, 2000),
             ('11111111-1111-1111-1111-111111111111', v_rev,
              '99999999-0000-0000-0000-0000000000a1', 2, 1000, 2000);
      SET CONSTRAINTS app.trg_cost_allocation_matches,
                      app.trg_movement_reversal_layers_mirror IMMEDIATE;
      RAISE EXCEPTION 'se aceptó la devolución';
    END $x$
  $$,
  '%no son las de la salida que revierte%');

-- ─────────────────────────────────────────────────────────────────────
-- WP-C20 (0044_customer_deposits_runtime.sql): la aplicación de una seña a un
-- pedido y lo que la base sostiene de ella. Rechazan como superusuario: son
-- los disparadores, no RLS.
-- ─────────────────────────────────────────────────────────────────────

-- 202 ─ Una seña no se aplica a un pedido de OTRO cliente. El control positivo
-- de este y de los dos siguientes es el 205.
SELECT pg_temp.expect_fail_like(202, 'Aplicar una seña a un pedido de otro cliente',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.customers (id, tenant_id, full_name, email, phone)
      VALUES ('aaaaaaaa-0000-0000-0000-000000000202', '11111111-1111-1111-1111-111111111111',
              'Otro cliente', 'otro202@example.com', '+595 985 000202');
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                                   subtotal_pyg, total_pyg)
      VALUES ('20220220-0000-0000-0000-000000000202', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000202',
              'VTA-INV-202', 'awaiting_payment', 400000, 400000);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              100000, 100000)
      RETURNING id INTO v_deposit;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_deposit,
              '20220220-0000-0000-0000-000000000202', 100000);
    END $x$
  $$,
  '%es de otro cliente que el pedido%');

-- 203 ─ Ni a un pedido sin cliente.
SELECT pg_temp.expect_fail_like(203, 'Aplicar una seña a un pedido sin cliente',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status, subtotal_pyg, total_pyg)
      VALUES ('20320320-0000-0000-0000-000000000203', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-203', 'awaiting_payment',
              400000, 400000);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              100000, 100000)
      RETURNING id INTO v_deposit;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_deposit,
              '20320320-0000-0000-0000-000000000203', 100000);
    END $x$
  $$,
  '%es de otro cliente que el pedido%');

-- 204 ─ Las señas aplicadas a un pedido no superan su total (150.000 sobre 100.000).
SELECT pg_temp.expect_fail_like(204, 'Aplicar a un pedido más que su total',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                                   subtotal_pyg, total_pyg)
      VALUES ('20420420-0000-0000-0000-000000000204', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
              'VTA-INV-204', 'awaiting_payment', 100000, 100000);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              500000, 100000)
      RETURNING id INTO v_deposit;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_deposit,
              '20420420-0000-0000-0000-000000000204', 100000);
      UPDATE app.customer_deposits SET applied_pyg = 150000 WHERE id = v_deposit;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_deposit,
              '20420420-0000-0000-0000-000000000204', 50000);
    END $x$
  $$,
  '%superarían su total%');

-- 205 ─ Control positivo de 202 a 204: la aplicación válida (mismo cliente, dentro del total,
-- con el contador al día) se acepta. Sin esto, un disparador que rechazara toda aplicación
-- pasaría los tres anteriores.
SELECT pg_temp.expect_fail_like(205, 'Una aplicación válida se acepta y cuadra con el contador',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                                   subtotal_pyg, total_pyg)
      VALUES ('20520520-0000-0000-0000-000000000205', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
              'VTA-INV-205', 'awaiting_payment', 800000, 800000);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              500000, 500000)
      RETURNING id INTO v_deposit;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_deposit,
              '20520520-0000-0000-0000-000000000205', 500000);
      SET CONSTRAINTS app.trg_deposit_counter_matches, app.trg_deposit_applications_match IMMEDIATE;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 206 ─ El contador `applied_pyg` es la suma de las aplicaciones: una seña que declara
-- 100.000 aplicados y no tiene ninguna aplicación no cuadra al cierre.
SELECT pg_temp.expect_fail_like(206, 'Seña con applied_pyg sin aplicaciones que lo respalden',
  $$DO $x$
    BEGIN
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              500000, 100000);
      SET CONSTRAINTS app.trg_deposit_counter_matches IMMEDIATE;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  '%declara 100000 aplicados y sus aplicaciones suman 0%');

-- 207 ─ Lo inverso: una aplicación que el contador de la seña no cuenta.
SELECT pg_temp.expect_fail_like(207, 'Aplicación que el contador de la seña no cuenta',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                                   subtotal_pyg, total_pyg)
      VALUES ('20720720-0000-0000-0000-000000000207', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
              'VTA-INV-207', 'awaiting_payment', 800000, 800000);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', 500000)
      RETURNING id INTO v_deposit;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_deposit,
              '20720720-0000-0000-0000-000000000207', 300000);
      SET CONSTRAINTS app.trg_deposit_applications_match IMMEDIATE;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  '%declara 0 aplicados y sus aplicaciones suman 300000%');

-- 208 ─ Una seña recibida no cambia de monto ni de cliente: corregirla es devolverla y
-- registrar otra.
SELECT pg_temp.expect_fail_like(208, 'Cambiar el monto de una seña ya registrada',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', 500000)
      RETURNING id INTO v_deposit;
      UPDATE app.customer_deposits SET amount_pyg = 900000 WHERE id = v_deposit;
    END $x$
  $$,
  '%no cambia de monto, de cliente ni de tenant%');

-- 209 ─ Lo devuelto no se desdevuelve.
SELECT pg_temp.expect_fail_like(209, 'Bajar refunded_pyg de una seña',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, refunded_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              500000, 200000)
      RETURNING id INTO v_deposit;
      UPDATE app.customer_deposits SET refunded_pyg = 100000 WHERE id = v_deposit;
    END $x$
  $$,
  '%no deshace una devolución ya hecha%');

-- 210 ─ Un pedido con señas aplicadas no se cancela (ni se anula: el 213).
SELECT pg_temp.expect_fail_like(210, 'Cancelar un pedido con una seña aplicada',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                                   subtotal_pyg, total_pyg)
      VALUES ('21021021-0000-0000-0000-000000000210', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
              'VTA-INV-210', 'awaiting_payment', 800000, 800000);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              500000, 300000)
      RETURNING id INTO v_deposit;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_deposit,
              '21021021-0000-0000-0000-000000000210', 300000);
      UPDATE app.sale_orders SET status = 'cancelled' WHERE id = '21021021-0000-0000-0000-000000000210';
    END $x$
  $$,
  '%tiene señas aplicadas y no puede pasar a cancelled%');

-- 211 ─ Control positivo de 210: un pedido SIN señas aplicadas se cancela.
SELECT pg_temp.expect_fail_like(211, 'Cancelar un pedido sin señas aplicadas',
  $$DO $x$
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                                   subtotal_pyg, total_pyg)
      VALUES ('21121121-0000-0000-0000-000000000211', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
              'VTA-INV-211', 'awaiting_payment', 800000, 800000);
      UPDATE app.sale_orders SET status = 'cancelled' WHERE id = '21121121-0000-0000-0000-000000000211';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 212 ─ Las aplicaciones de seña se leen con `accounting.deposit:read` y se escriben con
-- `accounting.deposit:write`; no tienen política de UPDATE ni de DELETE (una aplicación no
-- se edita ni se borra: la deshace WP-C20c) ni quedó la `tenant_access` con `true` de 0014.
WITH politicas AS (
  SELECT p.polname, p.polcmd, p.polpermissive,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '') AS usando,
         COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') AS con_check
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relname = 'customer_deposit_applications'
)
SELECT pg_temp.expect_true(212,
  'customer_deposit_applications: leer pide deposit:read, escribir pide deposit:write y no hay UPDATE ni DELETE permisivos',
  (SELECT count(*) FROM politicas WHERE polpermissive) = 2
  AND EXISTS (SELECT 1 FROM politicas WHERE polpermissive AND polcmd = 'r'
                 AND usando LIKE '%has_permission(''accounting.deposit:read''%')
  AND EXISTS (SELECT 1 FROM politicas WHERE polpermissive AND polcmd = 'a'
                 AND con_check LIKE '%has_permission(''accounting.deposit:write''%'));

-- 213 ─ Ni pasa a `refunded`: anular una venta cobrada no revierte la aplicación, y
-- la guarda de la API (C21) lee las aplicaciones bajo RLS, que un rol sin
-- `accounting.deposit:read` no ve. La base falla cerrado (revisión cruzada de C20).
SELECT pg_temp.expect_fail_like(213, 'Anular un pedido con una seña aplicada',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                                   subtotal_pyg, total_pyg)
      VALUES ('21321321-0000-0000-0000-000000000213', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
              'VTA-INV-213', 'paid', 800000, 800000);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              500000, 300000)
      RETURNING id INTO v_deposit;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_deposit,
              '21321321-0000-0000-0000-000000000213', 300000);
      UPDATE app.sale_orders SET status = 'refunded' WHERE id = '21321321-0000-0000-0000-000000000213';
    END $x$
  $$,
  '%tiene señas aplicadas y no puede pasar a refunded%');

-- 214 ─ Una seña no cambia de cliente (complementa el 208, que cubre el monto).
SELECT pg_temp.expect_fail_like(214, 'Cambiar el cliente de una seña ya registrada',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.customers (id, tenant_id, full_name, email, phone)
      VALUES ('aaaaaaaa-0000-0000-0000-000000000214', '11111111-1111-1111-1111-111111111111',
              'Otro cliente 214', 'otro214@example.com', '+595 985 000214');
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', 500000)
      RETURNING id INTO v_deposit;
      UPDATE app.customer_deposits SET customer_id = 'aaaaaaaa-0000-0000-0000-000000000214'
       WHERE id = v_deposit;
    END $x$
  $$,
  '%no cambia de monto, de cliente ni de tenant%');

-- 215 ─ Ni de tenant. El disparador corre antes que la FK compuesta, así que lo que
-- rechaza es él (con el tenant del vecino, la FK (customer_id, tenant_id) también fallaría).
SELECT pg_temp.expect_fail_like(215, 'Cambiar el tenant de una seña ya registrada',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', 500000)
      RETURNING id INTO v_deposit;
      UPDATE app.customer_deposits SET tenant_id = '22222222-2222-2222-2222-222222222222'
       WHERE id = v_deposit;
    END $x$
  $$,
  '%no cambia de monto, de cliente ni de tenant%');

-- 216 ─ Un pedido cancelado no recibe señas.
SELECT pg_temp.expect_fail_like(216, 'Aplicar una seña a un pedido cancelado',
  $$DO $x$
    DECLARE
      v_deposit uuid;
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                                   subtotal_pyg, total_pyg)
      VALUES ('21621621-0000-0000-0000-000000000216', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
              'VTA-INV-216', 'cancelled', 800000, 800000);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001',
              500000, 100000)
      RETURNING id INTO v_deposit;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_deposit,
              '21621621-0000-0000-0000-000000000216', 100000);
    END $x$
  $$,
  '%está cancelado y no recibe señas%');

-- ─────────────────────────────────────────────────────────────────────
-- WP-C13c (0045): la línea de una orden de fraccionamiento es del pedido de
-- la orden (B-5 de la revisión de #124), y el estado de una orden no se
-- contradice con el ledger. El control positivo de los tres primeros es el
-- 147 (pendiente → cancelada → replanificar sobre la misma línea y su pedido).
-- ─────────────────────────────────────────────────────────────────────

-- 217 ─ Una orden no apunta a la línea de OTRO pedido. Antes de 0045 la FK solo
-- verificaba el tenant y el costo de la ejecución se sumaba al pedido de la línea,
-- no al de la orden.
SELECT pg_temp.expect_fail_like(217, 'Una orden con la línea de otro pedido',
  $$DO $x$
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                                   subtotal_pyg, total_pyg)
      VALUES ('21721721-0000-0000-0000-000000000217', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
              'VTA-INV-217', 'awaiting_payment', 0, 0);
      INSERT INTO app.sale_order_lines (id, tenant_id, sale_order_id, variant_id, qty, uom,
                                        unit_price_pyg, line_total_pyg, vat_rate, vat_pyg)
      VALUES ('cccccccc-0000-0000-0000-000000000217',
              '11111111-1111-1111-1111-111111111111',
              'cccccccc-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000003',
              1, 'ml', 245000, 245000, 'iva_10', app.vat_from_gross(245000, 'iva_10'));
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, sale_order_id, sale_order_line_id,
         qty_units, ml_per_unit, ml_expected, waste_expected)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', '21721721-0000-0000-0000-000000000217',
              'cccccccc-0000-0000-0000-000000000217', 1, 10.000, 10.000, 0.200);
    END $x$
  $$,
  '%decant_wo_line_of_order_fkey%');

-- 218 ─ Ni una línea sin pedido: una FK compuesta con una columna NULL no se evalúa,
-- y la línea quedaba atada a nada.
SELECT pg_temp.expect_fail_like(218, 'Una orden con línea de venta y sin pedido',
  $$INSERT INTO app.decant_work_orders
      (tenant_id, source_lot_id, target_variant_id, sale_order_line_id,
       qty_units, ml_per_unit, ml_expected, waste_expected)
    VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
            '55555555-0000-0000-0000-000000000003',
            'cccccccc-0000-0000-0000-00000000000a', 1, 10.000, 10.000, 0.200)$$,
  '%decant_wo_line_requires_order%');

-- 219 ─ Una orden ejecutada no se cancela: sus movimientos ya están en el ledger y
-- el líquido fraccionado no vuelve a granel (RN-EST-03, caso borde 13). Es la `done` del smoke.
SELECT pg_temp.expect_fail_like(219, 'Cancelar una orden de fraccionamiento ejecutada',
  $$UPDATE app.decant_work_orders SET status = 'cancelled'
     WHERE id = 'dddddddd-0000-0000-0000-000000000001'$$,
  '%está done y su estado no cambia%');

-- 220 ─ Una orden cancelada no se reactiva: replanificar es una orden nueva (el
-- índice de 0039 lo permite); reabrir la vieja le devolvería una reserva que ya se soltó.
SELECT pg_temp.expect_fail_like(220, 'Reactivar una orden de fraccionamiento cancelada',
  $$DO $x$
    DECLARE
      v_order uuid;
    BEGIN
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected,
         waste_expected, status)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200, 'cancelled')
      RETURNING id INTO v_order;
      UPDATE app.decant_work_orders SET status = 'in_progress' WHERE id = v_order;
    END $x$
  $$,
  '%está cancelled y su estado no cambia%');

-- 221 ─ Una orden con movimientos en el ledger no se cancela, aunque no esté `done`:
-- cancelarla dejaría consumo sin orden que lo respalde. La ejecución es atómica
-- (RN-FRA-03), así que ninguna orden pendiente o en curso los tiene; si alguno aparece
-- por otro camino, la base se niega.
SELECT pg_temp.expect_fail_like(221, 'Cancelar una orden en curso que ya tiene movimientos',
  $$DO $x$
    DECLARE
      v_order uuid;
    BEGIN
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected,
         waste_expected, status)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200, 'in_progress')
      RETURNING id INTO v_order;
      INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom,
                                           movement_type, total_cost_pyg, reference_type,
                                           reference_id, created_by)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000002', 1.000, 'ml', 'adjustment', 0,
              'decant_work_order', v_order, '22222222-2222-2222-2222-222222222222');
      UPDATE app.decant_work_orders SET status = 'cancelled' WHERE id = v_order;
    END $x$
  $$,
  '%ya tiene movimientos en el ledger y no se cancela%');

-- 222 ─ (WP-C17b) El alta de un tenant deja un canal `presencial` activo y uno `web`
-- inactivo, y sembrar de nuevo no duplica ni pisa. Sin un canal `sales.order.create` no
-- puede crear un pedido (ningún WP escribe `sales_channels`, RF-MKT-08 es P2).
DO $x$
BEGIN
  INSERT INTO app.tenants (id, slug, legal_name, trade_name)
  VALUES ('c17b0000-0000-0000-0000-000000000222', 'inv-222', 'Inv 222', 'Inv 222');
  PERFORM app.seed_sales_channels('c17b0000-0000-0000-0000-000000000222');
  UPDATE app.sales_channels SET name = 'Mostrador'
   WHERE tenant_id = 'c17b0000-0000-0000-0000-000000000222' AND code = 'presencial';
  PERFORM app.seed_sales_channels('c17b0000-0000-0000-0000-000000000222');
END $x$;
SELECT pg_temp.expect_true(222,
  'seed_sales_channels: presencial activo, web inactivo, idempotente y sin pisar lo editado',
  (SELECT count(*) FROM app.sales_channels
    WHERE tenant_id = 'c17b0000-0000-0000-0000-000000000222') = 2
  AND EXISTS (SELECT 1 FROM app.sales_channels
               WHERE tenant_id = 'c17b0000-0000-0000-0000-000000000222'
                 AND code = 'presencial' AND is_active AND name = 'Mostrador')
  AND EXISTS (SELECT 1 FROM app.sales_channels
               WHERE tenant_id = 'c17b0000-0000-0000-0000-000000000222'
                 AND code = 'web' AND NOT is_active));

-- ─────────────────────────────────────────────────────────────────────
-- WP-B18c (0046): `decant_work_orders` exige permiso para crear y para ejecutar.
--
-- Hasta 0046 la tabla solo tenía `tenant_access` (`true`) y cualquier staff del
-- tenant creaba o ejecutaba una orden por SQL; la API lo cerraba en la capa 2 y la
-- base no. Los intentos corren conectados como `joda_api` (`SET LOCAL ROLE`, la
-- credencial del runtime: el superusuario elude RLS y haría pasar una política que
-- no hace nada) con un actor real de cada rol sembrado (`b18_actor`, creado ANTES del
-- `SET LOCAL ROLE`). Cada bloque termina en una excepción (`aceptado` si la
-- condición se cumplió) para revertir todo, incluido el `SET LOCAL ROLE`.
-- El comportamiento con la forma de Prisma (`INSERT ... RETURNING`, `UPDATE ... WHERE`)
-- y la matriz de los cuatro roles la prueba `decant_plan_lots.test.ts`.
-- ─────────────────────────────────────────────────────────────────────

-- 223 ─ La tabla tiene una política permisiva por comando y ninguna `FOR ALL` ni de
-- DELETE: SELECT (tenant y personal), INSERT (plan o execute) y UPDATE (execute, o plan solo para
-- cancelar). `tenant_isolation` sigue RESTRICTIVE. Con una `FOR ALL` o una de DELETE un
-- rol sin permiso volvería a escribir y a borrar.
WITH politicas AS (
  SELECT p.polname, p.polcmd, p.polpermissive,
         COALESCE(pg_get_expr(p.polqual, p.polrelid), '') AS usando,
         COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') AS con_check
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'app' AND c.relname = 'decant_work_orders'
)
SELECT pg_temp.expect_true(223,
  'decant_work_orders: una política por comando (SELECT por tenant y personal, INSERT plan o execute, UPDATE execute o plan para cancelar), sin FOR ALL ni DELETE, y tenant_isolation restrictiva',
  (SELECT count(*) FROM politicas WHERE polpermissive) = 3
  AND EXISTS (SELECT 1 FROM politicas WHERE polpermissive AND polcmd = 'r'
                 AND usando LIKE '%app.audience%' AND usando LIKE '%staff%')
  AND EXISTS (SELECT 1 FROM politicas WHERE polpermissive AND polcmd = 'a'
                 AND con_check LIKE '%has_permission(''inventory.decant:execute''%'
                 AND con_check LIKE '%has_permission(''inventory.decant:plan''%')
  AND EXISTS (SELECT 1 FROM politicas WHERE polpermissive AND polcmd = 'w'
                 AND usando LIKE '%has_permission(''inventory.decant:execute''%'
                 AND con_check LIKE '%has_permission(''inventory.decant:execute''%'
                 AND con_check LIKE '%has_permission(''inventory.decant:plan''%')
  AND NOT EXISTS (SELECT 1 FROM politicas WHERE polpermissive AND polcmd IN ('*', 'd'))
  AND EXISTS (SELECT 1 FROM politicas WHERE NOT polpermissive AND polname = 'tenant_isolation'));

-- 224 ─ El vendedor (`plan` sin `execute`) planifica: crea la orden `pending` con la
-- forma de la API (`INSERT ... RETURNING`: la política de lectura sigue siendo por tenant) y
-- la cancela desde `pending` y desde `in_progress` (cancelar es deshacer su compromiso,
-- C13c). Sin esto planificar y cancelar se rompen para el rol que más lo usa.
SELECT pg_temp.expect_fail_like(224, 'El vendedor planifica una orden y la cancela, pendiente o en curso',
  $$DO $x$
    DECLARE
      v_pendiente uuid;
      v_en_curso uuid;
      v_filas int;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 224);
      PERFORM pg_temp.b18_actor('deposito', 2241);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000224', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000224', true);
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200)
      RETURNING id INTO v_pendiente;
      -- La orden en curso la crea quien ejecuta (el depósito).
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000002241', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000002241', true);
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected, status)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200, 'in_progress')
      RETURNING id INTO v_en_curso;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000224', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000224', true);
      UPDATE app.decant_work_orders SET status = 'cancelled' WHERE id IN (v_pendiente, v_en_curso);
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas = 2 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO canceló % de 2', v_filas;
    END $x$
  $$,
  'aceptado');

-- 225 ─ El vendedor NO crea una orden que ya nace en curso, ya ejecutada o con merma real:
-- `plan` crea el compromiso (`pending`), no se lo salta. Sin la restricción de la política,
-- `plan` bastaría para fabricar una orden `done` sin `inventory.decant:execute`.
SELECT pg_temp.expect_fail_like(225, 'El vendedor no crea una orden en curso, ejecutada, con merma real, ejecutor ni fecha de ejecución',
  $$DO $x$
    DECLARE
      v_rechazos int := 0;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 225);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000225', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000225', true);
      BEGIN
        INSERT INTO app.decant_work_orders
          (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected,
           waste_expected, status)
        VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
                '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200, 'in_progress');
      EXCEPTION WHEN insufficient_privilege THEN v_rechazos := v_rechazos + 1;
      END;
      BEGIN
        INSERT INTO app.decant_work_orders
          (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected,
           waste_expected, status, waste_actual, executed_at, executed_by)
        VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
                '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200, 'done',
                0.200, now(), 'b1800000-0000-0000-0000-000000000225');
      EXCEPTION WHEN insufficient_privilege THEN v_rechazos := v_rechazos + 1;
      END;
      BEGIN
        INSERT INTO app.decant_work_orders
          (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected,
           waste_expected, waste_actual)
        VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
                '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200, 0.100);
      EXCEPTION WHEN insufficient_privilege THEN v_rechazos := v_rechazos + 1;
      END;
      -- Una orden pendiente que ya trae ejecutor, o fecha de ejecución, tampoco es un compromiso nuevo.
      BEGIN
        INSERT INTO app.decant_work_orders
          (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected,
           waste_expected, executed_by)
        VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
                '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200,
                'b1800000-0000-0000-0000-000000000225');
      EXCEPTION WHEN insufficient_privilege THEN v_rechazos := v_rechazos + 1;
      END;
      BEGIN
        INSERT INTO app.decant_work_orders
          (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected,
           waste_expected, executed_at)
        VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
                '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200, now());
      EXCEPTION WHEN insufficient_privilege THEN v_rechazos := v_rechazos + 1;
      END;
      IF v_rechazos = 5 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 5 intentos se rechazaron', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- 226 ─ El vendedor NO inicia ni ejecuta una orden: pasar a `in_progress` (desde `pending`)
-- o a `done` (desde `in_progress`) exige `inventory.decant:execute`, el permiso de la
-- política de movimientos del consumo del granel; y no reabre una orden ya cancelada ni
-- toca una ejecutada. Es el hueco de B7: antes el vendedor pasaba una orden a `done` por SQL.
SELECT pg_temp.expect_fail_like(226, 'El vendedor no inicia, ejecuta, reabre ni edita una orden pendiente',
  $$DO $x$
    DECLARE
      v_pendiente uuid;
      v_en_curso uuid;
      v_hecha uuid;
      v_cancelada uuid;
      v_rechazos int := 0;
      v_filas int;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 226);
      PERFORM pg_temp.b18_actor('deposito', 2261);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000002261', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000002261', true);
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200)
      RETURNING id INTO v_pendiente;
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected, status)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200, 'in_progress')
      RETURNING id INTO v_en_curso;
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected,
         status, waste_actual, executed_at, executed_by)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200,
              'done', 0.200, now(), 'b1800000-0000-0000-0000-000000002261')
      RETURNING id INTO v_hecha;
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected, status)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200, 'cancelled')
      RETURNING id INTO v_cancelada;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000226', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000226', true);
      BEGIN
        UPDATE app.decant_work_orders SET status = 'in_progress' WHERE id = v_pendiente;
      EXCEPTION WHEN insufficient_privilege THEN v_rechazos := v_rechazos + 1;
      END;
      BEGIN
        UPDATE app.decant_work_orders
           SET status = 'done', waste_actual = 0.200, executed_at = now(),
               executed_by = 'b1800000-0000-0000-0000-000000000226'
         WHERE id = v_en_curso;
      EXCEPTION WHEN insufficient_privilege THEN v_rechazos := v_rechazos + 1;
      END;
      -- Una orden ejecutada o cancelada no es visible para escribir: cero filas, sin error.
      UPDATE app.decant_work_orders SET status = 'cancelled' WHERE id = v_hecha;
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas = 0 THEN v_rechazos := v_rechazos + 1; END IF;
      UPDATE app.decant_work_orders SET status = 'pending' WHERE id = v_cancelada;
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas = 0 THEN v_rechazos := v_rechazos + 1; END IF;
      -- `plan` solo cancela: un UPDATE que deja la orden pendiente (aquí, cambiando `qty_units`)
      -- pide `execute`, no basta con que la fila sea visible.
      BEGIN
        UPDATE app.decant_work_orders SET qty_units = 2 WHERE id = v_pendiente;
      EXCEPTION WHEN insufficient_privilege THEN v_rechazos := v_rechazos + 1;
      END;
      IF v_rechazos = 5 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 5 intentos se rechazaron', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- 227 ─ Un rol que lee stock pero no tiene `plan` ni `execute` (el vecino plausible: un
-- encargado de compras) no crea ni toca una orden: el INSERT es rechazado (42501) y el
-- UPDATE, que no puede escribir la fila que ve, no afecta ninguna.
SELECT pg_temp.expect_fail_like(227, 'Sin plan ni execute no se crea ni se toca una orden',
  $$DO $x$
    DECLARE
      v_orden uuid;
      v_rechazos int := 0;
      v_filas int;
    BEGIN
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('b1860000-0000-0000-0000-000000000227', '11111111-1111-1111-1111-111111111111',
              'b18c-sin-decant', 'Sin decant');
      INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
      VALUES ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000000227',
              'inventory.stock:read');
      PERFORM pg_temp.b18_actor('b18c-sin-decant', 227);
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200)
      RETURNING id INTO v_orden;
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000227', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000227', true);
      BEGIN
        INSERT INTO app.decant_work_orders
          (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected)
        VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
                '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200);
      EXCEPTION WHEN insufficient_privilege THEN v_rechazos := v_rechazos + 1;
      END;
      UPDATE app.decant_work_orders SET status = 'in_progress' WHERE id = v_orden;
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas = 0 THEN v_rechazos := v_rechazos + 1; END IF;
      UPDATE app.decant_work_orders SET status = 'cancelled' WHERE id = v_orden;
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas = 0 THEN v_rechazos := v_rechazos + 1; END IF;
      IF v_rechazos = 3 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 3 intentos se rechazaron', v_rechazos;
    END $x$
  $$,
  'aceptado');

-- 228 ─ Quien ejecuta recorre la orden entera: el dueño, el encargado y el depósito crean,
-- inician y ejecutan (`pending → in_progress → done`) con la forma de la API. Control positivo
-- de 226: la política que rechaza al vendedor deja pasar a los tres roles que fraccionan.
SELECT pg_temp.expect_fail_like(228, 'Dueño, encargado y depósito crean, inician y ejecutan una orden',
  $$DO $x$
    DECLARE
      v_rol record;
      v_orden uuid;
      v_hechas int := 0;
    BEGIN
      PERFORM pg_temp.b18_actor('owner', 2281);
      PERFORM pg_temp.b18_actor('manager', 2282);
      PERFORM pg_temp.b18_actor('deposito', 2283);
      SET LOCAL ROLE joda_api;
      FOR v_rol IN SELECT * FROM (VALUES (2281), (2282), (2283)) AS t(n) LOOP
        PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-' || lpad(v_rol.n::text, 12, '0'), true),
                set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
                set_config('app.audience', 'staff', true),
                set_config('app.session_id', 'b1850000-0000-0000-0000-' || lpad(v_rol.n::text, 12, '0'), true);
        INSERT INTO app.decant_work_orders
          (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected)
        VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
                '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200)
        RETURNING id INTO v_orden;
        UPDATE app.decant_work_orders SET status = 'in_progress' WHERE id = v_orden;
        UPDATE app.decant_work_orders
           SET status = 'done', waste_actual = 0.200, executed_at = now(),
               executed_by = ('b1800000-0000-0000-0000-' || lpad(v_rol.n::text, 12, '0'))::uuid
         WHERE id = v_orden AND status = 'in_progress';
        IF FOUND THEN v_hechas := v_hechas + 1; END IF;
      END LOOP;
      IF v_hechas = 3 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO solo % de 3 roles ejecutaron', v_hechas;
    END $x$
  $$,
  'aceptado');

-- 229 ─ `execute` sin `plan` (un rol personalizado de fraccionamiento) crea, inicia y
-- también cancela: quien ejecuta no queda sin salida para una orden que no puede
-- ejecutar. El criterio de WP-B18c pide INSERT con plan o con execute.
SELECT pg_temp.expect_fail_like(229, 'Con solo inventory.decant:execute se crea, inicia y cancela una orden',
  $$DO $x$
    DECLARE
      v_orden uuid;
      v_filas int;
    BEGIN
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('b1860000-0000-0000-0000-000000000229', '11111111-1111-1111-1111-111111111111',
              'b18c-solo-execute', 'Solo ejecuta');
      INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
      VALUES ('11111111-1111-1111-1111-111111111111', 'b1860000-0000-0000-0000-000000000229',
              'inventory.decant:execute');
      PERFORM pg_temp.b18_actor('b18c-solo-execute', 229);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000229', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000229', true);
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200)
      RETURNING id INTO v_orden;
      UPDATE app.decant_work_orders SET status = 'in_progress' WHERE id = v_orden;
      UPDATE app.decant_work_orders SET status = 'cancelled' WHERE id = v_orden;
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      IF v_filas = 1 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO filas=%', v_filas;
    END $x$
  $$,
  'aceptado');

-- 230 ─ Nadie borra una orden, ni el dueño con todos los permisos: no hay política de
-- DELETE, así que el DELETE afecta cero filas y la fila queda. Una orden se cancela, no se
-- borra: es el rastro de por qué se reservó un granel.
SELECT pg_temp.expect_fail_like(230, 'Ni el dueño borra una orden de fraccionamiento',
  $$DO $x$
    DECLARE
      v_orden uuid;
      v_filas int;
      v_quedan int;
    BEGIN
      PERFORM pg_temp.b18_actor('owner', 230);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000230', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000230', true);
      INSERT INTO app.decant_work_orders
        (tenant_id, source_lot_id, target_variant_id, qty_units, ml_per_unit, ml_expected, waste_expected)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
              '55555555-0000-0000-0000-000000000003', 1, 10.000, 10.000, 0.200)
      RETURNING id INTO v_orden;
      DELETE FROM app.decant_work_orders WHERE id = v_orden;
      GET DIAGNOSTICS v_filas = ROW_COUNT;
      SELECT count(*) INTO v_quedan FROM app.decant_work_orders WHERE id = v_orden;
      IF v_filas = 0 AND v_quedan = 1 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO borradas=% quedan=%', v_filas, v_quedan;
    END $x$
  $$,
  'aceptado');

-- 231 ─ Las órdenes de fraccionamiento solo las lee el personal: con la audiencia `customer`
-- (o cualquier otra que no sea `staff`) la tabla aparece vacía aunque el tenant sea el mismo.
-- Antes de la revisión de WP-B18c la política de SELECT era `true`.
SELECT pg_temp.expect_fail_like(231, 'Un cliente (audiencia customer) no lee las órdenes de fraccionamiento del tenant',
  $$DO $x$
    DECLARE
      v_staff int;
      v_cliente int;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 231);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000231', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000231', true);
      SELECT count(*) INTO v_staff FROM app.decant_work_orders;
      PERFORM set_config('app.audience', 'customer', true);
      SELECT count(*) INTO v_cliente FROM app.decant_work_orders;
      IF v_staff > 0 AND v_cliente = 0 THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'FALLO staff=% cliente=%', v_staff, v_cliente;
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B20 (0047_serialized_unit_variant_flag.sql): una unidad serializada solo
-- existe en una variante con is_serialized = true, y una variante con unidades
-- no deja de serlo (RN-SER-02). Las dos mitades las impone la base, no la guarda
-- del servicio de WP-C08d: esa corre con la visibilidad de quien llama.
-- Las variantes `a001` y `a002` del smoke quedaron serializadas arriba (antes del
-- 86); `a003` sigue sin serializar y es la variante de las pruebas negativas.
-- ─────────────────────────────────────────────────────────────────────

-- 232 ─ Una unidad con número de serie no puede nacer en una variante que no es serializada,
-- sea cual sea su estado (disponible, vendida o devuelta: el trigger no mira el estado).
SELECT pg_temp.expect_fail_like(232, 'Unidad (disponible, vendida o devuelta) en una variante con is_serialized = false',
  $$DO $x$
    DECLARE
      v_estado app.serial_status;
    BEGIN
      FOREACH v_estado IN ARRAY ARRAY['available', 'sold', 'returned']::app.serial_status[] LOOP
        BEGIN
          INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number, status)
          VALUES ('11111111-1111-1111-1111-111111111111',
                  '55555555-0000-0000-0000-00000000a003', 'SN-INV-232-' || v_estado, v_estado);
          RAISE EXCEPTION 'FALLO: aceptada con estado %', v_estado;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM NOT LIKE '%no es serializada%' THEN
            RAISE EXCEPTION 'FALLO: rechazada por otro motivo con estado %: %', v_estado, SQLERRM;
          END IF;
        END;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 233 ─ Control positivo del 232: la misma inserción en una variante serializada se acepta.
-- Sin él, el 232 pasaría igual si el trigger rechazara toda unidad.
SELECT pg_temp.expect_fail_like(233, 'Unidad serializada en una variante con is_serialized = true',
  $$DO $x$
    BEGIN
      INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-233');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 234 ─ Una variante con unidades no deja de ser serializada, sea cual sea el estado de la
-- unidad: una vendida sigue siendo un número de serie con historia (RN-SER-03).
SELECT pg_temp.expect_fail_like(234, 'Apagar is_serialized de una variante con una unidad vendida',
  $$DO $x$
    BEGIN
      INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number, status)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-234', 'sold');
      UPDATE app.product_variants SET is_serialized = false
       WHERE id = '55555555-0000-0000-0000-00000000a001';
    END $x$
  $$,
  '%tiene unidades con número de serie registradas%');

-- 235 ─ Control positivo del 234: sin unidades se apaga y se vuelve a encender; y con
-- unidades, un UPDATE que no apaga el flag (el precio) no lo estorba.
SELECT pg_temp.expect_fail_like(235, 'Apagar is_serialized sin unidades, encenderlo, y tocar el precio con unidades',
  $$DO $x$
    BEGIN
      UPDATE app.product_variants SET is_serialized = false
       WHERE id = '55555555-0000-0000-0000-00000000a002';
      UPDATE app.product_variants SET is_serialized = true
       WHERE id = '55555555-0000-0000-0000-00000000a002';
      INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a002', 'SN-INV-235');
      UPDATE app.product_variants SET price_pyg = 1, is_serialized = true
       WHERE id = '55555555-0000-0000-0000-00000000a002';
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 236 ─ Falla cerrado: si no encuentra la variante de la unidad EN EL TENANT DE LA UNIDAD,
-- rechaza, en vez de dejar pasar. Una variante serializada de otro tenant no cuenta (una
-- FK no evalúa RLS ni compara tenant): da el mismo rechazo que una inexistente.
SELECT pg_temp.expect_fail_like(236, 'Unidad con la variante serializada de OTRO tenant',
  $$DO $x$
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('23623623-0000-0000-0000-000000000236', 'tenant-inv-236', 'Inv 236 SA', 'Inv 236');
      INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
      VALUES ('23623623-0000-0000-0000-0000000000a1',
              '23623623-0000-0000-0000-000000000236', 'accessory', 'inv-236', 'Inv 236', 'draft');
      INSERT INTO app.product_variants
        (id, tenant_id, product_id, sku, variant_type, uom, price_pyg, is_serialized)
      VALUES ('23623623-0000-0000-0000-0000000000b1',
              '23623623-0000-0000-0000-000000000236',
              '23623623-0000-0000-0000-0000000000a1', 'INV-236', 'unit', 'unit', 0, true);
      INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '23623623-0000-0000-0000-0000000000b1', 'SN-INV-236');
    END $x$
  $$,
  'Variante 23623623-0000-0000-0000-0000000000b1 no encontrada en el tenant de la unidad%');

-- 237 ─ Mover una unidad que ya existe a una variante que no es serializada también se
-- rechaza (el trigger dispara con `UPDATE OF variant_id`, no solo con el INSERT), sea cual
-- sea su estado.
SELECT pg_temp.expect_fail_like(237, 'UPDATE de variant_id de una unidad (disponible, vendida o devuelta) hacia una variante no serializada',
  $$DO $x$
    DECLARE
      v_estado app.serial_status;
    BEGIN
      FOREACH v_estado IN ARRAY ARRAY['available', 'sold', 'returned']::app.serial_status[] LOOP
        BEGIN
          INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number, status)
          VALUES ('23700000-0000-0000-0000-000000000237', '11111111-1111-1111-1111-111111111111',
                  '55555555-0000-0000-0000-00000000a001', 'SN-INV-237-' || v_estado, v_estado);
          UPDATE app.serialized_units SET variant_id = '55555555-0000-0000-0000-00000000a003'
           WHERE id = '23700000-0000-0000-0000-000000000237';
          RAISE EXCEPTION 'FALLO: movida con estado %', v_estado;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM NOT LIKE '%no es serializada%' THEN
            RAISE EXCEPTION 'FALLO: rechazada por otro motivo con estado %: %', v_estado, SQLERRM;
          END IF;
        END;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 238 ─ La guarda no depende de lo que RLS le deje ver a quien apaga: el vendedor (sin
-- `inventory.stock:read`, no ve los lotes ni, con ellos, las reservas de stock) apaga una
-- variante con unidades, como joda_api, y la base lo rechaza igual. Era el hueco (a) de la
-- guarda de C08d: su `FOR UPDATE` sobre los lotes no tomaba nada con esa visibilidad.
SELECT pg_temp.expect_fail_like(238, 'Un rol sin permisos de inventario no apaga is_serialized de una variante con unidades, como joda_api',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 238);
      INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number)
      VALUES ('23800000-0000-0000-0000-000000000238', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-238');
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000238', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000238', true);
      UPDATE app.product_variants SET is_serialized = false
       WHERE id = '55555555-0000-0000-0000-00000000a001';
    END $x$
  $$,
  '%tiene unidades con número de serie registradas%');

-- ─────────────────────────────────────────────────────────────────────
-- WP-C13i (0048_sales_paid_undelivered_view.sql): la vista de las ventas cobradas
-- cuya línea de decant bajo pedido quedó sin orden activa (RN-EST-03, RN-FRA-03).
-- ─────────────────────────────────────────────────────────────────────

-- Una venta con una línea del decant bajo pedido del smoke (`…0003`) y las órdenes que se
-- pidan, cada una con su estado. Devuelve el id de la venta. Todo con el dueño de las tablas.
CREATE OR REPLACE FUNCTION pg_temp.c13i_sale(
  p_n int, p_sale_status text, p_order_statuses text[],
  p_variant uuid DEFAULT '55555555-0000-0000-0000-000000000003'
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_sale uuid := ('c13b0000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
  v_line uuid := ('c13c0000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
  v_status text;
BEGIN
  INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status,
                               subtotal_pyg, total_pyg)
  VALUES (v_sale, '11111111-1111-1111-1111-111111111111',
          'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001',
          'VTA-INV-' || p_n, p_sale_status::app.sale_order_status, 0, 0);
  INSERT INTO app.sale_order_lines (id, tenant_id, sale_order_id, variant_id, qty, uom,
                                    unit_price_pyg, line_total_pyg, vat_rate, vat_pyg)
  VALUES (v_line, '11111111-1111-1111-1111-111111111111', v_sale, p_variant,
          1, 'ml', 245000, 245000, 'iva_10', app.vat_from_gross(245000, 'iva_10'));
  FOREACH v_status IN ARRAY p_order_statuses LOOP
    -- Una orden `done` exige ejecutor, fecha y merma real; las demás nacen como son.
    INSERT INTO app.decant_work_orders
      (tenant_id, source_lot_id, target_variant_id, sale_order_id, sale_order_line_id,
       qty_units, ml_per_unit, ml_expected, waste_expected, status,
       waste_actual, executed_by, executed_at)
    VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000002',
            '55555555-0000-0000-0000-000000000003', v_sale, v_line,
            1, 10.000, 10.000, 0.200, v_status::app.decant_wo_status,
            CASE WHEN v_status = 'done' THEN 0.200 END,
            CASE WHEN v_status = 'done' THEN '22222222-2222-2222-2222-222222222222'::uuid END,
            CASE WHEN v_status = 'done' THEN now() END);
  END LOOP;
  RETURN v_sale;
END $$;

-- Cuántas filas de la vista tiene una venta, leída como `joda_api` con el contexto de un
-- actor de `p_role` (o sin contexto si es NULL). Quien llama ya creó al actor.
CREATE OR REPLACE FUNCTION pg_temp.c13i_rows(p_sale uuid, p_actor int, p_audience text DEFAULT 'staff')
RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  v_rows int;
BEGIN
  SET LOCAL ROLE joda_api;
  PERFORM set_config('app.user_id', ('b1800000-0000-0000-0000-' || lpad(p_actor::text, 12, '0')), true),
          set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
          set_config('app.audience', p_audience, true),
          set_config('app.session_id', ('b1850000-0000-0000-0000-' || lpad(p_actor::text, 12, '0')), true);
  SELECT count(*) INTO v_rows FROM app.v_sales_paid_undelivered WHERE sale_order_id = p_sale;
  RESET ROLE;
  RETURN v_rows;
END $$;

-- Cuántas filas de la vista tiene una venta leída como `joda_api` SIN contexto de sesión. Falla si
-- la transacción ya traía uno (un `set_config` local de una prueba anterior): sin esa
-- precondición la prueba «sin contexto» pasaría con el contexto de otra.
CREATE OR REPLACE FUNCTION pg_temp.c13i_rows_noctx(p_sale uuid)
RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  v_rows int;
BEGIN
  IF COALESCE(current_setting('app.user_id', true), '') <> ''
     OR COALESCE(current_setting('app.tenant_id', true), '') <> ''
     OR COALESCE(current_setting('app.session_id', true), '') <> '' THEN
    RAISE EXCEPTION 'FALLO la prueba sin contexto arrancó con un contexto ya fijado';
  END IF;
  SET LOCAL ROLE joda_api;
  SELECT count(*) INTO v_rows FROM app.v_sales_paid_undelivered WHERE sale_order_id = p_sale;
  RESET ROLE;
  RETURN v_rows;
END $$;

-- 239 ─ La venta cobrada cuya única orden se canceló aparece, con cuántas se cancelaron y
-- cuál fue la última (por fecha de creación, no por id); y la vista no trae costos, importes,
-- cliente ni fecha de cobro. El lector es el `deposito`: tiene `inventory.decant:plan` y NO
-- `sales.order:read`, así que este es el control positivo de QUÉ permiso pide la vista.
SELECT pg_temp.expect_fail_like(239, 'Una venta paid con su orden cancelada aparece en v_sales_paid_undelivered para el deposito, sin datos de la venta',
  $$DO $x$
    DECLARE
      v_sale uuid;
      v_two uuid;
      v_row record;
      v_newer uuid;
      v_columns text[] := ARRAY['cancelled_orders', 'last_cancelled_work_order_id', 'line_position',
                                'product_name', 'qty', 'sale_code', 'sale_order_id',
                                'sale_order_line_id', 'sku', 'tenant_id', 'uom', 'variant_id'];
    BEGIN
      v_sale := pg_temp.c13i_sale(239, 'paid', ARRAY['cancelled']);
      PERFORM pg_temp.b18_actor('deposito', 239);
      IF EXISTS (SELECT 1 FROM app.role_permissions rp
                   JOIN app.staff_user_roles sur ON sur.role_id = rp.role_id
                  WHERE sur.staff_user_id = 'b1800000-0000-0000-0000-000000000239'
                    AND rp.permission_code = 'sales.order:read') THEN
        RAISE EXCEPTION 'FALLO el deposito del seed ya tiene sales.order:read: la prueba no distingue el permiso';
      END IF;
      IF pg_temp.c13i_rows(v_sale, 239) <> 1 THEN
        RAISE EXCEPTION 'FALLO la venta cobrada sin orden activa no aparece';
      END IF;
      SELECT * INTO v_row FROM app.v_sales_paid_undelivered WHERE sale_order_id = v_sale;
      IF v_row.cancelled_orders <> 1 OR v_row.last_cancelled_work_order_id IS NULL
         OR v_row.sale_order_line_id <> 'c13c0000-0000-0000-0000-000000000239' THEN
        RAISE EXCEPTION 'FALLO datos de la fila: %', v_row;
      END IF;
      -- Las columnas son EXACTAMENTE estas: agregar una (placed_at, notes, un importe) obliga a
      -- decidir aquí, con la regla del deposito (sin sales.order:read) delante.
      IF NOT (SELECT array_agg(column_name::text) @> v_columns AND array_agg(column_name::text) <@ v_columns
                FROM information_schema.columns
               WHERE table_schema = 'app' AND table_name = 'v_sales_paid_undelivered') THEN
        RAISE EXCEPTION 'FALLO la vista cambió de columnas: %',
          (SELECT string_agg(column_name::text, ', ' ORDER BY column_name)
             FROM information_schema.columns
            WHERE table_schema = 'app' AND table_name = 'v_sales_paid_undelivered');
      END IF;
      -- La última cancelada es la de fecha de creación más reciente aunque su id sea el MENOR.
      v_two := pg_temp.c13i_sale(2391, 'paid', ARRAY['cancelled', 'cancelled']);
      UPDATE app.decant_work_orders SET created_at = now() - interval '2 days'
       WHERE id = (SELECT id FROM app.decant_work_orders WHERE sale_order_id = v_two
                    ORDER BY id DESC LIMIT 1);
      UPDATE app.decant_work_orders SET created_at = now() - interval '1 day'
       WHERE id = (SELECT id FROM app.decant_work_orders WHERE sale_order_id = v_two
                    ORDER BY id ASC LIMIT 1);
      SELECT id INTO v_newer FROM app.decant_work_orders WHERE sale_order_id = v_two
       ORDER BY id ASC LIMIT 1;
      SELECT * INTO v_row FROM app.v_sales_paid_undelivered WHERE sale_order_id = v_two;
      IF v_row.cancelled_orders <> 2 OR v_row.last_cancelled_work_order_id IS DISTINCT FROM v_newer THEN
        RAISE EXCEPTION 'FALLO la última cancelada no es la más reciente: %', v_row;
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 240 ─ Control positivo del 239: lo que NO es «cobrada sin entrega» no aparece. Una línea con
-- su orden activa (pending, in_progress o done), una venta sin cobrar, una cancelada o
-- anulada, una línea de una variante que no es bajo pedido, y una línea que se replanificó
-- (una cancelada y otra pendiente) quedan fuera; sin esto una vista que listara todo
-- pasaría el 239.
SELECT pg_temp.expect_fail_like(240, 'v_sales_paid_undelivered no lista lo cumplido, lo planificado ni lo que no está cobrado',
  $$DO $x$
    DECLARE
      v_sales uuid[];
      v_sale uuid;
      v_listed int := 0;
    BEGIN
      v_sales := ARRAY[
        pg_temp.c13i_sale(2401, 'paid', ARRAY['pending']),
        pg_temp.c13i_sale(2402, 'paid', ARRAY['in_progress']),
        pg_temp.c13i_sale(2403, 'paid', ARRAY['done']),
        pg_temp.c13i_sale(2404, 'paid', ARRAY['cancelled', 'pending']),
        pg_temp.c13i_sale(2405, 'awaiting_payment', ARRAY['cancelled']),
        pg_temp.c13i_sale(2406, 'cancelled', ARRAY['cancelled']),
        pg_temp.c13i_sale(2407, 'refunded', ARRAY['cancelled']),
        pg_temp.c13i_sale(2408, 'paid', ARRAY[]::text[], '55555555-0000-0000-0000-000000000001')];
      PERFORM pg_temp.b18_actor('owner', 240);
      FOREACH v_sale IN ARRAY v_sales LOOP
        v_listed := v_listed + pg_temp.c13i_rows(v_sale, 240);
      END LOOP;
      IF v_listed <> 0 THEN
        RAISE EXCEPTION 'FALLO la vista lista % ventas que no corresponden', v_listed;
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 241 ─ La vista falla cerrado: sin contexto, con la audiencia `customer` (que no lee las
-- órdenes y vería TODA línea como «sin orden») o con un rol sin `inventory.decant:plan`,
-- da cero filas aunque la venta esté en el hueco. El 239 es su control positivo.
SELECT pg_temp.expect_fail_like(241, 'v_sales_paid_undelivered da cero filas sin contexto, a un cliente o a un rol sin inventory.decant:plan',
  $$DO $x$
    DECLARE
      v_sale uuid;
      v_sin_contexto int;
    BEGIN
      v_sale := pg_temp.c13i_sale(241, 'paid', ARRAY['cancelled']);
      -- Sin contexto de verdad, como `joda_api`, ANTES de fijar uno cualquiera.
      v_sin_contexto := pg_temp.c13i_rows_noctx(v_sale);
      IF v_sin_contexto <> 0 THEN
        RAISE EXCEPTION 'FALLO sin contexto la vista da % filas', v_sin_contexto;
      END IF;
      PERFORM pg_temp.b18_actor('deposito', 241);
      PERFORM pg_temp.b18_actor('vendedor', 2411);
      -- El segundo actor pierde el permiso: un rol propio sin ninguno.
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('c13d0000-0000-0000-0000-000000002411', '11111111-1111-1111-1111-111111111111',
              'sin-decant-241', 'Sin decant 241');
      DELETE FROM app.staff_user_roles
       WHERE staff_user_id = 'b1800000-0000-0000-0000-000000002411';
      INSERT INTO app.staff_user_roles (staff_user_id, role_id, tenant_id)
      VALUES ('b1800000-0000-0000-0000-000000002411', 'c13d0000-0000-0000-0000-000000002411',
              '11111111-1111-1111-1111-111111111111');
      IF pg_temp.c13i_rows(v_sale, 241) <> 1 THEN
        RAISE EXCEPTION 'FALLO el control positivo: el deposito no ve su fila';
      END IF;
      IF pg_temp.c13i_rows(v_sale, 241, 'customer') <> 0 THEN
        RAISE EXCEPTION 'FALLO un cliente ve la vista';
      END IF;
      IF pg_temp.c13i_rows(v_sale, 2411) <> 0 THEN
        RAISE EXCEPTION 'FALLO un rol sin inventory.decant:plan ve la vista';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 242 ─ La vista no admite escritura de `joda_api` (invariante 78 en una vista nueva), no la
-- leen `joda_readonly` ni PUBLIC, y no cruza tenants: el actor de otro tenant, con el permiso, no ve la fila del tenant 1.
SELECT pg_temp.expect_fail_like(242, 'v_sales_paid_undelivered: sin escritura para joda_api y sin filas de otro tenant',
  $$DO $x$
    DECLARE
      v_sale uuid;
      v_other int;
    BEGIN
      IF has_table_privilege('joda_api', 'app.v_sales_paid_undelivered', 'INSERT')
         OR has_table_privilege('joda_api', 'app.v_sales_paid_undelivered', 'UPDATE')
         OR has_table_privilege('joda_api', 'app.v_sales_paid_undelivered', 'DELETE') THEN
        RAISE EXCEPTION 'FALLO joda_api puede escribir la vista';
      END IF;
      -- `joda_readonly` (el storefront) y PUBLIC no leen la vista: es del personal.
      IF has_table_privilege('joda_readonly', 'app.v_sales_paid_undelivered', 'SELECT') THEN
        RAISE EXCEPTION 'FALLO joda_readonly lee la vista';
      END IF;
      IF EXISTS (SELECT 1
                   FROM pg_class c
                   CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
                  WHERE c.oid = 'app.v_sales_paid_undelivered'::regclass AND a.grantee = 0) THEN
        RAISE EXCEPTION 'FALLO PUBLIC tiene un privilegio sobre la vista';
      END IF;
      v_sale := pg_temp.c13i_sale(242, 'paid', ARRAY['cancelled']);
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('c13e0000-0000-0000-0000-000000000242', 'inv-242', 'Inv 242', 'Inv 242');
      PERFORM app.seed_sales_channels('c13e0000-0000-0000-0000-000000000242');
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('c13d0000-0000-0000-0000-000000000242', 'c13e0000-0000-0000-0000-000000000242',
              'plan-242', 'Plan 242');
      INSERT INTO app.role_permissions (role_id, permission_code, tenant_id)
      VALUES ('c13d0000-0000-0000-0000-000000000242', 'inventory.decant:plan',
              'c13e0000-0000-0000-0000-000000000242');
      PERFORM pg_temp.b18_actor('plan-242', 242, 'c13e0000-0000-0000-0000-000000000242');
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000242', true),
              set_config('app.tenant_id', 'c13e0000-0000-0000-0000-000000000242', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000242', true);
      SELECT count(*) INTO v_other FROM app.v_sales_paid_undelivered;
      IF v_other <> 0 THEN
        RAISE EXCEPTION 'FALLO el actor de otro tenant ve % filas', v_other;
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- WP-C21d (0049_serial_unit_returned_inspection.sql): una unidad serializada
-- devuelta no es stock vendible hasta que la inspección la libera (caso borde
-- 14; decisión de José, 2026-12-02). Tres piezas: el disponible descuenta las
-- unidades retenidas, `returned` es una sala de espera (se entra desde `sold`, se
-- sale a un destino de la inspección) y un lote que no se vende no recibe la
-- mercadería de una anulación.
-- ─────────────────────────────────────────────────────────────────────

-- 243 ─ El disponible descuenta las unidades retenidas, y las DOS fórmulas (la de
-- `v_stock_available` y la de `v_catalog_variants`) coinciden: con una unidad
-- devuelta de dos relojes recibidos todavía queda uno vendible (en stock); con
-- dos devueltas, ninguno (agotado) en las dos vistas. `on_hand` sigue siendo el
-- saldo físico del ledger. El RAISE final revierte todo.
SELECT pg_temp.expect_fail_like(243,
  'Las unidades retenidas (returned) no suman al disponible, en v_stock_available ni en v_catalog_variants',
  $$DO $x$
    DECLARE
      v_disagree int; v_in_one boolean; v_in_two boolean;
      v_avail_one numeric; v_avail_two numeric; v_held_two numeric; v_on_hand_two numeric;
    BEGIN
      UPDATE app.product_variants SET is_serialized = true
       WHERE id = '55555555-0000-0000-0000-000000000001';
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000243', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-000000000001', 2, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000243',
              '55555555-0000-0000-0000-000000000001', 2, 'unit', 'purchase_receipt');
      INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number, status)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-000000000001',
              '99999999-0000-0000-0000-000000000243', 'SN-INV-243-A', 'returned');
      -- Una unidad devuelta SIN lote no está en ningún saldo: no hay nada que descontar.
      INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number, status)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-000000000001',
              'SN-INV-243-N', 'returned');
      SELECT available INTO v_avail_one FROM app.v_stock_available
       WHERE variant_id = '55555555-0000-0000-0000-000000000001';
      SELECT in_stock INTO v_in_one FROM public.v_catalog_variants
       WHERE id = '55555555-0000-0000-0000-000000000001';
      SELECT count(*) INTO v_disagree
        FROM public.v_catalog_variants c
        LEFT JOIN app.v_stock_available s ON s.variant_id = c.id
       WHERE c.in_stock IS DISTINCT FROM (COALESCE(s.available, 0) > 0);
      INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number, status)
      VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-000000000001',
              '99999999-0000-0000-0000-000000000243', 'SN-INV-243-B', 'returned');
      SELECT available, held, on_hand INTO v_avail_two, v_held_two, v_on_hand_two
        FROM app.v_stock_available WHERE variant_id = '55555555-0000-0000-0000-000000000001';
      SELECT in_stock INTO v_in_two FROM public.v_catalog_variants
       WHERE id = '55555555-0000-0000-0000-000000000001';
      SELECT v_disagree + count(*) INTO v_disagree
        FROM public.v_catalog_variants c
        LEFT JOIN app.v_stock_available s ON s.variant_id = c.id
       WHERE c.in_stock IS DISTINCT FROM (COALESCE(s.available, 0) > 0);
      IF v_disagree = 0 AND v_avail_one = 1 AND v_in_one
         AND v_avail_two = 0 AND v_held_two = 2 AND v_on_hand_two = 2 AND NOT v_in_two THEN
        RAISE EXCEPTION 'aceptado';
      END IF;
      RAISE EXCEPTION 'inesperado: desacuerdos=% disp1=% en_stock1=% disp2=% retenidas2=% saldo2=% en_stock2=%',
        v_disagree, v_avail_one, v_in_one, v_avail_two, v_held_two, v_on_hand_two, v_in_two;
    END $x$
  $$,
  'aceptado');

-- 244 ─ Control positivo del 243: liberar la unidad la devuelve al disponible, y las
-- que la inspección manda a quarantine, damaged o refurbished siguen retenidas.
SELECT pg_temp.expect_fail_like(244,
  'Solo la unidad liberada a available vuelve a sumar al disponible; quarantine, damaged y refurbished siguen retenidas',
  $$DO $x$
    DECLARE
      v_destino app.serial_status; v_avail numeric; v_held numeric; v_in_stock boolean;
      v_disagree int;
    BEGIN
      UPDATE app.product_variants SET is_serialized = true
       WHERE id = '55555555-0000-0000-0000-000000000001';
      INSERT INTO app.inventory_lots
        (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
         fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
      VALUES ('99999999-0000-0000-0000-000000000244', '11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-000000000001', 1, 'unit', 0, 'PYG', 1, 0, 0);
      INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-000000000244',
              '55555555-0000-0000-0000-000000000001', 1, 'unit', 'purchase_receipt');
      -- `sold` y `reserved` no se descuentan (control): la unidad vendida ya bajó el saldo con su
      -- salida y la reservada vive en `stock_reservations`. No salen de `returned` (el disparador lo
      -- impide), así que nacen con ese estado; en este lote no hay salida: el saldo sigue en 1.
      FOREACH v_destino IN ARRAY ARRAY['available', 'quarantine', 'damaged', 'refurbished', 'sold', 'reserved']::app.serial_status[] LOOP
        DELETE FROM app.serialized_units WHERE serial_number = 'SN-INV-244';
        IF v_destino IN ('sold', 'reserved') THEN
          INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number, status)
          VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-000000000001',
                  '99999999-0000-0000-0000-000000000244', 'SN-INV-244', v_destino);
        ELSE
          INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number, status)
          VALUES ('11111111-1111-1111-1111-111111111111', '55555555-0000-0000-0000-000000000001',
                  '99999999-0000-0000-0000-000000000244', 'SN-INV-244', 'returned');
          UPDATE app.serialized_units SET status = v_destino WHERE serial_number = 'SN-INV-244';
        END IF;
        SELECT available, held INTO v_avail, v_held FROM app.v_stock_available
         WHERE variant_id = '55555555-0000-0000-0000-000000000001';
        -- El catálogo público cuenta lo mismo: solo `available` deja la variante en stock, y las
        -- dos vistas coinciden para toda variante publicada.
        SELECT in_stock INTO v_in_stock FROM public.v_catalog_variants
         WHERE id = '55555555-0000-0000-0000-000000000001';
        SELECT count(*) INTO v_disagree
          FROM public.v_catalog_variants c
          LEFT JOIN app.v_stock_available s ON s.variant_id = c.id
         WHERE c.in_stock IS DISTINCT FROM (COALESCE(s.available, 0) > 0);
        IF v_in_stock IS DISTINCT FROM (v_destino IN ('available', 'sold', 'reserved')) OR v_disagree > 0 THEN
          RAISE EXCEPTION 'FALLO: con la unidad en % in_stock=% desacuerdos=%', v_destino, v_in_stock, v_disagree;
        END IF;
        IF v_destino IN ('available', 'sold', 'reserved') AND NOT (v_avail = 1 AND v_held = 0) THEN
          RAISE EXCEPTION 'FALLO: con la unidad en % disponible=% retenidas=%', v_destino, v_avail, v_held;
        END IF;
        IF v_destino NOT IN ('available', 'sold', 'reserved') AND NOT (v_avail = 0 AND v_held = 1) THEN
          RAISE EXCEPTION 'FALLO: liberada a % disponible=% retenidas=%', v_destino, v_avail, v_held;
        END IF;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 245 ─ `returned` solo se entra desde `sold`: una unidad disponible, en cuarentena o
-- dañada no «se devuelve» sin haberse vendido.
SELECT pg_temp.expect_fail_like(245, 'Una unidad solo pasa a returned desde sold',
  $$DO $x$
    DECLARE
      v_desde app.serial_status; v_despues app.serial_status;
    BEGIN
      FOREACH v_desde IN ARRAY ARRAY['available', 'reserved', 'quarantine', 'damaged', 'refurbished']::app.serial_status[] LOOP
        DELETE FROM app.serialized_units WHERE serial_number = 'SN-INV-245';
        INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number, status)
        VALUES ('11111111-1111-1111-1111-111111111111',
                '55555555-0000-0000-0000-00000000a001', 'SN-INV-245', v_desde);
        BEGIN
          UPDATE app.serialized_units SET status = 'returned' WHERE serial_number = 'SN-INV-245';
          RAISE EXCEPTION 'FALLO: % → returned aceptado', v_desde;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM NOT LIKE '%solo pasa a returned desde sold%' THEN
            RAISE EXCEPTION 'FALLO: rechazada por otro motivo desde %: %', v_desde, SQLERRM;
          END IF;
        END;
      END LOOP;
      -- `returned → returned` no cambia el estado: el disparador no corre y se acepta sin efecto.
      DELETE FROM app.serialized_units WHERE serial_number = 'SN-INV-245';
      INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number, status)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-245', 'returned');
      UPDATE app.serialized_units SET status = 'returned' WHERE serial_number = 'SN-INV-245';
      SELECT status INTO v_despues FROM app.serialized_units WHERE serial_number = 'SN-INV-245';
      IF v_despues <> 'returned' THEN
        RAISE EXCEPTION 'FALLO: returned → returned dejó %', v_despues;
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 246 ─ Y de `returned` solo se sale a un destino de la inspección: ni de vuelta a
-- `sold` (se vendería sin pasar por `available`) ni a `reserved`. Control positivo en el
-- mismo bloque: sold → returned y los cuatro destinos sí se aceptan.
SELECT pg_temp.expect_fail_like(246, 'Una unidad returned solo sale hacia available, quarantine, damaged o refurbished',
  $$DO $x$
    DECLARE
      v_hacia app.serial_status;
    BEGIN
      INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number, status)
      VALUES ('11111111-1111-1111-1111-111111111111',
              '55555555-0000-0000-0000-00000000a001', 'SN-INV-246', 'sold');
      FOREACH v_hacia IN ARRAY ARRAY['available', 'quarantine', 'damaged', 'refurbished']::app.serial_status[] LOOP
        UPDATE app.serialized_units SET status = 'returned' WHERE serial_number = 'SN-INV-246';
        UPDATE app.serialized_units SET status = v_hacia WHERE serial_number = 'SN-INV-246';
        UPDATE app.serialized_units SET status = 'sold' WHERE serial_number = 'SN-INV-246' AND status = 'available';
        IF v_hacia <> 'available' THEN
          UPDATE app.serialized_units SET status = 'available' WHERE serial_number = 'SN-INV-246';
          UPDATE app.serialized_units SET status = 'sold' WHERE serial_number = 'SN-INV-246';
        END IF;
      END LOOP;
      FOREACH v_hacia IN ARRAY ARRAY['sold', 'reserved']::app.serial_status[] LOOP
        UPDATE app.serialized_units SET status = 'returned' WHERE serial_number = 'SN-INV-246';
        BEGIN
          UPDATE app.serialized_units SET status = v_hacia WHERE serial_number = 'SN-INV-246';
          RAISE EXCEPTION 'FALLO: returned → % aceptado', v_hacia;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM NOT LIKE '%solo sale de returned hacia%' THEN
            RAISE EXCEPTION 'FALLO: rechazada por otro motivo hacia %: %', v_hacia, SQLERRM;
          END IF;
        END;
        UPDATE app.serialized_units SET status = 'available' WHERE serial_number = 'SN-INV-246';
        UPDATE app.serialized_units SET status = 'sold' WHERE serial_number = 'SN-INV-246';
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 247 ─ Un lote que no se vende (cuarentena, dañado, agotado) no recibe la devolución
-- que revierte una salida: la base lo rechaza aunque la devolución sea el espejo exacto
-- (el control positivo, con el lote disponible, es el 180). El estado del lote cambia
-- DESPUÉS de la salida, que es cuando una anulación lo encuentra así.
SELECT pg_temp.expect_fail_like(247, 'Devolución espejo a un lote en cuarentena, dañado o agotado',
  $$DO $x$
    DECLARE
      v_estado app.lot_status; v_sale bigint;
    BEGIN
      FOREACH v_estado IN ARRAY ARRAY['quarantine', 'damaged', 'depleted']::app.lot_status[] LOOP
        INSERT INTO app.inventory_movements
          (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg,
           reference_type, reference_id)
        VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
                '55555555-0000-0000-0000-00000000a001', -1, 'unit', 'sale', 4500,
                'sale_order', 'b1800000-0000-0000-0000-000000000247')
        RETURNING id INTO v_sale;
        UPDATE app.inventory_lots SET status = v_estado
         WHERE id = '99999999-0000-0000-0000-0000000000a1';
        BEGIN
          INSERT INTO app.inventory_movements
            (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg,
             reference_type, reference_id, reverses_movement_id)
          VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
                  '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500,
                  'sale_order', 'b1800000-0000-0000-0000-000000000247', v_sale);
          RAISE EXCEPTION 'FALLO: devolución aceptada en un lote %', v_estado;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM NOT LIKE '%no recibe mercadería devuelta%' THEN
            RAISE EXCEPTION 'FALLO: rechazada por otro motivo con el lote %: %', v_estado, SQLERRM;
          END IF;
        END;
        UPDATE app.inventory_lots SET status = 'available'
         WHERE id = '99999999-0000-0000-0000-0000000000a1';
      END LOOP;
      -- Límite documentado de 0049: solo vale para la devolución que declara
      -- `reverses_movement_id`. Un `return_in` suelto (sin vínculo) a un lote dañado se acepta.
      UPDATE app.inventory_lots SET status = 'damaged'
       WHERE id = '99999999-0000-0000-0000-0000000000a1';
      INSERT INTO app.inventory_movements
        (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', '99999999-0000-0000-0000-0000000000a1',
              '55555555-0000-0000-0000-00000000a001', 1, 'unit', 'return_in', 4500);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- WP-C15 (0050_goods_receipts_workflow.sql): la recepción de compras en dos pasos. El
-- depósito carga el borrador sin ver precios y la contabiliza quien lee y recibe. Cinco
-- piezas: la lectura de las recepciones (248), la función que le muestra al depósito la
-- orden sin precios (249), el tipo de cambio que solo se exige al contabilizar (250), los
-- seriales del borrador (251) y que una recepción posteada o cancelada no se edita (252).
-- ─────────────────────────────────────────────────────────────────────

-- Cuántas filas de una tabla ve el actor `p_actor` (de `b18_actor`) leyendo como `joda_api`.
CREATE OR REPLACE FUNCTION pg_temp.c15_rows(p_table text, p_actor int)
RETURNS int LANGUAGE plpgsql AS $$
DECLARE
  v_rows int;
BEGIN
  SET LOCAL ROLE joda_api;
  PERFORM set_config('app.user_id', ('b1800000-0000-0000-0000-' || lpad(p_actor::text, 12, '0')), true),
          set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
          set_config('app.audience', 'staff', true),
          set_config('app.session_id', ('b1850000-0000-0000-0000-' || lpad(p_actor::text, 12, '0')), true);
  EXECUTE format('SELECT count(*) FROM app.%I', p_table) INTO v_rows;
  RESET ROLE;
  RETURN v_rows;
END $$;

-- 248 ─ `goods_receipts` y `goods_receipt_lines` se leen con `market.purchase_order:read` o
-- `:receive` y con nada más: el vendedor (que no tiene ninguno) no ve ni una fila, y el
-- dueño y un rol que solo lee órdenes sí. Antes de 0050 se leían por tenant y con
-- ellas se reconstruía el costo de lo que entró (decisión de José, 2026-10-08). Desde 0053
-- (WP-B11g) el depósito, con `:receive` y sin `:read`, ve solo lo que no está contabilizado:
-- el borrador que se crea acá (con su línea) y no la recepción posteada del smoke, con precios.
SELECT pg_temp.expect_fail_like(248, 'goods_receipts y sus líneas: solo :read o :receive las leen',
  $$DO $x$
    DECLARE
      v_tabla text;
    BEGIN
      INSERT INTO app.roles (id, tenant_id, code, name)
      VALUES ('c1500000-0000-0000-0000-000000000248', '11111111-1111-1111-1111-111111111111',
              'solo-lee-oc-248', 'Solo lee órdenes 248');
      INSERT INTO app.role_permissions (role_id, permission_code, tenant_id)
      VALUES ('c1500000-0000-0000-0000-000000000248', 'market.purchase_order:read',
              '11111111-1111-1111-1111-111111111111');
      PERFORM pg_temp.b18_actor('vendedor', 248);
      PERFORM pg_temp.b18_actor('deposito', 2481);
      PERFORM pg_temp.b18_actor('owner', 2482);
      PERFORM pg_temp.b18_actor('solo-lee-oc-248', 2483);
      INSERT INTO app.goods_receipts (id, tenant_id, purchase_order_id, code, received_by)
      VALUES ('c1500000-0000-0000-0000-000000002480', '11111111-1111-1111-1111-111111111111',
              '77777777-7777-7777-7777-777777777777', 'REC-INV-248',
              '22222222-2222-2222-2222-222222222222');
      INSERT INTO app.goods_receipt_lines (tenant_id, goods_receipt_id, purchase_order_line_id,
                                           variant_id, qty_received, uom, unit_price_minor)
      VALUES ('11111111-1111-1111-1111-111111111111', 'c1500000-0000-0000-0000-000000002480',
              '77777777-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001',
              1, 'unit', 0);
      IF NOT EXISTS (SELECT 1 FROM app.goods_receipts WHERE status = 'posted') THEN
        RAISE EXCEPTION 'FALLO el smoke no tiene una recepción contabilizada';
      END IF;
      FOREACH v_tabla IN ARRAY ARRAY['goods_receipts', 'goods_receipt_lines'] LOOP
        IF pg_temp.c15_rows(v_tabla, 248) <> 0 THEN
          RAISE EXCEPTION 'FALLO el vendedor lee %', v_tabla;
        END IF;
        IF pg_temp.c15_rows(v_tabla, 2481) <> 1 THEN
          RAISE EXCEPTION 'FALLO el depósito (:receive) no ve solo el borrador en %', v_tabla;
        END IF;
        IF pg_temp.c15_rows(v_tabla, 2482) < 1 THEN
          RAISE EXCEPTION 'FALLO el dueño no lee %', v_tabla;
        END IF;
        IF pg_temp.c15_rows(v_tabla, 2483) < 1 THEN
          RAISE EXCEPTION 'FALLO un rol con solo :read no lee %', v_tabla;
        END IF;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 249 ─ `receivable_order_lines`: SECURITY DEFINER con `search_path` fijo, devuelve la orden y
-- sus líneas SIN ningún precio, proveedor, moneda ni tipo de cambio, solo `joda_api` la
-- ejecuta, y falla cerrado: el depósito (:receive) recibe las líneas de la orden enviada por su
-- código (no las de una en borrador ni las de otro tenant) y el vendedor un rechazo (42501), no un
-- vacío. Es lo que le muestra al depósito la orden que
-- recibe sin darle `market.purchase_order:read`.
SELECT pg_temp.expect_fail_like(249, 'receivable_order_lines: sin precios, falla cerrado, solo para :receive',
  $$DO $x$
    DECLARE
      v_code text;
      v_lineas int;
      v_prohibidas text;
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_proc p
                      WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'receivable_order_lines'
                        AND p.prosecdef
                        AND EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%pg_temp%')) THEN
        RAISE EXCEPTION 'FALLO la función no es SECURITY DEFINER con search_path fijo';
      END IF;
      SELECT string_agg(a, ', ') INTO v_prohibidas
        FROM (SELECT unnest(p.proargnames) AS a FROM pg_proc p
               WHERE p.pronamespace = 'app'::regnamespace AND p.proname = 'receivable_order_lines') n
       WHERE a ~ '(price|cost|supplier|currency|fx|freight|customs|amount)';
      IF v_prohibidas IS NOT NULL THEN
        RAISE EXCEPTION 'FALLO la función devuelve columnas de precio o proveedor: %', v_prohibidas;
      END IF;
      IF has_function_privilege('joda_readonly', 'app.receivable_order_lines(text)', 'EXECUTE')
         OR NOT has_function_privilege('joda_api', 'app.receivable_order_lines(text)', 'EXECUTE')
         OR EXISTS (SELECT 1
                      FROM pg_proc p
                      CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
                     WHERE p.proname = 'receivable_order_lines' AND a.grantee = 0) THEN
        RAISE EXCEPTION 'FALLO los privilegios de ejecución no son solo de joda_api';
      END IF;

      -- Una orden enviada (se recibe), una en borrador (no se le muestra al depósito) y, en OTRO
      -- tenant, una copia con otro código: la función no la devuelve (único aislamiento: el filtro).
      v_code := 'OC-INV-249';
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('b2490000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', v_code, 'sent', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now()),
             ('b2490000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-249-BORR', 'draft', 'USD',
              '22222222-2222-2222-2222-222222222222', NULL, NULL);
      INSERT INTO app.purchase_order_lines
        (id, tenant_id, purchase_order_id, variant_id, qty_ordered, uom, unit_price_minor)
      VALUES ('b2490000-0000-0000-0001-000000000001', '11111111-1111-1111-1111-111111111111',
              'b2490000-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001',
              2, 'unit', 5000),
             ('b2490000-0000-0000-0001-000000000002', '11111111-1111-1111-1111-111111111111',
              'b2490000-0000-0000-0000-000000000002', '55555555-0000-0000-0000-000000000001',
              2, 'unit', 5000);
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('18181818-0000-0000-0000-000000000249', 'tenant-inv-249', 'Inv 249 SA', 'Inv 249');
      SET LOCAL session_replication_role = replica;
      INSERT INTO app.purchase_orders
      SELECT (jsonb_populate_record(NULL::app.purchase_orders,
                to_jsonb(o) || jsonb_build_object('id', 'b2490000-0000-0000-0000-000000000003',
                  'tenant_id', '18181818-0000-0000-0000-000000000249', 'code', 'OC-INV-249-AJENA'))).*
        FROM app.purchase_orders o WHERE o.id = 'b2490000-0000-0000-0000-000000000001';
      INSERT INTO app.purchase_order_lines
      SELECT (jsonb_populate_record(NULL::app.purchase_order_lines,
                to_jsonb(l) || jsonb_build_object('id', 'b2490000-0000-0000-0001-000000000003',
                  'tenant_id', '18181818-0000-0000-0000-000000000249',
                  'purchase_order_id', 'b2490000-0000-0000-0000-000000000003'))).*
        FROM app.purchase_order_lines l WHERE l.id = 'b2490000-0000-0000-0001-000000000001';
      SET LOCAL session_replication_role = origin;
      PERFORM pg_temp.b18_actor('deposito', 249);
      PERFORM pg_temp.b18_actor('vendedor', 2491);

      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000249', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000249', true);
      SELECT count(*) INTO v_lineas FROM app.receivable_order_lines(v_code);
      IF v_lineas < 1 THEN
        RAISE EXCEPTION 'FALLO el depósito no recibe las líneas de la orden';
      END IF;
      SELECT count(*) INTO v_lineas FROM app.receivable_order_lines('no-existe-249');
      IF v_lineas <> 0 THEN
        RAISE EXCEPTION 'FALLO un código inexistente devolvió líneas';
      END IF;
      SELECT count(*) INTO v_lineas FROM app.receivable_order_lines('OC-INV-249-BORR');
      IF v_lineas <> 0 THEN
        RAISE EXCEPTION 'FALLO el depósito ve una orden en borrador';
      END IF;
      SELECT count(*) INTO v_lineas FROM app.receivable_order_lines('OC-INV-249-AJENA');
      IF v_lineas <> 0 THEN
        RAISE EXCEPTION 'FALLO la función devolvió la orden de otro tenant';
      END IF;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000002491', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000002491', true);
      BEGIN
        PERFORM * FROM app.receivable_order_lines(v_code);
        RAISE EXCEPTION 'FALLO el vendedor consultó la orden';
      EXCEPTION WHEN insufficient_privilege THEN
        NULL;
      END;
      RESET ROLE;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 250 ─ El tipo de cambio de una recepción solo es obligatorio al contabilizar: el borrador del
-- depósito no lo trae (control positivo) y una recepción `posted` sin él se rechaza.
SELECT pg_temp.expect_fail_like(250, 'Recepción posteada sin tipo de cambio',
  $$DO $x$
    BEGIN
      INSERT INTO app.goods_receipts (id, tenant_id, purchase_order_id, code, received_by)
      VALUES ('c1500000-0000-0000-0000-000000000250', '11111111-1111-1111-1111-111111111111',
              '77777777-7777-7777-7777-777777777777', 'REC-INV-250',
              '22222222-2222-2222-2222-222222222222');
      BEGIN
        UPDATE app.goods_receipts SET status = 'posted', posted_at = now()
         WHERE id = 'c1500000-0000-0000-0000-000000000250';
        RAISE EXCEPTION 'FALLO se contabilizó sin tipo de cambio';
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '%receipt_posted_has_fx%' THEN
          RAISE EXCEPTION 'FALLO rechazada por otro motivo: %', SQLERRM;
        END IF;
      END;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 251 ─ Los seriales de una línea del borrador: solo una línea en unidades los lleva y no más que
-- las unidades que recibe. El control positivo es una línea de un reloj con su serial.
SELECT pg_temp.expect_fail_like(251, 'Seriales de más o en una línea en ml',
  $$DO $x$
    BEGIN
      INSERT INTO app.goods_receipts (id, tenant_id, purchase_order_id, code, received_by)
      VALUES ('c1500000-0000-0000-0000-000000000251', '11111111-1111-1111-1111-111111111111',
              '77777777-7777-7777-7777-777777777777', 'REC-INV-251',
              '22222222-2222-2222-2222-222222222222');
      INSERT INTO app.goods_receipt_lines (tenant_id, goods_receipt_id, purchase_order_line_id,
                                           variant_id, qty_received, uom, unit_price_minor, serial_numbers)
      VALUES ('11111111-1111-1111-1111-111111111111', 'c1500000-0000-0000-0000-000000000251',
              '77777777-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001',
              1, 'unit', 0, ARRAY['SN-251-A']);
      BEGIN
        INSERT INTO app.goods_receipt_lines (tenant_id, goods_receipt_id, purchase_order_line_id,
                                             variant_id, qty_received, uom, unit_price_minor, serial_numbers)
        VALUES ('11111111-1111-1111-1111-111111111111', 'c1500000-0000-0000-0000-000000000251',
                '77777777-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001',
                1, 'unit', 0, ARRAY['SN-251-B', 'SN-251-C']);
        RAISE EXCEPTION 'FALLO dos seriales para una unidad';
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '%receipt_line_serials_fit%' THEN
          RAISE EXCEPTION 'FALLO rechazada por otro motivo: %', SQLERRM;
        END IF;
      END;
      BEGIN
        INSERT INTO app.goods_receipt_lines (tenant_id, goods_receipt_id, purchase_order_line_id,
                                             variant_id, qty_received, uom, unit_price_minor, serial_numbers)
        VALUES ('11111111-1111-1111-1111-111111111111', 'c1500000-0000-0000-0000-000000000251',
                '77777777-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000002',
                125, 'ml', 0, ARRAY['SN-251-D']);
        RAISE EXCEPTION 'FALLO un serial en una línea en ml';
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '%receipt_line_serials_fit%' THEN
          RAISE EXCEPTION 'FALLO rechazada por otro motivo: %', SQLERRM;
        END IF;
      END;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 252 ─ Una recepción posteada o cancelada no se edita, ni se le agregan o modifican líneas;
-- una en borrador sí (control positivo) y pasa a `posted` o `cancelled`, estados terminales.
SELECT pg_temp.expect_fail_like(252, 'Edición de una recepción posteada o cancelada',
  $$DO $x$
    DECLARE
      v_estado text;
    BEGIN
      INSERT INTO app.goods_receipts (id, tenant_id, purchase_order_id, code, fx_rate_to_pyg, received_by)
      VALUES ('c1500000-0000-0000-0000-000000000252', '11111111-1111-1111-1111-111111111111',
              '77777777-7777-7777-7777-777777777777', 'REC-INV-252', 7300,
              '22222222-2222-2222-2222-222222222222');
      -- Control positivo: el borrador se edita y admite líneas.
      UPDATE app.goods_receipts SET notes = 'editada en borrador'
       WHERE id = 'c1500000-0000-0000-0000-000000000252';
      INSERT INTO app.goods_receipt_lines (id, tenant_id, goods_receipt_id, purchase_order_line_id,
                                           variant_id, qty_received, uom, unit_price_minor)
      VALUES ('c1500000-0000-0000-0001-000000000252', '11111111-1111-1111-1111-111111111111',
              'c1500000-0000-0000-0000-000000000252', '77777777-0000-0000-0000-000000000001',
              '55555555-0000-0000-0000-000000000001', 1, 'unit', 0);
      UPDATE app.goods_receipts SET status = 'posted', posted_at = now()
       WHERE id = 'c1500000-0000-0000-0000-000000000252';

      -- Posteada: ni el encabezado ni sus líneas.
      BEGIN
        UPDATE app.goods_receipts SET notes = 'tarde' WHERE id = 'c1500000-0000-0000-0000-000000000252';
        RAISE EXCEPTION 'FALLO se editó una recepción posteada';
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '%ya no se modifica%' THEN
          RAISE EXCEPTION 'FALLO rechazada por otro motivo: %', SQLERRM;
        END IF;
      END;
      BEGIN
        UPDATE app.goods_receipts SET status = 'cancelled' WHERE id = 'c1500000-0000-0000-0000-000000000252';
        RAISE EXCEPTION 'FALLO se canceló una recepción posteada';
      EXCEPTION WHEN check_violation THEN
        NULL;
      END;
      BEGIN
        UPDATE app.goods_receipt_lines SET unit_price_minor = 1
         WHERE id = 'c1500000-0000-0000-0001-000000000252';
        RAISE EXCEPTION 'FALLO se editó la línea de una recepción posteada';
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '%no es un borrador%' THEN
          RAISE EXCEPTION 'FALLO rechazada por otro motivo: %', SQLERRM;
        END IF;
      END;
      BEGIN
        INSERT INTO app.goods_receipt_lines (tenant_id, goods_receipt_id, purchase_order_line_id,
                                             variant_id, qty_received, uom, unit_price_minor)
        VALUES ('11111111-1111-1111-1111-111111111111', 'c1500000-0000-0000-0000-000000000252',
                '77777777-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001',
                1, 'unit', 0);
        RAISE EXCEPTION 'FALLO se agregó una línea a una recepción posteada';
      EXCEPTION WHEN check_violation THEN
        NULL;
      END;

      -- Cancelada: terminal.
      INSERT INTO app.goods_receipts (id, tenant_id, purchase_order_id, code, received_by, status)
      VALUES ('c1500000-0000-0000-0000-000000002522', '11111111-1111-1111-1111-111111111111',
              '77777777-7777-7777-7777-777777777777', 'REC-INV-2522',
              '22222222-2222-2222-2222-222222222222', 'draft');
      UPDATE app.goods_receipts SET status = 'cancelled' WHERE id = 'c1500000-0000-0000-0000-000000002522';
      FOREACH v_estado IN ARRAY ARRAY['draft', 'posted']::text[] LOOP
        BEGIN
          UPDATE app.goods_receipts SET status = v_estado::app.receipt_status, fx_rate_to_pyg = 1,
                                        posted_at = now()
           WHERE id = 'c1500000-0000-0000-0000-000000002522';
          RAISE EXCEPTION 'FALLO una recepción cancelada volvió a %', v_estado;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM NOT LIKE '%ya no se modifica%' THEN
            RAISE EXCEPTION 'FALLO rechazada por otro motivo: %', SQLERRM;
          END IF;
        END;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 253 ─ El precio y la cantidad pedida de una línea de orden no cambian con la orden fuera de
-- `draft` (0050, decisión provisional de WP-C15); sí `qty_received` (lo escribe la recepción) y sí
-- en borrador (control positivo).
SELECT pg_temp.expect_fail_like(253, 'Precio o cantidad pedida de una línea de una orden enviada',
  $$DO $x$
    DECLARE
      v_columna text;
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency,
                                       created_by, approved_by, approved_at)
      VALUES ('b2530000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-253-ENV', 'sent', 'USD',
              '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', now()),
             ('b2530000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-253-BOR', 'draft', 'USD',
              '22222222-2222-2222-2222-222222222222', NULL, NULL);
      INSERT INTO app.purchase_order_lines
        (id, tenant_id, purchase_order_id, variant_id, qty_ordered, uom, unit_price_minor)
      VALUES ('b2530000-0000-0000-0001-000000000001', '11111111-1111-1111-1111-111111111111',
              'b2530000-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000001',
              2, 'unit', 5000),
             ('b2530000-0000-0000-0001-000000000002', '11111111-1111-1111-1111-111111111111',
              'b2530000-0000-0000-0000-000000000002', '55555555-0000-0000-0000-000000000001',
              2, 'unit', 5000);
      -- Controles positivos: lo que escribe la recepción y el borrador.
      UPDATE app.purchase_order_lines SET qty_received = 1
       WHERE id = 'b2530000-0000-0000-0001-000000000001';
      UPDATE app.purchase_order_lines SET unit_price_minor = 6000, qty_ordered = 3
       WHERE id = 'b2530000-0000-0000-0001-000000000002';
      FOREACH v_columna IN ARRAY ARRAY['unit_price_minor', 'qty_ordered'] LOOP
        BEGIN
          EXECUTE format('UPDATE app.purchase_order_lines SET %I = 7 WHERE id = %L',
                         v_columna, 'b2530000-0000-0000-0001-000000000001');
          RAISE EXCEPTION 'FALLO se cambió % de una línea de una orden enviada', v_columna;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM NOT LIKE '%no cambian con la orden en%' THEN
            RAISE EXCEPTION 'FALLO rechazada por otro motivo: %', SQLERRM;
          END IF;
        END;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 254 ─ Contabilizar una recepción exige `:read` además de `:receive` también en la base: el
-- depósito (solo `:receive`) carga un borrador (control positivo) pero no inserta una `posted` ni
-- pasa un borrador a `posted`; el dueño sí.
SELECT pg_temp.expect_fail_like(254, 'El depósito no contabiliza una recepción',
  $$DO $x$
    BEGIN
      PERFORM pg_temp.b18_actor('deposito', 254);
      PERFORM pg_temp.b18_actor('owner', 2541);
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000000254', true),
              set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000000254', true);
      INSERT INTO app.goods_receipts (id, tenant_id, purchase_order_id, code, received_by)
      VALUES ('b2540000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              '77777777-7777-7777-7777-777777777777', 'REC-INV-254',
              'b1800000-0000-0000-0000-000000000254');
      BEGIN
        UPDATE app.goods_receipts SET status = 'posted', fx_rate_to_pyg = 7300, posted_at = now()
         WHERE id = 'b2540000-0000-0000-0000-000000000001';
        RAISE EXCEPTION 'FALLO el depósito pasó un borrador a posted';
      EXCEPTION WHEN insufficient_privilege THEN
        NULL;
      END;
      BEGIN
        INSERT INTO app.goods_receipts (id, tenant_id, purchase_order_id, code, status,
                                        fx_rate_to_pyg, received_by)
        VALUES ('b2540000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111',
                '77777777-7777-7777-7777-777777777777', 'REC-INV-254-P', 'posted', 7300,
                'b1800000-0000-0000-0000-000000000254');
        RAISE EXCEPTION 'FALLO el depósito insertó una recepción posted';
      EXCEPTION WHEN insufficient_privilege THEN
        NULL;
      END;
      PERFORM set_config('app.user_id', 'b1800000-0000-0000-0000-000000002541', true),
              set_config('app.session_id', 'b1850000-0000-0000-0000-000000002541', true);
      UPDATE app.goods_receipts SET status = 'posted', fx_rate_to_pyg = 7300, posted_at = now()
       WHERE id = 'b2540000-0000-0000-0000-000000000001';
      IF NOT FOUND THEN
        RAISE EXCEPTION 'FALLO el dueño no pudo contabilizar';
      END IF;
      RESET ROLE;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 255 ─ Una categoría no puede quedar dentro de sí misma ni de un descendiente suyo (WP-B19,
-- 0051). Arbol a > b > c; mover `a` bajo a, b o c cerraría un ciclo. Control positivo en el
-- mismo bloque: mover la hoja `c` bajo la raíz, con su path recompuesto, se acepta y es
-- coherente al cierre de la transacción.
SELECT pg_temp.expect_fail_like(255, 'Una categoría no se mueve bajo sí misma ni bajo un descendiente',
  $$DO $x$
    DECLARE
      v_destino uuid;
    BEGIN
      INSERT INTO app.categories (id, tenant_id, parent_id, slug, name, path) VALUES
        ('c0000000-0000-0000-0000-0000000255a1', '11111111-1111-1111-1111-111111111111', NULL,
         'inv255-a', 'Inv 255 a', 'inv255-a'),
        ('c0000000-0000-0000-0000-0000000255b1', '11111111-1111-1111-1111-111111111111',
         'c0000000-0000-0000-0000-0000000255a1', 'inv255-b', 'Inv 255 b', 'inv255-a/inv255-b'),
        ('c0000000-0000-0000-0000-0000000255c1', '11111111-1111-1111-1111-111111111111',
         'c0000000-0000-0000-0000-0000000255b1', 'inv255-c', 'Inv 255 c', 'inv255-a/inv255-b/inv255-c');
      FOREACH v_destino IN ARRAY ARRAY['c0000000-0000-0000-0000-0000000255a1',
                                       'c0000000-0000-0000-0000-0000000255b1',
                                       'c0000000-0000-0000-0000-0000000255c1']::uuid[] LOOP
        BEGIN
          UPDATE app.categories SET parent_id = v_destino
           WHERE id = 'c0000000-0000-0000-0000-0000000255a1';
          RAISE EXCEPTION 'FALLO: a bajo % aceptada', v_destino;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM NOT LIKE '%dentro de sí misma%' THEN
            RAISE EXCEPTION 'FALLO: rechazada por otro motivo (destino %): %', v_destino, SQLERRM;
          END IF;
        END;
      END LOOP;
      UPDATE app.categories SET parent_id = NULL, path = 'inv255-c'
       WHERE id = 'c0000000-0000-0000-0000-0000000255c1';
      SET CONSTRAINTS app.trg_categories_path_coherent IMMEDIATE;
      SET CONSTRAINTS app.trg_categories_path_coherent DEFERRED;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 256 ─ Dos categorías que se cuelgan una de la otra (a bajo b y b bajo a) en una sola sentencia:
-- como UPDATE lo ve el BEFORE fila a fila (la segunda fila ya ve la primera); como INSERT de dos
-- filas con FK mutuas (la FK se comprueba al final de la sentencia) no pasa por el BEFORE y lo
-- rechaza la comprobación del COMMIT.
SELECT pg_temp.expect_fail_like(256, 'Dos categorías que se cuelgan una de la otra en una sola sentencia',
  $$DO $x$
    BEGIN
      BEGIN
        INSERT INTO app.categories (id, tenant_id, parent_id, slug, name, path) VALUES
          ('c0000000-0000-0000-0000-0000000256c1', '11111111-1111-1111-1111-111111111111',
           'c0000000-0000-0000-0000-0000000256d1', 'inv256-c', 'Inv 256 c', 'inv256-d/inv256-c'),
          ('c0000000-0000-0000-0000-0000000256d1', '11111111-1111-1111-1111-111111111111',
           'c0000000-0000-0000-0000-0000000256c1', 'inv256-d', 'Inv 256 d', 'inv256-c/inv256-d');
        SET CONSTRAINTS app.trg_categories_path_coherent IMMEDIATE;
        RAISE EXCEPTION 'FALLO: el ciclo insertado de dos categorías fue aceptado';
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '%dentro de sí misma%' THEN
          RAISE EXCEPTION 'FALLO: INSERT rechazado por otro motivo: %', SQLERRM;
        END IF;
      END;
      INSERT INTO app.categories (id, tenant_id, slug, name, path) VALUES
        ('c0000000-0000-0000-0000-0000000256a1', '11111111-1111-1111-1111-111111111111',
         'inv256-a', 'Inv 256 a', 'inv256-a'),
        ('c0000000-0000-0000-0000-0000000256b1', '11111111-1111-1111-1111-111111111111',
         'inv256-b', 'Inv 256 b', 'inv256-b');
      BEGIN
        UPDATE app.categories
           SET parent_id = CASE id WHEN 'c0000000-0000-0000-0000-0000000256a1'
                                   THEN 'c0000000-0000-0000-0000-0000000256b1'::uuid
                                   ELSE 'c0000000-0000-0000-0000-0000000256a1'::uuid END
         WHERE id IN ('c0000000-0000-0000-0000-0000000256a1', 'c0000000-0000-0000-0000-0000000256b1');
        SET CONSTRAINTS app.trg_categories_path_coherent IMMEDIATE;
        RAISE EXCEPTION 'FALLO: el ciclo de dos categorías fue aceptado';
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '%dentro de sí misma%' THEN
          RAISE EXCEPTION 'FALLO: rechazado por otro motivo: %', SQLERRM;
        END IF;
      END;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 257 ─ El padre existe y es del mismo tenant (WP-B19, 0051). La FK compuesta (parent_id,
-- tenant_id) ya rechaza el alta bajo un padre ajeno; el movimiento (UPDATE) lo rechaza, además,
-- el trigger, que FALLA CERRADO: un padre inexistente y uno ajeno dan el mismo rechazo y el mismo
-- mensaje, sin nombrar al otro tenant.
SELECT pg_temp.expect_fail_like(257, 'Categoría con un padre de otro tenant o inexistente',
  $$DO $x$
    DECLARE
      v_padre uuid;
    BEGIN
      INSERT INTO app.tenants (id, slug, legal_name, trade_name)
      VALUES ('25725725-0000-0000-0000-000000000257', 'tenant-inv-257', 'Inv 257 SA', 'Inv 257');
      INSERT INTO app.categories (id, tenant_id, slug, name, path) VALUES
        ('c0000000-0000-0000-0000-0000000257a1', '25725725-0000-0000-0000-000000000257',
         'inv257-ajena', 'Inv 257 ajena', 'inv257-ajena'),
        ('c0000000-0000-0000-0000-0000000257b1', '11111111-1111-1111-1111-111111111111',
         'inv257-propia', 'Inv 257 propia', 'inv257-propia');
      FOREACH v_padre IN ARRAY ARRAY['c0000000-0000-0000-0000-0000000257a1',
                                     'c0000000-0000-0000-0000-0000000257ff']::uuid[] LOOP
        -- El alta no pasa por el BEFORE: la FK compuesta (parent_id, tenant_id) rechaza al ajeno.
        IF v_padre = 'c0000000-0000-0000-0000-0000000257a1' THEN
        BEGIN
          INSERT INTO app.categories (tenant_id, parent_id, slug, name, path)
          VALUES ('11111111-1111-1111-1111-111111111111', v_padre,
                  'inv257-hija', 'Inv 257 hija', 'inv257-ajena/inv257-hija');
          RAISE EXCEPTION 'FALLO: alta bajo el padre % aceptada', v_padre;
        EXCEPTION WHEN foreign_key_violation THEN
          NULL;
        END;
        END IF;
        BEGIN
          UPDATE app.categories SET parent_id = v_padre
           WHERE id = 'c0000000-0000-0000-0000-0000000257b1';
          RAISE EXCEPTION 'FALLO: movimiento bajo el padre % aceptado', v_padre;
        EXCEPTION WHEN foreign_key_violation THEN
          IF SQLERRM NOT LIKE '%no existe o no es del mismo tenant%' THEN
            RAISE EXCEPTION 'FALLO: movimiento rechazado por otro motivo (padre %): %', v_padre, SQLERRM;
          END IF;
        END;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 258 ─ El path de una categoría es su slug si no tiene padre, y el path del padre / su slug si
-- lo tiene (WP-B19, 0051). Se verifica al COMMIT (aquí, con SET CONSTRAINTS IMMEDIATE): una
-- raíz con path ajeno, una hija con el path de otro padre y un padre cuyo slug y path cambian sin
-- recomponer a sus hijos, y un slug que cambia solo (raíz o hija, con hijos), se rechazan. Control positivo: recomponer el subárbol entero en una
-- sola sentencia se acepta.
SELECT pg_temp.expect_fail_like(258, 'Un path que no es el del padre más el slug',
  $$DO $x$
    DECLARE
      v_caso text;
    BEGIN
      INSERT INTO app.categories (id, tenant_id, parent_id, slug, name, path) VALUES
        ('c0000000-0000-0000-0000-0000000258a1', '11111111-1111-1111-1111-111111111111', NULL,
         'inv258-a', 'Inv 258 a', 'inv258-a'),
        ('c0000000-0000-0000-0000-0000000258b1', '11111111-1111-1111-1111-111111111111',
         'c0000000-0000-0000-0000-0000000258a1', 'inv258-b', 'Inv 258 b', 'inv258-a/inv258-b'),
        ('c0000000-0000-0000-0000-0000000258c1', '11111111-1111-1111-1111-111111111111',
         'c0000000-0000-0000-0000-0000000258b1', 'inv258-c', 'Inv 258 c', 'inv258-a/inv258-b/inv258-c');
      SET CONSTRAINTS app.trg_categories_path_coherent IMMEDIATE;
      SET CONSTRAINTS app.trg_categories_path_coherent DEFERRED;
      FOREACH v_caso IN ARRAY ARRAY['raiz', 'hija', 'padre_con_hijos', 'slug_raiz', 'slug_hija'] LOOP
        BEGIN
          IF v_caso = 'raiz' THEN
            UPDATE app.categories SET path = 'otro' WHERE id = 'c0000000-0000-0000-0000-0000000258a1';
          ELSIF v_caso = 'hija' THEN
            UPDATE app.categories SET path = 'inv258-x/inv258-c' WHERE id = 'c0000000-0000-0000-0000-0000000258c1';
          ELSIF v_caso = 'slug_raiz' THEN
            -- Solo el slug de la raíz (que tiene hijos), sin tocar su path.
            UPDATE app.categories SET slug = 'inv258-a3' WHERE id = 'c0000000-0000-0000-0000-0000000258a1';
          ELSIF v_caso = 'slug_hija' THEN
            -- Solo el slug de una hija que a su vez tiene hijos, sin tocar su path.
            UPDATE app.categories SET slug = 'inv258-b3' WHERE id = 'c0000000-0000-0000-0000-0000000258b1';
          ELSE
            -- La fila queda coherente (slug y path juntos) pero su hija c conserva el path viejo.
            UPDATE app.categories SET slug = 'inv258-b2', path = 'inv258-a/inv258-b2'
             WHERE id = 'c0000000-0000-0000-0000-0000000258b1';
          END IF;
          SET CONSTRAINTS app.trg_categories_path_coherent IMMEDIATE;
          RAISE EXCEPTION 'FALLO: path incoherente aceptado (%)', v_caso;
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM NOT LIKE '%path%' THEN
            RAISE EXCEPTION 'FALLO: rechazado por otro motivo (%): %', v_caso, SQLERRM;
          END IF;
        END;
      END LOOP;
      -- Recomponer toda la rama en una sola sentencia es coherente.
      UPDATE app.categories c
         SET slug = CASE c.id WHEN 'c0000000-0000-0000-0000-0000000258a1' THEN 'inv258-a2'::citext ELSE c.slug END,
             path = CASE c.id
                      WHEN 'c0000000-0000-0000-0000-0000000258a1' THEN 'inv258-a2'
                      WHEN 'c0000000-0000-0000-0000-0000000258b1' THEN 'inv258-a2/inv258-b'
                      ELSE 'inv258-a2/inv258-b/inv258-c' END
       WHERE c.id IN ('c0000000-0000-0000-0000-0000000258a1', 'c0000000-0000-0000-0000-0000000258b1',
                      'c0000000-0000-0000-0000-0000000258c1');
      SET CONSTRAINTS app.trg_categories_path_coherent IMMEDIATE;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 259 ─ Consulta de coherencia sobre TODO el árbol (WP-B19): ninguna categoría con un path
-- distinto de «path del padre / slug» (o del slug, si es raíz), con un padre de otro tenant,
-- ni metida en un ciclo. Es la verificación de lo que hubiera quedado de una carga por
-- service_role anterior a 0051 (que la migración también exige antes de aplicarse).
SELECT pg_temp.expect_true(259, 'Ninguna categoría con path incoherente, padre ajeno o ciclo en todo el árbol',
  NOT EXISTS (
    SELECT 1
      FROM app.categories c
      LEFT JOIN app.categories p ON p.id = c.parent_id
     WHERE (c.parent_id IS NULL AND c.path <> c.slug::text)
        OR (c.parent_id IS NOT NULL
            AND (p.id IS NULL OR p.tenant_id <> c.tenant_id OR c.path <> p.path || '/' || c.slug::text))
  )
  AND NOT EXISTS (
    WITH RECURSIVE walk(origin, id, parent_id) AS (
      SELECT c.id, c.id, c.parent_id FROM app.categories c
      UNION
      SELECT w.origin, p.id, p.parent_id FROM walk w JOIN app.categories p ON p.id = w.parent_id
    )
    SELECT 1 FROM walk w WHERE w.parent_id = w.origin
  ));

-- 260 ─ Las dos guardas existen, son funciones de invariante (SECURITY DEFINER con search_path
-- fijo y `pg_temp` al final, sin EXECUTE para PUBLIC) y el control de coherencia es un constraint
-- trigger DIFERIDO.
SELECT pg_temp.expect_true(260, 'trg_categories_no_cycle y trg_categories_path_coherent: SECURITY DEFINER, sin EXECUTE para PUBLIC y diferido',
  (SELECT count(*) = 2
     FROM pg_trigger t
     JOIN pg_proc f ON f.oid = t.tgfoid
    WHERE t.tgrelid = 'app.categories'::regclass
      AND f.prosecdef
      AND f.proconfig @> ARRAY['search_path=app, pg_temp']
      AND NOT has_function_privilege('public', f.oid, 'EXECUTE')
      AND ((t.tgname = 'trg_categories_no_cycle' AND NOT t.tgdeferrable)
        OR (t.tgname = 'trg_categories_path_coherent' AND t.tgdeferrable AND t.tginitdeferred))));

-- 261 ─ El origen de un escenario convertido no se mueve a otra orden (0052, WP-C16b). Control
-- positivo dentro de la misma prueba: pasar de NULL a una orden sí se puede, una sola vez.
SELECT pg_temp.expect_fail_like(261, 'converted_to_po_id no se reapunta a otra orden',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, currency, created_by)
      VALUES ('c1610000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-261-A', 'USD',
              '22222222-2222-2222-2222-222222222222'),
             ('c1610000-0000-0000-0000-0000000000a2', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-261-B', 'USD',
              '22222222-2222-2222-2222-222222222222');
      INSERT INTO app.sourcing_scenarios (id, tenant_id, name, created_by)
      VALUES ('c1610000-0000-0000-0000-0000000000b1', '11111111-1111-1111-1111-111111111111',
              'Escenario 261', '22222222-2222-2222-2222-222222222222');
      UPDATE app.sourcing_scenarios SET converted_to_po_id = 'c1610000-0000-0000-0000-0000000000a1'
       WHERE id = 'c1610000-0000-0000-0000-0000000000b1';
      UPDATE app.sourcing_scenarios SET converted_to_po_id = 'c1610000-0000-0000-0000-0000000000a2'
       WHERE id = 'c1610000-0000-0000-0000-0000000000b1';
      RAISE EXCEPTION 'FALLO el escenario cambió de orden';
    END $x$
  $$,
  '%El origen de un escenario convertido no se reescribe%');

-- 262 ─ Ni se limpia: volver a NULL borraría el rastro de la compra.
SELECT pg_temp.expect_fail_like(262, 'converted_to_po_id no vuelve a NULL',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, currency, created_by)
      VALUES ('c1620000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-262', 'USD',
              '22222222-2222-2222-2222-222222222222');
      INSERT INTO app.sourcing_scenarios (id, tenant_id, name, created_by, converted_to_po_id)
      VALUES ('c1620000-0000-0000-0000-0000000000b1', '11111111-1111-1111-1111-111111111111',
              'Escenario 262', '22222222-2222-2222-2222-222222222222',
              'c1620000-0000-0000-0000-0000000000a1');
      UPDATE app.sourcing_scenarios SET converted_to_po_id = NULL
       WHERE id = 'c1620000-0000-0000-0000-0000000000b1';
      RAISE EXCEPTION 'FALLO el origen se limpió';
    END $x$
  $$,
  '%El origen de un escenario convertido no se reescribe%');

-- 263 ─ Una orden es origen de un solo escenario.
SELECT pg_temp.expect_fail_like(263, 'Dos escenarios no comparten la orden de origen',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, currency, created_by)
      VALUES ('c1630000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-263', 'USD',
              '22222222-2222-2222-2222-222222222222');
      INSERT INTO app.sourcing_scenarios (id, tenant_id, name, created_by, converted_to_po_id)
      VALUES ('c1630000-0000-0000-0000-0000000000b1', '11111111-1111-1111-1111-111111111111',
              'Escenario 263 A', '22222222-2222-2222-2222-222222222222',
              'c1630000-0000-0000-0000-0000000000a1');
      INSERT INTO app.sourcing_scenarios (id, tenant_id, name, created_by, converted_to_po_id)
      VALUES ('c1630000-0000-0000-0000-0000000000b2', '11111111-1111-1111-1111-111111111111',
              'Escenario 263 B', '22222222-2222-2222-2222-222222222222',
              'c1630000-0000-0000-0000-0000000000a1');
      RAISE EXCEPTION 'FALLO dos escenarios comparten la orden';
    END $x$
  $$,
  '%sourcing_scenarios_converted_po_key%');

-- 264 ─ Una orden que es origen de un escenario no se borra (la FK compuesta de 0023): la API lo
-- traduce a un 409 y la orden se cancela. Control positivo: la misma orden sin escenario sí se borra.
SELECT pg_temp.expect_fail_like(264, 'La orden de origen de un escenario no se borra',
  $$DO $x$
    BEGIN
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, currency, created_by)
      VALUES ('c1640000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-264-SIN', 'USD',
              '22222222-2222-2222-2222-222222222222'),
             ('c1640000-0000-0000-0000-0000000000a2', '11111111-1111-1111-1111-111111111111',
              '66666666-6666-6666-6666-666666666666', 'OC-INV-264', 'USD',
              '22222222-2222-2222-2222-222222222222');
      DELETE FROM app.purchase_orders WHERE id = 'c1640000-0000-0000-0000-0000000000a1';
      INSERT INTO app.sourcing_scenarios (id, tenant_id, name, created_by, converted_to_po_id)
      VALUES ('c1640000-0000-0000-0000-0000000000b1', '11111111-1111-1111-1111-111111111111',
              'Escenario 264', '22222222-2222-2222-2222-222222222222',
              'c1640000-0000-0000-0000-0000000000a2');
      DELETE FROM app.purchase_orders WHERE id = 'c1640000-0000-0000-0000-0000000000a2';
      RAISE EXCEPTION 'FALLO se borró la orden de origen';
    END $x$
  $$,
  '%sourcing_scenarios_converted_to_po_id_fkey%');

-- ─────────────────────────────────────────────────────────────────────
-- WP-B11g (0053_sale_cogs_read_permission.sql): el costo de lo vendido y los
-- snapshots de costo no los lee el vendedor, y el depósito no lee las recepciones
-- contabilizadas. El COGS vive en `sale_cogs_entries` (lectura `sales.cogs:read`,
-- solo dueño y encargado); `cogs_pyg` de la venta queda fijo en cero hasta su
-- contract (WP-B11i); `audit_log` se lee con `settings.audit:read` (solo el dueño),
-- `idempotency_keys` solo por quien la escribió y `unposted_events` con
-- `accounting.journal:read`. Los actores son de `b18_actor` (265xx) y leen como
-- `joda_api` con `b11g_ctx`. La prueba de punta a punta, con las formas de cada
-- rol, está en `test/integration/cost_visibility.test.ts`.
-- ─────────────────────────────────────────────────────────────────────

-- Fija el contexto de sesión del actor `p_actor` de `b18_actor` y pasa a `joda_api`.
-- Quien la llama hace `RESET ROLE` (o termina el bloque con una excepción).
CREATE OR REPLACE FUNCTION pg_temp.b11g_ctx(p_actor int) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET LOCAL ROLE joda_api;
  PERFORM set_config('app.user_id', ('b1800000-0000-0000-0000-' || lpad(p_actor::text, 12, '0')), true),
          set_config('app.tenant_id', '11111111-1111-1111-1111-111111111111', true),
          set_config('app.audience', 'staff', true),
          set_config('app.session_id', ('b1850000-0000-0000-0000-' || lpad(p_actor::text, 12, '0')), true);
END $$;

-- Un número que el actor obtiene leyendo como `joda_api` (una consulta de una fila y una columna).
CREATE OR REPLACE FUNCTION pg_temp.b11g_scalar(p_sql text, p_actor int)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v bigint;
BEGIN
  PERFORM pg_temp.b11g_ctx(p_actor);
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
END $$;

-- 265 ─ La forma de `sale_cogs_entries`: una sola política de lectura, que exige la audiencia
-- `staff` y `sales.cogs:read`; ninguna permisiva FOR ALL (cubriría la lectura); y `joda_api` sin
-- UPDATE ni DELETE (el COGS se corrige con otra fila, nunca reescribiendo una).
SELECT pg_temp.expect_true(265, 'sale_cogs_entries: lectura con sales.cogs:read y staff, sin FOR ALL, sin UPDATE ni DELETE',
  (SELECT count(*) FROM pg_policy p
    WHERE p.polrelid = 'app.sale_cogs_entries'::regclass AND p.polpermissive AND p.polcmd = 'r') = 1
  AND EXISTS (SELECT 1 FROM pg_policy p
               WHERE p.polrelid = 'app.sale_cogs_entries'::regclass AND p.polpermissive AND p.polcmd = 'r'
                 AND pg_get_expr(p.polqual, p.polrelid) LIKE '%sales.cogs:read%'
                 AND pg_get_expr(p.polqual, p.polrelid) LIKE '%app.audience%staff%')
  AND NOT EXISTS (SELECT 1 FROM pg_policy p
                   WHERE p.polrelid = 'app.sale_cogs_entries'::regclass AND p.polpermissive
                     AND p.polcmd IN ('*', 'w', 'd'))
  AND NOT has_table_privilege('joda_api', 'app.sale_cogs_entries', 'UPDATE')
  AND NOT has_table_privilege('joda_api', 'app.sale_cogs_entries', 'DELETE'));

-- 266 ─ `sales.cogs:read` está en el catálogo y solo en `owner` y `manager` de cada tenant;
-- `settings.audit:read`, solo en `owner`. Ningún otro rol, de sistema o personalizado, los tiene.
-- El nombre lista las culpables.
WITH esperado(permiso, rol) AS (
  VALUES ('sales.cogs:read', 'owner'), ('sales.cogs:read', 'manager'),
         ('settings.audit:read', 'owner')
), faltan AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ') sin ' || e.permiso AS descripcion
    FROM app.roles r JOIN esperado e ON e.rol = r.code
   WHERE r.is_system
     AND NOT EXISTS (SELECT 1 FROM app.role_permissions rp
                      WHERE rp.role_id = r.id AND rp.permission_code = e.permiso)
), sobran AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ') con ' || rp.permission_code AS descripcion
    FROM app.role_permissions rp JOIN app.roles r ON r.id = rp.role_id
   WHERE rp.permission_code IN ('sales.cogs:read', 'settings.audit:read')
     AND NOT (r.is_system AND EXISTS (SELECT 1 FROM esperado e
                                       WHERE e.permiso = rp.permission_code AND e.rol = r.code))
)
SELECT pg_temp.expect_true(266,
  'sales.cogs:read solo en owner y manager; settings.audit:read solo en owner'
    || COALESCE(' — faltan: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM faltan), '')
    || COALESCE(' — sobran: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sobran), ''),
  (SELECT count(*) FROM app.permissions WHERE code IN ('sales.cogs:read', 'settings.audit:read')) = 2
  AND (SELECT count(*) FROM app.roles WHERE is_system AND code = 'owner') >= 1
  AND NOT EXISTS (SELECT 1 FROM faltan) AND NOT EXISTS (SELECT 1 FROM sobran));

-- 267 ─ El vendedor y el depósito no obtienen el COGS de la venta por ninguna columna ni tabla:
-- cero filas de `sale_cogs_entries` y `cogs_pyg` en cero en pedidos y líneas. El dueño y el
-- encargado sí lo leen (control positivo: el 131.210 del decant del smoke).
SELECT pg_temp.expect_fail_like(267, 'Vendedor y depósito no leen el COGS; dueño y encargado sí',
  $$DO $x$
    DECLARE
      v_cogs text := 'SELECT COALESCE(sum(cogs_pyg), 0) FROM app.sale_cogs_entries';
      v_filas text := 'SELECT count(*) FROM app.sale_cogs_entries';
      v_viejas text := 'SELECT (SELECT COALESCE(sum(abs(cogs_pyg)), 0) FROM app.sale_orders)'
                       || ' + (SELECT COALESCE(sum(abs(cogs_pyg)), 0) FROM app.sale_order_lines)';
      v_actor int;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 26701);
      PERFORM pg_temp.b18_actor('deposito', 26702);
      PERFORM pg_temp.b18_actor('owner', 26703);
      PERFORM pg_temp.b18_actor('manager', 26704);
      FOREACH v_actor IN ARRAY ARRAY[26701, 26702] LOOP
        IF pg_temp.b11g_scalar(v_filas, v_actor) <> 0 THEN
          RAISE EXCEPTION 'FALLO el actor % lee sale_cogs_entries', v_actor;
        END IF;
        IF pg_temp.b11g_scalar(v_viejas, v_actor) <> 0 THEN
          RAISE EXCEPTION 'FALLO el actor % lee un costo en cogs_pyg de la venta', v_actor;
        END IF;
      END LOOP;
      FOREACH v_actor IN ARRAY ARRAY[26703, 26704] LOOP
        IF pg_temp.b11g_scalar(v_cogs, v_actor) < 131210 THEN
          RAISE EXCEPTION 'FALLO el actor % no lee el COGS', v_actor;
        END IF;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 268 ─ `sale_orders.cogs_pyg` quedó fijo en cero (expand/contract de WP-B11g): un escritor viejo
-- no deja ahí un costo que el vendedor leería.
SELECT pg_temp.expect_fail_like(268, 'sale_orders.cogs_pyg no admite un costo',
  $$UPDATE app.sale_orders SET cogs_pyg = 131210
     WHERE id = 'cccccccc-0000-0000-0000-000000000001'$$,
  '%sale_orders_cogs_moved%');

-- 269 ─ Ni `sale_order_lines.cogs_pyg`.
SELECT pg_temp.expect_fail_like(269, 'sale_order_lines.cogs_pyg no admite un costo',
  $$UPDATE app.sale_order_lines SET cogs_pyg = 131210
     WHERE id = 'cccccccc-0000-0000-0000-00000000000a'$$,
  '%sale_order_lines_cogs_moved%');

-- 270 ─ El signo va con el origen: una confirmación o un decant suman, una anulación resta. Un
-- `confirm` negativo (o un `refund` positivo) reescribiría el costo por la puerta de la anulación.
-- El control positivo, un `refund` negativo, entra.
SELECT pg_temp.expect_fail_like(270, 'Asiento de COGS con el signo cambiado',
  $$DO $x$
    BEGIN
      INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
      VALUES ('11111111-1111-1111-1111-111111111111', 'cccccccc-0000-0000-0000-000000000001',
              'cccccccc-0000-0000-0000-00000000000a', -1, 'refund');
      BEGIN
        INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
        VALUES ('11111111-1111-1111-1111-111111111111', 'cccccccc-0000-0000-0000-000000000001',
                'cccccccc-0000-0000-0000-00000000000a', 1, 'refund');
        RAISE EXCEPTION 'FALLO un refund positivo';
      EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE '%sale_cogs_entry_sign%' THEN
          RAISE EXCEPTION 'FALLO rechazado por otro motivo: %', SQLERRM;
        END IF;
      END;
      INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
      VALUES ('11111111-1111-1111-1111-111111111111', 'cccccccc-0000-0000-0000-000000000001',
              'cccccccc-0000-0000-0000-00000000000a', -5, 'confirm');
    END $x$
  $$,
  '%sale_cogs_entry_sign%');

-- 271 ─ Una fila de COGS ata la línea a SU pedido: la FK compuesta (línea, pedido, tenant)
-- rechaza la línea del smoke colgada de otro pedido. Control positivo: la misma fila con el
-- pedido correcto entra.
SELECT pg_temp.expect_fail_like(271, 'Asiento de COGS de una línea con otro pedido',
  $$DO $x$
    BEGIN
      INSERT INTO app.sale_orders (id, tenant_id, code, channel_id)
      SELECT 'c2710000-0000-0000-0000-000000000001', tenant_id, 'PED-INV-271', channel_id
        FROM app.sale_orders WHERE id = 'cccccccc-0000-0000-0000-000000000001';
      INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
      VALUES ('11111111-1111-1111-1111-111111111111', 'cccccccc-0000-0000-0000-000000000001',
              'cccccccc-0000-0000-0000-00000000000a', 10, 'confirm');
      INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
      VALUES ('11111111-1111-1111-1111-111111111111', 'c2710000-0000-0000-0000-000000000001',
              'cccccccc-0000-0000-0000-00000000000a', 10, 'confirm');
    END $x$
  $$,
  '%sale_cogs_entries_sale_order_line_id_fkey%');

-- 272 ─ Los snapshots de costo: el vendedor y el depósito no leen ninguna fila de `audit_log`
-- ni de `unposted_events`, y de `idempotency_keys` solo las suyas (ninguna acá). Las tres llevan
-- costos (la apertura de un frasco, `receipt.posted`, la respuesta de un ajuste). Control
-- positivo: el dueño lee la auditoría y la clave que él escribió; el encargado lee la bandeja
-- contable pero no la auditoría (`settings.audit:read`, solo el dueño).
SELECT pg_temp.expect_fail_like(272, 'audit_log, unposted_events e idempotency_keys: el vendedor y el depósito no leen costos',
  $$DO $x$
    DECLARE
      v_actor int;
      v_tabla text;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 27201);
      PERFORM pg_temp.b18_actor('deposito', 27202);
      PERFORM pg_temp.b18_actor('owner', 27203);
      PERFORM pg_temp.b18_actor('manager', 27204);
      INSERT INTO app.audit_log (tenant_id, actor_id, audience, action, entity, after)
      VALUES ('11111111-1111-1111-1111-111111111111', 'b1800000-0000-0000-0000-000000027203', 'staff',
              'inventory.lot.open', 'inventory_lot', '{"unitLandedCostPyg": "14965"}');
      INSERT INTO app.unposted_events (tenant_id, event_code, source_type, source_id, payload, reason)
      VALUES ('11111111-1111-1111-1111-111111111111', 'receipt.posted', 'goods_receipt',
              '88888888-8888-8888-8888-888888888888', '{"landed_cost_pyg": "1496500"}', 'rule_disabled');
      INSERT INTO app.idempotency_keys (tenant_id, scope, key, request_hash, response, created_by)
      VALUES ('11111111-1111-1111-1111-111111111111', 'api', 'clave-272', 'hash-272',
              '{"totalCostPyg": "1496500"}', 'b1800000-0000-0000-0000-000000027203');
      FOREACH v_actor IN ARRAY ARRAY[27201, 27202] LOOP
        FOREACH v_tabla IN ARRAY ARRAY['audit_log', 'unposted_events', 'idempotency_keys'] LOOP
          IF pg_temp.b11g_scalar(format('SELECT count(*) FROM app.%I', v_tabla), v_actor) <> 0 THEN
            RAISE EXCEPTION 'FALLO el actor % lee %', v_actor, v_tabla;
          END IF;
        END LOOP;
      END LOOP;
      IF pg_temp.b11g_scalar('SELECT count(*) FROM app.audit_log', 27203) < 1
         OR pg_temp.b11g_scalar($q$SELECT count(*) FROM app.idempotency_keys WHERE key = 'clave-272'$q$, 27203) <> 1 THEN
        RAISE EXCEPTION 'FALLO el dueño no lee la auditoría o su propia clave';
      END IF;
      IF pg_temp.b11g_scalar('SELECT count(*) FROM app.unposted_events', 27204) < 1 THEN
        RAISE EXCEPTION 'FALLO el encargado no lee la bandeja contable';
      END IF;
      IF pg_temp.b11g_scalar('SELECT count(*) FROM app.audit_log', 27204) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.idempotency_keys', 27204) <> 0 THEN
        RAISE EXCEPTION 'FALLO el encargado lee la auditoría o una clave ajena';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 273 ─ Ninguna de las cuatro tablas vuelve a leerse por tenant: ninguna política permisiva de
-- `audit_log`, `idempotency_keys`, `unposted_events` ni `sale_cogs_entries` cubre la lectura
-- (FOR ALL o SELECT) con `true`. Es el defecto que 0053 cierra en tres de ellas. El nombre lista
-- las culpables.
WITH abiertas AS (
  SELECT c.relname || '.' || p.polname AS descripcion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relnamespace = 'app'::regnamespace
     AND c.relname IN ('audit_log', 'idempotency_keys', 'unposted_events', 'sale_cogs_entries')
     AND p.polpermissive
     AND p.polcmd IN ('*', 'r')
     AND COALESCE(pg_get_expr(p.polqual, p.polrelid), 'true') = 'true'
)
SELECT pg_temp.expect_true(273,
  'audit_log, idempotency_keys, unposted_events y sale_cogs_entries no se leen por tenant'
    || COALESCE(' — abiertas: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM abiertas), ''),
  NOT EXISTS (SELECT 1 FROM abiertas));

-- 274 ─ La clave de idempotencia es de quien la escribió: nadie la inserta a nombre de otro
-- (`created_by` ajeno), que es lo que haría pasar una respuesta ajena por suya, o la suya por
-- ajena. Control positivo: la propia (con el `created_by` por defecto) entra con el `RETURNING`
-- que emite Prisma.
SELECT pg_temp.expect_fail_like(274, 'Clave de idempotencia escrita a nombre de otro usuario',
  $$DO $x$
    DECLARE
      v_id uuid;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 27401);
      PERFORM pg_temp.b11g_ctx(27401);
      INSERT INTO app.idempotency_keys (tenant_id, scope, key, request_hash)
      VALUES ('11111111-1111-1111-1111-111111111111', 'api', 'clave-274-propia', 'hash-274')
      RETURNING id INTO v_id;
      INSERT INTO app.idempotency_keys (tenant_id, scope, key, request_hash, created_by)
      VALUES ('11111111-1111-1111-1111-111111111111', 'api', 'clave-274-ajena', 'hash-274',
              '22222222-2222-2222-2222-222222222222');
    END $x$
  $$,
  'new row violates row-level security policy for table "idempotency_keys"');

-- 275 y 276 ─ `sale_cogs_entries` solo se agrega, también para el dueño de la tabla: el trigger
-- `guard_append_only` rechaza el UPDATE y el DELETE (como `inventory_movements` y `audit_log`).
-- La fila de la prueba de humo (el decant del pedido de muestra) es la que se intenta tocar.
SELECT pg_temp.expect_fail_like(275, 'UPDATE sobre sale_cogs_entries (dueño de la tabla)',
  $$UPDATE app.sale_cogs_entries SET cogs_pyg = cogs_pyg + 1
     WHERE id = (SELECT min(id) FROM app.sale_cogs_entries)$$,
  '%append-only%');
SELECT pg_temp.expect_fail_like(276, 'DELETE sobre sale_cogs_entries (dueño de la tabla)',
  $$DELETE FROM app.sale_cogs_entries
     WHERE id = (SELECT min(id) FROM app.sale_cogs_entries)$$,
  '%append-only%');

-- 277 ─ Las funciones SECURITY DEFINER que `joda_api` puede ejecutar no devuelven costos, salvo
-- las excepciones conocidas. SECURITY DEFINER corre como el dueño y no evalúa RLS: lo que
-- devuelve lo lee cualquier sesión que pueda llamarla.
-- Primera capa, INVENTARIO EXACTO: la firma completa (esquema, nombre, argumentos y resultado) de
-- cada una, en cualquier esquema que no sea del sistema y sin las de disparador (que no se pueden
-- llamar). Una función nueva o con otro resultado (un `jsonb`, un `bigint`, columnas de nombre
-- neutro) hace fallar el invariante hasta que alguien la revise y la agregue a la lista, con su
-- WP si devuelve un costo.
-- Segunda capa, POR COLUMNA: entre las del inventario, las columnas de salida (OUT/TABLE, o las de
-- la fila si devuelve una tabla) con nombre de costo o tipo `app.pyg`, y las que devuelven un
-- `app.pyg`, tienen que ser exactamente las excepciones. Hoy tres:
-- `list_sale_allocation_lots.unit_landed_cost_pyg` (0042), que el vendedor lee para costear el
-- movimiento `sale` — cerrarla es WP-B11l — y `supplier_order_balance.due_minor/paid_minor` (0061,
-- WP-T05), que la propia función restringe a quien lee cuentas y lee la orden (la prueba 366). El nombre lista las diferencias.
-- Las firmas se leen con `search_path = pg_catalog` para que los tipos salgan calificados
-- (`app.qty`, no `qty`) sin depender del `search_path` del archivo, que se restaura después.
SET search_path = pg_catalog;
WITH f AS (
  SELECT p.oid, p.proname, p.proargnames, p.proargmodes, p.proallargtypes, p.prorettype,
         n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid)
           || ') → ' || pg_get_function_result(p.oid) AS firma
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%'
     AND p.prosecdef
     AND p.prorettype <> 'trigger'::regtype
     AND has_function_privilege('joda_api', p.oid, 'EXECUTE')
), inventario(firma) AS (
  VALUES
    ('app.can_allocate_cost_to_movement(p_movement_id bigint) → boolean'),
    ('app.collection_fee_rate_bp(p_method app.payment_method) → integer'),
    ('app.find_staff_login_by_email(p_email text) → TABLE(id uuid, tenant_id uuid, auth_subject text, is_active boolean, mfa_enrolled boolean)'),
    ('app.find_staff_refresh_token(p_token_hash text) → TABLE(token_id uuid, tenant_id uuid, session_id uuid, consumed_at timestamp with time zone, staff_user_id uuid, session_revoked_at timestamp with time zone, session_expires_at timestamp with time zone, session_mfa_verified_at timestamp with time zone, mfa_enrolled boolean)'),
    ('app.has_permission(p_code text) → boolean'),
    ('app.lock_open_cash_session() → uuid'),
    ('app.mark_payment_refunded(p_payment uuid) → void'),
    ('app.order_unrevertable_payments(p_order uuid) → integer'),
    ('app.payment_for_refund(p_order uuid, p_payment uuid) → TABLE(id uuid, sale_order_id uuid, method text, provider text, status text, collected bigint, account_id uuid)'),
    ('app.list_collection_accounts() → TABLE(account_id uuid, name text, account_type text, currency app.currency_code, is_cashbox boolean)'),
    ('app.list_decant_plan_lots(p_variant_id uuid) → TABLE(lot_id uuid, available app.qty, opened_at timestamp with time zone)'),
    ('app.list_sale_allocation_lots(p_variant_ids uuid[]) → TABLE(lot_id uuid, variant_id uuid, received_at timestamp with time zone, expiry_at date, on_hand app.qty, unit_landed_cost_pyg app.pyg)'),
    ('app.receivable_order_lines(p_order_code text) → TABLE(order_id uuid, order_code text, order_status app.po_status, line_id uuid, variant_id uuid, uom app.uom, qty_ordered app.qty, qty_received app.qty, line_position integer)'),
    ('app.supplier_order_balance(p_po uuid) → TABLE(currency text, status text, due_minor bigint, paid_minor bigint)'),
    ('app.tenants_with_expired_reservations(p_as_of timestamp with time zone) → SETOF uuid')
), sin_revisar AS (
  SELECT firma FROM f EXCEPT SELECT firma FROM inventario
), retiradas AS (
  SELECT firma FROM inventario EXCEPT SELECT firma FROM f
), cols AS (
  SELECT f.proname || '.' || a.name AS col, a.typ
    FROM f, LATERAL unnest(f.proargnames, f.proargmodes, f.proallargtypes) AS a(name, mode, typ)
   WHERE f.proargmodes IS NOT NULL AND a.mode IN ('o', 't')
  UNION ALL
  SELECT f.proname || '.' || att.attname, att.atttypid
    FROM f JOIN pg_type t ON t.oid = f.prorettype
    JOIN pg_attribute att ON att.attrelid = t.typrelid AND att.attnum > 0 AND NOT att.attisdropped
   WHERE t.typrelid <> 0 AND f.proargmodes IS NULL
  UNION ALL
  SELECT f.proname || '()', f.prorettype FROM f WHERE f.prorettype = 'app.pyg'::regtype
), con_costo AS (
  SELECT col FROM cols
   WHERE col ~ '(cost|price|cogs|landed|freight|customs|fx_rate|payable|margin|amount|_pyg$|_minor$)'
      OR typ = 'app.pyg'::regtype
), excepciones(col) AS (
  VALUES ('list_sale_allocation_lots.unit_landed_cost_pyg'),
         -- WP-T05: lo que se debe y lo pagado de UNA orden; la función pide leer cuentas Y leer la orden.
         ('supplier_order_balance.due_minor'), ('supplier_order_balance.paid_minor')
), sobran AS (
  SELECT col FROM con_costo EXCEPT SELECT col FROM excepciones
), faltan AS (
  SELECT col FROM excepciones EXCEPT SELECT col FROM con_costo
)
SELECT pg_temp.expect_true(277,
  'Funciones SECURITY DEFINER: inventario exacto y sin costos salvo las excepciones (WP-B11l)'
    || COALESCE(' — sin revisar: ' || (SELECT string_agg(firma, '; ' ORDER BY firma) FROM sin_revisar), '')
    || COALESCE(' — retiradas: ' || (SELECT string_agg(firma, '; ' ORDER BY firma) FROM retiradas), '')
    || COALESCE(' — costo sin WP: ' || (SELECT string_agg(col, ', ' ORDER BY col) FROM sobran), '')
    || COALESCE(' — excepción vencida: ' || (SELECT string_agg(col, ', ' ORDER BY col) FROM faltan), ''),
  NOT EXISTS (SELECT 1 FROM sin_revisar) AND NOT EXISTS (SELECT 1 FROM retiradas)
  AND NOT EXISTS (SELECT 1 FROM sobran) AND NOT EXISTS (SELECT 1 FROM faltan));
SET search_path = app, public;

-- ─────────────────────────────────────────────────────────────────────
-- 278 a 294 ─ La caja y el arqueo (WP-C22, `0054_cash_sessions.sql`, RN-CAJ-01…05).
-- Cada bloque crea lo que necesita y termina en una excepción, así no deja una sesión abierta
-- (a lo sumo una por tenant) para el bloque siguiente. Las sesiones de las pruebas como dueño de
-- la tabla las abre el owner del smoke (`22222222-…`); sin contexto de tenant no hay RLS.
-- ─────────────────────────────────────────────────────────────────────

-- Abre una sesión como dueño de la tabla, con su fondo inicial, y devuelve su id.
CREATE OR REPLACE FUNCTION pg_temp.c22_session(p_opening_pyg bigint, p_opening_usd bigint)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid;
BEGIN
  -- Con nota y tipo de cambio: la base los exige si el fondo difiere del saldo (WP-T01).
  INSERT INTO app.cash_sessions (tenant_id, opening_pyg, opening_usd_minor, opened_by,
                                 opening_note, opening_fx_rate_to_pyg)
  VALUES ('11111111-1111-1111-1111-111111111111', p_opening_pyg, p_opening_usd,
          '22222222-2222-2222-2222-222222222222', 'Invariante C22', 7300)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Un movimiento como dueño de la tabla. En USD, el snapshot en guaraníes a 7.300 por dólar.
CREATE OR REPLACE FUNCTION pg_temp.c22_movement(
  p_session uuid, p_direction text, p_currency text, p_amount bigint
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                  fx_rate_to_pyg, amount_pyg, concept, created_by)
  VALUES ('11111111-1111-1111-1111-111111111111', p_session, p_direction, p_currency, p_amount,
          CASE p_currency WHEN 'PYG' THEN 1 ELSE 7300 END,
          CASE p_currency WHEN 'PYG' THEN p_amount ELSE app.round_pyg(p_amount::numeric * 7300 / 100) END,
          'Invariante C22', '22222222-2222-2222-2222-222222222222');
END $$;

-- Cierra una sesión como dueño de la tabla con el esperado y el contado que se le pasen.
CREATE OR REPLACE FUNCTION pg_temp.c22_close(
  p_session uuid, p_expected_pyg bigint, p_expected_usd bigint,
  p_counted_pyg bigint, p_counted_usd bigint, p_note text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE app.cash_sessions
     SET status = 'closed', closed_at = now(), closed_by = '22222222-2222-2222-2222-222222222222',
         expected_pyg = p_expected_pyg, expected_usd_minor = p_expected_usd,
         counted_pyg = p_counted_pyg, counted_usd_minor = p_counted_usd, closing_note = p_note,
         closing_fx_rate_to_pyg = 7300
   WHERE id = p_session;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FALLO la sesión % no está para cerrar', p_session;
  END IF;
END $$;

-- 278 ─ Una sesión cerrada no admite movimientos. Control positivo: la misma entrada entra mientras
-- está abierta.
SELECT pg_temp.expect_fail_like(278, 'Movimiento de caja en una sesión cerrada',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(100000, 0);
    BEGIN
      PERFORM pg_temp.c22_movement(v_session, 'in', 'PYG', 5000);
      PERFORM pg_temp.c22_close(v_session, 105000, 0, 105000, 0);
      PERFORM pg_temp.c22_movement(v_session, 'in', 'PYG', 5000);
    END $x$
  $$,
  '%está cerrada: no admite movimientos%');

-- 279 ─ Una salida no deja negativo el efectivo DE SU MONEDA: los guaraníes no cubren una salida en
-- dólares. Control positivo: la salida por exactamente el saldo en guaraníes (fondo + entrada) entra.
SELECT pg_temp.expect_fail_like(279, 'Salida de caja mayor que el efectivo de su moneda',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(100000, 0);
    BEGIN
      PERFORM pg_temp.c22_movement(v_session, 'in', 'PYG', 50000);
      PERFORM pg_temp.c22_movement(v_session, 'out', 'PYG', 150000);
      PERFORM pg_temp.c22_movement(v_session, 'out', 'USD', 1);
    END $x$
  $$,
  '%La salida de 1 USD deja negativo el efectivo%');

-- 280 ─ El snapshot en guaraníes de un movimiento en dólares es el de RN-DIN-04: USD 190,00 a 7.300
-- son 1.387.000 Gs., no 1.387.001. Control positivo: con 1.387.000 entra.
SELECT pg_temp.expect_fail_like(280, 'Movimiento en dólares con un snapshot en guaraníes distinto del de la regla',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(0, 0);
    BEGIN
      INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                      fx_rate_to_pyg, amount_pyg, concept, created_by)
      VALUES ('11111111-1111-1111-1111-111111111111', v_session, 'in', 'USD', 19000, 7300,
              1387000, 'Control positivo', '22222222-2222-2222-2222-222222222222');
      INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                      fx_rate_to_pyg, amount_pyg, concept, created_by)
      VALUES ('11111111-1111-1111-1111-111111111111', v_session, 'in', 'USD', 19000, 7300,
              1387001, 'Snapshot falso', '22222222-2222-2222-2222-222222222222');
    END $x$
  $$,
  '%account_movement_pyg_snapshot%');

-- 281 ─ Un movimiento en guaraníes no lleva tipo de cambio: fx = 1 y `amount_pyg = amount_minor`.
SELECT pg_temp.expect_fail_like(281, 'Movimiento en guaraníes con tipo de cambio distinto de 1',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(0, 0);
    BEGIN
      INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                      fx_rate_to_pyg, amount_pyg, concept, created_by)
      VALUES ('11111111-1111-1111-1111-111111111111', v_session, 'in', 'PYG', 10000, 2,
              20000, 'Guaraníes con cambio', '22222222-2222-2222-2222-222222222222');
    END $x$
  $$,
  '%account_movement_pyg_snapshot%');

-- 282 ─ Una sola caja por tenant: dos sesiones abiertas a la vez se rechazan. Control positivo: con
-- la primera cerrada, la segunda abre.
SELECT pg_temp.expect_fail_like(282, 'Dos sesiones de caja abiertas en el mismo tenant',
  $$DO $x$
    DECLARE
      v_first uuid := pg_temp.c22_session(0, 0);
      v_second uuid;
    BEGIN
      PERFORM pg_temp.c22_close(v_first, 0, 0, 0, 0);
      v_second := pg_temp.c22_session(0, 0);
      PERFORM pg_temp.c22_session(0, 0);
    END $x$
  $$,
  '%cash_sessions_one_open%');

-- 283 ─ Una sesión cerrada no se modifica: el arqueo no se reescribe después de cerrar.
SELECT pg_temp.expect_fail_like(283, 'Reescribir el arqueo de una sesión de caja cerrada',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(100000, 0);
    BEGIN
      PERFORM pg_temp.c22_close(v_session, 100000, 0, 90000, 0, 'Faltan 10.000');
      UPDATE app.cash_sessions SET counted_pyg = 100000, closing_note = NULL WHERE id = v_session;
    END $x$
  $$,
  '%ya está cerrada y no se modifica%');

-- 284 ─ Al cerrar, el esperado es el fondo más los movimientos de la sesión, por moneda. Un esperado
-- que esconde una salida se rechaza. Control positivo: el correcto (en otra sesión) cierra.
SELECT pg_temp.expect_fail_like(284, 'Cerrar la caja con un esperado que no es el de sus movimientos',
  $$DO $x$
    DECLARE
      v_ok uuid := pg_temp.c22_session(100000, 5000);
      v_bad uuid;
    BEGIN
      PERFORM pg_temp.c22_movement(v_ok, 'out', 'PYG', 30000);
      PERFORM pg_temp.c22_movement(v_ok, 'in', 'USD', 2500);
      PERFORM pg_temp.c22_close(v_ok, 70000, 7500, 70000, 7500);
      v_bad := pg_temp.c22_session(100000, 0);
      PERFORM pg_temp.c22_movement(v_bad, 'out', 'PYG', 30000);
      PERFORM pg_temp.c22_close(v_bad, 100000, 0, 100000, 0);
    END $x$
  $$,
  '%no coincide con sus movimientos%');

-- 285 ─ Una sesión nace abierta: insertarla ya cerrada salteaba la comparación del esperado.
SELECT pg_temp.expect_fail_like(285, 'Insertar una sesión de caja ya cerrada',
  $$INSERT INTO app.cash_sessions (tenant_id, status, opening_pyg, opening_usd_minor, opened_by,
                                  closed_at, closed_by, expected_pyg, expected_usd_minor,
                                  counted_pyg, counted_usd_minor)
    VALUES ('11111111-1111-1111-1111-111111111111', 'closed', 0, 0,
            '22222222-2222-2222-2222-222222222222', now(),
            '22222222-2222-2222-2222-222222222222', 999999, 0, 999999, 0)$$,
  '%nace abierta%');

-- 286 ─ RN-CAJ-04: un arqueo con diferencia lleva su nota. Control positivo: con la nota cierra, y la
-- diferencia generada es contado − esperado (−10.000).
SELECT pg_temp.expect_fail_like(286, 'Arqueo con diferencia y sin nota',
  $$DO $x$
    DECLARE
      v_ok uuid := pg_temp.c22_session(100000, 0);
      v_bad uuid;
      v_difference bigint;
    BEGIN
      PERFORM pg_temp.c22_close(v_ok, 100000, 0, 90000, 0, 'Faltan 10.000');
      SELECT difference_pyg INTO v_difference FROM app.cash_sessions WHERE id = v_ok;
      IF v_difference <> -10000 THEN
        RAISE EXCEPTION 'FALLO la diferencia es %', v_difference;
      END IF;
      v_bad := pg_temp.c22_session(100000, 0);
      PERFORM pg_temp.c22_close(v_bad, 100000, 0, 90000, 0);
    END $x$
  $$,
  '%cash_session_difference_explained%');

-- 287 y 288 ─ Los movimientos solo se agregan y las sesiones no se borran, tampoco para el dueño de
-- la tabla (`guard_append_only`).
SELECT pg_temp.expect_fail_like(287, 'UPDATE sobre account_movements (dueño de la tabla)',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(0, 0);
    BEGIN
      PERFORM pg_temp.c22_movement(v_session, 'in', 'PYG', 5000);
      UPDATE app.account_movements SET amount_minor = 1, amount_pyg = 1 WHERE session_id = v_session;
    END $x$
  $$,
  '%append-only%');
SELECT pg_temp.expect_fail_like(288, 'DELETE sobre cash_sessions (dueño de la tabla)',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(0, 0);
    BEGIN
      DELETE FROM app.cash_sessions WHERE id = v_session;
    END $x$
  $$,
  '%append-only%');

-- 289 ─ La caja es de `accounting.cashbox:*`: el vendedor y el depósito no leen sesiones ni
-- movimientos y no registran (INSERT sin RETURNING, la forma que no lee). Control positivo: el
-- dueño abre y el encargado registra, como `joda_api`, y los dos leen.
SELECT pg_temp.expect_fail_like(289, 'Caja: el vendedor y el depósito no la leen ni la escriben',
  $$DO $x$
    DECLARE
      v_session uuid;
      v_actor int;
      v_message text;
    BEGIN
      PERFORM pg_temp.b18_actor('owner', 28901);
      PERFORM pg_temp.b18_actor('manager', 28902);
      PERFORM pg_temp.b18_actor('vendedor', 28903);
      PERFORM pg_temp.b18_actor('deposito', 28904);
      PERFORM pg_temp.b11g_ctx(28901);
      INSERT INTO app.cash_sessions (tenant_id, opening_pyg, opening_usd_minor, opening_note)
      VALUES ('11111111-1111-1111-1111-111111111111', 100000, 0, 'Fondo')
      RETURNING id INTO v_session;
      RESET ROLE;
      PERFORM pg_temp.b11g_ctx(28902);
      INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                      fx_rate_to_pyg, amount_pyg, concept)
      VALUES ('11111111-1111-1111-1111-111111111111', v_session, 'in', 'PYG', 5000, 1, 5000,
              'Encargado');
      RESET ROLE;
      FOREACH v_actor IN ARRAY ARRAY[28901, 28902] LOOP
        IF pg_temp.b11g_scalar('SELECT count(*) FROM app.cash_sessions', v_actor) <> 1
           OR pg_temp.b11g_scalar('SELECT count(*) FROM app.account_movements WHERE kind = ''regular''', v_actor) <> 1 THEN
          RAISE EXCEPTION 'FALLO el actor % no lee la caja', v_actor;
        END IF;
      END LOOP;
      FOREACH v_actor IN ARRAY ARRAY[28903, 28904] LOOP
        IF pg_temp.b11g_scalar('SELECT count(*) FROM app.cash_sessions', v_actor) <> 0
           OR pg_temp.b11g_scalar('SELECT count(*) FROM app.account_movements', v_actor) <> 0 THEN
          RAISE EXCEPTION 'FALLO el actor % lee la caja', v_actor;
        END IF;
        -- Una salida MAYOR que el efectivo: el guarda (SECURITY DEFINER) corre antes que el WITH
        -- CHECK de la política, así que tiene que cortar por permiso ANTES de calcular el saldo;
        -- si no, el mensaje «deja negativo… (hay N)» le revelaba la cifra a quien no la lee.
        BEGIN
          PERFORM pg_temp.b11g_ctx(v_actor);
          INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                          fx_rate_to_pyg, amount_pyg, concept)
          VALUES ('11111111-1111-1111-1111-111111111111', v_session, 'out', 'PYG', 99999999, 1, 99999999, 'Ajeno');
          RAISE EXCEPTION 'FALLO el actor % registró un movimiento', v_actor;
        EXCEPTION WHEN insufficient_privilege THEN
          GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
          IF v_message LIKE '%negativo%' OR v_message ~ '[0-9]' THEN
            RAISE EXCEPTION 'FALLO el actor % recibió la cifra del efectivo: %', v_actor, v_message;
          END IF;
        END;
        RESET ROLE;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 290 ─ Quien abre, cierra o registra es el usuario de la sesión: un movimiento a nombre de otro
-- (`created_by` ajeno) se rechaza por RLS. Control positivo: el mismo, con el `created_by` por
-- defecto, entra.
SELECT pg_temp.expect_fail_like(290, 'Movimiento de caja a nombre de otro usuario',
  $$DO $x$
    DECLARE
      v_session uuid;
    BEGIN
      PERFORM pg_temp.b18_actor('owner', 29001);
      PERFORM pg_temp.b11g_ctx(29001);
      INSERT INTO app.cash_sessions (tenant_id, opening_pyg, opening_usd_minor)
      VALUES ('11111111-1111-1111-1111-111111111111', 0, 0)
      RETURNING id INTO v_session;
      INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                      fx_rate_to_pyg, amount_pyg, concept)
      VALUES ('11111111-1111-1111-1111-111111111111', v_session, 'in', 'PYG', 1, 1, 1, 'Propio');
      INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                      fx_rate_to_pyg, amount_pyg, concept, created_by)
      VALUES ('11111111-1111-1111-1111-111111111111', v_session, 'in', 'PYG', 1, 1, 1, 'Ajeno',
              '22222222-2222-2222-2222-222222222222');
    END $x$
  $$,
  'new row violates row-level security policy for table "account_movements"');

-- 291 ─ La forma de la caja: ninguna política permisiva FOR ALL ni de lectura con `true` en
-- `cash_sessions` ni `account_movements`; `joda_api` sin DELETE en las dos ni UPDATE en los
-- movimientos; y en los roles sembrados, quien escribe la caja también la lee (la trampa de la
-- lectura, invariante 94). El nombre lista las culpables.
WITH abiertas AS (
  SELECT c.relname || '.' || p.polname AS descripcion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relnamespace = 'app'::regnamespace
     AND c.relname IN ('cash_sessions', 'account_movements')
     AND p.polpermissive
     AND (p.polcmd = '*'
          OR (p.polcmd = 'r' AND COALESCE(pg_get_expr(p.polqual, p.polrelid), 'true') = 'true'))
), privilegios AS (
  SELECT t.tabla || ':' || t.priv AS descripcion
    FROM (VALUES ('cash_sessions', 'DELETE'), ('account_movements', 'DELETE'),
                 ('account_movements', 'UPDATE')) AS t(tabla, priv)
   WHERE has_table_privilege('joda_api', 'app.' || t.tabla, t.priv)
), escribe_sin_leer AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ')' AS descripcion
    FROM app.roles r
    JOIN app.role_permissions w ON w.role_id = r.id AND w.permission_code = 'accounting.cashbox:write'
   WHERE r.is_system
     AND NOT EXISTS (SELECT 1 FROM app.role_permissions rd
                      WHERE rd.role_id = r.id AND rd.permission_code = 'accounting.cashbox:read')
)
SELECT pg_temp.expect_true(291,
  'Caja: sin políticas abiertas, sin DELETE ni UPDATE de movimientos, y quien la escribe la lee'
    || COALESCE(' — abiertas: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM abiertas), '')
    || COALESCE(' — privilegios: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM privilegios), '')
    || COALESCE(' — escribe sin leer: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM escribe_sin_leer), ''),
  NOT EXISTS (SELECT 1 FROM abiertas) AND NOT EXISTS (SELECT 1 FROM privilegios)
  AND NOT EXISTS (SELECT 1 FROM escribe_sin_leer)
  AND (SELECT count(*) FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
        WHERE c.relnamespace = 'app'::regnamespace
          AND c.relname IN ('cash_sessions', 'account_movements')) = 12);

-- 292 ─ La apertura (fondo en las dos monedas, fecha y quién abrió) no cambia al cerrar: el
-- UPDATE que cierra y a la vez reescribe cualquiera de las cuatro se rechaza. Control positivo: el
-- mismo cierre, sin tocar la apertura, entra.
SELECT pg_temp.expect_fail_like(292, 'Caja: reescribir la apertura al cerrar la sesión',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(100000, 0);
      v_set text;
      v_message text;
    BEGIN
      PERFORM pg_temp.b18_actor('manager', 29201);
      FOREACH v_set IN ARRAY ARRAY[
        'opening_pyg = 90000',
        'opening_note = ''Otra''',
        'opening_fx_rate_to_pyg = 1',
        'opening_usd_minor = 5',
        'opened_at = opened_at - interval ''1 hour''',
        'opened_by = ''b1800000-0000-0000-0000-000000029201'''
      ] LOOP
        BEGIN
          EXECUTE format(
            'UPDATE app.cash_sessions
                SET status = ''closed'', closed_at = now(),
                    closed_by = ''22222222-2222-2222-2222-222222222222'',
                    expected_pyg = 100000, expected_usd_minor = 0,
                    counted_pyg = 100000, counted_usd_minor = 0, %s
              WHERE id = %L', v_set, v_session);
          RAISE EXCEPTION 'FALLO se aceptó el cierre con %', v_set;
        EXCEPTION WHEN check_violation THEN
          GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
          IF v_message NOT LIKE '%La apertura de la sesión de caja%no cambia%' THEN
            RAISE EXCEPTION 'FALLO rechazado por otro motivo (%): %', v_set, v_message;
          END IF;
        END;
      END LOOP;
      PERFORM pg_temp.c22_close(v_session, 100000, 0, 100000, 0);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 293 ─ El plan de cuentas trae las dos cuentas de la caja (WP-C22) en cada tenant que tiene el
-- plan sembrado: el fondo no recuperable de un frasco agotado (criterio del WP: distinta del costo
-- de ventas y de la merma de fraccionamiento) y las diferencias de arqueo. Cuentas de egreso,
-- imputables y distintas entre sí. Un tenant anterior las recibe con `app.seed_chart_of_accounts`.
WITH con_plan AS (
  SELECT DISTINCT tenant_id FROM app.chart_of_accounts WHERE code = '5.1.01.001'
), faltan AS (
  SELECT t.tenant_id, c.code
    FROM con_plan t
   CROSS JOIN (VALUES ('5.1.02.002'), ('5.3.02.001')) AS c(code)
   WHERE NOT EXISTS (SELECT 1 FROM app.chart_of_accounts a
                      WHERE a.tenant_id = t.tenant_id AND a.code = c.code
                        AND a.account_type = 'expense' AND a.is_postable)
), mezcladas AS (
  SELECT a.tenant_id
    FROM app.chart_of_accounts a
    JOIN app.chart_of_accounts b ON b.tenant_id = a.tenant_id
   WHERE a.code = '5.1.02.002' AND b.code IN ('5.1.01.001', '5.1.02.001', '5.3.02.001')
     AND a.name = b.name
)
SELECT pg_temp.expect_true(293,
  'Plan de cuentas: fondo no recuperable y diferencias de arqueo, de egreso e imputables, distintas del costo de ventas',
  EXISTS (SELECT 1 FROM con_plan) AND NOT EXISTS (SELECT 1 FROM faltan)
  AND NOT EXISTS (SELECT 1 FROM mezcladas));

-- 294 ─ Una sesión no se cierra antes de abrirse. Control positivo: cerrada en el mismo instante,
-- entra.
SELECT pg_temp.expect_fail_like(294, 'Caja: cierre anterior a la apertura',
  $$DO $x$
    DECLARE
      v_ok uuid := pg_temp.c22_session(0, 0);
      v_bad uuid;
    BEGIN
      PERFORM pg_temp.c22_close(v_ok, 0, 0, 0, 0);
      v_bad := pg_temp.c22_session(0, 0);
      UPDATE app.cash_sessions
         SET status = 'closed', closed_at = opened_at - interval '1 second',
             closed_by = '22222222-2222-2222-2222-222222222222',
             expected_pyg = 0, expected_usd_minor = 0, counted_pyg = 0, counted_usd_minor = 0
       WHERE id = v_bad;
    END $x$
  $$,
  '%cash_session_closed_after_opened%');

-- =====================================================================
-- WP-C24 (0056_last_owner_and_active_sessions.sql): el último dueño y la
-- sesión de un usuario inactivo. Cada prueba arma su propio tenant con
-- `seed_roles` (los cuatro roles de sistema) y lo revierte al fallar. La
-- carrera de dos peticiones que quitan a los dos últimos dueños se prueba con
-- dos conexiones en apps/api/src/modules/settings/lastOwner.integration.test.ts.
SET search_path = app, public;
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.c24_tenant(p_n int) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_tenant uuid := ('c2400000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
BEGIN
  INSERT INTO app.tenants (id, slug, legal_name, trade_name)
  VALUES (v_tenant, 'tenant-c24-' || p_n, 'C24 SA', 'C24');
  PERFORM app.seed_roles(v_tenant);
  RETURN v_tenant;
END $$;

-- Un usuario del tenant de prueba `p_n`, con el rol de sistema `p_role` (o sin rol si es NULL).
CREATE OR REPLACE FUNCTION pg_temp.c24_user(
  p_n int, p_user int, p_role text, p_active boolean DEFAULT true
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_tenant uuid := ('c2400000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
  v_user uuid := ('c2410000-0000-0000-' || lpad(p_n::text, 4, '0') || '-' || lpad(p_user::text, 12, '0'))::uuid;
BEGIN
  INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name, is_active)
  VALUES (v_user, v_tenant, 'auth|c24-' || p_n || '-' || p_user,
          'c24-' || p_n || '-' || p_user || '@joda.test', 'Usuario C24', p_active);
  IF p_role IS NOT NULL THEN
    INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id)
    SELECT v_tenant, v_user, r.id FROM app.roles r WHERE r.tenant_id = v_tenant AND r.code = p_role;
  END IF;
  RETURN v_user;
END $$;

-- 295 ─ Al único dueño activo no se le quita el rol. Control positivo: con dos dueños, quitarle el
-- rol a uno sí se puede; el error llega al quitárselo al que queda. En todas las pruebas con control
-- positivo, este va en su propio bloque: si se rechazara, el mensaje sería otro (no el esperado) y
-- la prueba no pasaría por la razón equivocada.
SELECT pg_temp.expect_fail_like(295, 'Quitarle el rol de dueño al último dueño activo',
  $$DO $x$
    DECLARE v_tenant uuid := pg_temp.c24_tenant(295);
            v_a uuid := pg_temp.c24_user(295, 1, 'owner');
            v_b uuid := pg_temp.c24_user(295, 2, 'owner');
    BEGIN
      BEGIN
        DELETE FROM app.staff_user_roles WHERE staff_user_id = v_a;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FALLO el control positivo fue rechazado';
      END;
      DELETE FROM app.staff_user_roles WHERE staff_user_id = v_b;
      RAISE EXCEPTION 'FALLO el tenant quedó sin dueño';
    END $x$
  $$,
  '%se quedaría sin un dueño activo%');

-- 296 ─ Ni se desactiva. Control positivo: desactivar a un vendedor sí se puede.
SELECT pg_temp.expect_fail_like(296, 'Desactivar al último dueño activo',
  $$DO $x$
    DECLARE v_tenant uuid := pg_temp.c24_tenant(296);
            v_owner uuid := pg_temp.c24_user(296, 1, 'owner');
            v_seller uuid := pg_temp.c24_user(296, 2, 'vendedor');
    BEGIN
      BEGIN
        UPDATE app.staff_users SET is_active = false WHERE id = v_seller;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FALLO el control positivo fue rechazado';
      END;
      UPDATE app.staff_users SET is_active = false WHERE id = v_owner;
      RAISE EXCEPTION 'FALLO el único dueño quedó inactivo';
    END $x$
  $$,
  '%se quedaría sin un dueño activo%');

-- 297 ─ Un dueño inactivo no cuenta: con el otro dueño desactivado, al activo no se le quita el rol.
-- Control positivo: la asignación del inactivo sí se puede quitar (no cambia cuántos activos hay).
SELECT pg_temp.expect_fail_like(297, 'Un dueño inactivo no cuenta como dueño',
  $$DO $x$
    DECLARE v_tenant uuid := pg_temp.c24_tenant(297);
            v_active uuid := pg_temp.c24_user(297, 1, 'owner');
            v_inactive uuid := pg_temp.c24_user(297, 2, 'owner', false);
            v_third uuid := pg_temp.c24_user(297, 3, 'owner', false);
    BEGIN
      BEGIN
        DELETE FROM app.staff_user_roles WHERE staff_user_id = v_third;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FALLO el control positivo fue rechazado';
      END;
      DELETE FROM app.staff_user_roles WHERE staff_user_id = v_active;
      RAISE EXCEPTION 'FALLO quedó solo un dueño inactivo';
    END $x$
  $$,
  '%se quedaría sin un dueño activo%');

-- 298 ─ Mover la asignación del último dueño a otro rol también la quita (UPDATE, no solo DELETE).
SELECT pg_temp.expect_fail_like(298, 'Pasar al último dueño a otro rol con un UPDATE',
  $$DO $x$
    DECLARE v_tenant uuid := pg_temp.c24_tenant(298);
            v_owner uuid := pg_temp.c24_user(298, 1, 'owner');
    BEGIN
      UPDATE app.staff_user_roles
         SET role_id = (SELECT id FROM app.roles WHERE tenant_id = v_tenant AND code = 'manager')
       WHERE staff_user_id = v_owner;
      RAISE EXCEPTION 'FALLO el dueño pasó a encargado';
    END $x$
  $$,
  '%se quedaría sin un dueño activo%');

-- 299 ─ Como `joda_api`, con la sesión del propio dueño y `settings.user:write`, tampoco se lo quita
-- él mismo: la base no mira quién lo pide.
SELECT pg_temp.expect_fail_like(299, 'El último dueño se quita a sí mismo el rol (como joda_api)',
  $$DO $x$
    DECLARE v_tenant uuid := pg_temp.c24_tenant(299);
            v_owner uuid := pg_temp.c24_user(299, 1, 'owner');
            v_session uuid := 'c2420000-0000-0000-0000-000000000299';
    BEGIN
      INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at)
      VALUES (v_session, v_tenant, v_owner, now() + interval '1 hour');
      SET LOCAL ROLE joda_api;
      PERFORM set_config('app.user_id', v_owner::text, true),
              set_config('app.tenant_id', v_tenant::text, true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', v_session::text, true);
      IF NOT app.has_permission('settings.user:write') THEN
        RAISE EXCEPTION 'FALLO la sesión de prueba no tiene settings.user:write';
      END IF;
      DELETE FROM app.staff_user_roles WHERE staff_user_id = v_owner;
      RAISE EXCEPTION 'FALLO el dueño se quitó el rol';
    END $x$
  $$,
  '%se quedaría sin un dueño activo%');

-- 300 ─ A un usuario inactivo no se le abre una sesión. Control positivo: a uno activo sí.
SELECT pg_temp.expect_fail_like(300, 'Sesión nueva para un usuario desactivado',
  $$DO $x$
    DECLARE v_tenant uuid := pg_temp.c24_tenant(300);
            v_active uuid := pg_temp.c24_user(300, 1, 'owner');
            v_inactive uuid := pg_temp.c24_user(300, 2, 'vendedor', false);
    BEGIN
      BEGIN
        INSERT INTO app.staff_sessions (tenant_id, staff_user_id, expires_at)
        VALUES (v_tenant, v_active, now() + interval '1 hour');
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'FALLO el control positivo fue rechazado';
      END;
      INSERT INTO app.staff_sessions (tenant_id, staff_user_id, expires_at)
      VALUES (v_tenant, v_inactive, now() + interval '1 hour');
      RAISE EXCEPTION 'FALLO el usuario inactivo abrió una sesión';
    END $x$
  $$,
  '%no está activo en el tenant%');

-- 301 ─ Ni una sesión en un tenant que no es el del usuario (la sesión lleva su propio tenant_id).
SELECT pg_temp.expect_fail_like(301, 'Sesión de un usuario en un tenant ajeno',
  $$DO $x$
    DECLARE v_tenant uuid := pg_temp.c24_tenant(301);
            v_user uuid := pg_temp.c24_user(301, 1, 'owner');
    BEGIN
      INSERT INTO app.staff_sessions (tenant_id, staff_user_id, expires_at)
      VALUES ('11111111-1111-1111-1111-111111111111', v_user, now() + interval '1 hour');
      RAISE EXCEPTION 'FALLO la sesión nació en otro tenant';
    END $x$
  $$,
  '%no está activo en el tenant%');

-- 302 ─ La forma: los tres triggers existen con su momento y sus eventos, y sus dos funciones no son
-- ejecutables por PUBLIC. Un trigger que alguien borra o pasa a BEFORE (la fila propia todavía no
-- se borró al contar) no lo detecta ninguna de las pruebas de comportamiento por sí sola.
SELECT pg_temp.expect_true(302, 'Triggers del último dueño (AFTER) y de la sesión activa (BEFORE INSERT), sin EXECUTE para PUBLIC',
  (SELECT count(*) = 3
     FROM pg_trigger t
     JOIN pg_proc f ON f.oid = t.tgfoid
    WHERE NOT t.tgisinternal
      AND NOT has_function_privilege('public', f.oid, 'EXECUTE')
      AND ((t.tgname = 'trg_staff_user_roles_last_owner'
            AND t.tgrelid = 'app.staff_user_roles'::regclass
            AND f.proname = 'guard_last_owner'
            AND (t.tgtype & 2) = 0          -- AFTER
            AND (t.tgtype & 1) = 1          -- FOR EACH ROW
            AND (t.tgtype & 8) = 8          -- DELETE
            AND (t.tgtype & 16) = 16)       -- UPDATE
        OR (t.tgname = 'trg_staff_users_last_owner'
            AND t.tgrelid = 'app.staff_users'::regclass
            AND f.proname = 'guard_last_owner'
            AND (t.tgtype & 2) = 0
            AND (t.tgtype & 16) = 16)
        OR (t.tgname = 'trg_staff_sessions_active_user'
            AND t.tgrelid = 'app.staff_sessions'::regclass
            AND f.proname = 'guard_session_active_user'
            AND (t.tgtype & 2) = 2          -- BEFORE
            AND (t.tgtype & 4) = 4))));     -- INSERT

-- ─────────────────────────────────────────────────────────────────────
-- 303 a 327 ─ Las cuentas de dinero y su ledger (WP-T01, `0057_financial_accounts.sql`,
-- RN-TES-01…07). Cada bloque termina en una excepción y no deja datos.
-- ─────────────────────────────────────────────────────────────────────

-- Una cuenta como dueño de la tabla, con la cuenta contable de su tipo.
CREATE OR REPLACE FUNCTION pg_temp.t01_account(p_type text, p_currency text, p_name text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO app.financial_accounts (tenant_id, name, account_type, currency, chart_account_id)
  SELECT c.tenant_id, p_name, p_type, p_currency::app.currency_code, c.id
    FROM app.chart_of_accounts c
   WHERE c.tenant_id = '11111111-1111-1111-1111-111111111111'
     AND c.code = CASE p_type WHEN 'credit_card' THEN '2.1.04.001' WHEN 'debt' THEN '2.1.05.001'
                              WHEN 'bank' THEN '1.1.01.010' WHEN 'wallet' THEN '1.1.01.030'
                              ELSE '1.1.01.040' END
  RETURNING id INTO STRICT v_id;
  RETURN v_id;
END $$;

-- Un movimiento como dueño de la tabla, en la moneda de la cuenta (USD a 7.300).
CREATE OR REPLACE FUNCTION pg_temp.t01_movement(
  p_account uuid, p_kind text, p_direction text, p_amount bigint,
  p_reverses uuid DEFAULT NULL, p_session uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO app.account_movements
    (tenant_id, account_id, session_id, kind, direction, currency, amount_minor, fx_rate_to_pyg,
     amount_pyg, concept, reverses_movement_id, created_by)
  SELECT a.tenant_id, a.id, p_session, p_kind, p_direction, a.currency, p_amount,
         CASE a.currency WHEN 'PYG' THEN 1 ELSE 7300 END,
         CASE a.currency WHEN 'PYG' THEN p_amount
              ELSE app.round_pyg(p_amount::numeric * 7300 / 100) END,
         'Invariante T01', p_reverses, '22222222-2222-2222-2222-222222222222'
    FROM app.financial_accounts a WHERE a.id = p_account
  RETURNING id INTO STRICT v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.t01_balance(p_account uuid) RETURNS bigint
LANGUAGE sql AS $$ SELECT balance_minor FROM app.account_balances WHERE account_id = p_account $$;

CREATE OR REPLACE FUNCTION pg_temp.t01_cashbox(p_currency text) RETURNS uuid
LANGUAGE sql AS $$
  SELECT id FROM app.financial_accounts
   WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND is_cashbox
     AND currency = p_currency
$$;

-- Ejecuta algo que TIENE que fallar con ese mensaje; deshace el intento.
CREATE OR REPLACE FUNCTION pg_temp.t01_rejects(p_sql text, p_pattern text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_accepted boolean := false;
  v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    v_accepted := true;
    RAISE EXCEPTION 'deshacer';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
  END;
  IF v_accepted THEN
    RAISE EXCEPTION 'FALLO se aceptó: %', p_sql;
  END IF;
  IF v_message NOT LIKE p_pattern THEN
    RAISE EXCEPTION 'FALLO rechazado por otro motivo: %', v_message;
  END IF;
END $$;

-- 303 ─ RN-TES-02: el saldo es Σ movimientos. Con saldo inicial, ajuste y su inverso la vista de
-- deriva está vacía; un saldo tocado a mano aparece en ella.
SELECT pg_temp.expect_fail_like(303, 'Saldo = Σ movimientos, y la deriva se ve',
  $$DO $x$
    DECLARE
      v_account uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 303');
      v_out uuid;
    BEGIN
      PERFORM pg_temp.t01_movement(v_account, 'opening_balance', 'in', 100000);
      v_out := pg_temp.t01_movement(v_account, 'adjustment', 'out', 30000);
      PERFORM pg_temp.t01_movement(v_account, 'reversal', 'in', 30000, v_out);
      IF pg_temp.t01_balance(v_account) <> 100000
         OR EXISTS (SELECT 1 FROM app.v_account_balance_drift) THEN
        RAISE EXCEPTION 'FALLO el saldo es % o hay deriva', pg_temp.t01_balance(v_account);
      END IF;
      UPDATE app.account_balances SET balance_minor = 1 WHERE account_id = v_account;
      IF (SELECT count(*) FROM app.v_account_balance_drift WHERE account_id = v_account) <> 1 THEN
        RAISE EXCEPTION 'FALLO la vista no ve la deriva';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 304 ─ RN-TES-03: la convención de signo, entera. En tarjeta y deuda el saldo es lo que se debe.
SELECT pg_temp.expect_true(304, 'Signo del saldo por tipo de cuenta y sentido (tarjeta y deuda al revés)',
  (SELECT bool_and(app.account_balance_delta(t.tipo, t.sentido, 7) = t.delta)
     FROM (VALUES ('cash', 'in', 7), ('cash', 'out', -7), ('bank', 'in', 7), ('bank', 'out', -7),
                  ('wallet', 'in', 7), ('wallet', 'out', -7), ('other', 'in', 7), ('other', 'out', -7),
                  ('credit_card', 'in', -7), ('credit_card', 'out', 7),
                  ('debt', 'in', -7), ('debt', 'out', 7)) AS t(tipo, sentido, delta)));

-- 305 ─ En una deuda el saldo es lo que se debe: pagar (entrada) lo baja y pagar de más deja saldo
-- a favor (negativo). El saldo inicial puede ser cualquiera de los dos.
SELECT pg_temp.expect_fail_like(305, 'Deuda: saldo = lo que se debe; pagar de más deja saldo a favor',
  $$DO $x$
    DECLARE
      v_debt uuid := pg_temp.t01_account('debt', 'PYG', 'Préstamo 305');
      v_credit uuid := pg_temp.t01_account('credit_card', 'PYG', 'Tarjeta 305');
    BEGIN
      PERFORM pg_temp.t01_movement(v_credit, 'opening_balance', 'in', 900);
      IF pg_temp.t01_balance(v_credit) <> -900 THEN
        RAISE EXCEPTION 'FALLO el saldo inicial a favor es %', pg_temp.t01_balance(v_credit);
      END IF;
      PERFORM pg_temp.t01_movement(v_debt, 'opening_balance', 'out', 500000);
      PERFORM pg_temp.t01_movement(v_debt, 'adjustment', 'in', 200000);
      IF pg_temp.t01_balance(v_debt) <> 300000 THEN
        RAISE EXCEPTION 'FALLO se debe %', pg_temp.t01_balance(v_debt);
      END IF;
      PERFORM pg_temp.t01_movement(v_debt, 'adjustment', 'in', 300001);
      IF pg_temp.t01_balance(v_debt) <> -1 THEN
        RAISE EXCEPTION 'FALLO pagar de más dejó %', pg_temp.t01_balance(v_debt);
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 306 ─ RN-TES-04: la caja no queda negativa, tampoco con dos filas en una sola sentencia que por
-- separado alcanzaban. Las demás cuentas sí pueden (sobregiro).
SELECT pg_temp.expect_fail_like(306, 'La caja no queda negativa; las demás cuentas sí',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(100, 0);
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 306');
    BEGIN
      PERFORM pg_temp.t01_rejects(
        format('INSERT INTO app.account_movements
                  (tenant_id, session_id, direction, currency, amount_minor, fx_rate_to_pyg,
                   amount_pyg, concept, created_by)
                SELECT ''11111111-1111-1111-1111-111111111111'', %L, ''out'', ''PYG'', 60, 1, 60,
                       ''Dos a la vez'', ''22222222-2222-2222-2222-222222222222''
                  FROM generate_series(1, 2)', v_session),
        '%deja negativo el efectivo de la sesión de caja%');
      PERFORM pg_temp.t01_movement(v_bank, 'opening_balance', 'in', 100);
      PERFORM pg_temp.t01_movement(v_bank, 'adjustment', 'out', 160);
      IF pg_temp.t01_balance(v_bank) <> -60 OR EXISTS (SELECT 1 FROM app.v_account_balance_drift) THEN
        RAISE EXCEPTION 'FALLO el sobregiro dejó %', pg_temp.t01_balance(v_bank);
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 307 ─ El ledger de dinero solo se agrega y las cuentas no se borran, tampoco para el dueño.
SELECT pg_temp.expect_fail_like(307, 'Sin UPDATE ni DELETE de movimientos ni DELETE de cuentas',
  $$DO $x$
    DECLARE
      v_account uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 307');
      v_movement uuid;
    BEGIN
      v_movement := pg_temp.t01_movement(v_account, 'opening_balance', 'in', 100);
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.account_movements SET concept = ''x'' WHERE id = %L', v_movement),
        '%append-only%');
      PERFORM pg_temp.t01_rejects(
        format('DELETE FROM app.account_movements WHERE id = %L', v_movement), '%append-only%');
      PERFORM pg_temp.t01_rejects(
        format('DELETE FROM app.financial_accounts WHERE id = %L', v_account), '%append-only%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 308 ─ Un movimiento se anula una sola vez.
SELECT pg_temp.expect_fail_like(308, 'Anular dos veces el mismo movimiento',
  $$DO $x$
    DECLARE
      v_account uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 308');
      v_first uuid;
    BEGIN
      v_first := pg_temp.t01_movement(v_account, 'opening_balance', 'in', 100);
      PERFORM pg_temp.t01_movement(v_account, 'adjustment', 'in', 500);
      PERFORM pg_temp.t01_movement(v_account, 'reversal', 'out', 100, v_first);
      PERFORM pg_temp.t01_movement(v_account, 'reversal', 'out', 100, v_first);
    END $x$
  $$,
  '%account_movements_reversed_once%');

-- 309 ─ El inverso espeja al original: mismo importe, sentido contrario, misma cuenta; y un inverso
-- no se anula.
SELECT pg_temp.expect_fail_like(309, 'El movimiento inverso espeja al original y no se encadena',
  $$DO $x$
    DECLARE
      v_account uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 309');
      v_other uuid := pg_temp.t01_account('wallet', 'PYG', 'Billetera 309');
      v_first uuid;
      v_reversal uuid;
    BEGIN
      v_first := pg_temp.t01_movement(v_account, 'opening_balance', 'in', 100);
      PERFORM pg_temp.t01_movement(v_account, 'adjustment', 'in', 1000);
      PERFORM pg_temp.t01_movement(v_other, 'opening_balance', 'in', 1000);
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''reversal'', ''out'', 99, %L)', v_account, v_first),
        '%tiene que espejar al original%');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''reversal'', ''in'', 100, %L)', v_account, v_first),
        '%tiene que espejar al original%');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''reversal'', ''out'', 100, %L)', v_other, v_first),
        '%no es de la cuenta%');
      v_reversal := pg_temp.t01_movement(v_account, 'reversal', 'out', 100, v_first);
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''reversal'', ''in'', 100, %L)', v_account, v_reversal),
        '%de tipo reversal no se anula%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 310 ─ Un movimiento de caja se anula solo dentro de su sesión abierta: cerrada, el arqueo ya
-- absorbió el error. Control positivo: antes de cerrar, se anula.
SELECT pg_temp.expect_fail_like(310, 'Anular un movimiento de caja después del arqueo',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(100000, 0);
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_ok uuid;
      v_late uuid;
      v_next uuid;
    BEGIN
      v_ok := pg_temp.t01_movement(v_cash, 'regular', 'in', 5000, NULL, v_session);
      PERFORM pg_temp.t01_movement(v_cash, 'reversal', 'out', 5000, v_ok, v_session);
      v_late := pg_temp.t01_movement(v_cash, 'regular', 'in', 7000, NULL, v_session);
      PERFORM pg_temp.c22_close(v_session, 107000, 0, 107000, 0);
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''reversal'', ''out'', 7000, %L, %L)',
               v_cash, v_late, v_session),
        '%está cerrada: no admite movimientos%');
      v_next := pg_temp.c22_session(107000, 0);
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''reversal'', ''out'', 7000, %L, %L)',
               v_cash, v_late, v_next),
        '%solo dentro de su sesión abierta%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 311 ─ RN-TES-05: el saldo de las cuentas de caja es el fondo al abrir, el esperado mientras está
-- abierta y lo contado al cerrar. Las diferencias son filas `cash_opening` y `cash_count`, que no
-- entran en el esperado; en dólares llevan el tipo de cambio declarado al abrir o al cerrar.
SELECT pg_temp.expect_fail_like(311, 'La caja y sus cuentas no divergen: apertura, arqueo y reapertura',
  $$DO $x$
    DECLARE
      v_pyg uuid := pg_temp.t01_cashbox('PYG');
      v_usd uuid := pg_temp.t01_cashbox('USD');
      v_session uuid;
    BEGIN
      v_session := pg_temp.c22_session(100000, 5000);
      IF pg_temp.t01_balance(v_pyg) <> 100000 OR pg_temp.t01_balance(v_usd) <> 5000 THEN
        RAISE EXCEPTION 'FALLO al abrir el saldo no es el fondo';
      END IF;
      PERFORM pg_temp.c22_movement(v_session, 'out', 'PYG', 30000);
      IF pg_temp.t01_balance(v_pyg) <> 70000 THEN
        RAISE EXCEPTION 'FALLO con la caja abierta el saldo no es el esperado';
      END IF;
      PERFORM pg_temp.c22_close(v_session, 70000, 5000, 65000, 5100, 'Diferencias');
      IF pg_temp.t01_balance(v_pyg) <> 65000 OR pg_temp.t01_balance(v_usd) <> 5100 THEN
        RAISE EXCEPTION 'FALLO al cerrar el saldo no es lo contado';
      END IF;
      v_session := pg_temp.c22_session(50000, 5100);
      IF pg_temp.t01_balance(v_pyg) <> 50000 THEN
        RAISE EXCEPTION 'FALLO al reabrir el saldo no es el fondo';
      END IF;
      IF (SELECT string_agg(kind || ':' || direction || ':' || currency || ':' || amount_minor
                            || ':' || COALESCE(amount_pyg::text, '-'), ' '
                            ORDER BY kind, currency, direction, amount_minor)
            FROM app.account_movements WHERE kind IN ('cash_opening', 'cash_count'))
         <> 'cash_count:out:PYG:5000:5000 cash_count:in:USD:100:7300 cash_opening:in:PYG:100000:100000'
            || ' cash_opening:out:PYG:15000:15000 cash_opening:in:USD:5000:365000' THEN
        RAISE EXCEPTION 'FALLO las filas de diferencia son %',
          (SELECT string_agg(kind || ':' || direction || ':' || currency || ':' || amount_minor, ' ')
             FROM app.account_movements WHERE kind IN ('cash_opening', 'cash_count'));
      END IF;
      PERFORM pg_temp.c22_close(v_session, 50000, 5100, 50000, 5100);
      IF EXISTS (SELECT 1 FROM app.v_account_balance_drift) THEN
        RAISE EXCEPTION 'FALLO hay deriva';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 312 ─ Las filas de diferencia solo las escribe la sesión de caja: ni el dueño de la tabla.
SELECT pg_temp.expect_fail_like(312, 'Insertar a mano un ajuste de arqueo',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(0, 0);
    BEGIN
      PERFORM pg_temp.t01_movement(pg_temp.t01_cashbox('PYG'), 'cash_opening', 'in', 1, NULL,
                                   v_session);
    END $x$
  $$,
  '%solo los genera la sesión de caja%');

-- 313 ─ Una cuenta de caja solo se mueve con sesión; las demás no la llevan.
SELECT pg_temp.expect_fail_like(313, 'La sesión de caja es de las cuentas de caja y de ninguna otra',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(1000, 0);
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 313');
    BEGIN
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''adjustment'', ''in'', 1)',
               pg_temp.t01_cashbox('PYG')),
        '%solo se mueve con una sesión de caja abierta%');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''regular'', ''in'', 1, NULL, %L)', v_bank, v_session),
        '%no es de la caja%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 314 ─ RN-TES-07: se archiva con saldo cero y una cuenta archivada no admite movimientos.
SELECT pg_temp.expect_fail_like(314, 'Archivar exige saldo cero y congela la cuenta',
  $$DO $x$
    DECLARE
      v_account uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 314');
      v_archive text;
    BEGIN
      v_archive := format('UPDATE app.financial_accounts SET archived_at = now(),
                             archived_by = ''22222222-2222-2222-2222-222222222222''
                           WHERE id = %L', v_account);
      PERFORM pg_temp.t01_movement(v_account, 'opening_balance', 'in', 100);
      PERFORM pg_temp.t01_rejects(v_archive, '%tiene saldo: no se archiva%');
      PERFORM pg_temp.t01_movement(v_account, 'adjustment', 'out', 100);
      EXECUTE v_archive;
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''adjustment'', ''in'', 1)', v_account),
        '%está archivada%');
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.financial_accounts SET archived_at = archived_at - interval ''1 day''
                 WHERE id = %L', v_account),
        '%no se reescribe%');
      PERFORM pg_temp.b18_actor('owner', 31401);
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.financial_accounts
                   SET archived_by = ''b1800000-0000-0000-0000-000000031401'' WHERE id = %L',
               v_account),
        '%no se reescribe%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 315 ─ Naturaleza y moneda no cambian (cambiarían el sentido de todo el historial) y la caja no se
--       archiva. El tipo dentro de la misma naturaleza sí se corrige.
SELECT pg_temp.expect_fail_like(315, 'Naturaleza y moneda fijas; la cuenta de caja no se archiva',
  $$DO $x$
    DECLARE
      v_account uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 315');
    BEGIN
      UPDATE app.financial_accounts SET account_type = 'wallet' WHERE id = v_account;
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.financial_accounts SET account_type = ''debt'' WHERE id = %L', v_account),
        '%no cambian%');
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.financial_accounts SET currency = ''USD'' WHERE id = %L', v_account),
        '%no cambian%');
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.financial_accounts SET archived_at = now(),
                  archived_by = ''22222222-2222-2222-2222-222222222222'' WHERE id = %L',
               pg_temp.t01_cashbox('PYG')),
        '%financial_account_cashbox_not_archived%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 316 ─ La cuenta contable corresponde: pasivo para tarjeta y deuda, activo para las demás.
SELECT pg_temp.expect_fail_like(316, 'Cuenta contable de la naturaleza equivocada',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 316');
      v_debt uuid := pg_temp.t01_account('debt', 'PYG', 'Deuda 316');
      v_asset uuid;
      v_liability uuid;
    BEGIN
      SELECT chart_account_id INTO v_asset FROM app.financial_accounts WHERE id = v_bank;
      SELECT chart_account_id INTO v_liability FROM app.financial_accounts WHERE id = v_debt;
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.financial_accounts SET chart_account_id = %L WHERE id = %L',
               v_liability, v_bank),
        '%no corresponde a una cuenta de tipo bank%');
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.financial_accounts SET chart_account_id = %L WHERE id = %L',
               v_asset, v_debt),
        '%no corresponde a una cuenta de tipo debt%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 317 ─ El movimiento va en la moneda de la cuenta y, en dólares, con sus cuatro campos.
SELECT pg_temp.expect_fail_like(317, 'Moneda de la cuenta y snapshot en guaraníes obligatorio',
  $$DO $x$
    DECLARE
      v_usd uuid := pg_temp.t01_account('bank', 'USD', 'Banco 317');
      v_sql text := 'INSERT INTO app.account_movements
        (tenant_id, account_id, kind, direction, currency, amount_minor, fx_rate_to_pyg, amount_pyg,
         concept, created_by)
        VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''adjustment'', ''in'', %L, 100, %s, %s,
                ''x'', ''22222222-2222-2222-2222-222222222222'')';
    BEGIN
      PERFORM pg_temp.t01_rejects(format(v_sql, v_usd, 'PYG', '1', '100'), '%en otra moneda%');
      PERFORM pg_temp.t01_rejects(format(v_sql, v_usd, 'USD', 'NULL', '7300'),
                                  '%null value in column "fx_rate_to_pyg"%');
      PERFORM pg_temp.t01_rejects(format(v_sql, v_usd, 'USD', '7300', 'NULL'),
                                  '%null value in column "amount_pyg"%');
      PERFORM pg_temp.t01_rejects(format(v_sql, v_usd, 'USD', '7300', '7301'),
                                  '%account_movement_pyg_snapshot%');
      EXECUTE format(v_sql, v_usd, 'USD', '7300', '7300');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 318 ─ RN-TES-06: cuentas, saldos y extractos son del dueño y el encargado, garantizado por la
-- base. El vendedor y el depósito no leen ninguna fila ni escriben; el encargado lee y no
-- administra.
SELECT pg_temp.expect_fail_like(318, 'Saldos y extractos: dueño y encargado leen; solo el dueño administra',
  $$DO $x$
    DECLARE
      v_account uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 318');
      v_chart uuid;
      v_actor int;
      v_table text;
      v_count bigint;
      v_message text;
    BEGIN
      PERFORM pg_temp.t01_movement(v_account, 'opening_balance', 'in', 100000);
      SELECT chart_account_id INTO v_chart FROM app.financial_accounts WHERE id = v_account;
      PERFORM pg_temp.b18_actor('owner', 31801);
      PERFORM pg_temp.b18_actor('manager', 31802);
      PERFORM pg_temp.b18_actor('vendedor', 31803);
      PERFORM pg_temp.b18_actor('deposito', 31804);
      FOREACH v_table IN ARRAY ARRAY['financial_accounts', 'account_balances', 'account_movements']
      LOOP
        FOREACH v_actor IN ARRAY ARRAY[31801, 31802, 31803, 31804] LOOP
          v_count := pg_temp.b11g_scalar('SELECT count(*) FROM app.' || v_table, v_actor);
          IF (v_actor <= 31802) <> (v_count > 0) THEN
            RAISE EXCEPTION 'FALLO el actor % ve % filas de %', v_actor, v_count, v_table;
          END IF;
        END LOOP;
      END LOOP;
      -- Escribir: una cuenta y un movimiento, sin RETURNING (la forma que no lee).
      FOREACH v_actor IN ARRAY ARRAY[31802, 31803, 31804] LOOP
        FOREACH v_table IN ARRAY ARRAY[
          format('INSERT INTO app.financial_accounts (tenant_id, name, account_type, currency, chart_account_id)
                  VALUES (''11111111-1111-1111-1111-111111111111'', ''Ajena'', ''bank'', ''PYG'', %L)', v_chart),
          format('INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                    amount_minor, fx_rate_to_pyg, amount_pyg, concept)
                  VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''adjustment'', ''out'', ''PYG'',
                          99999999, 1, 99999999, ''Ajeno'')', v_account)
        ] LOOP
          BEGIN
            PERFORM pg_temp.b11g_ctx(v_actor);
            EXECUTE v_table;
            RAISE EXCEPTION 'FALLO el actor % escribió', v_actor;
          EXCEPTION WHEN insufficient_privilege THEN
            GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
            IF v_message LIKE '%negativo%' THEN
              RAISE EXCEPTION 'FALLO el actor % se enteró del saldo: %', v_actor, v_message;
            END IF;
          END;
          RESET ROLE;
        END LOOP;
      END LOOP;
      -- Control positivo: el dueño sí.
      PERFORM pg_temp.b11g_ctx(31801);
      INSERT INTO app.financial_accounts (tenant_id, name, account_type, currency, chart_account_id)
      VALUES ('11111111-1111-1111-1111-111111111111', 'Del dueño', 'bank', 'PYG', v_chart);
      INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
        amount_minor, fx_rate_to_pyg, amount_pyg, concept)
      VALUES ('11111111-1111-1111-1111-111111111111', v_account, 'adjustment', 'out', 'PYG',
              1000, 1, 1000, 'Del dueño');
      RESET ROLE;
      IF pg_temp.t01_balance(v_account) <> 99000 THEN
        RAISE EXCEPTION 'FALLO el ajuste del dueño no movió el saldo';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 319 ─ La forma: sin políticas FOR ALL ni de lectura abiertas en las tres tablas, sin privilegios
-- de más para `joda_api` y, en los roles sembrados, `accounting.account:read` solo en dueño y
-- encargado y `:write` solo en el dueño. El nombre lista las culpables.
WITH abiertas AS (
  SELECT c.relname || '.' || p.polname AS descripcion
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relnamespace = 'app'::regnamespace
     AND c.relname IN ('financial_accounts', 'account_balances', 'account_movements')
     AND p.polpermissive
     AND (p.polcmd = '*'
          OR (p.polcmd = 'r' AND COALESCE(pg_get_expr(p.polqual, p.polrelid), 'true') = 'true'))
), privilegios AS (
  SELECT t.tabla || ':' || t.priv AS descripcion
    FROM (VALUES ('account_balances', 'INSERT'), ('account_balances', 'UPDATE'),
                 ('account_balances', 'DELETE'), ('financial_accounts', 'DELETE'),
                 ('account_movements', 'UPDATE'), ('account_movements', 'DELETE'),
                 ('cash_movements', 'INSERT')) AS t(tabla, priv)
   WHERE has_table_privilege('joda_api', 'app.' || t.tabla, t.priv)
), permisos AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ') ' || x.permiso AS descripcion
    FROM app.roles r
   CROSS JOIN (VALUES ('accounting.account:read', ARRAY['owner', 'manager']),
                      ('accounting.account:write', ARRAY['owner'])) AS x(permiso, roles)
   WHERE r.is_system
     AND (r.code = ANY (x.roles))
         <> EXISTS (SELECT 1 FROM app.role_permissions rp
                     WHERE rp.role_id = r.id AND rp.permission_code = x.permiso)
)
SELECT pg_temp.expect_true(319,
  'Cuentas: sin políticas abiertas ni privilegios de más, y los permisos en los roles que toca'
    || COALESCE(' — abiertas: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM abiertas), '')
    || COALESCE(' — privilegios: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM privilegios), '')
    || COALESCE(' — roles: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM permisos), ''),
  NOT EXISTS (SELECT 1 FROM abiertas) AND NOT EXISTS (SELECT 1 FROM privilegios)
  AND NOT EXISTS (SELECT 1 FROM permisos)
  AND EXISTS (SELECT 1 FROM app.roles WHERE is_system AND code = 'owner'));

-- 320 ─ La lista para cobrar (WP-T04): el vendedor ve las cuentas donde se puede cobrar, sin
-- tarjeta, deuda ni archivadas, y el depósito ninguna. Sus columnas las fija el invariante 277.
SELECT pg_temp.expect_fail_like(320, 'Lista de cuentas para cobrar, sin saldos',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 320');
      v_old uuid := pg_temp.t01_account('wallet', 'PYG', 'Vieja 320');
      v_names text;
      v_count bigint;
    BEGIN
      PERFORM pg_temp.t01_account('credit_card', 'PYG', 'Tarjeta 320');
      PERFORM pg_temp.t01_account('debt', 'PYG', 'Deuda 320');
      UPDATE app.financial_accounts
         SET archived_at = now(), archived_by = '22222222-2222-2222-2222-222222222222'
       WHERE id = v_old;
      PERFORM pg_temp.b18_actor('vendedor', 32001);
      PERFORM pg_temp.b18_actor('deposito', 32002);
      PERFORM pg_temp.b11g_ctx(32001);
      SELECT string_agg(name, ', ' ORDER BY name) INTO v_names FROM app.list_collection_accounts();
      RESET ROLE;
      IF v_names IS DISTINCT FROM 'Banco 320, Caja (dólares), Caja (guaraníes)' THEN
        RAISE EXCEPTION 'FALLO el vendedor ve %', v_names;
      END IF;
      PERFORM pg_temp.b11g_ctx(32002);
      SELECT count(*) INTO v_count FROM app.list_collection_accounts();
      RESET ROLE;
      IF v_count <> 0 THEN
        RAISE EXCEPTION 'FALLO el depósito ve % cuentas', v_count;
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 321 ─ `cash_movements` quedó congelada: ni el dueño de la tabla le agrega filas, así que no hay
-- un segundo libro que llenar.
SELECT pg_temp.expect_fail_like(321, 'INSERT en la tabla retirada cash_movements',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(0, 0);
    BEGIN
      INSERT INTO app.cash_movements (tenant_id, session_id, direction, currency, amount_minor,
                                      fx_rate_to_pyg, amount_pyg, concept, created_by)
      VALUES ('11111111-1111-1111-1111-111111111111', v_session, 'in', 'PYG', 1, 1, 1, 'Vieja',
              '22222222-2222-2222-2222-222222222222');
    END $x$
  $$,
  '%cash_movements está retirada%');

-- 322 ─ Cada tenant con plan de cuentas tiene sus dos cuentas de caja, una por moneda, de efectivo
-- y ligadas a «Caja en guaraníes» y «Caja en dólares».
SELECT pg_temp.expect_true(322, 'La caja es dos cuentas de efectivo ligadas a su cuenta contable',
  (SELECT count(*) FROM app.financial_accounts a
     JOIN app.chart_of_accounts c ON c.id = a.chart_account_id
    WHERE a.tenant_id = '11111111-1111-1111-1111-111111111111' AND a.is_cashbox
      AND a.account_type = 'cash'
      AND (a.currency, c.code) IN (('PYG', '1.1.01.001'), ('USD', '1.1.01.002'))) = 2);

-- Un rol a medida del tenant real, con exactamente esos permisos.
CREATE OR REPLACE FUNCTION pg_temp.t01_role(p_n int, p_code text, p_permissions text[])
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_role uuid := ('70100000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
BEGIN
  INSERT INTO app.roles (id, tenant_id, code, name)
  VALUES (v_role, '11111111-1111-1111-1111-111111111111', p_code, p_code);
  INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
  SELECT '11111111-1111-1111-1111-111111111111', v_role, unnest(p_permissions);
  PERFORM pg_temp.b18_actor(p_code, p_n);
END $$;

-- 323 ─ Anular un movimiento de caja pide además el permiso de caja, en el guarda y en la política
-- (se prueba la política sola con el guarda apagado). Control positivo: ese rol sí anula fuera de
-- la caja y el dueño anula el de la caja.
SELECT pg_temp.expect_fail_like(323, 'Sin permiso de caja no se anula un movimiento de caja',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(1000, 0);
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 323');
      v_out uuid;
      v_bank_out uuid;
      v_sql text;
      v_message text;
      v_guard boolean;
    BEGIN
      v_out := pg_temp.t01_movement(v_cash, 'regular', 'out', 400, NULL, v_session);
      v_bank_out := pg_temp.t01_movement(v_bank, 'adjustment', 'out', 50);
      PERFORM pg_temp.t01_role(32301, 't01-sin-caja', ARRAY[
        'accounting.account:read', 'accounting.account:write', 'accounting.journal:read']);
      PERFORM pg_temp.b18_actor('owner', 32302);
      v_sql := format(
        'INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction,
            currency, amount_minor, fx_rate_to_pyg, amount_pyg, concept, reverses_movement_id)
          VALUES (''11111111-1111-1111-1111-111111111111'', %L, %L, ''reversal'', ''in'', ''PYG'',
                  400, 1, 400, ''Inverso'', %L)', v_cash, v_session, v_out);
      FOREACH v_guard IN ARRAY ARRAY[true, false] LOOP
        IF NOT v_guard THEN
          ALTER TABLE app.account_movements DISABLE TRIGGER trg_account_movement_guard;
        END IF;
        BEGIN
          PERFORM pg_temp.b11g_ctx(32301);
          EXECUTE v_sql;
          RAISE EXCEPTION 'FALLO anuló la caja sin permiso (guarda=%)', v_guard;
        EXCEPTION WHEN insufficient_privilege THEN
          GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
          IF v_message NOT LIKE (CASE WHEN v_guard THEN 'Sin permiso para escribir en la caja'
                                      ELSE '%row-level security%' END) THEN
            RAISE EXCEPTION 'FALLO rechazado por otro motivo: %', v_message;
          END IF;
        END;
        RESET ROLE;
      END LOOP;
      ALTER TABLE app.account_movements ENABLE TRIGGER trg_account_movement_guard;
      PERFORM pg_temp.b11g_ctx(32301);
      INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
        amount_minor, fx_rate_to_pyg, amount_pyg, concept, reverses_movement_id)
      VALUES ('11111111-1111-1111-1111-111111111111', v_bank, 'reversal', 'in', 'PYG', 50, 1, 50,
              'Fuera de la caja', v_bank_out);
      RESET ROLE;
      PERFORM pg_temp.b11g_ctx(32302);
      EXECUTE v_sql;
      RESET ROLE;
      IF pg_temp.t01_balance(v_cash) <> 1000 THEN
        RAISE EXCEPTION 'FALLO el inverso del dueño dejó %', pg_temp.t01_balance(v_cash);
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 324 ─ Abrir con un fondo distinto del saldo exige nota, y una diferencia en dólares exige el tipo
-- de cambio, al abrir y al cerrar. Sin diferencia no se pide nada.
SELECT pg_temp.expect_fail_like(324, 'Caja: nota de apertura y tipo de cambio de la diferencia',
  $$DO $x$
    DECLARE
      v_open text := 'INSERT INTO app.cash_sessions (tenant_id, opening_pyg, opening_usd_minor,
          opened_by, opening_note, opening_fx_rate_to_pyg)
        VALUES (''11111111-1111-1111-1111-111111111111'', %s, %s,
                ''22222222-2222-2222-2222-222222222222'', %s, %s)';
      v_session uuid;
    BEGIN
      PERFORM pg_temp.t01_rejects(format(v_open, 100, 0, 'NULL', 'NULL'), '%la nota es obligatoria%');
      PERFORM pg_temp.t01_rejects(format(v_open, 0, 500, '''Fondo''', 'NULL'),
                                  '%exige el tipo de cambio%');
      EXECUTE format(v_open, 0, 0, 'NULL', 'NULL');
      SELECT id INTO STRICT v_session FROM app.cash_sessions WHERE status = 'open';
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.cash_sessions
                   SET status = ''closed'', closed_at = now(),
                       closed_by = ''22222222-2222-2222-2222-222222222222'',
                       expected_pyg = 0, expected_usd_minor = 0, counted_pyg = 0,
                       counted_usd_minor = 100, closing_note = ''Sobra'' WHERE id = %L', v_session),
        '%exige el tipo de cambio%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 325 ─ La lista para cobrar es del tenant de la sesión: es SECURITY DEFINER y su filtro es el único
-- aislamiento. La cuenta de otro tenant no aparece.
SELECT pg_temp.expect_fail_like(325, 'Lista para cobrar: sin cuentas de otro tenant',
  $$DO $x$
    DECLARE
      v_other uuid := pg_temp.c24_tenant(325);
      v_names text;
    BEGIN
      WITH chart AS (
        INSERT INTO app.chart_of_accounts (tenant_id, code, name, account_type, is_postable)
        VALUES (v_other, '1.1.01.010', 'Banco', 'asset', true) RETURNING id)
      INSERT INTO app.financial_accounts (tenant_id, name, account_type, currency, chart_account_id)
      SELECT v_other, 'Banco ajeno 325', 'bank', 'PYG', id FROM chart;
      PERFORM pg_temp.t01_account('bank', 'PYG', 'Banco propio 325');
      PERFORM pg_temp.b18_actor('vendedor', 32501);
      PERFORM pg_temp.b11g_ctx(32501);
      SELECT string_agg(name, ', ') INTO v_names FROM app.list_collection_accounts()
       WHERE name LIKE '%325';
      RESET ROLE;
      IF v_names IS DISTINCT FROM 'Banco propio 325' THEN
        RAISE EXCEPTION 'FALLO el vendedor ve %', v_names;
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 326 ─ Quien solo maneja la caja lee los movimientos de sus sesiones y ninguno de otra cuenta.
SELECT pg_temp.expect_fail_like(326, 'El permiso de caja no abre el extracto de las demás cuentas',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(1000, 0);
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 326');
    BEGIN
      PERFORM pg_temp.t01_movement(v_bank, 'opening_balance', 'in', 100);
      PERFORM pg_temp.t01_role(32601, 't01-solo-caja', ARRAY['accounting.cashbox:read']);
      IF pg_temp.b11g_scalar(
           'SELECT count(*) FROM app.account_movements WHERE session_id IS NOT NULL', 32601) <> 1
         OR pg_temp.b11g_scalar(
           'SELECT count(*) FROM app.account_movements WHERE session_id IS NULL', 32601) <> 0 THEN
        RAISE EXCEPTION 'FALLO el rol de caja ve movimientos de otras cuentas o no ve los suyos';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 327 ─ Sin las dos cuentas de la caja el arqueo no se cierra (fallaría en silencio el ledger).
SELECT pg_temp.expect_fail_like(327, 'Cerrar sin las dos cuentas de caja falla cerrado',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(0, 0);
    BEGIN
      SET LOCAL session_replication_role = replica;
      UPDATE app.financial_accounts SET is_cashbox = false
       WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND is_cashbox AND currency = 'USD';
      SET LOCAL session_replication_role = origin;
      PERFORM pg_temp.c22_close(v_session, 0, 0, 0, 0);
    END $x$
  $$,
  '%no tiene las dos cuentas de la caja%');

-- ─────────────────────────────────────────────────────────────────────
-- 328 a 336 ─ Las categorías de los movimientos (WP-T02, `0058_movement_categories.sql`,
-- RN-TES-08). Cada bloque termina en una excepción y no deja datos.
-- ─────────────────────────────────────────────────────────────────────

-- La categoría del sistema de un tenant (por defecto, el del smoke) por su código.
CREATE OR REPLACE FUNCTION pg_temp.t02_cat(
  p_code text, p_tenant uuid DEFAULT '11111111-1111-1111-1111-111111111111'
) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM app.movement_categories WHERE tenant_id = p_tenant AND system_code = p_code
$$;

-- El código de la categoría de un movimiento.
CREATE OR REPLACE FUNCTION pg_temp.t02_code(p_movement uuid) RETURNS text LANGUAGE sql AS $$
  SELECT c.system_code FROM app.account_movements m
    JOIN app.movement_categories c ON c.id = m.category_id WHERE m.id = p_movement
$$;

-- Un movimiento como dueño de la tabla, con la categoría del sistema que se le indique.
CREATE OR REPLACE FUNCTION pg_temp.t02_movement(
  p_account uuid, p_kind text, p_direction text, p_amount bigint, p_code text,
  p_reverses uuid DEFAULT NULL, p_session uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO app.account_movements
    (tenant_id, account_id, session_id, kind, direction, currency, amount_minor, fx_rate_to_pyg,
     amount_pyg, concept, reverses_movement_id, category_id, created_by)
  SELECT a.tenant_id, a.id, p_session, p_kind, p_direction, a.currency, p_amount, 1, p_amount,
         'Invariante T02', p_reverses, pg_temp.t02_cat(p_code),
         '22222222-2222-2222-2222-222222222222'
    FROM app.financial_accounts a WHERE a.id = p_account
  RETURNING id INTO STRICT v_id;
  RETURN v_id;
END $$;

-- Corre `p_sql` como `joda_api` con el contexto del actor `p_actor` y dice cómo terminó:
-- «ok <filas>» o «error <SQLSTATE>». Deja el rol como estaba.
CREATE OR REPLACE FUNCTION pg_temp.t02_as(p_actor int, p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_rows bigint;
  v_result text;
BEGIN
  BEGIN
    PERFORM pg_temp.b11g_ctx(p_actor);
    EXECUTE p_sql;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_result := 'ok ' || v_rows;
  EXCEPTION WHEN others THEN
    v_result := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v_result;
END $$;

-- 328 ─ RN-TES-08: cada tenant tiene las quince categorías del sistema con su sentido; sembrar de
-- nuevo no duplica; y si el negocio ya usó un nombre, el sistema conserva su categoría con otro.
SELECT pg_temp.expect_fail_like(328, 'Las categorías del sistema, idempotentes y sin quedarse sin una',
  $$DO $x$
    DECLARE
      v_other uuid := pg_temp.c24_tenant(328);
      v_names text;
    BEGIN
      IF (SELECT string_agg(system_code || ':' || COALESCE(direction, '-'), ' ' ORDER BY system_code)
            FROM app.movement_categories
           WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND system_code IS NOT NULL)
         <> 'balance:- deposit:in deposit_refund:out fees:out other_expense:out other_income:in packaging:out personal_return:in '
            || 'personal_withdrawal:out restock:out sale:in sale_refund:out services:out shipping:out '
            || 'supplies:out' THEN
        RAISE EXCEPTION 'FALLO las categorías del sistema son otras';
      END IF;
      INSERT INTO app.movement_categories (tenant_id, name, direction)
      VALUES (v_other, 'venta', 'out');
      PERFORM app.ensure_movement_categories(v_other);
      PERFORM app.ensure_movement_categories(v_other);
      IF (SELECT count(*) FROM app.movement_categories
           WHERE tenant_id = v_other AND system_code IS NOT NULL) <> 15
         OR (SELECT count(*) FROM app.movement_categories WHERE tenant_id = v_other) <> 16
         OR pg_temp.t02_cat('sale', v_other) IS NULL THEN
        RAISE EXCEPTION 'FALLO sembrar dos veces duplicó o dejó al sistema sin Venta';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 329 ─ RN-TES-08: lo que nadie elige va solo a su categoría: el saldo inicial, los ajustes y las
-- diferencias de apertura y de arqueo, a «Saldos y ajustes»; una entrada o salida de caja sin
-- categoría, a «Otro ingreso» u «Otro egreso».
SELECT pg_temp.expect_fail_like(329, 'Categoría por defecto de los movimientos del sistema',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 329');
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_session uuid;
    BEGIN
      IF pg_temp.t02_code(pg_temp.t01_movement(v_bank, 'opening_balance', 'in', 100)) <> 'balance'
         OR pg_temp.t02_code(pg_temp.t01_movement(v_bank, 'adjustment', 'out', 10)) <> 'balance' THEN
        RAISE EXCEPTION 'FALLO el saldo inicial o el ajuste no van a Saldos y ajustes';
      END IF;
      v_session := pg_temp.c22_session(1000, 0);
      IF pg_temp.t02_code(pg_temp.t01_movement(v_cash, 'regular', 'in', 50, NULL, v_session))
           <> 'other_income'
         OR pg_temp.t02_code(pg_temp.t01_movement(v_cash, 'regular', 'out', 20, NULL, v_session))
           <> 'other_expense' THEN
        RAISE EXCEPTION 'FALLO la caja sin categoría no va a Otro ingreso u Otro egreso';
      END IF;
      PERFORM pg_temp.c22_close(v_session, 1030, 0, 1000, 0, 'Faltan 30');
      IF (SELECT string_agg(m.kind || ':' || c.system_code, ' ' ORDER BY m.kind)
            FROM app.account_movements m JOIN app.movement_categories c ON c.id = m.category_id
           WHERE m.session_id = v_session AND m.kind IN ('cash_opening', 'cash_count'))
         <> 'cash_count:balance cash_opening:balance' THEN
        RAISE EXCEPTION 'FALLO las diferencias de caja no van a Saldos y ajustes';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 330 ─ RN-TES-08: el inverso lleva SIEMPRE la categoría del original (un reporte por categoría
-- netea) y no se puede elegir otra; todo movimiento que nadie categoriza solo la tiene que traer.
SELECT pg_temp.expect_fail_like(330, 'El inverso copia la categoría y todo movimiento lleva una',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 330');
      v_first uuid;
      v_reversal uuid;
    BEGIN
      PERFORM pg_temp.t02_movement(v_bank, 'adjustment', 'in', 1000, 'balance');
      v_first := pg_temp.t02_movement(v_bank, 'regular', 'out', 100, 'personal_withdrawal');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t02_movement(%L, ''reversal'', ''in'', 100, ''sale'', %L)',
               v_bank, v_first),
        '%lleva la categoría del original%');
      v_reversal := pg_temp.t01_movement(v_bank, 'reversal', 'in', 100, v_first);
      IF pg_temp.t02_code(v_reversal) <> 'personal_withdrawal' THEN
        RAISE EXCEPTION 'FALLO el inverso quedó en %', pg_temp.t02_code(v_reversal);
      END IF;
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''regular'', ''out'', 5)', v_bank),
        '%account_movement_has_category%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 331 ─ RN-TES-08: la categoría de un movimiento es del tenant, del sentido del movimiento y
-- está activa; «Saldos y ajustes» es solo de los movimientos del sistema, y a ellos nadie les
-- pone otra. Anular un movimiento de una categoría desactivada sí se puede.
SELECT pg_temp.expect_fail_like(331, 'Elegir la categoría de un movimiento',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 331');
      v_other uuid := pg_temp.c24_tenant(331);
      v_original uuid;
    BEGIN
      PERFORM pg_temp.t02_movement(v_bank, 'adjustment', 'in', 1000, 'balance');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t02_movement(%L, ''regular'', ''in'', 1, ''personal_withdrawal'')', v_bank),
        '%es del sentido contrario%');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t02_movement(%L, ''regular'', ''in'', 1, ''balance'')', v_bank),
        '%no corresponde a un movimiento de tipo regular%');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t02_movement(%L, ''adjustment'', ''in'', 1, ''other_income'')', v_bank),
        '%no corresponde a un movimiento de tipo adjustment%');
      PERFORM app.ensure_movement_categories(v_other);
      PERFORM pg_temp.t01_rejects(
        format('INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                  amount_minor, fx_rate_to_pyg, amount_pyg, concept, category_id, created_by)
                SELECT tenant_id, id, ''regular'', ''out'', ''PYG'', 1, 1, 1, ''Ajena'', %L,
                       ''22222222-2222-2222-2222-222222222222''
                  FROM app.financial_accounts WHERE id = %L',
               pg_temp.t02_cat('other_expense', v_other), v_bank),
        '%no existe en el tenant del movimiento%');
      v_original := pg_temp.t02_movement(v_bank, 'regular', 'out', 100, 'services');
      UPDATE app.movement_categories SET deactivated_at = now(),
             deactivated_by = '22222222-2222-2222-2222-222222222222'
       WHERE id = pg_temp.t02_cat('services');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t02_movement(%L, ''regular'', ''out'', 1, ''services'')', v_bank),
        '%está desactivada%');
      IF pg_temp.t02_code(pg_temp.t01_movement(v_bank, 'reversal', 'in', 100, v_original))
         <> 'services' THEN
        RAISE EXCEPTION 'FALLO no se pudo anular un movimiento de una categoría desactivada';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 332 ─ RN-TES-08: las categorías. Las que escribe el sistema no se desactivan; el sentido, el
-- código y el origen no cambian; el nombre es único sin importar mayúsculas; no se borran; se
-- renombran; y desactivar se firma con el usuario de la sesión.
SELECT pg_temp.expect_fail_like(332, 'Reglas de la fila de una categoría',
  $$DO $x$
    DECLARE
      v_custom uuid;
      v_stamp text := ' SET deactivated_at = now(),
                          deactivated_by = ''22222222-2222-2222-2222-222222222222'' ';
    BEGIN
      INSERT INTO app.movement_categories (tenant_id, name, direction)
      VALUES ('11111111-1111-1111-1111-111111111111', 'Alquiler 332', 'out')
      RETURNING id INTO v_custom;
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.movement_categories %s WHERE id = %L', v_stamp, pg_temp.t02_cat('sale')),
        '%movement_category_protected_stays_active%');
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.movement_categories SET direction = ''in'' WHERE id = %L', v_custom),
        '%no cambian%');
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.movement_categories SET system_code = ''sale'' WHERE id = %L', v_custom),
        '%no cambian%');
      PERFORM pg_temp.t01_rejects(
        'INSERT INTO app.movement_categories (tenant_id, name, direction)
         VALUES (''11111111-1111-1111-1111-111111111111'', ''  ALQUILER 332 '', ''out'')',
        '%movement_categories_name%');
      PERFORM pg_temp.t01_rejects(
        'INSERT INTO app.movement_categories (tenant_id, name, direction, system_code)
         VALUES (''11111111-1111-1111-1111-111111111111'', ''Otra venta'', ''in'', ''sale'')',
        '%movement_categories_system_code%');
      PERFORM pg_temp.t01_rejects(
        'INSERT INTO app.movement_categories (tenant_id, name, direction, system_code)
         VALUES (''11111111-1111-1111-1111-111111111111'', ''Saldos 2'', ''in'', ''balance'')',
        '%movement_category_both_ways_is_balance%');
      PERFORM pg_temp.t01_rejects(
        format('DELETE FROM app.movement_categories WHERE id = %L', v_custom), '%append-only%');
      UPDATE app.movement_categories SET name = 'Retiro de socios'
       WHERE id = pg_temp.t02_cat('personal_withdrawal');
      EXECUTE format('UPDATE app.movement_categories %s WHERE id = %L', v_stamp, v_custom);
      PERFORM pg_temp.b18_actor('owner', 33201);
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.movement_categories SET deactivated_by = %L WHERE id = %L',
               'b1800000-0000-0000-0000-000000033201', v_custom),
        '%no se reescribe%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 333 ─ RN-TES-08, quién ve y quién administra, como `joda_api`: el dueño lee y escribe; el
-- encargado lee y no escribe (el UPDATE no toca ninguna fila); quien solo maneja la caja lee; el vendedor no lee ni escribe (el
-- UPDATE no toca ninguna fila); y un rol que escribe sin leer, tampoco escribe.
SELECT pg_temp.expect_fail_like(333, 'Categorías: quién las ve y quién las administra',
  $$DO $x$
    DECLARE
      v_insert text := 'INSERT INTO app.movement_categories (tenant_id, name, direction)
        VALUES (''11111111-1111-1111-1111-111111111111'', ''Nueva 333'', ''out'')';
      v_rename text := 'UPDATE app.movement_categories SET name = name || ''.'' WHERE system_code = ''fees''';
      v_insert_system text := 'INSERT INTO app.movement_categories (tenant_id, name, direction, system_code)
        VALUES (''11111111-1111-1111-1111-111111111111'', ''Nueva 333'', ''out'', ''supplies'')';
      -- Sin WHERE y sin leer columnas, el UPDATE no consulta la política de lectura, solo la de escritura.
      v_rename_all text := 'UPDATE app.movement_categories SET name = gen_random_uuid()::text';
      v_stamp text := 'UPDATE app.movement_categories SET deactivated_at = now(), deactivated_by = %L
        WHERE name = ''Nueva 333''';
    BEGIN
      PERFORM pg_temp.b18_actor('owner', 33301);
      PERFORM pg_temp.b18_actor('manager', 33302);
      PERFORM pg_temp.b18_actor('vendedor', 33303);
      PERFORM pg_temp.t01_role(33304, 't02-solo-caja', ARRAY['accounting.cashbox:read']);
      PERFORM pg_temp.t01_role(33305, 't02-escribe-sin-leer', ARRAY['accounting.account:write']);
      IF pg_temp.t02_as(33301, v_insert) <> 'ok 1' OR pg_temp.t02_as(33301, v_rename) <> 'ok 1' THEN
        RAISE EXCEPTION 'FALLO el dueño no administra las categorías';
      END IF;
      -- Desactivar se firma con el usuario de la sesión: a nombre de otro, no.
      IF pg_temp.t02_as(33301, format(v_stamp, 'b1800000-0000-0000-0000-000000033302')) <> 'error 23514'
         OR pg_temp.t02_as(33301, format(v_stamp, 'b1800000-0000-0000-0000-000000033301')) <> 'ok 1' THEN
        RAISE EXCEPTION 'FALLO la desactivación a nombre de otro: % %',
          pg_temp.t02_as(33301, format(v_stamp, 'b1800000-0000-0000-0000-000000033302')),
          pg_temp.t02_as(33301, format(v_stamp, 'b1800000-0000-0000-0000-000000033301'));
      END IF;
      IF pg_temp.t02_as(33302, v_insert) <> 'error 42501'
         OR pg_temp.t02_as(33302, v_rename) <> 'ok 0'
         OR pg_temp.t02_as(33303, v_insert) <> 'error 42501'
         OR pg_temp.t02_as(33303, v_rename) <> 'ok 0'
         OR pg_temp.t02_as(33305, v_insert) <> 'error 42501'
         OR pg_temp.t02_as(33305, v_rename) <> 'ok 0'
         OR pg_temp.t02_as(33305, v_rename_all) <> 'ok 0'
         OR pg_temp.t02_as(33302, v_rename_all) <> 'ok 0' THEN
        RAISE EXCEPTION 'FALLO escribe quien no debe: % % % % % %',
          pg_temp.t02_as(33302, v_insert), pg_temp.t02_as(33302, v_rename),
          pg_temp.t02_as(33303, v_insert), pg_temp.t02_as(33303, v_rename),
          pg_temp.t02_as(33305, v_insert), pg_temp.t02_as(33305, v_rename);
      END IF;
      IF pg_temp.b11g_scalar('SELECT count(*) FROM app.movement_categories', 33301) < 13
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.movement_categories', 33302) < 13
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.movement_categories', 33304) < 13
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.movement_categories', 33303) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.movement_categories', 33305) <> 0 THEN
        RAISE EXCEPTION 'FALLO quién lee las categorías';
      END IF;
      -- Las del sistema no las crea nadie desde la API, aunque la política lo dejara pasar: lo frena
      -- el guarda (se reemplaza la política de INSERT para probarlo solo).
      DROP POLICY movement_categories_insert ON app.movement_categories;
      CREATE POLICY movement_categories_insert ON app.movement_categories
        FOR INSERT WITH CHECK (true);
      IF pg_temp.t02_as(33301, v_insert_system) <> 'error 42501' THEN
        RAISE EXCEPTION 'FALLO el guarda deja crear una categoría del sistema: %',
          pg_temp.t02_as(33301, v_insert_system);
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 334 ─ Las POLÍTICAS solas, con el guarda apagado: el vendedor y el encargado no escriben, un
-- rol que escribe sin leer tampoco (ni con un UPDATE sin WHERE), ni el dueño una categoría del
-- sistema, a nombre de otro o de otro tenant, y la
-- política restrictiva aísla por tenant.
SELECT pg_temp.expect_fail_like(334, 'Políticas de las categorías, sin el guarda',
  $$DO $x$
    DECLARE
      v_other uuid := pg_temp.c24_tenant(334);
      v_insert text := 'INSERT INTO app.movement_categories (tenant_id, name, direction%s)
        VALUES (%L, ''Nueva 334'', ''out''%s)';
      v_mine uuid := '11111111-1111-1111-1111-111111111111';
      v_rename text := 'UPDATE app.movement_categories SET name = name || ''.'' WHERE tenant_id = %L';
    BEGIN
      PERFORM app.ensure_movement_categories(v_other);
      PERFORM pg_temp.b18_actor('owner', 33401);
      PERFORM pg_temp.b18_actor('manager', 33402);
      PERFORM pg_temp.b18_actor('vendedor', 33403);
      PERFORM pg_temp.t01_role(33404, 't02-escribe-sin-leer', ARRAY['accounting.account:write']);
      ALTER TABLE app.movement_categories DISABLE TRIGGER trg_movement_category_guard;
      IF pg_temp.t02_as(33401, format(v_insert, '', v_mine, '')) <> 'ok 1'
         OR pg_temp.t02_as(33402, format(v_insert, '', v_mine, '')) <> 'error 42501'
         OR pg_temp.t02_as(33403, format(v_insert, '', v_mine, '')) <> 'error 42501'
         OR pg_temp.t02_as(33404, format(v_insert, '', v_mine, '')) <> 'error 42501'
         OR pg_temp.t02_as(33401, format(v_insert, ', system_code', v_mine, ', ''supplies''')) <> 'error 42501'
         OR pg_temp.t02_as(33401, format(v_insert, ', created_by', v_mine,
              ', ''b1800000-0000-0000-0000-000000033402''')) <> 'error 42501'
         OR pg_temp.t02_as(33401, format(v_insert, '', v_other, '')) <> 'error 42501' THEN
        RAISE EXCEPTION 'FALLO una política de INSERT deja pasar a quien no debe';
      END IF;
      IF pg_temp.t02_as(33401, format(v_rename, v_mine)) <> 'ok 16'
         OR pg_temp.t02_as(33401, format(v_rename, v_other)) <> 'ok 0'
         OR pg_temp.t02_as(33402, format(v_rename, v_mine)) <> 'ok 0'
         OR pg_temp.t02_as(33403, format(v_rename, v_mine)) <> 'ok 0'
         OR pg_temp.t02_as(33404, format(v_rename, v_mine)) <> 'ok 0'
         -- Sin WHERE el UPDATE no pasa por la política de lectura: la de escritura lo cubre sola.
         OR pg_temp.t02_as(33404, 'UPDATE app.movement_categories SET name = gen_random_uuid()::text') <> 'ok 0'
         OR pg_temp.t02_as(33402, 'UPDATE app.movement_categories SET name = gen_random_uuid()::text') <> 'ok 0' THEN
        RAISE EXCEPTION 'FALLO una política de UPDATE deja pasar a quien no debe: % % % % %',
          pg_temp.t02_as(33401, format(v_rename, v_mine)), pg_temp.t02_as(33401, format(v_rename, v_other)),
          pg_temp.t02_as(33402, format(v_rename, v_mine)), pg_temp.t02_as(33403, format(v_rename, v_mine)),
          pg_temp.t02_as(33404, format(v_rename, v_mine));
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 335 ─ El ledger sigue sin UPDATE después de 0058 (la migración apagó el guarda solo para
-- completar la columna): el guarda está encendido y la categoría de un movimiento no se reescribe.
SELECT pg_temp.expect_fail_like(335, 'La categoría de un movimiento no se reescribe',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 335');
      v_movement uuid := pg_temp.t01_movement(v_bank, 'opening_balance', 'in', 100);
    BEGIN
      IF (SELECT tgenabled FROM pg_trigger
           WHERE tgname = 'trg_account_movements_immutable'
             AND tgrelid = 'app.account_movements'::regclass) <> 'O' THEN
        RAISE EXCEPTION 'FALLO el guarda de solo agregar está apagado';
      END IF;
      PERFORM pg_temp.t01_rejects(
        format('UPDATE app.account_movements SET category_id = %L WHERE id = %L',
               pg_temp.t02_cat('other_income'), v_movement),
        '%append-only%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 336 ─ La forma: la tabla tiene RLS forzada, sin políticas FOR ALL ni de lectura abiertas, y
-- `joda_api` no borra categorías.
WITH abiertas AS (
  SELECT p.polname AS descripcion
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.oid = 'app.movement_categories'::regclass AND p.polpermissive
     AND (p.polcmd = '*'
          OR (p.polcmd = 'r' AND COALESCE(pg_get_expr(p.polqual, p.polrelid), 'true') = 'true'))
)
SELECT pg_temp.expect_true(336, 'Categorías: RLS forzada, sin políticas abiertas y sin DELETE',
  (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class
    WHERE oid = 'app.movement_categories'::regclass)
  AND NOT EXISTS (SELECT 1 FROM abiertas)
  AND NOT has_table_privilege('joda_api', 'app.movement_categories', 'DELETE')
  AND (SELECT count(*) FROM pg_policy
        WHERE polrelid = 'app.movement_categories'::regclass AND polpermissive) = 3);

-- ─────────────────────────────────────────────────────────────────────
-- 337 a 347 ─ Las transferencias entre cuentas (WP-T03, `0059_account_transfers.sql`,
-- RN-TES-09). Cada bloque termina en una excepción y no deja datos. Una transferencia son dos
-- patas del ledger ligadas por `transfer_id`; el control de «nunca una pata sola» es un
-- disparador diferido (corre al `COMMIT`), que acá se fuerza con `t03_flush()` porque ningún
-- bloque llega a confirmar.
-- ─────────────────────────────────────────────────────────────────────

-- Fuerza el control diferido y lo deja diferido otra vez.
CREATE OR REPLACE FUNCTION pg_temp.t03_flush() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET CONSTRAINTS app.trg_account_transfer_complete IMMEDIATE;
  SET CONSTRAINTS app.trg_account_transfer_complete DEFERRED;
END $$;

-- Una pata como dueño de la tabla: en la moneda de la cuenta (USD a 7.300 salvo `p_fx`), sin
-- categoría, a la hora `p_at` (y ocurrida a `p_occurred`, que por defecto es la misma).
CREATE OR REPLACE FUNCTION pg_temp.t03_leg(
  p_account uuid, p_direction text, p_amount bigint, p_transfer uuid,
  p_kind text DEFAULT 'transfer', p_reverses uuid DEFAULT NULL, p_session uuid DEFAULT NULL,
  p_pyg bigint DEFAULT NULL, p_occurred timestamptz DEFAULT NULL, p_fx numeric DEFAULT 7300,
  p_at timestamptz DEFAULT '2026-12-15 12:00:00+00'
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO app.account_movements
    (tenant_id, account_id, session_id, kind, direction, currency, amount_minor, fx_rate_to_pyg,
     amount_pyg, concept, reverses_movement_id, transfer_id, occurred_at, created_at, created_by)
  SELECT a.tenant_id, a.id, p_session, p_kind, p_direction, a.currency, p_amount,
         CASE a.currency WHEN 'PYG' THEN 1 ELSE p_fx END,
         COALESCE(p_pyg, CASE a.currency WHEN 'PYG' THEN p_amount
                         ELSE app.round_pyg(p_amount::numeric * p_fx / 100) END),
         'Invariante T03', p_reverses, p_transfer, COALESCE(p_occurred, p_at), p_at,
         '22222222-2222-2222-2222-222222222222'
    FROM app.financial_accounts a WHERE a.id = p_account
  RETURNING id INTO STRICT v_id;
  RETURN v_id;
END $$;

-- Las dos patas de una transferencia, en orden ascendente de cuenta, SIN forzar el control
-- diferido. `p_in` es lo que entra al destino si no es lo mismo que sale (otra moneda); las
-- sesiones son las de las patas que están en la caja.
CREATE OR REPLACE FUNCTION pg_temp.t03_pair(
  p_from uuid, p_to uuid, p_out bigint, p_in bigint DEFAULT NULL, p_id uuid DEFAULT gen_random_uuid(),
  p_from_session uuid DEFAULT NULL, p_to_session uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  IF p_from < p_to THEN
    PERFORM pg_temp.t03_leg(p_from, 'out', p_out, p_id, p_session => p_from_session);
    PERFORM pg_temp.t03_leg(p_to, 'in', COALESCE(p_in, p_out), p_id, p_session => p_to_session);
  ELSE
    PERFORM pg_temp.t03_leg(p_to, 'in', COALESCE(p_in, p_out), p_id, p_session => p_to_session);
    PERFORM pg_temp.t03_leg(p_from, 'out', p_out, p_id, p_session => p_from_session);
  END IF;
  RETURN p_id;
END $$;

-- Una transferencia completa: las dos patas y el control diferido forzado.
CREATE OR REPLACE FUNCTION pg_temp.t03_transfer(
  p_from uuid, p_to uuid, p_out bigint, p_in bigint DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := pg_temp.t03_pair(p_from, p_to, p_out, p_in);
BEGIN
  PERFORM pg_temp.t03_flush();
  RETURN v_id;
END $$;

-- Como `t01_rejects`, pero fuerza el control diferido después de ejecutar: lo que falla es el
-- `COMMIT` simulado.
CREATE OR REPLACE FUNCTION pg_temp.t03_rejects(p_sql text, p_pattern text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    PERFORM pg_temp.t03_flush();
    RAISE EXCEPTION 'FALLO se aceptó: %', p_sql;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message LIKE 'FALLO se aceptó%' THEN
      RAISE;
    END IF;
    IF v_message NOT LIKE p_pattern THEN
      RAISE EXCEPTION 'FALLO rechazado por otro motivo (%): %', p_sql, v_message;
    END IF;
  END;
END $$;

-- El INSERT de una pata como el actor `p_actor` de `b18_actor` (a su nombre, en la hora de la
-- transacción), para correrlo como `joda_api` con `t02_as`.
CREATE OR REPLACE FUNCTION pg_temp.t03_leg_sql(
  p_actor int, p_account uuid, p_kind text DEFAULT 'transfer', p_direction text DEFAULT 'in',
  p_amount bigint DEFAULT 100, p_reverses uuid DEFAULT NULL, p_session uuid DEFAULT NULL,
  p_created_by_actor int DEFAULT NULL
) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency,
        amount_minor, fx_rate_to_pyg, amount_pyg, concept, reverses_movement_id, transfer_id, created_by)
     VALUES (''11111111-1111-1111-1111-111111111111'', %L, %L, %L, %L, ''PYG'', %s, 1, %s,
             ''Pata 337'', %L, gen_random_uuid(), %L)',
    p_account, p_session, p_kind, p_direction, p_amount, p_amount, p_reverses,
    'b1800000-0000-0000-0000-' || lpad(COALESCE(p_created_by_actor, p_actor)::text, 12, '0'))
$$;

-- 337 ─ RN-TES-09: una transferencia son dos patas que mueven los dos saldos. Pagar una tarjeta
-- baja lo que se debe; una cuenta que no es la caja puede quedar en rojo; entre monedas las dos
-- patas comparten el mismo snapshot en guaraníes; y ninguna lleva categoría.
SELECT pg_temp.expect_fail_like(337, 'Una transferencia mueve los dos saldos, también hacia una tarjeta y entre monedas',
  $$DO $x$
    DECLARE
      v_a uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 337');
      v_b uuid := pg_temp.t01_account('wallet', 'PYG', 'Billetera 337');
      v_card uuid := pg_temp.t01_account('credit_card', 'PYG', 'Tarjeta 337');
      v_usd uuid := pg_temp.t01_account('bank', 'USD', 'Dólares 337');
      v_transfer uuid;
    BEGIN
      PERFORM pg_temp.t01_movement(v_a, 'opening_balance', 'in', 1000000);
      PERFORM pg_temp.t01_movement(v_card, 'opening_balance', 'out', 500000);
      PERFORM pg_temp.t01_movement(v_usd, 'opening_balance', 'in', 10000);

      PERFORM pg_temp.t03_transfer(v_a, v_b, 300000);
      IF pg_temp.t01_balance(v_a) <> 700000 OR pg_temp.t01_balance(v_b) <> 300000 THEN
        RAISE EXCEPTION 'FALLO los saldos son % y %', pg_temp.t01_balance(v_a), pg_temp.t01_balance(v_b);
      END IF;

      -- Pagar la tarjeta es una entrada en un pasivo: lo que se debe baja.
      PERFORM pg_temp.t03_transfer(v_a, v_card, 200000);
      IF pg_temp.t01_balance(v_card) <> 300000 OR pg_temp.t01_balance(v_a) <> 500000 THEN
        RAISE EXCEPTION 'FALLO pagar la tarjeta dejó % y %',
          pg_temp.t01_balance(v_card), pg_temp.t01_balance(v_a);
      END IF;

      -- Sin tope por el saldo: una cuenta que no es la caja puede quedar en rojo.
      PERFORM pg_temp.t03_transfer(v_a, v_b, 900000);
      IF pg_temp.t01_balance(v_a) <> -400000 THEN
        RAISE EXCEPTION 'FALLO el sobregiro dejó %', pg_temp.t01_balance(v_a);
      END IF;

      -- Entre monedas: 10,00 USD a 7.300 son 73.000 guaraníes, en las dos patas.
      v_transfer := pg_temp.t03_transfer(v_usd, v_a, 1000, 73000);
      IF pg_temp.t01_balance(v_usd) <> 9000 OR pg_temp.t01_balance(v_a) <> -327000
         OR (SELECT count(DISTINCT amount_pyg) FROM app.account_movements WHERE transfer_id = v_transfer) <> 1
         OR (SELECT amount_pyg FROM app.account_movements WHERE transfer_id = v_transfer LIMIT 1) <> 73000 THEN
        RAISE EXCEPTION 'FALLO la transferencia entre monedas dejó % y %',
          pg_temp.t01_balance(v_usd), pg_temp.t01_balance(v_a);
      END IF;

      IF EXISTS (SELECT 1 FROM app.account_movements WHERE kind = 'transfer' AND category_id IS NOT NULL)
         OR NOT EXISTS (SELECT 1 FROM app.account_movements WHERE transfer_id = v_transfer)
         OR EXISTS (SELECT 1 FROM app.v_account_balance_drift) THEN
        RAISE EXCEPTION 'FALLO hay categoría en una pata o deriva';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 338 ─ RN-TES-09: nunca una pata sola ni dos que no cuadran. Al `COMMIT` cada `transfer_id` tiene
-- exactamente una salida y una entrada, de la misma fecha, que mueven lo mismo (mismo importe y
-- cambio en la misma moneda; mismo valor en guaraníes entre monedas).
SELECT pg_temp.expect_fail_like(338, 'Una transferencia sin patas completas o descuadrada no se confirma',
  $$DO $x$
    DECLARE
      v_a uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 338');
      v_b uuid := pg_temp.t01_account('wallet', 'PYG', 'Billetera 338');
      v_c uuid := pg_temp.t01_account('other', 'PYG', 'Otra 338');
      v_x uuid := pg_temp.t01_account('bank', 'USD', 'Dólares 338');
      v_y uuid := pg_temp.t01_account('wallet', 'USD', 'Dólares B 338');
      v_lo uuid := least(v_a, v_b);
      v_hi uuid := greatest(v_a, v_b);
      v_lo_usd uuid := least(v_x, v_y);
      v_hi_usd uuid := greatest(v_x, v_y);
      v_three uuid[];
      v_id uuid;
    BEGIN
      -- Una pata sola, y tres.
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''out'', 100, gen_random_uuid())', v_a),
        '%tiene 1 patas%');
      v_id := gen_random_uuid();
      SELECT array_agg(x ORDER BY x) INTO v_three FROM unnest(ARRAY[v_a, v_b, v_c]) x;
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''out'', 100, %L), pg_temp.t03_leg(%L, ''in'', 100, %L),
                       pg_temp.t03_leg(%L, ''in'', 100, %L)',
               v_three[1], v_id, v_three[2], v_id, v_three[3], v_id),
        '%tiene 3 patas%');
      -- Dos salidas, o dos entradas.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''out'', 100, %L), pg_temp.t03_leg(%L, ''out'', 100, %L)',
               v_lo, v_id, v_hi, v_id),
        '%necesita una salida y una entrada%');
      -- Importes distintos en la misma moneda.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''out'', 100, %L), pg_temp.t03_leg(%L, ''in'', 99, %L)',
               v_lo, v_id, v_hi, v_id),
        '%no mueven lo mismo%');
      -- Entre monedas, valor en guaraníes distinto: 10,00 USD a 7.300 son 73.000, no 72.999.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''out'', 1000, %L), pg_temp.t03_leg(%L, ''in'', 72999, %L)',
               least(v_x, v_a), v_id, greatest(v_x, v_a), v_id),
        '%no mueven lo mismo%');
      -- Mismo importe y mismo valor en guaraníes (7.300 y 7.300,4 por dólar dan 7.300 por 1,00 USD),
      -- pero otro cambio en cada pata: no es la misma operación.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''out'', 100, %L, p_fx => 7300),
                       pg_temp.t03_leg(%L, ''in'', 100, %L, p_fx => 7300.4)',
               v_lo_usd, v_id, v_hi_usd, v_id),
        '%no mueven lo mismo%');
      -- Otra fecha en cada pata.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''out'', 100, %L),
                       pg_temp.t03_leg(%L, ''in'', 100, %L, p_occurred => %L::timestamptz)',
               v_lo, v_id, v_hi, v_id, '2026-12-14 12:00:00+00'),
        '%no coinciden en tipo, fecha o autor%');
      -- Control positivo: las mismas patas, bien, entran.
      PERFORM pg_temp.t03_transfer(v_a, v_b, 100);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 339 ─ RN-TES-09, quién transfiere, como `joda_api`: el dueño y el encargado sí; el vendedor, el
-- depósito, un rol que escribe sin leer y un rol que administra cuentas pero no transfiere, no.
-- Cada «no» se prueba dos veces: con el guarda y con el guarda apagado (la política sola), y el
-- inverso de una pata no entra por la política de ajustes.
SELECT pg_temp.expect_fail_like(339, 'Transferir: dueño y encargado; el vendedor y los roles parciales no, ni por la política sola',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 339');
      v_other uuid := pg_temp.t01_account('wallet', 'PYG', 'Billetera 339');
      v_original uuid;
      v_actor int;
      v_guard boolean;
      v_result text;
      v_tenant uuid := pg_temp.c24_tenant(339);
      v_chart uuid;
      v_foreign uuid;
    BEGIN
      PERFORM pg_temp.b18_actor('owner', 33901);
      PERFORM pg_temp.b18_actor('manager', 33902);
      PERFORM pg_temp.b18_actor('vendedor', 33903);
      PERFORM pg_temp.b18_actor('deposito', 33904);
      PERFORM pg_temp.t01_role(33905, 't03-escribe-sin-leer', ARRAY['accounting.transfer:write']);
      PERFORM pg_temp.t01_role(33906, 't03-solo-cuentas', ARRAY[
        'accounting.account:read', 'accounting.account:write', 'accounting.cashbox:read',
        'accounting.cashbox:write']);
      PERFORM pg_temp.t03_transfer(v_bank, v_other, 100);
      SELECT id INTO STRICT v_original FROM app.account_movements WHERE account_id = v_bank AND kind = 'transfer';
      -- La cuenta de otro tenant, antes de actuar como `joda_api` (el contexto queda puesto).
      PERFORM app.seed_chart_of_accounts(v_tenant);
      SELECT id INTO STRICT v_chart FROM app.chart_of_accounts
       WHERE tenant_id = v_tenant AND code = '1.1.01.010';
      INSERT INTO app.financial_accounts (tenant_id, name, account_type, currency, chart_account_id)
      VALUES (v_tenant, 'Banco ajeno 339', 'bank', 'PYG', v_chart) RETURNING id INTO v_foreign;

      -- Primero la política sola (el guarda apagado, sin patas pendientes) y después con el guarda.
      FOREACH v_guard IN ARRAY ARRAY[false, true] LOOP
        IF NOT v_guard THEN
          ALTER TABLE app.account_movements DISABLE TRIGGER trg_account_movement_guard;
        ELSE
          ALTER TABLE app.account_movements ENABLE TRIGGER trg_account_movement_guard;
        END IF;
        IF v_guard THEN
          IF pg_temp.t02_as(33901, pg_temp.t03_leg_sql(33901, v_bank)) <> 'ok 1'
             OR pg_temp.t02_as(33902, pg_temp.t03_leg_sql(33902, v_other)) <> 'ok 1' THEN
            RAISE EXCEPTION 'FALLO el dueño o el encargado no transfieren: % %',
              pg_temp.t02_as(33901, pg_temp.t03_leg_sql(33901, v_bank)),
              pg_temp.t02_as(33902, pg_temp.t03_leg_sql(33902, v_other));
          END IF;
        END IF;
        FOREACH v_actor IN ARRAY ARRAY[33903, 33904, 33905, 33906] LOOP
          v_result := pg_temp.t02_as(v_actor, pg_temp.t03_leg_sql(v_actor, v_bank));
          IF v_result <> 'error 42501' THEN
            RAISE EXCEPTION 'FALLO el actor % transfirió (guarda=%): %', v_actor, v_guard, v_result;
          END IF;
        END LOOP;
        -- Un inverso con vínculo no entra por la política de los ajustes del dueño de cuentas.
        v_result := pg_temp.t02_as(33906, pg_temp.t03_leg_sql(33906, v_bank, 'reversal', 'in', 100, v_original));
        IF v_result <> 'error 42501' THEN
          RAISE EXCEPTION 'FALLO el inverso de una pata entró sin permiso de transferir (guarda=%): %',
            v_guard, v_result;
        END IF;
        -- La pata se firma con el usuario de la sesión: el dueño no escribe a nombre del encargado.
        v_result := pg_temp.t02_as(33901, pg_temp.t03_leg_sql(33901, v_bank, 'transfer', 'in', 100, NULL, NULL, 33902));
        IF v_result <> 'error 42501' THEN
          RAISE EXCEPTION 'FALLO una pata firmada por otro usuario entró (guarda=%): %', v_guard, v_result;
        END IF;
      END LOOP;

      -- Solo el guarda: las políticas de INSERT abiertas (este bloque se deshace). Quien no puede
      -- transferir recibe 42501 ANTES de que el guarda lea nada: ni cuenta ajena, ni inexistente,
      -- ni sesión inexistente dan 23514 (que le diría qué existe).
      ALTER POLICY account_movements_insert_transfer ON app.account_movements WITH CHECK (true);
      ALTER POLICY account_movements_insert_manage ON app.account_movements WITH CHECK (true);
      FOREACH v_actor IN ARRAY ARRAY[33903, 33904, 33905, 33906] LOOP
        IF pg_temp.t02_as(v_actor, pg_temp.t03_leg_sql(v_actor, v_bank)) <> 'error 42501'
           OR pg_temp.t02_as(v_actor, pg_temp.t03_leg_sql(v_actor, v_foreign)) <> 'error 42501'
           OR pg_temp.t02_as(v_actor, pg_temp.t03_leg_sql(v_actor, gen_random_uuid())) <> 'error 42501'
           OR pg_temp.t02_as(v_actor, pg_temp.t03_leg_sql(v_actor, v_bank, 'transfer', 'in', 100, NULL, gen_random_uuid())) <> 'error 42501' THEN
          RAISE EXCEPTION 'FALLO el guarda solo dejó pasar o delató a % (% / % / % / %)', v_actor,
            pg_temp.t02_as(v_actor, pg_temp.t03_leg_sql(v_actor, v_bank)),
            pg_temp.t02_as(v_actor, pg_temp.t03_leg_sql(v_actor, v_foreign)),
            pg_temp.t02_as(v_actor, pg_temp.t03_leg_sql(v_actor, gen_random_uuid())),
            pg_temp.t02_as(v_actor, pg_temp.t03_leg_sql(v_actor, v_bank, 'transfer', 'in', 100, NULL, gen_random_uuid()));
        END IF;
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 340 ─ RN-TES-09 y RN-TES-05: una pata en la caja pide además el permiso de caja y una sesión
-- abierta, en el guarda y en la política (probada sola). Control positivo: el encargado sí.
SELECT pg_temp.expect_fail_like(340, 'Transferir desde o hacia la caja pide el permiso de caja y la sesión abierta',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(1000, 0);
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 340');
      v_guard boolean;
      v_result text;
    BEGIN
      PERFORM pg_temp.b18_actor('manager', 34001);
      PERFORM pg_temp.t01_role(34002, 't03-sin-caja', ARRAY[
        'accounting.transfer:write', 'accounting.account:read']);
      FOREACH v_guard IN ARRAY ARRAY[false, true] LOOP
        IF NOT v_guard THEN
          ALTER TABLE app.account_movements DISABLE TRIGGER trg_account_movement_guard;
        ELSE
          ALTER TABLE app.account_movements ENABLE TRIGGER trg_account_movement_guard;
        END IF;
        v_result := pg_temp.t02_as(34002,
          pg_temp.t03_leg_sql(34002, v_cash, 'transfer', 'in', 100, NULL, v_session));
        IF v_result <> 'error 42501' THEN
          RAISE EXCEPTION 'FALLO sin permiso de caja movió la caja (guarda=%): %', v_guard, v_result;
        END IF;
      END LOOP;
      -- Controles positivos: el encargado mueve la caja y quien no tiene permiso de caja, una cuenta común.
      IF pg_temp.t02_as(34001, pg_temp.t03_leg_sql(34001, v_cash, 'transfer', 'in', 100, NULL, v_session)) <> 'ok 1'
         OR pg_temp.t02_as(34002, pg_temp.t03_leg_sql(34002, v_bank)) <> 'ok 1' THEN
        RAISE EXCEPTION 'FALLO los controles positivos: %, %',
          pg_temp.t02_as(34001, pg_temp.t03_leg_sql(34001, v_cash, 'transfer', 'in', 100, NULL, v_session)),
          pg_temp.t02_as(34002, pg_temp.t03_leg_sql(34002, v_bank));
      END IF;
      -- Solo el guarda (la política de INSERT abierta; el bloque se deshace): sin permiso de caja,
      -- una pata con sesión es 42501 aunque la política no mire.
      ALTER POLICY account_movements_insert_transfer ON app.account_movements WITH CHECK (true);
      v_result := pg_temp.t02_as(34002,
        pg_temp.t03_leg_sql(34002, v_cash, 'transfer', 'in', 100, NULL, v_session));
      IF v_result <> 'error 42501' THEN
        RAISE EXCEPTION 'FALLO el guarda solo dejó mover la caja sin permiso de caja: %', v_result;
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 341 ─ RN-TES-09: las patas entran en orden ascendente de cuenta. Con otro orden, dos
-- transferencias cruzadas (A→B y B→A) tomarían las cuentas al revés y se interbloquearían.
SELECT pg_temp.expect_fail_like(341, 'Las patas de una transferencia se insertan en orden ascendente de cuenta',
  $$DO $x$
    DECLARE
      v_a uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 341');
      v_b uuid := pg_temp.t01_account('wallet', 'PYG', 'Billetera 341');
      v_lo uuid := least(v_a, v_b);
      v_hi uuid := greatest(v_a, v_b);
      v_id uuid := gen_random_uuid();
    BEGIN
      -- Control positivo: en un sentido y en el otro, con las patas en orden ascendente.
      PERFORM pg_temp.t03_transfer(v_lo, v_hi, 100);
      PERFORM pg_temp.t03_transfer(v_hi, v_lo, 100);
      -- La de mayor id primero y después la de menor, no.
      PERFORM pg_temp.t03_leg(v_hi, 'out', 100, v_id);
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''in'', 100, %L)', v_lo, v_id),
        '%en orden ascendente de cuenta%');
      -- Ni dos veces la misma cuenta.
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''in'', 100, %L)', v_hi, v_id),
        '%en orden ascendente de cuenta%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 342 ─ RN-TES-09: una transferencia se corrige con la transferencia inversa, con sus dos patas
-- juntas y una sola vez. Una pata no se anula sola, ni con las patas de dos transferencias.
SELECT pg_temp.expect_fail_like(342, 'El inverso de una transferencia son las dos patas, una sola vez',
  $$DO $x$
    DECLARE
      v_a uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 342');
      v_b uuid := pg_temp.t01_account('wallet', 'PYG', 'Billetera 342');
      v_lo uuid := least(v_a, v_b);
      v_hi uuid := greatest(v_a, v_b);
      v_one uuid;
      v_two uuid;
      v_one_lo uuid;
      v_one_hi uuid;
      v_two_hi uuid;
      v_opening uuid;
      v_reversal uuid := gen_random_uuid();
    BEGIN
      v_opening := pg_temp.t01_movement(v_lo, 'opening_balance', 'in', 1000);
      v_one := pg_temp.t03_transfer(v_lo, v_hi, 100);
      v_two := pg_temp.t03_transfer(v_lo, v_hi, 100);
      SELECT id INTO v_one_lo FROM app.account_movements WHERE transfer_id = v_one AND account_id = v_lo;
      SELECT id INTO v_one_hi FROM app.account_movements WHERE transfer_id = v_one AND account_id = v_hi;
      SELECT id INTO v_two_hi FROM app.account_movements WHERE transfer_id = v_two AND account_id = v_hi;

      -- Una pata sola, sin vínculo; y un inverso con vínculo de un movimiento que no es una pata.
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t01_movement(%L, ''reversal'', ''in'', 100, %L)', v_lo, v_one_lo),
        '%no se anula sola%');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''out'', 1000, gen_random_uuid(), ''reversal'', %L)',
               v_lo, v_opening),
        '%no se anula sola%');
      -- Una pata sola CON vínculo: al COMMIT falta la otra.
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''in'', 100, gen_random_uuid(), ''reversal'', %L)',
               v_lo, v_one_lo),
        '%tiene 1 patas%');
      -- Dos inversos que anulan patas de transferencias distintas.
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''in'', 100, %L, ''reversal'', %L),
                       pg_temp.t03_leg(%L, ''out'', 100, %L, ''reversal'', %L)',
               v_lo, v_reversal, v_one_lo, v_hi, v_reversal, v_two_hi),
        '%las dos patas de una misma transferencia%');
      -- Control positivo: las dos patas de la misma transferencia.
      PERFORM pg_temp.t03_leg(v_lo, 'in', 100, v_reversal, 'reversal', v_one_lo);
      PERFORM pg_temp.t03_leg(v_hi, 'out', 100, v_reversal, 'reversal', v_one_hi);
      PERFORM pg_temp.t03_flush();
      IF pg_temp.t01_balance(v_lo) <> 900 OR pg_temp.t01_balance(v_hi) <> 100
         OR EXISTS (SELECT 1 FROM app.v_account_balance_drift) THEN
        RAISE EXCEPTION 'FALLO los saldos después de anular son % y %',
          pg_temp.t01_balance(v_lo), pg_temp.t01_balance(v_hi);
      END IF;
      -- Una sola vez.
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''in'', 100, %L, ''reversal'', %L),
                       pg_temp.t03_leg(%L, ''out'', 100, %L, ''reversal'', %L)',
               v_lo, gen_random_uuid(), v_one_lo, v_hi, gen_random_uuid(), v_one_hi),
        '%account_movements_reversed_once%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 343 ─ RN-TES-09: la fecha de una transferencia puede ser anterior (como en el v2), nunca futura,
-- y una pata de la caja ocurre en el momento (su sesión es de ahora).
SELECT pg_temp.expect_fail_like(343, 'La fecha de una transferencia: pasada sí, futura no, y la caja en el momento',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(1000, 0);
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_a uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 343');
      v_b uuid := pg_temp.t01_account('wallet', 'PYG', 'Billetera 343');
      v_id uuid := gen_random_uuid();
    BEGIN
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''in'', 100, %L, p_occurred => %L::timestamptz)',
               v_a, v_id, '2026-12-16 12:00:00+00'),
        '%account_movement_transfer_date%');
      PERFORM pg_temp.t01_rejects(
        format('SELECT pg_temp.t03_leg(%L, ''in'', 100, %L, p_session => %L,
                                       p_occurred => %L::timestamptz)',
               v_cash, v_id, v_session, '2026-12-01 12:00:00+00'),
        '%account_movement_transfer_date%');
      -- Control positivo: una transferencia entre cuentas con un mes de atraso.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t03_leg(least(v_a, v_b), 'out', 100, v_id, p_occurred => '2026-11-15 12:00:00+00');
      PERFORM pg_temp.t03_leg(greatest(v_a, v_b), 'in', 100, v_id, p_occurred => '2026-11-15 12:00:00+00');
      PERFORM pg_temp.t03_flush();
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 344 ─ RN-TES-08 y RN-TES-09: una pata no lleva categoría y las demás filas, sí: la restricción
-- se relajó solo para el vínculo. Un movimiento común sin categoría, o un `transfer` sin vínculo,
-- o un `regular` con vínculo, siguen rechazados.
SELECT pg_temp.expect_fail_like(344, 'Categoría: las patas no la llevan; el resto, sí; y el tipo transfer exige el vínculo',
  $$DO $x$
    DECLARE
      v_a uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 344');
    BEGIN
      PERFORM pg_temp.t01_rejects(
        format('INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                  amount_minor, fx_rate_to_pyg, amount_pyg, concept, transfer_id, category_id, created_by)
                VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''transfer'', ''in'', ''PYG'',
                        100, 1, 100, ''Con categoría'', gen_random_uuid(), %L, ''22222222-2222-2222-2222-222222222222'')',
               v_a, pg_temp.t02_cat('other_income')),
        '%Una transferencia no lleva categoría%');
      PERFORM pg_temp.t01_rejects(
        format('INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                  amount_minor, fx_rate_to_pyg, amount_pyg, concept, created_by)
                VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''regular'', ''in'', ''PYG'',
                        100, 1, 100, ''Sin categoría'', ''22222222-2222-2222-2222-222222222222'')', v_a),
        '%account_movement_has_category%');
      PERFORM pg_temp.t01_rejects(
        format('INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                  amount_minor, fx_rate_to_pyg, amount_pyg, concept, created_by)
                VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''transfer'', ''in'', ''PYG'',
                        100, 1, 100, ''Sin vínculo'', ''22222222-2222-2222-2222-222222222222'')', v_a),
        '%account_movement_has_category%');
      PERFORM pg_temp.t01_rejects(
        format('INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                  amount_minor, fx_rate_to_pyg, amount_pyg, concept, transfer_id, created_by)
                VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''regular'', ''in'', ''PYG'',
                        100, 1, 100, ''Vínculo ajeno'', gen_random_uuid(), ''22222222-2222-2222-2222-222222222222'')', v_a),
        '%account_movement_transfer_kind%');
      PERFORM pg_temp.t01_rejects(
        format('INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                  amount_minor, fx_rate_to_pyg, amount_pyg, concept, category_id, created_by)
                VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''transfer'', ''in'', ''PYG'',
                        100, 1, 100, ''Tipo sin vínculo'', %L, ''22222222-2222-2222-2222-222222222222'')', v_a, pg_temp.t02_cat('other_income')),
        '%account_movement_transfer_kind%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 345 ─ RN-TES-09: las dos patas son del mismo tenant. Una pata de otro tenant con el mismo
-- `transfer_id` no completa la transferencia (el control cuenta por tenant).
SELECT pg_temp.expect_fail_like(345, 'Dos patas de tenants distintos no forman una transferencia',
  $$DO $x$
    DECLARE
      v_tenant uuid := pg_temp.c24_tenant(345);
      v_user uuid := pg_temp.c24_user(345, 1, 'owner');
      v_chart uuid;
      v_foreign uuid;
      v_mine uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 345');
      v_id uuid := gen_random_uuid();
    BEGIN
      PERFORM app.seed_chart_of_accounts(v_tenant);
      SELECT id INTO STRICT v_chart FROM app.chart_of_accounts
       WHERE tenant_id = v_tenant AND code = '1.1.01.010';
      INSERT INTO app.financial_accounts (tenant_id, name, account_type, currency, chart_account_id)
      VALUES (v_tenant, 'Banco ajeno 345', 'bank', 'PYG', v_chart) RETURNING id INTO v_foreign;
      PERFORM pg_temp.t03_leg(v_mine, 'out', 100, v_id);
      PERFORM pg_temp.t03_rejects(
        format('INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                  amount_minor, fx_rate_to_pyg, amount_pyg, concept, transfer_id, occurred_at,
                  created_at, created_by)
                VALUES (%L, %L, ''transfer'', ''in'', ''PYG'', 100, 1, 100, ''Pata ajena'', %L,
                        ''2026-12-15 12:00:00+00'', ''2026-12-15 12:00:00+00'', %L)',
               v_tenant, v_foreign, v_id, v_user),
        '%tiene 1 patas%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 346 ─ RN-TES-09 y RN-TES-05: una transferencia desde la caja no deja negativo su efectivo ni
-- entra en una sesión cerrada, y la que sí entra cuenta para el esperado del arqueo.
SELECT pg_temp.expect_fail_like(346, 'Transferir desde la caja: efectivo suficiente, sesión abierta y arqueo coherente',
  $$DO $x$
    DECLARE
      v_session uuid := pg_temp.c22_session(1000, 0);
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 346');
      v_id uuid;
    BEGIN
      -- Más de lo que hay en la caja.
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_pair(%L, %L, 1500, NULL, gen_random_uuid(), %L)',
               v_cash, v_bank, v_session),
        '%deja negativo el efectivo%');
      -- Dentro del efectivo: entra, y el arqueo la cuenta.
      v_id := pg_temp.t03_pair(v_cash, v_bank, 400, NULL, gen_random_uuid(), v_session);
      PERFORM pg_temp.t03_flush();
      IF pg_temp.t01_balance(v_cash) <> 600 OR pg_temp.t01_balance(v_bank) <> 400 THEN
        RAISE EXCEPTION 'FALLO los saldos son % y %', pg_temp.t01_balance(v_cash), pg_temp.t01_balance(v_bank);
      END IF;
      PERFORM pg_temp.c22_close(v_session, 600, 0, 600, 0);
      -- Cerrada la sesión, la caja no admite otra pata.
      PERFORM pg_temp.t03_rejects(
        format('SELECT pg_temp.t03_pair(%L, %L, 100, NULL, gen_random_uuid(), NULL, %L)',
               v_bank, v_cash, v_session),
        '%está cerrada: no admite movimientos%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 347 ─ La forma: el control de «nunca una pata sola» es un disparador de restricción diferido y
-- sin EXECUTE para PUBLIC; hay exactamente seis políticas de INSERT sobre el ledger (cuatro hasta 0060, más las de WP-T05), la de ajustes
-- ya no cubre los inversos con vínculo y la de transferencias pide transferir y leer; y
-- `accounting.transfer:write` está en el catálogo y solo en el dueño y el encargado.
WITH roles_sistema AS (
  SELECT id, code, tenant_id FROM app.roles WHERE is_system
), tiene AS (
  SELECT rp.role_id FROM app.role_permissions rp WHERE rp.permission_code = 'accounting.transfer:write'
), faltan AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ')' AS descripcion
    FROM roles_sistema r
   WHERE r.code IN ('owner', 'manager') AND r.id NOT IN (SELECT role_id FROM tiene)
), sobran AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ')' AS descripcion
    FROM app.roles r JOIN tiene t ON t.role_id = r.id
   WHERE NOT (r.is_system AND r.code IN ('owner', 'manager'))
)
SELECT pg_temp.expect_true(347,
  'Transferencias: control diferido, políticas de INSERT y permiso solo en dueño y encargado'
    || COALESCE(' — faltan: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM faltan), '')
    || COALESCE(' — sobran: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sobran), ''),
  EXISTS (SELECT 1 FROM app.permissions WHERE code = 'accounting.transfer:write')
  AND NOT EXISTS (SELECT 1 FROM faltan) AND NOT EXISTS (SELECT 1 FROM sobran)
  AND EXISTS (
    SELECT 1 FROM pg_trigger t JOIN pg_proc f ON f.oid = t.tgfoid
     WHERE t.tgname = 'trg_account_transfer_complete'
       AND t.tgrelid = 'app.account_movements'::regclass
       AND t.tgconstraint <> 0 AND t.tgdeferrable AND t.tginitdeferred
       AND (t.tgtype & 2) = 0 AND (t.tgtype & 4) = 4 AND (t.tgtype & 1) = 1
       AND f.proname = 'check_account_transfer'
       AND NOT has_function_privilege('public', f.oid, 'EXECUTE'))
  AND (SELECT count(*) FROM pg_policy p
        WHERE p.polrelid = 'app.account_movements'::regclass AND p.polcmd = 'a') = 6
  AND EXISTS (SELECT 1 FROM pg_policy p
               WHERE p.polrelid = 'app.account_movements'::regclass AND p.polname = 'account_movements_insert_manage'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%transfer_id IS NULL%')
  AND EXISTS (SELECT 1 FROM pg_policy p
               WHERE p.polrelid = 'app.account_movements'::regclass AND p.polname = 'account_movements_insert_transfer'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.transfer:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.account:read%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.cashbox:write%'));


-- ─────────────────────────────────────────────────────────────────────
-- 348 a 357 ─ Los cobros y las señas a una cuenta (WP-T04 y WP-C22b,
-- `0060_collections_to_accounts.sql`, RN-COB-01…09). Cada bloque termina en una excepción y no deja
-- datos. Los controles de «nunca un cobro sin su movimiento» y «la seña cuadra con su cobro» son
-- disparadores diferidos (corren al `COMMIT`): acá se fuerzan con `t04_flush()` porque ningún
-- bloque llega a confirmar.
-- ─────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION pg_temp.t04_flush() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET CONSTRAINTS app.trg_payment_movements_complete IMMEDIATE;
  SET CONSTRAINTS app.trg_payment_movements_complete DEFERRED;
  SET CONSTRAINTS app.trg_deposit_payment_matches IMMEDIATE;
  SET CONSTRAINTS app.trg_deposit_payment_matches DEFERRED;
  SET CONSTRAINTS app.trg_refund_matches_deposit IMMEDIATE;
  SET CONSTRAINTS app.trg_refund_matches_deposit DEFERRED;
END $$;

-- Como `t01_rejects`, pero fuerza los controles diferidos después de ejecutar.
CREATE OR REPLACE FUNCTION pg_temp.t04_rejects(p_sql text, p_pattern text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    PERFORM pg_temp.t04_flush();
    RAISE EXCEPTION 'FALLO se aceptó: %', p_sql;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message LIKE 'FALLO se aceptó%' THEN
      RAISE;
    END IF;
    IF v_message NOT LIKE p_pattern THEN
      RAISE EXCEPTION 'FALLO rechazado por otro motivo (%): %', p_sql, v_message;
    END IF;
  END;
END $$;

-- El usuario del actor `p_n` de `b18_actor`.
CREATE OR REPLACE FUNCTION pg_temp.t04_user(p_n int) RETURNS uuid LANGUAGE sql AS $$
  SELECT ('b1800000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid
$$;

-- El INSERT de un cobro a una cuenta. La comisión es la tasa del v2 (330 puntos en tarjeta) salvo que
-- se pida otra; el guaraní se redondea con `app.round_pyg`, como el CHECK.
CREATE OR REPLACE FUNCTION pg_temp.t04_payment_sql(
  p_id uuid, p_account uuid, p_amount bigint, p_method text DEFAULT 'card',
  p_rate int DEFAULT NULL, p_order uuid DEFAULT NULL,
  p_at timestamptz DEFAULT now()
) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO app.payments (id, tenant_id, sale_order_id, method, status, amount_pyg, account_id,
        fee_rate_bp, fee_pyg, captured_at, created_at)
     VALUES (%L, ''11111111-1111-1111-1111-111111111111'', %L, %L, ''captured'', %s, %L, %s, %s, %L, %L)',
    p_id, p_order, p_method, p_amount, p_account,
    COALESCE(p_rate, CASE p_method WHEN 'card' THEN 330 ELSE 0 END),
    app.round_pyg(p_amount::numeric * COALESCE(p_rate, CASE p_method WHEN 'card' THEN 330 ELSE 0 END) / 10000),
    p_at, p_at)
$$;

-- El INSERT de un movimiento de cobro (sin RETURNING, como lo escribe el vendedor).
CREATE OR REPLACE FUNCTION pg_temp.t04_move_sql(
  p_payment uuid, p_component text, p_account uuid, p_amount bigint,
  p_by uuid DEFAULT '22222222-2222-2222-2222-222222222222', p_session uuid DEFAULT NULL,
  p_at timestamptz DEFAULT now(), p_category uuid DEFAULT NULL,
  p_currency text DEFAULT 'PYG', p_kind text DEFAULT 'regular', p_created timestamptz DEFAULT NULL
) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency,
        amount_minor, fx_rate_to_pyg, amount_pyg, concept, payment_id, payment_component, category_id,
        occurred_at, created_at, created_by)
     VALUES (''11111111-1111-1111-1111-111111111111'', %L, %L, %L, %L, %L, %s, 1, %s, ''Cobro 348'',
             %L, %L, %L, %L, %L, %L)',
    p_account, p_session, p_kind, CASE p_component WHEN 'collection' THEN 'in' ELSE 'out' END,
    p_currency, p_amount, p_amount, p_payment, p_component, p_category, p_at,
    COALESCE(p_created, p_at), p_by)
$$;

-- Un pedido cobrable (no borrador) por `p_total`, para que el cobro sea de algo (RN-COB-03).
CREATE OR REPLACE FUNCTION pg_temp.t04_order(p_total bigint, p_status text DEFAULT 'paid') RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status, subtotal_pyg, total_pyg)
  VALUES (v_id, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-0000-0000-0000-000000000001',
          'VTA-T04-' || left(v_id::text, 8), p_status::app.sale_order_status, p_total, p_total);
  RETURN v_id;
END $$;

-- Un cobro COMPLETO como dueño de la tabla: el cobro, su entrada y su comisión (si la hay), con los
-- controles diferidos forzados. Devuelve el id del cobro.
CREATE OR REPLACE FUNCTION pg_temp.t04_collect(
  p_account uuid, p_amount bigint, p_method text DEFAULT 'card', p_session uuid DEFAULT NULL,
  p_rate int DEFAULT NULL, p_order uuid DEFAULT NULL, p_flush boolean DEFAULT true,
  p_no_order boolean DEFAULT false
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_fee bigint;
BEGIN
  EXECUTE pg_temp.t04_payment_sql(v_id, p_account, p_amount, p_method, p_rate,
    CASE WHEN p_no_order THEN NULL ELSE COALESCE(p_order, pg_temp.t04_order(p_amount)) END);
  EXECUTE pg_temp.t04_move_sql(v_id, 'collection', p_account, p_amount, p_session => p_session);
  SELECT fee_pyg INTO v_fee FROM app.payments WHERE id = v_id;
  IF v_fee > 0 THEN
    EXECUTE pg_temp.t04_move_sql(v_id, 'fee', p_account, v_fee, p_session => p_session);
  END IF;
  IF p_flush THEN
    PERFORM pg_temp.t04_flush();
  END IF;
  RETURN v_id;
END $$;

-- Un cobro SIN sus movimientos (para que el actor los escriba).
CREATE OR REPLACE FUNCTION pg_temp.t04_bare(
  p_account uuid, p_amount bigint, p_method text DEFAULT 'card', p_rate int DEFAULT NULL,
  p_order uuid DEFAULT NULL, p_no_order boolean DEFAULT false
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := gen_random_uuid();
BEGIN
  EXECUTE pg_temp.t04_payment_sql(v_id, p_account, p_amount, p_method, p_rate,
    CASE WHEN p_no_order THEN NULL ELSE COALESCE(p_order, pg_temp.t04_order(p_amount)) END);
  RETURN v_id;
END $$;

-- Un uuid que el actor obtiene como `joda_api` (una consulta de una fila y una columna).
CREATE OR REPLACE FUNCTION pg_temp.b11g_uuid(p_sql text, p_actor int) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v uuid;
BEGIN
  PERFORM pg_temp.b11g_ctx(p_actor);
  EXECUTE p_sql INTO v;
  RESET ROLE;
  RETURN v;
END $$;

-- 348 ─ RN-COB-01 y RN-COB-02: el cobro con tarjeta deja la plata en la cuenta (la entrada) y la
-- comisión sale como egreso: la cuenta queda con el neto. La entrada es de la categoría `sale` y la
-- comisión de `fees`, que pone la base. El efectivo entra a la caja entero y, abierta la sesión, es
-- parte de lo esperado en el arqueo. Una devolución es un egreso `sale_refund`. El saldo sigue
-- siendo Σ movimientos.
SELECT pg_temp.expect_fail_like(348, 'Un cobro deja el neto en la cuenta, con sus categorías, y la devolución es un egreso',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 348');
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_session uuid := pg_temp.c22_session(1000, 0);
      v_card uuid;
      v_cashpay uuid;
      v_refund uuid;
    BEGIN
      v_card := pg_temp.t04_collect(v_bank, 1000000, 'card');
      -- 3,3 % de 1.000.000 son 33.000: la cuenta queda con 967.000.
      IF pg_temp.t01_balance(v_bank) <> 967000
         OR (SELECT fee_pyg FROM app.payments WHERE id = v_card) <> 33000 THEN
        RAISE EXCEPTION 'FALLO el neto de la cuenta es %', pg_temp.t01_balance(v_bank);
      END IF;
      IF (SELECT string_agg(c.system_code || ':' || m.direction, ' ' ORDER BY m.payment_component)
            FROM app.account_movements m JOIN app.movement_categories c ON c.id = m.category_id
           WHERE m.payment_id = v_card) <> 'sale:in fees:out' THEN
        RAISE EXCEPTION 'FALLO las categorías del cobro son otras';
      END IF;

      -- El efectivo entra entero a la caja, sin comisión, y es parte de lo esperado de la sesión.
      v_cashpay := pg_temp.t04_collect(v_cash, 50000, 'cash', v_session);
      IF pg_temp.t01_balance(v_cash) <> 51000
         OR (SELECT count(*) FROM app.account_movements WHERE payment_id = v_cashpay) <> 1
         OR (SELECT sum(CASE direction WHEN 'in' THEN amount_minor ELSE -amount_minor END)
               FROM app.account_movements
              WHERE session_id = v_session AND kind NOT IN ('cash_opening', 'cash_count')) <> 50000 THEN
        RAISE EXCEPTION 'FALLO el efectivo de la caja es %', pg_temp.t01_balance(v_cash);
      END IF;

      -- Devolver 200.000 del cobro con tarjeta es un egreso de «Devolución de venta».
      EXECUTE pg_temp.t04_move_sql(v_card, 'refund', v_bank, 200000);
      SELECT m.id INTO v_refund FROM app.account_movements m
       WHERE m.payment_id = v_card AND m.payment_component = 'refund';
      IF pg_temp.t01_balance(v_bank) <> 767000
         OR pg_temp.t02_code(v_refund) <> 'sale_refund' THEN
        RAISE EXCEPTION 'FALLO la devolución dejó % y la categoría %', pg_temp.t01_balance(v_bank),
          pg_temp.t02_code(v_refund);
      END IF;
      IF EXISTS (SELECT 1 FROM app.v_account_balance_drift) THEN
        RAISE EXCEPTION 'FALLO hay deriva';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 349 ─ RN-COB-03: nunca un cobro sin su movimiento. Al `COMMIT`, un cobro a una cuenta tiene su
-- entrada (de su cuenta y su importe) y, si lleva comisión, su egreso. Control positivo: el cobro
-- completo se confirma.
SELECT pg_temp.expect_fail_like(349, 'Un cobro a una cuenta sin su entrada o sin su comisión no se confirma',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 349');
      v_id uuid;
    BEGIN
      PERFORM pg_temp.t04_collect(v_bank, 100000, 'card');
      PERFORM pg_temp.t04_collect(v_bank, 100000, 'wallet');

      -- Sin entrada.
      v_id := pg_temp.t04_bare(v_bank, 100000, 'card');
      PERFORM pg_temp.t04_rejects('SELECT 1', '%no tiene su entrada%');
      EXECUTE pg_temp.t04_move_sql(v_id, 'collection', v_bank, 100000);
      -- Con entrada pero sin la comisión de 3.300.
      PERFORM pg_temp.t04_rejects('SELECT 1', '%no tiene su comisión%');
      EXECUTE pg_temp.t04_move_sql(v_id, 'fee', v_bank, 3300);
      PERFORM pg_temp.t04_flush();
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 350 ─ RN-COB-04, quién cobra y quién devuelve, como `joda_api`: el vendedor cobra y no devuelve; el
-- encargado devuelve; quien tiene solo `accounting.deposit:write` cobra; quien tiene solo
-- `sales.order:refund` devuelve y no cobra; un rol sin ninguno de los permisos, un rol que solo
-- escribe la caja y el depósito, ninguno. Cada «no» se prueba con el guarda y con el guarda apagado (la
-- política sola), el movimiento a nombre de otro usuario se rechaza, y la categoría no la elige quien
-- cobra. Quien cobra no lee el ledger (ni sus saldos): su INSERT va sin RETURNING.
SELECT pg_temp.expect_fail_like(350, 'Cobrar: vendedor y quien recibe señas sí; sin permiso, no; ni por la política sola',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 350');
      v_guard boolean;
      v_actor int;
      v_p uuid;
      v_result text;
      v_category uuid;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 35001);
      PERFORM pg_temp.b18_actor('manager', 35002);
      PERFORM pg_temp.b18_actor('deposito', 35003);
      PERFORM pg_temp.t01_role(35004, 't04-solo-senas', ARRAY['accounting.deposit:write']);
      PERFORM pg_temp.t01_role(35005, 't04-solo-devuelve', ARRAY['sales.order:refund']);
      PERFORM pg_temp.t01_role(35006, 't04-solo-caja', ARRAY[
        'accounting.cashbox:write', 'accounting.cashbox:read']);
      SELECT id INTO v_category FROM app.movement_categories
       WHERE tenant_id = '11111111-1111-1111-1111-111111111111' AND system_code = 'sale';

      FOREACH v_guard IN ARRAY ARRAY[false, true] LOOP
       -- Cada pasada se deshace entera (los cobros sueltos dejan eventos diferidos pendientes, que no
       -- dejan tocar la tabla), también el apagado del guarda.
       BEGIN
        IF NOT v_guard THEN
          ALTER TABLE app.account_movements DISABLE TRIGGER trg_account_movement_guard;
        END IF;
        -- Quienes cobran, cobran: la entrada y la comisión (quien solo recibe señas, las de una seña).
        FOREACH v_actor IN ARRAY ARRAY[35001, 35002, 35004] LOOP
          v_p := pg_temp.t04_bare(v_bank, 100000, 'card', p_no_order => (v_actor = 35004));
          IF pg_temp.t02_as(v_actor, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000,
               pg_temp.t04_user(v_actor))) <> 'ok 1'
             OR pg_temp.t02_as(v_actor, pg_temp.t04_move_sql(v_p, 'fee', v_bank, 3300,
               pg_temp.t04_user(v_actor))) <> 'ok 1' THEN
            RAISE EXCEPTION 'FALLO el actor % no cobra (guarda=%)', v_actor, v_guard;
          END IF;
        END LOOP;
        -- Quienes no cobran: 42501, también sin permiso de caja ni de cuentas.
        FOREACH v_actor IN ARRAY ARRAY[35003, 35005, 35006] LOOP
          v_p := pg_temp.t04_bare(v_bank, 100000, 'card');
          v_result := pg_temp.t02_as(v_actor, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000,
            pg_temp.t04_user(v_actor)));
          IF v_result <> 'error 42501' THEN
            RAISE EXCEPTION 'FALLO el actor % cobró (guarda=%): %', v_actor, v_guard, v_result;
          END IF;
        END LOOP;
        -- Devolver: el encargado y quien solo devuelve; el vendedor, el de las señas y el depósito no.
        v_p := pg_temp.t04_collect(v_bank, 100000, 'wallet', p_flush => false);
        FOREACH v_actor IN ARRAY ARRAY[35002, 35005] LOOP
          IF pg_temp.t02_as(v_actor, pg_temp.t04_move_sql(v_p, 'refund', v_bank, 1000,
               pg_temp.t04_user(v_actor))) <> 'ok 1' THEN
            RAISE EXCEPTION 'FALLO el actor % no devuelve (guarda=%)', v_actor, v_guard;
          END IF;
        END LOOP;
        FOREACH v_actor IN ARRAY ARRAY[35001, 35003, 35004, 35006] LOOP
          v_result := pg_temp.t02_as(v_actor, pg_temp.t04_move_sql(v_p, 'refund', v_bank, 1000,
            pg_temp.t04_user(v_actor)));
          IF v_result <> 'error 42501' THEN
            RAISE EXCEPTION 'FALLO el actor % devolvió (guarda=%): %', v_actor, v_guard, v_result;
          END IF;
        END LOOP;
        -- A nombre de otro usuario, en dólares (con el guarda, la moneda de la cuenta lo frena antes) o con otro tipo.
        v_p := pg_temp.t04_bare(v_bank, 100000, 'wallet');
        IF pg_temp.t02_as(35001, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000,
             pg_temp.t04_user(35002))) <> 'error 42501'
           OR pg_temp.t02_as(35001, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000,
             pg_temp.t04_user(35001), p_currency => 'USD')) <> (CASE WHEN v_guard THEN 'error 23514' ELSE 'error 42501' END)
           OR pg_temp.t02_as(35001, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000,
             pg_temp.t04_user(35001), p_kind => 'adjustment')) <> 'error 42501' THEN
          RAISE EXCEPTION 'FALLO % / % / % (guarda=%)',
            pg_temp.t02_as(35001, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000, pg_temp.t04_user(35002))),
            pg_temp.t02_as(35001, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000, pg_temp.t04_user(35001), p_currency => 'USD')),
            pg_temp.t02_as(35001, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000, pg_temp.t04_user(35001), p_kind => 'adjustment')), v_guard;
        END IF;
        RAISE EXCEPTION 'pasada';
       EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN
          RAISE;
        END IF;
       END;
      END LOOP;

      -- La categoría no la elige quien cobra: el guarda la rechaza aunque exista y sea la correcta.
      v_p := pg_temp.t04_bare(v_bank, 100000, 'wallet');
      v_result := pg_temp.t02_as(35001, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000,
        pg_temp.t04_user(35001), p_category => v_category));
      IF v_result <> 'error 23514' THEN
        RAISE EXCEPTION 'FALLO el vendedor eligió la categoría: %', v_result;
      END IF;

      -- Sin leer: el vendedor no ve el movimiento que escribió, ni cuentas, ni saldos, ni categorías.
      v_p := pg_temp.t04_bare(v_bank, 100000, 'wallet');
      IF pg_temp.t02_as(35001, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000,
           pg_temp.t04_user(35001))) <> 'ok 1'
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.account_movements', 35001) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.financial_accounts', 35001) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.account_balances', 35001) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.movement_categories', 35001) <> 0 THEN
        RAISE EXCEPTION 'FALLO el vendedor lee el ledger, las cuentas, los saldos o las categorías';
      END IF;
      -- Tampoco los cobros: con la cuenta y la comisión de todos, `GROUP BY account_id` daría el extracto.
      IF pg_temp.b11g_scalar('SELECT count(*) FROM app.payments', 35001) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.payments', 35003) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.payments', 35004) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.payments', 35006) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.payments', 35002) = 0 THEN
        RAISE EXCEPTION 'FALLO quien cobra lee los cobros (cuenta y comisión de todos)';
      END IF;
      -- Las cuentas donde cobrar las ve quien cobra (también quien solo recibe señas) y no quien solo devuelve
      -- ni el depósito.
      IF pg_temp.b11g_scalar('SELECT count(*) FROM app.list_collection_accounts()', 35001) = 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.list_collection_accounts()', 35004) = 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.list_collection_accounts()', 35003) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.list_collection_accounts()', 35005) <> 0 THEN
        RAISE EXCEPTION 'FALLO quién ve las cuentas donde cobrar';
      END IF;
      -- `joda_api` no actualiza ni borra cobros: el paso a devuelto es una función de quien devuelve.
      IF pg_temp.t02_as(35002, 'UPDATE app.payments SET status = status') <> 'error 42501'
         OR pg_temp.t02_as(35002, 'DELETE FROM app.payments') <> 'error 42501'
         OR pg_temp.t02_as(35001, 'SELECT app.mark_payment_refunded(gen_random_uuid())') <> 'error 42501'
         OR pg_temp.t02_as(35001, 'SELECT * FROM app.payment_for_refund(gen_random_uuid(), NULL)') <> 'error 42501'
         OR pg_temp.t02_as(35001, 'SELECT app.order_unrevertable_payments(gen_random_uuid())') <> 'error 42501'
         OR pg_temp.t02_as(35002, 'SELECT * FROM app.payment_for_refund(gen_random_uuid(), NULL)') <> 'ok 0' THEN
        RAISE EXCEPTION 'FALLO los cobros se actualizan o se leen por una puerta que no debe';
      END IF;
      -- La política sola (sin disparadores: `session_replication_role = replica`, el bloque se deshace): quien no cobra no inserta un cobro, ni
      -- uno que nace devuelto.
      BEGIN
        SET LOCAL session_replication_role = replica;
        IF pg_temp.t02_as(35003, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet')) <> 'error 42501'
           OR pg_temp.t02_as(35006, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet')) <> 'error 42501'
           OR pg_temp.t02_as(35001, replace(pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet'),
                '''captured''', '''refunded''')) <> 'error 42501' THEN
          RAISE EXCEPTION 'FALLO la política de INSERT de cobros deja pasar a quien no debe';
        END IF;
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN
          RAISE;
        END IF;
      END;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 351 ─ RN-COB-04 y RN-COB-05, el guarda solo (las políticas de INSERT abiertas; el bloque se deshace):
-- quien no puede cobrar recibe 42501 ANTES de que el guarda lea nada, así que ni un cobro ajeno, ni
-- inexistente, ni una cuenta de otro tenant dan 23514 (que le diría qué existe); y un cobro de otro
-- tenant no se usa aunque el vendedor lo conozca.
SELECT pg_temp.expect_fail_like(351, 'Cobrar: el guarda solo no delata cobros ni cuentas ajenas',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 351');
      v_tenant uuid := pg_temp.c24_tenant(351);
      v_chart uuid;
      v_foreign_account uuid;
      v_foreign_payment uuid := gen_random_uuid();
      v_p uuid;
      v_result text;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 35101);
      PERFORM pg_temp.b18_actor('deposito', 35102);
      v_p := pg_temp.t04_bare(v_bank, 100000, 'wallet');
      -- Un cobro y una cuenta de otro tenant, creados antes de actuar como `joda_api`.
      PERFORM app.seed_chart_of_accounts(v_tenant);
      SELECT id INTO STRICT v_chart FROM app.chart_of_accounts
       WHERE tenant_id = v_tenant AND code = '1.1.01.010';
      INSERT INTO app.financial_accounts (tenant_id, name, account_type, currency, chart_account_id)
      VALUES (v_tenant, 'Banco ajeno 351', 'bank', 'PYG', v_chart) RETURNING id INTO v_foreign_account;
      INSERT INTO app.payments (id, tenant_id, method, status, amount_pyg, account_id, captured_at, created_at)
      VALUES (v_foreign_payment, v_tenant, 'wallet', 'captured', 5000, v_foreign_account, now(), now());

      ALTER POLICY account_movements_insert_payment ON app.account_movements WITH CHECK (true);
      -- Sin permiso: 42501 aunque la cuenta, el cobro o ambos no existan o sean ajenos.
      IF pg_temp.t02_as(35102, pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000, pg_temp.t04_user(35102))) <> 'error 42501'
         OR pg_temp.t02_as(35102, pg_temp.t04_move_sql(v_p, 'collection', v_foreign_account, 100000, pg_temp.t04_user(35102))) <> 'error 42501'
         OR pg_temp.t02_as(35102, pg_temp.t04_move_sql(v_foreign_payment, 'collection', v_foreign_account, 5000, pg_temp.t04_user(35102))) <> 'error 42501'
         OR pg_temp.t02_as(35102, pg_temp.t04_move_sql(gen_random_uuid(), 'collection', v_bank, 100000, pg_temp.t04_user(35102))) <> 'error 42501' THEN
        RAISE EXCEPTION 'FALLO el guarda solo dejó pasar o delató a quien no cobra';
      END IF;
      -- Con permiso, un cobro o una cuenta de otro tenant no se usan (23514, sin decir de quién son:
      -- el mismo error que un cobro que no existe).
      v_result := pg_temp.t02_as(35101,
        pg_temp.t04_move_sql(v_foreign_payment, 'collection', v_foreign_account, 5000, pg_temp.t04_user(35101)));
      IF v_result <> 'error 23514'
         OR pg_temp.t02_as(35101, pg_temp.t04_move_sql(gen_random_uuid(), 'collection', v_bank, 100000, pg_temp.t04_user(35101))) <> 'error 23514'
         OR pg_temp.t02_as(35101, pg_temp.t04_move_sql(v_p, 'collection', v_foreign_account, 100000, pg_temp.t04_user(35101))) <> 'error 23514' THEN
        RAISE EXCEPTION 'FALLO el cobro o la cuenta de otro tenant se usaron: %', v_result;
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 352 ─ RN-COB-05: el movimiento es el del cobro. Con el cobro existente de su tenant, la entrada y la
-- comisión son de SU cuenta, SU fecha y SU importe; una devolución es de ahora y no pasa de lo cobrado
-- (la suma de las anteriores cuenta); no se cobra dos veces; un cobro inexistente, una cuenta archivada y
-- un pasivo no reciben. El efectivo entra solo a la caja y la caja solo recibe efectivo.
SELECT pg_temp.expect_fail_like(352, 'El movimiento del cobro es el del cobro: cuenta, fecha, importe y devoluciones acotadas',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 352');
      v_other uuid := pg_temp.t01_account('wallet', 'PYG', 'Billetera 352');
      v_card uuid := pg_temp.t01_account('credit_card', 'PYG', 'Tarjeta 352');
      v_archived uuid := pg_temp.t01_account('bank', 'PYG', 'Archivada 352');
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_session uuid := pg_temp.c22_session(1000, 0);
      v_p uuid;
      v_paid uuid;
    BEGIN
      v_p := pg_temp.t04_bare(v_bank, 100000, 'wallet');
      -- Otra cuenta, otro importe, otra fecha.
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'collection', v_other, 100000), '%no es el del cobro%');
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'collection', v_bank, 99999), '%no es el del cobro%');
      PERFORM pg_temp.t01_rejects(
        pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000, p_at => now() - interval '1 day', p_created => now()),
        '%no es el del cobro%');
      -- La comisión de un cobro sin comisión no existe: un importe de cero no entra.
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'fee', v_bank, 0), '%amount_positive%');
      EXECUTE pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000);
      -- No se cobra dos veces.
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000), '%payment_once%');

      -- Devolver: de ahora, y entre todas no más de lo cobrado.
      v_paid := pg_temp.t04_collect(v_bank, 100000, 'wallet', p_flush => false);
      PERFORM pg_temp.t01_rejects(
        pg_temp.t04_move_sql(v_paid, 'refund', v_bank, 1000, p_at => now() - interval '1 hour',
                             p_created => now()),
        '%ocurre en el momento%');
      EXECUTE pg_temp.t04_move_sql(v_paid, 'refund', v_bank, 60000);
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_paid, 'refund', v_bank, 40001), '%superarían lo cobrado%');
      EXECUTE pg_temp.t04_move_sql(v_paid, 'refund', v_bank, 40000);
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_paid, 'refund', v_bank, 1), '%superarían lo cobrado%');

      -- Un cobro que no existe (o es de otro tenant) no recibe movimientos.
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(gen_random_uuid(), 'collection', v_bank, 100000),
        '%no existe en el tenant%');

      -- Una tarjeta o una deuda no recibe cobros ni paga devoluciones.
      v_p := pg_temp.t04_bare(v_card, 100000, 'wallet');
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'collection', v_card, 100000), '%es un pasivo%');

      -- Una cuenta archivada no recibe.
      v_p := pg_temp.t04_bare(v_archived, 100000, 'wallet');
      UPDATE app.financial_accounts SET archived_at = now(), archived_by = '22222222-2222-2222-2222-222222222222'
       WHERE id = v_archived;
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'collection', v_archived, 100000), '%archivada%');

      -- El efectivo entra solo a la caja y la caja solo recibe efectivo.
      v_p := pg_temp.t04_bare(v_bank, 100000, 'cash');
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'collection', v_bank, 100000),
        '%efectivo se cobra en la caja%');
      v_p := pg_temp.t04_bare(v_cash, 100000, 'card');
      PERFORM pg_temp.t01_rejects(
        pg_temp.t04_move_sql(v_p, 'collection', v_cash, 100000, p_session => v_session),
        '%efectivo se cobra en la caja%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 353 ─ RN-COB-06 y RN-CAJ-05: con la caja cerrada el cobro en efectivo se rechaza. La entrada a la
-- caja pide una sesión abierta (no hay entrada sin sesión ni con una cerrada), y
-- `app.lock_open_cash_session()` le dice al vendedor, que no lee sesiones, solo si hay una abierta. La
-- llama quien cobra o devuelve; el depósito no.
SELECT pg_temp.expect_fail_like(353, 'Caja cerrada: el cobro en efectivo se rechaza; la sesión abierta se bloquea sin leerla',
  $$DO $x$
    DECLARE
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_session uuid;
      v_p uuid;
      v_found uuid;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 35301);
      PERFORM pg_temp.b18_actor('deposito', 35302);
      -- Cerrada (no hay sesión abierta): sin sesión, 23514, y el vendedor ve que no hay.
      v_p := pg_temp.t04_bare(v_cash, 100000, 'cash');
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'collection', v_cash, 100000),
        '%solo se mueve con una sesión de caja abierta%');
      IF pg_temp.b11g_scalar('SELECT count(*) FROM app.lock_open_cash_session() s WHERE s IS NOT NULL', 35301) <> 0 THEN
        RAISE EXCEPTION 'FALLO el vendedor ve una sesión abierta que no hay';
      END IF;
      -- Abierta: la ve (y la bloquea), la entrada entra y cuenta en el esperado.
      v_session := pg_temp.c22_session(1000, 0);
      v_found := pg_temp.b11g_uuid('SELECT app.lock_open_cash_session()', 35301);
      IF v_found IS DISTINCT FROM v_session THEN
        RAISE EXCEPTION 'FALLO el vendedor no ve la sesión abierta: %', v_found;
      END IF;
      IF pg_temp.t02_as(35301, pg_temp.t04_move_sql(v_p, 'collection', v_cash, 100000,
           pg_temp.t04_user(35301), v_session)) <> 'ok 1' THEN
        RAISE EXCEPTION 'FALLO el vendedor no cobra en efectivo con la caja abierta';
      END IF;
      -- Cerrada otra vez: la sesión cerrada no admite movimientos.
      PERFORM pg_temp.c22_close(v_session, 101000, 0, 101000, 0);
      v_p := pg_temp.t04_bare(v_cash, 1000, 'cash');
      PERFORM pg_temp.t01_rejects(
        pg_temp.t04_move_sql(v_p, 'collection', v_cash, 1000, p_session => v_session),
        '%está cerrada%');
      -- El depósito no pregunta por la caja.
      IF pg_temp.t02_as(35302, 'SELECT app.lock_open_cash_session()') <> 'error 42501' THEN
        RAISE EXCEPTION 'FALLO el depósito consulta la sesión de caja';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 354 ─ RN-COB-07, el cobro mismo: la comisión es la configurada y no la elige quien cobra, un cobro a
-- una cuenta no se escribe sin permiso de cobrar, no cambia después (monto, cuenta, comisión, fecha ni
-- se le agrega cuenta a uno que no tenía) y solo pasa a «devuelto» con todo devuelto; un solo cobro por
-- pedido. Los cobros sin cuenta (webhooks) siguen solo por tenant.
SELECT pg_temp.expect_fail_like(354, 'El cobro a una cuenta: comisión configurada, quién lo escribe, inmutable y uno por pedido',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 354');
      v_order uuid := gen_random_uuid();
      v_other_order uuid := gen_random_uuid();
      v_p uuid;
      v_legacy uuid := gen_random_uuid();
      v_set text;
      v_result text;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 35401);
      PERFORM pg_temp.b18_actor('deposito', 35402);
      PERFORM pg_temp.b18_actor('manager', 35403);
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status)
      VALUES (v_order, '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-354A', 'draft'),
             (v_other_order, '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-INV-354B', 'draft');
      -- La comisión es la del medio: tarjeta 3,3 % (el v2), el resto 0; ni más ni menos.
      PERFORM pg_temp.t01_rejects(pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 100000, 'card', 0),
        '%no es la configurada%');
      PERFORM pg_temp.t01_rejects(pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 100000, 'card', 500),
        '%no es la configurada%');
      PERFORM pg_temp.t01_rejects(pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 100000, 'wallet', 330),
        '%no es la configurada%');
      -- Una comisión mal calculada, o que se come el cobro, la rechaza el CHECK.
      PERFORM pg_temp.t01_rejects(
        'UPDATE app.payments SET fee_pyg = 1 WHERE false; INSERT INTO app.payments (tenant_id, method, status, amount_pyg, account_id, fee_rate_bp, fee_pyg, captured_at, created_at)
         VALUES (''11111111-1111-1111-1111-111111111111'', ''card'', ''captured'', 100000, ''' || v_bank || ''', 330, 3301, now(), now())',
        '%payment_fee_consistent%');
      -- La tasa configurada por el dueño rige: con 500 puntos, la de 330 ya no vale.
      INSERT INTO app.collection_fee_rates (tenant_id, method, rate_bp, updated_by)
      VALUES ('11111111-1111-1111-1111-111111111111', 'card', 500, '22222222-2222-2222-2222-222222222222');
      PERFORM pg_temp.t01_rejects(pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 100000, 'card', 330),
        '%no es la configurada%');
      EXECUTE pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 100000, 'card', 500);

      -- Quién lo escribe: sin permiso de cobrar, 42501 (y no por la política: payments es por tenant).
      v_result := pg_temp.t02_as(35402, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet'));
      IF v_result <> 'error 42501'
         OR pg_temp.t02_as(35401, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet')) <> 'ok 1' THEN
        RAISE EXCEPTION 'FALLO quién escribe un cobro: %', v_result;
      END IF;

      -- Inmutable: ni monto, ni cuenta, ni comisión, ni fecha, ni se le da cuenta a uno que no tenía.
      v_p := pg_temp.t04_collect(v_bank, 100000, 'wallet', p_flush => false);
      FOREACH v_set IN ARRAY ARRAY['amount_pyg = 90000', 'method = ''other''', 'fee_rate_bp = 10',
                                   'captured_at = captured_at - interval ''1 day''',
                                   'sale_order_id = ''' || v_order || '''', 'provider = ''qr'''] LOOP
        PERFORM pg_temp.t01_rejects(format('UPDATE app.payments SET %s WHERE id = %L', v_set, v_p),
          '%no cambia: se devuelve%');
      END LOOP;
      INSERT INTO app.payments (id, tenant_id, method, status, amount_pyg, captured_at)
      VALUES (v_legacy, '11111111-1111-1111-1111-111111111111', 'card', 'captured', 5000, now());
      PERFORM pg_temp.t01_rejects(format('UPDATE app.payments SET account_id = %L WHERE id = %L', v_bank, v_legacy),
        '%no cambia: se devuelve%');
      -- Un cobro sin cuenta sigue por tenant: su estado cambia como siempre.
      UPDATE app.payments SET status = 'refunded' WHERE id = v_legacy;

      -- Estado: solo de cobrado a devuelto, con todo devuelto, y por quien devuelve.
      PERFORM pg_temp.t01_rejects(format('UPDATE app.payments SET status = ''refunded'' WHERE id = %L', v_p),
        '%no está devuelto por completo%');
      PERFORM pg_temp.t01_rejects(format('UPDATE app.payments SET status = ''failed'' WHERE id = %L', v_p),
        '%solo pasa de cobrado a devuelto%');
      EXECUTE pg_temp.t04_move_sql(v_p, 'refund', v_bank, 100000);
      v_result := pg_temp.t02_as(35401, format('SELECT app.mark_payment_refunded(%L)', v_p));
      IF v_result <> 'error 42501'
         OR pg_temp.t02_as(35403, format('SELECT app.mark_payment_refunded(%L)', v_p)) <> 'ok 1' THEN
        RAISE EXCEPTION 'FALLO quién devuelve un cobro: %', v_result;
      END IF;
      IF (SELECT status::text FROM app.payments WHERE id = v_p) <> 'refunded' THEN
        RAISE EXCEPTION 'FALLO el encargado no pasó el cobro a devuelto';
      END IF;
      PERFORM pg_temp.t01_rejects(format('UPDATE app.payments SET status = ''captured'' WHERE id = %L', v_p),
        '%solo pasa de cobrado a devuelto%');
      -- `set_updated_at` renueva la marca aunque se intente fijarla (joda_api ya no actualiza cobros).
      UPDATE app.payments SET updated_at = '2000-01-01T00:00:00Z' WHERE id = v_p;
      IF (SELECT updated_at FROM app.payments WHERE id = v_p) <= '2000-01-01T00:00:00Z' THEN
        RAISE EXCEPTION 'FALLO set_updated_at no renovó el cobro';
      END IF;

      -- Un solo cobro por pedido.
      PERFORM pg_temp.t04_collect(v_bank, 50000, 'wallet', NULL, NULL, v_order, false);
      PERFORM pg_temp.t01_rejects(pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 50000, 'wallet', NULL, v_order),
        '%one_collection_per_order%');
      PERFORM pg_temp.t04_collect(v_bank, 50000, 'wallet', NULL, NULL, v_other_order, false);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 355 ─ RN-COB-08, la comisión configurable: la lee quien administra y quien lee cuentas; la escribe
-- solo el dueño (que además la lee); el vendedor, el depósito y un rol que escribe sin leer no ven
-- ni cambian nada, tampoco con un UPDATE sin WHERE. Sin fila rige el valor del v2 (tarjeta 3,3 %). Quien
-- cobra la consulta con `app.collection_fee_rate_bp()`, de su tenant, sin leer la tabla. Tope 10 %.
SELECT pg_temp.expect_fail_like(355, 'La comisión: la configura el dueño, la consulta quien cobra, y rige el valor del v2 sin fila',
  $$DO $x$
    DECLARE
      v_other uuid := pg_temp.c24_tenant(355);
      v_set text := 'UPDATE app.collection_fee_rates SET rate_bp = 100';
      v_ins text := 'INSERT INTO app.collection_fee_rates (tenant_id, method, rate_bp) VALUES (%L, %L, 250)';
    BEGIN
      PERFORM pg_temp.b18_actor('owner', 35501);
      PERFORM pg_temp.b18_actor('manager', 35502);
      PERFORM pg_temp.b18_actor('vendedor', 35503);
      PERFORM pg_temp.b18_actor('deposito', 35504);
      PERFORM pg_temp.t01_role(35505, 't04-escribe-sin-leer', ARRAY['accounting.account:write']);
      -- Sin fila: 330 en tarjeta, 0 en lo demás; el de un tenant sin filas, igual.
      IF pg_temp.b11g_scalar('SELECT app.collection_fee_rate_bp(''card'')', 35503) <> 330
         OR pg_temp.b11g_scalar('SELECT app.collection_fee_rate_bp(''wallet'')', 35503) <> 0
         OR pg_temp.b11g_scalar('SELECT app.collection_fee_rate_bp(''card'')', 35501) <> 330
         OR app.collection_fee_rate_for(v_other, 'card') <> 330 THEN
        RAISE EXCEPTION 'FALLO el valor del v2 sin fila no rige';
      END IF;
      -- La consulta es de quien cobra o lee cuentas: el depósito no.
      IF pg_temp.t02_as(35504, 'SELECT app.collection_fee_rate_bp(''card'')') <> 'ok 1'
         OR pg_temp.b11g_scalar('SELECT count(*) FROM (SELECT app.collection_fee_rate_bp(''card'') AS r) x WHERE r IS NOT NULL', 35504) <> 0 THEN
        RAISE EXCEPTION 'FALLO el depósito conoce la comisión';
      END IF;
      -- Alta: solo el dueño; el encargado, el vendedor y el que escribe sin leer, 42501; el de otro
      -- tenant, también.
      IF pg_temp.t02_as(35501, format(v_ins, '11111111-1111-1111-1111-111111111111', 'card')) <> 'ok 1'
         OR pg_temp.t02_as(35502, format(v_ins, '11111111-1111-1111-1111-111111111111', 'wallet')) <> 'error 42501'
         OR pg_temp.t02_as(35503, format(v_ins, '11111111-1111-1111-1111-111111111111', 'wallet')) <> 'error 42501'
         OR pg_temp.t02_as(35505, format(v_ins, '11111111-1111-1111-1111-111111111111', 'wallet')) <> 'error 42501'
         OR pg_temp.t02_as(35501, format(v_ins, v_other, 'wallet')) <> 'error 42501' THEN
        RAISE EXCEPTION 'FALLO quién configura la comisión';
      END IF;
      -- Con la fila, rige la del dueño; la leen el dueño y el encargado.
      IF pg_temp.b11g_scalar('SELECT app.collection_fee_rate_bp(''card'')', 35503) <> 250
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.collection_fee_rates', 35502) <> 1
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.collection_fee_rates', 35503) <> 0
         OR pg_temp.b11g_scalar('SELECT count(*) FROM app.collection_fee_rates', 35505) <> 0 THEN
        RAISE EXCEPTION 'FALLO la tasa configurada no rige o la lee quien no debe';
      END IF;
      -- Modificar: el dueño sí; los demás, cero filas (también sin WHERE).
      IF pg_temp.t02_as(35501, v_set || ' WHERE method = ''card''') <> 'ok 1'
         OR pg_temp.t02_as(35502, v_set) <> 'ok 0'
         OR pg_temp.t02_as(35503, v_set) <> 'ok 0'
         OR pg_temp.t02_as(35505, v_set) <> 'ok 0' THEN
        RAISE EXCEPTION 'FALLO quién modifica la comisión: % % % %',
          pg_temp.t02_as(35501, v_set || ' WHERE method = ''card'''), pg_temp.t02_as(35502, v_set),
          pg_temp.t02_as(35503, v_set), pg_temp.t02_as(35505, v_set);
      END IF;
      -- El tope del 10 % y no hay tasa para una seña aplicada.
      PERFORM pg_temp.t01_rejects(
        'INSERT INTO app.collection_fee_rates (tenant_id, method, rate_bp, updated_by) VALUES
           (''11111111-1111-1111-1111-111111111111'', ''other'', 1001, ''22222222-2222-2222-2222-222222222222'')',
        '%rate_range%');
      PERFORM pg_temp.t01_rejects(
        'INSERT INTO app.collection_fee_rates (tenant_id, method, rate_bp, updated_by) VALUES
           (''11111111-1111-1111-1111-111111111111'', ''deposit_applied'', 100, ''22222222-2222-2222-2222-222222222222'')',
        '%fee_rate_method%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 356 ─ RN-COB-09, la seña con su cobro: al `COMMIT` el monto de la seña es el del cobro (que no está
-- enganchado a un pedido) y lo devuelto es la suma de las devoluciones del cobro, en los dos sentidos
-- (un movimiento de devolución sin tocar la seña, o la seña que declara de más). Una seña anterior a
-- WP-T04 (sin cobro) o con un cobro que no pasa por una cuenta no se controla.
SELECT pg_temp.expect_fail_like(356, 'La seña cuadra con su cobro y con sus devoluciones',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 356');
      v_customer uuid;
      v_p uuid;
      v_deposit uuid := gen_random_uuid();
      v_order uuid := gen_random_uuid();
      v_legacy uuid := gen_random_uuid();
    BEGIN
      SELECT id INTO v_customer FROM app.customers
       WHERE tenant_id = '11111111-1111-1111-1111-111111111111' LIMIT 1;
      IF v_customer IS NULL THEN
        INSERT INTO app.customers (tenant_id, full_name) VALUES
          ('11111111-1111-1111-1111-111111111111', 'Cliente 356') RETURNING id INTO v_customer;
      END IF;
      -- El monto distinto del cobro (cada caso se deshace: un cobro suelto deja eventos pendientes).
      BEGIN
        v_p := pg_temp.t04_collect(v_bank, 100000, 'wallet', p_flush => false, p_no_order => true);
        INSERT INTO app.customer_deposits (id, tenant_id, customer_id, amount_pyg, payment_id)
        VALUES (v_deposit, '11111111-1111-1111-1111-111111111111', v_customer, 99999, v_p);
        PERFORM pg_temp.t04_rejects('SELECT 1', '%no coincide con su cobro%');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN
          RAISE;
        END IF;
      END;
      -- La seña de un cobro enganchado a un pedido no es una seña.
      BEGIN
        v_order := pg_temp.t04_order(100000);
        INSERT INTO app.customer_deposits (id, tenant_id, customer_id, amount_pyg, payment_id)
        VALUES (v_deposit, '11111111-1111-1111-1111-111111111111', v_customer, 100000,
                pg_temp.t04_collect(v_bank, 100000, 'wallet', NULL, NULL, v_order, false));
        PERFORM pg_temp.t04_rejects('SELECT 1', '%de un pedido y de una seña a la vez%');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN
          RAISE;
        END IF;
      END;
      v_p := pg_temp.t04_collect(v_bank, 100000, 'wallet', p_flush => false, p_no_order => true);

      -- La seña de verdad: cuadra. Devolver sin declararlo no cuadra; declarar sin devolver, tampoco.
      INSERT INTO app.customer_deposits (id, tenant_id, customer_id, amount_pyg, payment_id)
      VALUES (v_deposit, '11111111-1111-1111-1111-111111111111', v_customer, 100000, v_p);
      PERFORM pg_temp.t04_flush();
      EXECUTE pg_temp.t04_move_sql(v_p, 'refund', v_bank, 30000);
      PERFORM pg_temp.t04_rejects('SELECT 1', '%declara 0 devueltos y sus devoluciones suman 30000%');
      UPDATE app.customer_deposits SET refunded_pyg = 30000 WHERE id = v_deposit;
      PERFORM pg_temp.t04_flush();
      -- Declarar de más (la devolución no baja: se prueba aparte y se deshace).
      BEGIN
        UPDATE app.customer_deposits SET refunded_pyg = 40000 WHERE id = v_deposit;
        PERFORM pg_temp.t04_rejects('SELECT 1', '%declara 40000 devueltos y sus devoluciones suman 30000%');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN
          RAISE;
        END IF;
      END;

      -- Una seña sin cobro (anterior a T04) se devuelve como siempre, sin movimiento.
      INSERT INTO app.customer_deposits (id, tenant_id, customer_id, amount_pyg)
      VALUES (v_legacy, '11111111-1111-1111-1111-111111111111', v_customer, 50000);
      UPDATE app.customer_deposits SET refunded_pyg = 10000 WHERE id = v_legacy;
      PERFORM pg_temp.t04_flush();
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 357 ─ La forma: los controles diferidos son disparadores de restricción diferidos y sin EXECUTE para
-- PUBLIC; las funciones nuevas no se ejecutan por PUBLIC y las que `joda_api` llama son exactamente
-- dos; hay seis políticas de INSERT sobre el ledger (las dos últimas son de WP-T05), la de la caja y la de ajustes excluyen los
-- movimientos de cobro y la de cobros pide cobrar o devolver sin pedir leer; `account_movements_insert_manage`
-- sigue con `transfer_id IS NULL`; el índice que impide cobrar dos veces existe; la tabla de comisiones
-- tiene RLS forzada y sin políticas abiertas; y no hay permisos nuevos (el catálogo no cambió).
SELECT pg_temp.expect_true(357,
  'Cobros: controles diferidos, políticas de INSERT, funciones del vendedor e índices',
  (SELECT count(*) FROM pg_trigger t
    WHERE t.tgname IN ('trg_payment_movements_complete', 'trg_deposit_payment_matches',
                       'trg_refund_matches_deposit')
      AND t.tgconstraint <> 0 AND t.tgdeferrable AND t.tginitdeferred
      AND (t.tgtype & 2) = 0 AND (t.tgtype & 4) = 4) = 3
  AND NOT EXISTS (
    SELECT 1 FROM pg_proc f
     WHERE f.proname IN ('check_payment_movements', 'check_deposit_payment', 'guard_payment',
                         'payment_writer_allowed', 'payment_target_allowed', 'collection_fee_rate_for')
       AND f.pronamespace = 'app'::regnamespace
       AND has_function_privilege('public', f.oid, 'EXECUTE'))
  AND NOT has_function_privilege('public', 'app.lock_open_cash_session()'::regprocedure, 'EXECUTE')
  AND has_function_privilege('joda_api', 'app.lock_open_cash_session()'::regprocedure, 'EXECUTE')
  AND has_function_privilege('joda_api', 'app.collection_fee_rate_bp(app.payment_method)'::regprocedure, 'EXECUTE')
  AND (SELECT count(*) FROM pg_policy p
        WHERE p.polrelid = 'app.account_movements'::regclass AND p.polcmd = 'a') = 6
  AND EXISTS (SELECT 1 FROM pg_policy p
               WHERE p.polrelid = 'app.account_movements'::regclass AND p.polname = 'account_movements_insert_cashbox'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%payment_id IS NULL%')
  AND EXISTS (SELECT 1 FROM pg_policy p
               WHERE p.polrelid = 'app.account_movements'::regclass AND p.polname = 'account_movements_insert_manage'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%transfer_id IS NULL%')
  AND EXISTS (SELECT 1 FROM pg_policy p
               WHERE p.polrelid = 'app.account_movements'::regclass AND p.polname = 'account_movements_insert_payment'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%payment_id IS NOT NULL%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%sales.order:refund%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.deposit:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) NOT LIKE '%account:read%')
  AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'app'
                 AND indexname IN ('account_movements_payment_once', 'payments_one_collection_per_order')
              HAVING count(*) = 2)
  AND (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class
        WHERE oid = 'app.collection_fee_rates'::regclass)
  AND NOT EXISTS (
    SELECT 1 FROM pg_policy p
     WHERE p.polrelid = 'app.collection_fee_rates'::regclass AND p.polpermissive
       AND (p.polcmd = '*' OR (p.polcmd = 'r' AND COALESCE(pg_get_expr(p.polqual, p.polrelid), 'true') = 'true')))
  AND NOT has_table_privilege('joda_api', 'app.collection_fee_rates', 'DELETE')
  AND NOT EXISTS (SELECT 1 FROM app.permissions
                   WHERE code IN ('accounting.collection:write', 'accounting.payment:write'))
  -- payments: sin la política abierta, solo lectura con cuentas e inserción de quien cobra, sin UPDATE ni DELETE.
  AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'app.payments'::regclass AND p.polname = 'tenant_access')
  AND (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'app.payments'::regclass AND p.polpermissive) = 2
  AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'app.payments'::regclass AND p.polname = 'payments_read'
                 AND pg_get_expr(p.polqual, p.polrelid) LIKE '%accounting.account:read%')
  AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'app.payments'::regclass AND p.polname = 'payments_insert'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%account_id IS NOT NULL%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%captured%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%sales.order:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.deposit:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%sale_order_id IS NOT NULL%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%sale_order_id IS NULL%')
  AND NOT has_table_privilege('joda_api', 'app.payments', 'UPDATE')
  AND NOT has_table_privilege('joda_api', 'app.payments', 'DELETE')
  AND NOT EXISTS (
    SELECT 1 FROM pg_proc f
     WHERE f.proname IN ('payment_for_refund', 'mark_payment_refunded', 'order_unrevertable_payments',
                         'guard_deposit_payment_immutable')
       AND f.pronamespace = 'app'::regnamespace
       AND has_function_privilege('public', f.oid, 'EXECUTE'))
  AND has_function_privilege('joda_api', 'app.payment_for_refund(uuid, uuid)'::regprocedure, 'EXECUTE')
  AND has_function_privilege('joda_api', 'app.mark_payment_refunded(uuid)'::regprocedure, 'EXECUTE')
  AND has_function_privilege('joda_api', 'app.order_unrevertable_payments(uuid)'::regprocedure, 'EXECUTE')
  AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_deposit_payment_immutable' AND NOT tgisinternal)
  AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'app' AND indexname = 'customer_deposits_one_per_payment'));


-- 358 ─ RN-COB-03 y RN-COB-05, no se acuña plata (ronda 1 de revisión). El vendedor inserta el cobro
-- y sus movimientos a su nombre; al `COMMIT` el cobro es de UN pedido cobrable (no borrador ni
-- cancelado) por lo que falta cobrar (total menos señas aplicadas) o de UNA seña; no nace devuelto; y
-- las fechas: el registro es de ahora (5 minutos de holgura), la del cobro puede ser anterior (como
-- el v2) y ninguna es futura. Cada caso se deshace solo.
CREATE OR REPLACE FUNCTION pg_temp.t04_mint(p_actor int, p_setup text, p_pattern text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_message text;
BEGIN
  BEGIN
    EXECUTE p_setup;
    PERFORM pg_temp.t04_flush();
    RAISE EXCEPTION 'FALLO se aceptó: %', p_setup;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message LIKE 'FALLO se aceptó%' THEN
      RAISE;
    END IF;
    IF v_message NOT LIKE p_pattern THEN
      RAISE EXCEPTION 'FALLO rechazado por otro motivo (%): %', p_setup, v_message;
    END IF;
  END;
END $$;

-- Un cobro del vendedor `p_actor`: el cobro y su entrada (y su comisión), cada uno como él.
CREATE OR REPLACE FUNCTION pg_temp.t04_sell(
  p_actor int, p_account uuid, p_amount bigint, p_order uuid, p_method text DEFAULT 'wallet'
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := gen_random_uuid();
BEGIN
  IF pg_temp.t02_as(p_actor, pg_temp.t04_payment_sql(v_id, p_account, p_amount, p_method, NULL, p_order)) <> 'ok 1'
     OR pg_temp.t02_as(p_actor, pg_temp.t04_move_sql(v_id, 'collection', p_account, p_amount,
          pg_temp.t04_user(p_actor))) <> 'ok 1' THEN
    RAISE EXCEPTION 'FALLO el vendedor no pudo cobrar';
  END IF;
  RETURN v_id;
END $$;

SELECT pg_temp.expect_fail_like(358, 'Un cobro es de un pedido cobrable por lo que falta, o de una seña; sin fechas inventadas',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 358');
      v_customer uuid;
      v_order uuid;
      v_dep uuid;
      v_id uuid;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 35801);
      -- Control positivo: un cobro por el total de un pedido pagado entra (con sus dos movimientos).
      v_order := pg_temp.t04_order(100000);
      v_id := pg_temp.t04_sell(35801, v_bank, 100000, v_order);
      PERFORM pg_temp.t04_flush();

      -- Un cobro suelto, sin pedido ni seña, por una fortuna.
      PERFORM pg_temp.t04_mint(35801,
        format('SELECT pg_temp.t04_sell(35801, %L, 900000000000, NULL)', v_bank),
        '%no es de un pedido ni de una seña%');
      -- Un cobro a un pedido en borrador, o cancelado, o ajeno al monto.
      PERFORM pg_temp.t04_mint(35801,
        format('SELECT pg_temp.t04_sell(35801, %L, 777000, %L)', v_bank, pg_temp.t04_order(777000, 'draft')),
        '%es de un pedido que no se cobra%');
      PERFORM pg_temp.t04_mint(35801,
        format('SELECT pg_temp.t04_sell(35801, %L, 5000, %L)', v_bank, pg_temp.t04_order(5000, 'cancelled')),
        '%es de un pedido que no se cobra%');
      PERFORM pg_temp.t04_mint(35801,
        format('SELECT pg_temp.t04_sell(35801, %L, 900000, %L)', v_bank, pg_temp.t04_order(100000)),
        '%no es lo que falta cobrar del pedido%');
      PERFORM pg_temp.t04_mint(35801,
        format('SELECT pg_temp.t04_sell(35801, %L, 99999, %L)', v_bank, pg_temp.t04_order(100000)),
        '%no es lo que falta cobrar del pedido%');

      -- Lo que falta cobrar es el total menos las señas aplicadas.
      INSERT INTO app.customers (id, tenant_id, full_name, email, phone)
      VALUES ('aaaaaaaa-0000-0000-0000-000000000358', '11111111-1111-1111-1111-111111111111',
              'Cliente 358', 'c358@example.com', '+595 985 000358');
      v_customer := 'aaaaaaaa-0000-0000-0000-000000000358';
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status, subtotal_pyg, total_pyg)
      VALUES ('35800000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
              'bbbbbbbb-0000-0000-0000-000000000001', v_customer, 'VTA-INV-358', 'awaiting_payment',
              400000, 400000);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_customer, 100000, 100000)
      RETURNING id INTO v_dep;
      INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_dep, '35800000-0000-0000-0000-000000000001', 100000);
      PERFORM pg_temp.t04_mint(35801,
        format('SELECT pg_temp.t04_sell(35801, %L, 400000, %L)', v_bank, '35800000-0000-0000-0000-000000000001'::uuid),
        '%no es lo que falta cobrar del pedido%');
      v_id := pg_temp.t04_sell(35801, v_bank, 300000, '35800000-0000-0000-0000-000000000001');
      PERFORM pg_temp.t04_flush();

      -- Nace cobrado y de ahora. La fecha del cobro puede ser anterior (el v2) y no futura.
      IF pg_temp.t02_as(35801, replace(pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet'),
           '''captured''', '''refunded''')) <> 'error 23514'
         OR pg_temp.t02_as(35801, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet',
              NULL, NULL, now() + interval '5 years')) <> 'error JT001'
         OR pg_temp.t02_as(35801, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet',
              NULL, NULL, '1990-01-01 00:00:00+00')) <> 'error JT001' THEN
        RAISE EXCEPTION 'FALLO un cobro con estado o registro inventado entró';
      END IF;
      -- La fecha del cobro (captured_at) anterior sí; futura no.
      IF pg_temp.t02_as(35801, format(
           'INSERT INTO app.payments (tenant_id, sale_order_id, method, status, amount_pyg, account_id,
              fee_rate_bp, fee_pyg, captured_at, created_at)
            VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''wallet'', ''captured'', 1000, %L, 0, 0,
                    ''1990-01-01 00:00:00+00'', now())', pg_temp.t04_order(1000), v_bank)) <> 'ok 1'
         OR pg_temp.t02_as(35801, format(
           'INSERT INTO app.payments (tenant_id, sale_order_id, method, status, amount_pyg, account_id,
              fee_rate_bp, fee_pyg, captured_at, created_at)
            VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''wallet'', ''captured'', 1000, %L, 0, 0,
                    now() + interval ''1 day'', now())', pg_temp.t04_order(1000), v_bank)) <> 'error 23514' THEN
        RAISE EXCEPTION 'FALLO la fecha del cobro: la anterior entra y la futura no';
      END IF;
      -- Un movimiento de cobro con registro de otro día no entra.
      v_id := pg_temp.t04_bare(v_bank, 2000, 'wallet');
      IF pg_temp.t02_as(35801, pg_temp.t04_move_sql(v_id, 'collection', v_bank, 2000,
           pg_temp.t04_user(35801), p_at => now() + interval '5 years')) <> 'error JT001'
         OR pg_temp.t02_as(35801, pg_temp.t04_move_sql(v_id, 'collection', v_bank, 2000,
              pg_temp.t04_user(35801), p_at => now() - interval '3 years')) <> 'error JT001' THEN
        RAISE EXCEPTION 'FALLO un movimiento de cobro con fecha de registro inventada entró';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 359 ─ RN-COB-09, la seña y su cobro no se separan (ronda 1 de revisión). El cobro de una seña no
-- cambia (`payment_id = NULL` dejaría devolverla sin egreso), su monto tampoco, un cobro sirve a una sola
-- seña y la seña nace con un cobro cobrado.
SELECT pg_temp.expect_fail_like(359, 'La seña: su cobro y su monto no cambian, y un cobro no sirve a dos señas',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 359');
      v_customer uuid;
      v_p uuid;
      v_other uuid;
      v_deposit uuid := gen_random_uuid();
    BEGIN
      INSERT INTO app.customers (id, tenant_id, full_name, email, phone)
      VALUES ('aaaaaaaa-0000-0000-0000-000000000359', '11111111-1111-1111-1111-111111111111',
              'Cliente 359', 'c359@example.com', '+595 985 000359');
      v_customer := 'aaaaaaaa-0000-0000-0000-000000000359';
      v_p := pg_temp.t04_collect(v_bank, 100000, 'wallet', p_flush => false, p_no_order => true);
      v_other := pg_temp.t04_collect(v_bank, 50000, 'wallet', p_flush => false);
      INSERT INTO app.customer_deposits (id, tenant_id, customer_id, amount_pyg, payment_id)
      VALUES (v_deposit, '11111111-1111-1111-1111-111111111111', v_customer, 100000, v_p);
      PERFORM pg_temp.t04_flush();
      -- Desligarla, o cambiarla por otro cobro, no.
      PERFORM pg_temp.t01_rejects(format('UPDATE app.customer_deposits SET payment_id = NULL WHERE id = %L', v_deposit),
        '%no cambia%');
      PERFORM pg_temp.t01_rejects(format('UPDATE app.customer_deposits SET payment_id = %L WHERE id = %L', v_other, v_deposit),
        '%no cambia%');
      -- El monto tampoco (ni siquiera junto con el cobro).
      PERFORM pg_temp.t01_rejects(format('UPDATE app.customer_deposits SET amount_pyg = 90000 WHERE id = %L', v_deposit),
        '%no cambia%');
      -- Un cobro, una sola seña.
      PERFORM pg_temp.t01_rejects(format(
        'INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, payment_id)
         VALUES (''11111111-1111-1111-1111-111111111111'', %L, 100000, %L)', v_customer, v_p),
        '%one_per_payment%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 360 ─ La forma del movimiento y del cobro: lo que prohíben los CHECK y el guarda, uno por uno (ronda
-- 1 de revisión). La entrada entra y la devolución sale (`account_movement_payment_shape`: sentido,
-- tipo común y guaraníes), nada ocurre en el futuro ni la caja se mueve a otra hora
-- (`account_movement_payment_date`), el cobro no es anterior a su registro ni es una seña aplicada
-- (`payment_account_is_captured`), una comisión exige cuenta (`payment_fee_needs_account`), y un cobro
-- sin cuenta no recibe movimientos. Los CHECK se prueban con el guarda apagado: solo ellos hablan.
SELECT pg_temp.expect_fail_like(360, 'El movimiento y el cobro: sentido, tipo, moneda, fechas, comisión y cuenta',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 360');
      v_usd uuid := pg_temp.t01_account('bank', 'USD', 'Banco USD 360');
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_session uuid := pg_temp.c22_session(1000, 0);
      v_p uuid;
      v_legacy uuid := gen_random_uuid();
    BEGIN
      v_p := pg_temp.t04_bare(v_bank, 100000, 'wallet');
      ALTER TABLE app.account_movements DISABLE TRIGGER trg_account_movement_guard;
      -- Sentido: la entrada no sale, la devolución no entra.
      PERFORM pg_temp.t01_rejects(replace(pg_temp.t04_move_sql(v_p, 'collection', v_bank, 1000), '''in''', '''out'''),
        '%account_movement_payment_shape%');
      PERFORM pg_temp.t01_rejects(replace(pg_temp.t04_move_sql(v_p, 'refund', v_bank, 1000), '''out''', '''in'''),
        '%account_movement_payment_shape%');
      -- Tipo común y guaraníes.
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'collection', v_bank, 1000, p_kind => 'adjustment'),
        '%account_movement_payment_shape%');
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_p, 'collection', v_usd, 1000, p_currency => 'USD'),
        '%account_movement_payment_shape%');
      -- Nada del futuro.
      PERFORM pg_temp.t01_rejects(
        pg_temp.t04_move_sql(v_p, 'collection', v_bank, 1000, p_at => now() + interval '1 day', p_created => now()),
        '%account_movement_payment_date%');
      -- La caja se mueve en el momento: ni una hora antes.
      PERFORM pg_temp.t01_rejects(
        pg_temp.t04_move_sql(pg_temp.t04_bare(v_cash, 1000, 'cash'), 'collection', v_cash, 1000,
          p_session => v_session, p_at => now() - interval '1 hour', p_created => now()),
        '%account_movement_payment_date%');
      ALTER TABLE app.account_movements ENABLE TRIGGER trg_account_movement_guard;

      -- El cobro: no anterior a su registro, no una seña aplicada.
      PERFORM pg_temp.t01_rejects(format(
        'INSERT INTO app.payments (tenant_id, sale_order_id, method, status, amount_pyg, account_id,
           fee_rate_bp, fee_pyg, captured_at, created_at)
         VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''wallet'', ''captured'', 1000, %L, 0, 0,
                 now() + interval ''1 day'', now())', pg_temp.t04_order(1000), v_bank),
        '%payment_account_is_captured%');
      PERFORM pg_temp.t01_rejects(format(
        'INSERT INTO app.payments (tenant_id, sale_order_id, method, status, amount_pyg, account_id,
           fee_rate_bp, fee_pyg, captured_at, created_at)
         VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''deposit_applied'', ''captured'', 1000, %L, 0, 0,
                 now(), now())', pg_temp.t04_order(1000), v_bank),
        '%payment_account_is_captured%');
      -- Sin cuenta no hay comisión.
      PERFORM pg_temp.t01_rejects(
        'INSERT INTO app.payments (tenant_id, method, status, amount_pyg, fee_rate_bp, fee_pyg, captured_at)
         VALUES (''11111111-1111-1111-1111-111111111111'', ''card'', ''captured'', 100000, 330, 3300, now())',
        '%payment_fee_needs_account%');

      -- Un cobro sin cuenta (un webhook) no recibe movimientos de cobro.
      INSERT INTO app.payments (id, tenant_id, method, status, amount_pyg, captured_at)
      VALUES (v_legacy, '11111111-1111-1111-1111-111111111111', 'card', 'captured', 5000, now());
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_legacy, 'collection', v_bank, 5000),
        '%no existe en el tenant del movimiento%');
      PERFORM pg_temp.t01_rejects(pg_temp.t04_move_sql(v_legacy, 'refund', v_bank, 1000),
        '%no existe en el tenant del movimiento%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 361 ─ RN-COB-09 y ADR-013, las categorías de la seña, y la entrada de un cobro no se anula a mano. Una
-- seña recibida no es ingreso de venta: la entrada va a `deposit` (sentido `in`), su devolución a
-- `deposit_refund`; los de un pedido a `sale` y `sale_refund`; la comisión a `fees` en los dos. Las
-- cuatro son categorías protegidas. Anular a mano el movimiento de un cobro deja al cobro sin su
-- entrada: se rechaza (lo cobrado se devuelve).
SELECT pg_temp.expect_fail_like(361, 'La seña tiene su categoría; el movimiento de un cobro no se anula a mano',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 361');
      v_dep uuid;
      v_sale uuid;
      v_entry uuid;
      v_codes text;
    BEGIN
      v_dep := pg_temp.t04_collect(v_bank, 100000, 'card', p_flush => false, p_no_order => true);
      v_sale := pg_temp.t04_collect(v_bank, 100000, 'card', p_flush => false);
      EXECUTE pg_temp.t04_move_sql(v_dep, 'refund', v_bank, 10000);
      EXECUTE pg_temp.t04_move_sql(v_sale, 'refund', v_bank, 10000);
      SELECT string_agg(c.system_code || ':' || m.direction, ' ' ORDER BY m.payment_component, c.system_code)
        INTO v_codes
        FROM app.account_movements m JOIN app.movement_categories c ON c.id = m.category_id
       WHERE m.payment_id = v_dep;
      IF v_codes <> 'deposit:in fees:out deposit_refund:out' THEN
        RAISE EXCEPTION 'FALLO las categorías de la seña son %', v_codes;
      END IF;
      SELECT string_agg(c.system_code || ':' || m.direction, ' ' ORDER BY m.payment_component, c.system_code)
        INTO v_codes
        FROM app.account_movements m JOIN app.movement_categories c ON c.id = m.category_id
       WHERE m.payment_id = v_sale;
      IF v_codes <> 'sale:in fees:out sale_refund:out' THEN
        RAISE EXCEPTION 'FALLO las categorías del cobro del pedido son %', v_codes;
      END IF;
      IF NOT (app.movement_category_is_protected('deposit') AND app.movement_category_is_protected('deposit_refund')
              AND app.movement_category_is_protected('sale_refund')) THEN
        RAISE EXCEPTION 'FALLO las categorías de cobro no son protegidas';
      END IF;

      -- La entrada de un cobro no se anula a mano.
      SELECT m.id INTO v_entry FROM app.account_movements m
       WHERE m.payment_id = v_sale AND m.payment_component = 'collection';
      PERFORM pg_temp.t01_rejects(format(
        'INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency, amount_minor,
            fx_rate_to_pyg, amount_pyg, concept, reverses_movement_id, created_by)
         VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''reversal'', ''out'', ''PYG'', 100000, 1, 100000,
                 ''Anulación a mano'', %L, ''22222222-2222-2222-2222-222222222222'')', v_bank, v_entry),
        '%no se anula: se devuelve el cobro%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 362 ─ RN-COB-04, aislamiento por tenant de las funciones del cobro (ronda 2 de revisión). Las tres
-- (`payment_for_refund`, `mark_payment_refunded`, `order_unrevertable_payments`) son `SECURITY
-- DEFINER`: ven todos los tenants y su único aislamiento es el `tenant_id` que ellas mismas filtran.
-- Quien devuelve en OTRO tenant, con el permiso completo, no ve el cobro ni el pedido de este, no
-- cuenta sus cobros y no cambia su estado, ni conociendo los ids. Control positivo: el encargado de este
-- tenant ve el cobro, cuenta el cobro sin cuenta del pedido y lo pasa a devuelto.
CREATE OR REPLACE FUNCTION pg_temp.t04_tenant_as(p_actor int, p_tenant uuid, p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  BEGIN
    SET LOCAL ROLE joda_api;
    PERFORM set_config('app.user_id', ('b1800000-0000-0000-0000-' || lpad(p_actor::text, 12, '0')), true),
            set_config('app.tenant_id', p_tenant::text, true),
            set_config('app.audience', 'staff', true),
            set_config('app.session_id', ('b1850000-0000-0000-0000-' || lpad(p_actor::text, 12, '0')), true);
    EXECUTE p_sql INTO v;
    v := 'ok ' || COALESCE(v, '');
  EXCEPTION WHEN others THEN
    v := 'error ' || SQLSTATE;
  END;
  RESET ROLE;
  RETURN v;
END $$;

SELECT pg_temp.expect_fail_like(362, 'Quien devuelve en otro tenant no ve ni cambia los cobros de este',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 362');
      v_other uuid := pg_temp.c24_tenant(362);
      v_p uuid;
      v_q uuid;
      v_order uuid;
    BEGIN
      PERFORM pg_temp.b18_actor('manager', 36201);
      PERFORM pg_temp.b18_actor('manager', 36202, v_other);
      -- Un cobro devuelto por completo (que el disparador dejaría pasar a devuelto) y otro igual para el
      -- control positivo; el primero lleva además un cobro sin cuenta (un webhook) en su pedido.
      v_p := pg_temp.t04_collect(v_bank, 100000, 'wallet');
      v_q := pg_temp.t04_collect(v_bank, 100000, 'wallet');
      EXECUTE pg_temp.t04_move_sql(v_p, 'refund', v_bank, 100000);
      EXECUTE pg_temp.t04_move_sql(v_q, 'refund', v_bank, 100000);
      SELECT sale_order_id INTO v_order FROM app.payments WHERE id = v_p;
      INSERT INTO app.payments (tenant_id, sale_order_id, method, status, amount_pyg, captured_at)
      VALUES ('11111111-1111-1111-1111-111111111111', v_order, 'card', 'captured', 5000, now());

      -- Este tenant: ve el cobro de su pedido y de su cobro, y cuenta el cobro sin cuenta.
      IF pg_temp.b11g_scalar(format('SELECT count(*) FROM app.payment_for_refund(%L, NULL)', v_order), 36201) <> 1
         OR pg_temp.b11g_scalar(format('SELECT count(*) FROM app.payment_for_refund(NULL, %L)', v_p), 36201) <> 1
         OR pg_temp.b11g_scalar(format('SELECT app.order_unrevertable_payments(%L)', v_order), 36201) <> 1 THEN
        RAISE EXCEPTION 'FALLO el encargado del tenant no ve sus cobros';
      END IF;
      -- El otro tenant, con el mismo permiso: ni el cobro ni el pedido, ni los cuenta.
      IF pg_temp.t04_tenant_as(36202, v_other,
           format('SELECT count(*) FROM app.payment_for_refund(%L, NULL)', v_order)) <> 'ok 0'
         OR pg_temp.t04_tenant_as(36202, v_other,
           format('SELECT count(*) FROM app.payment_for_refund(NULL, %L)', v_p)) <> 'ok 0'
         OR pg_temp.t04_tenant_as(36202, v_other,
           format('SELECT count(*) FROM app.payment_for_refund(%L, %L)', v_order, v_p)) <> 'ok 0'
         OR pg_temp.t04_tenant_as(36202, v_other,
           format('SELECT app.order_unrevertable_payments(%L)', v_order)) <> 'ok 0' THEN
        RAISE EXCEPTION 'FALLO un cobro o un pedido de otro tenant se ve: %, %, %',
          pg_temp.t04_tenant_as(36202, v_other, format('SELECT count(*) FROM app.payment_for_refund(%L, NULL)', v_order)),
          pg_temp.t04_tenant_as(36202, v_other, format('SELECT count(*) FROM app.payment_for_refund(NULL, %L)', v_p)),
          pg_temp.t04_tenant_as(36202, v_other, format('SELECT app.order_unrevertable_payments(%L)', v_order));
      END IF;
      -- Y no cambia su estado: sigue cobrado.
      PERFORM pg_temp.t04_tenant_as(36202, v_other,
        format('SELECT 1 FROM (SELECT app.mark_payment_refunded(%L)) x', v_p));
      IF (SELECT status FROM app.payments WHERE id = v_p) <> 'captured' THEN
        RAISE EXCEPTION 'FALLO el encargado de otro tenant pasó a devuelto un cobro ajeno';
      END IF;
      -- Control positivo: el de este tenant sí lo pasa a devuelto.
      PERFORM pg_temp.b11g_scalar(format('SELECT 1 FROM (SELECT app.mark_payment_refunded(%L)) x', v_q), 36201);
      IF (SELECT status FROM app.payments WHERE id = v_q) <> 'refunded' THEN
        RAISE EXCEPTION 'FALLO el encargado del tenant no pasó el cobro a devuelto';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 363 ─ RN-COB-05, la fecha de registro es de ahora (ronda 2 de revisión). El movimiento de cobro y el
-- cobro mismo tienen su `created_at` a menos de 5 minutos del reloj de la base: una devolución cuyo
-- `occurred_at` y `created_at` coinciden pero caen a ±400 días (o ±400 segundos) no entra, y a 200
-- segundos sí (control positivo). Es la única guarda de la devolución: sin ella, las dos fechas
-- iguales y no futuras pasan los CHECK.
SELECT pg_temp.expect_fail_like(363, 'La fecha de registro del cobro y de sus movimientos es la de ahora, con 5 minutos de holgura',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 363');
      v_p uuid;
    BEGIN
      v_p := pg_temp.t04_collect(v_bank, 100000, 'wallet');
      PERFORM pg_temp.t04_rejects(pg_temp.t04_move_sql(v_p, 'refund', v_bank, 1000, p_at => now() - interval '400 days'),
        '%fecha de registro del movimiento%');
      PERFORM pg_temp.t04_rejects(pg_temp.t04_move_sql(v_p, 'refund', v_bank, 1000, p_at => now() + interval '400 days'),
        '%fecha de registro del movimiento%');
      PERFORM pg_temp.t04_rejects(pg_temp.t04_move_sql(v_p, 'refund', v_bank, 1000, p_at => now() - interval '400 seconds'),
        '%fecha de registro del movimiento%');
      PERFORM pg_temp.t04_rejects(pg_temp.t04_move_sql(v_p, 'refund', v_bank, 1000, p_at => now() + interval '400 seconds'),
        '%fecha de registro del movimiento%');
      -- El cobro, igual.
      PERFORM pg_temp.t04_rejects(pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet', NULL,
        pg_temp.t04_order(1000), now() - interval '400 seconds'), '%fecha de registro del cobro%');
      PERFORM pg_temp.t04_rejects(pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet', NULL,
        pg_temp.t04_order(1000), now() + interval '400 seconds'), '%fecha de registro del cobro%');
      -- Dentro de la holgura entra.
      EXECUTE pg_temp.t04_move_sql(v_p, 'refund', v_bank, 1000, p_at => now() - interval '200 seconds');
      EXECUTE pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet', NULL,
        pg_temp.t04_order(1000), now() - interval '200 seconds');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 364 ─ RN-COB-03 y RN-SEN-03, una seña no se aplica a un pedido ya cobrado (ronda 2 de revisión). El
-- cobro a una cuenta de un pedido es lo que faltaba cobrar (total menos señas aplicadas): aplicar una
-- seña después lo dejaría cobrado de más (cobro 100.000 + aplicación 20.000 sobre un total de 100.000).
-- Lo rechaza la guarda de la aplicación, también para el vendedor; a un pedido que espera el pago y
-- todavía no tiene cobro sí se aplica (control positivo).
SELECT pg_temp.expect_fail_like(364, 'No se aplica una seña a un pedido que ya tiene su cobro a una cuenta',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 364');
      v_customer uuid := 'aaaaaaaa-0000-0000-0000-000000000364';
      v_paid uuid := '36400000-0000-0000-0000-000000000001';
      v_open uuid := '36400000-0000-0000-0000-000000000002';
      v_dep uuid;
    BEGIN
      PERFORM pg_temp.b18_actor('vendedor', 36401);
      INSERT INTO app.customers (id, tenant_id, full_name, email, phone)
      VALUES (v_customer, '11111111-1111-1111-1111-111111111111', 'Cliente 364', 'c364@example.com', '+595 985 000364');
      INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status, subtotal_pyg, total_pyg)
      VALUES (v_paid, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-0000-0000-0000-000000000001',
              v_customer, 'VTA-INV-364A', 'paid', 100000, 100000),
             (v_open, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-0000-0000-0000-000000000001',
              v_customer, 'VTA-INV-364B', 'awaiting_payment', 100000, 100000);
      PERFORM pg_temp.t04_collect(v_bank, 100000, 'wallet', p_order => v_paid);
      INSERT INTO app.customer_deposits (tenant_id, customer_id, amount_pyg, applied_pyg)
      VALUES ('11111111-1111-1111-1111-111111111111', v_customer, 100000, 20000)
      RETURNING id INTO v_dep;
      -- Al pedido cobrado, no (ni al dueño de la tabla ni al vendedor).
      PERFORM pg_temp.t01_rejects(format(
        'INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
         VALUES (''11111111-1111-1111-1111-111111111111'', %L, %L, 20000)', v_dep, v_paid),
        '%ya tiene su cobro%');
      IF pg_temp.t02_as(36401, format(
           'INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
            VALUES (''11111111-1111-1111-1111-111111111111'', %L, %L, 20000)', v_dep, v_paid)) <> 'error 23514' THEN
        RAISE EXCEPTION 'FALLO el vendedor aplicó una seña a un pedido cobrado';
      END IF;
      -- Al que espera el pago, sí.
      IF pg_temp.t02_as(36401, format(
           'INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
            VALUES (''11111111-1111-1111-1111-111111111111'', %L, %L, 20000)', v_dep, v_open)) <> 'ok 1' THEN
        RAISE EXCEPTION 'FALLO el vendedor no pudo aplicar la seña a un pedido sin cobro';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 365 ─ RN-COB-04, un pedido y una seña se cobran con permisos distintos (ronda 2 de revisión). Quien
-- solo tiene `accounting.deposit:write` cobra una seña (un cobro sin pedido) y no el cobro de un pedido;
-- quien solo tiene `sales.order:write` cobra un pedido y no una seña; el vendedor, que tiene los dos,
-- cobra ambos. Vale para el cobro (el guarda y, solo, la política) y para la entrada y la comisión.
SELECT pg_temp.expect_fail_like(365, 'Cobrar un pedido pide sales.order:write y cobrar una seña, accounting.deposit:write',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 365');
      v_order_pay uuid;
      v_dep_pay uuid;
    BEGIN
      PERFORM pg_temp.t01_role(36501, 't04-solo-sena', ARRAY['accounting.deposit:write']);
      PERFORM pg_temp.t01_role(36502, 't04-solo-pedido', ARRAY['sales.order:write']);
      PERFORM pg_temp.b18_actor('vendedor', 36503);

      -- El guarda solo (la política de INSERT abierta; el bloque se deshace).
      BEGIN
        ALTER POLICY payments_insert ON app.payments WITH CHECK (true);
        IF pg_temp.t02_as(36501, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet', NULL, pg_temp.t04_order(1000))) <> 'error 42501'
           OR pg_temp.t02_as(36502, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet')) <> 'error 42501' THEN
          RAISE EXCEPTION 'FALLO el guarda de cobros no distingue pedido y seña';
        END IF;
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN
          RAISE;
        END IF;
      END;
      -- El cobro con el guarda.
      IF pg_temp.t02_as(36501, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet', NULL, pg_temp.t04_order(1000))) <> 'error 42501'
         OR pg_temp.t02_as(36502, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet')) <> 'error 42501'
         OR pg_temp.t02_as(36501, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet')) <> 'ok 1'
         OR pg_temp.t02_as(36502, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet', NULL, pg_temp.t04_order(1000))) <> 'ok 1'
         OR pg_temp.t02_as(36503, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet')) <> 'ok 1'
         OR pg_temp.t02_as(36503, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet', NULL, pg_temp.t04_order(1000))) <> 'ok 1' THEN
        RAISE EXCEPTION 'FALLO el cobro de un pedido y el de una seña piden el mismo permiso';
      END IF;
      -- La política sola (sin disparadores; el bloque se deshace).
      BEGIN
        SET LOCAL session_replication_role = replica;
        IF pg_temp.t02_as(36501, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet', NULL, pg_temp.t04_order(1000))) <> 'error 42501'
           OR pg_temp.t02_as(36502, pg_temp.t04_payment_sql(gen_random_uuid(), v_bank, 1000, 'wallet')) <> 'error 42501' THEN
          RAISE EXCEPTION 'FALLO la política de INSERT de cobros no distingue pedido y seña';
        END IF;
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN
          RAISE;
        END IF;
      END;

      -- La entrada y la comisión del cobro existente: de un pedido, quien cobra pedidos; de una seña, quien recibe señas.
      v_order_pay := pg_temp.t04_bare(v_bank, 100000, 'card');
      v_dep_pay := gen_random_uuid();
      EXECUTE pg_temp.t04_payment_sql(v_dep_pay, v_bank, 100000, 'card');
      IF pg_temp.t02_as(36501, pg_temp.t04_move_sql(v_order_pay, 'collection', v_bank, 100000, pg_temp.t04_user(36501))) <> 'error 42501'
         OR pg_temp.t02_as(36501, pg_temp.t04_move_sql(v_order_pay, 'fee', v_bank, 3300, pg_temp.t04_user(36501))) <> 'error 42501'
         OR pg_temp.t02_as(36502, pg_temp.t04_move_sql(v_dep_pay, 'collection', v_bank, 100000, pg_temp.t04_user(36502))) <> 'error 42501'
         OR pg_temp.t02_as(36502, pg_temp.t04_move_sql(v_dep_pay, 'fee', v_bank, 3300, pg_temp.t04_user(36502))) <> 'error 42501'
         OR pg_temp.t02_as(36502, pg_temp.t04_move_sql(v_order_pay, 'collection', v_bank, 100000, pg_temp.t04_user(36502))) <> 'ok 1'
         OR pg_temp.t02_as(36502, pg_temp.t04_move_sql(v_order_pay, 'fee', v_bank, 3300, pg_temp.t04_user(36502))) <> 'ok 1'
         OR pg_temp.t02_as(36501, pg_temp.t04_move_sql(v_dep_pay, 'collection', v_bank, 100000, pg_temp.t04_user(36501))) <> 'ok 1'
         OR pg_temp.t02_as(36501, pg_temp.t04_move_sql(v_dep_pay, 'fee', v_bank, 3300, pg_temp.t04_user(36501))) <> 'ok 1' THEN
        RAISE EXCEPTION 'FALLO la entrada o la comisión de un cobro no distinguen pedido y seña';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- ─────────────────────────────────────────────────────────────────────
-- 366 a 382 ─ Los egresos y los pagos a proveedor (WP-T05, `0061_expenses_supplier_payments.sql`,
-- RN-TES-10 y RN-TES-11). Cada bloque termina en una excepción y no deja datos. El control de «todo
-- pago tiene su movimiento» es diferido (corre al `COMMIT`): acá se fuerza con `t05_flush()`.
-- ─────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION pg_temp.t05_flush() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  SET CONSTRAINTS app.trg_supplier_payment_movement_complete IMMEDIATE;
  SET CONSTRAINTS app.trg_supplier_payment_movement_complete DEFERRED;
END $$;

-- Como `t01_rejects`, pero fuerza el control diferido después de ejecutar.
CREATE OR REPLACE FUNCTION pg_temp.t05_rejects(p_sql text, p_pattern text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_message text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    PERFORM pg_temp.t05_flush();
    RAISE EXCEPTION 'FALLO se aceptó: %', p_sql;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
    IF v_message LIKE 'FALLO se aceptó%' THEN
      RAISE;
    END IF;
    IF v_message NOT LIKE p_pattern THEN
      RAISE EXCEPTION 'FALLO rechazado por otro motivo (%): %', p_sql, v_message;
    END IF;
  END;
END $$;

-- Una orden de compra (con una línea) como dueño de la tabla. Por defecto: aprobada, en dólares, una
-- unidad a 19.000 centavos más 1.500 de flete = 20.500 de deuda.
CREATE OR REPLACE FUNCTION pg_temp.t05_order(
  p_status text DEFAULT 'approved', p_currency text DEFAULT 'USD', p_qty numeric DEFAULT 1,
  p_price bigint DEFAULT 19000, p_freight bigint DEFAULT 1500,
  p_variant uuid DEFAULT '55555555-0000-0000-0000-000000000001', p_uom text DEFAULT 'unit'
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_approved boolean := p_status IN ('approved', 'sent', 'partially_received', 'received');
BEGIN
  INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency, fx_rate_to_pyg,
                                   freight_minor, created_by, approved_by, approved_at)
  VALUES (v_id, '11111111-1111-1111-1111-111111111111', '66666666-6666-6666-6666-666666666666',
          'OC-T05-' || left(v_id::text, 8), p_status::app.po_status, p_currency::app.currency_code,
          CASE p_currency WHEN 'USD' THEN 7300 END, p_freight,
          '22222222-2222-2222-2222-222222222222',
          CASE WHEN v_approved THEN '22222222-2222-2222-2222-222222222222'::uuid END,
          CASE WHEN v_approved THEN now() END);
  INSERT INTO app.purchase_order_lines (tenant_id, purchase_order_id, variant_id, qty_ordered, uom, unit_price_minor)
  VALUES ('11111111-1111-1111-1111-111111111111', v_id, p_variant, p_qty, p_uom::app.uom, p_price);
  RETURN v_id;
END $$;

-- El valor en guaraníes de un importe a un cambio (el espejo del CHECK).
CREATE OR REPLACE FUNCTION pg_temp.t05_pyg(p_currency text, p_amount bigint, p_fx numeric)
RETURNS bigint LANGUAGE sql AS $$
  SELECT CASE p_currency WHEN 'PYG' THEN p_amount ELSE app.round_pyg(p_amount::numeric * p_fx / 100) END
$$;

-- El INSERT de un pago a una orden (en la moneda de la orden).
CREATE OR REPLACE FUNCTION pg_temp.t05_pay_sql(
  p_id uuid, p_order uuid, p_currency text, p_amount bigint, p_fx numeric DEFAULT 1,
  p_kind text DEFAULT 'payment', p_reverses uuid DEFAULT NULL,
  p_by uuid DEFAULT '22222222-2222-2222-2222-222222222222', p_at timestamptz DEFAULT now(),
  p_created timestamptz DEFAULT NULL, p_ref text DEFAULT NULL, p_reason text DEFAULT NULL,
  p_pyg bigint DEFAULT NULL
) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO app.supplier_payments (id, tenant_id, purchase_order_id, kind, reverses_payment_id, currency,
        amount_minor, fx_rate_to_pyg, amount_pyg, reference, reason, occurred_at, created_at, created_by)
     VALUES (%L, ''11111111-1111-1111-1111-111111111111'', %L, %L, %L, %L, %s, %s, %s, %L, %L, %L, %L, %L)',
    p_id, p_order, p_kind, p_reverses, p_currency, p_amount, p_fx,
    COALESCE(p_pyg, pg_temp.t05_pyg(p_currency, p_amount, p_fx)), p_ref, p_reason, p_at,
    COALESCE(p_created, p_at), p_by)
$$;

-- El INSERT del movimiento de un pago (sin RETURNING), en la moneda y por el importe que se diga.
CREATE OR REPLACE FUNCTION pg_temp.t05_move_sql(
  p_payment uuid, p_account uuid, p_currency text, p_amount bigint, p_fx numeric DEFAULT 1,
  p_kind text DEFAULT 'regular', p_reverses uuid DEFAULT NULL, p_session uuid DEFAULT NULL,
  p_by uuid DEFAULT '22222222-2222-2222-2222-222222222222', p_at timestamptz DEFAULT now(),
  p_created timestamptz DEFAULT NULL, p_category uuid DEFAULT NULL, p_pyg bigint DEFAULT NULL,
  p_direction text DEFAULT NULL, p_reference text DEFAULT NULL
) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency,
        amount_minor, fx_rate_to_pyg, amount_pyg, concept, reverses_movement_id, supplier_payment_id,
        category_id, reference, occurred_at, created_at, created_by)
     VALUES (''11111111-1111-1111-1111-111111111111'', %L, %L, %L, %L, %L, %s, %s, %s, ''Pago OC 366'',
             %L, %L, %L, %L, %L, %L, %L)',
    p_account, p_session, p_kind, COALESCE(p_direction, CASE p_kind WHEN 'regular' THEN 'out' ELSE 'in' END),
    p_currency, p_amount, p_fx, COALESCE(p_pyg, pg_temp.t05_pyg(p_currency, p_amount, p_fx)),
    p_reverses, p_payment, p_category, p_reference, p_at, COALESCE(p_created, p_at), p_by)
$$;

-- Un pago COMPLETO como dueño de la tabla: la fila del pago y el movimiento de la cuenta, con el
-- control diferido forzado. Si la cuenta es en guaraníes y la orden en dólares, el movimiento es el
-- valor en guaraníes. Devuelve el id del pago.
CREATE OR REPLACE FUNCTION pg_temp.t05_pay(
  p_order uuid, p_account uuid, p_amount bigint, p_fx numeric DEFAULT 7300,
  p_session uuid DEFAULT NULL, p_flush boolean DEFAULT true
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_order_currency text;
  v_account_currency text;
  v_fx numeric;
BEGIN
  SELECT currency::text INTO STRICT v_order_currency FROM app.purchase_orders WHERE id = p_order;
  SELECT currency::text INTO STRICT v_account_currency FROM app.financial_accounts WHERE id = p_account;
  v_fx := CASE v_order_currency WHEN 'PYG' THEN 1 ELSE p_fx END;
  EXECUTE pg_temp.t05_pay_sql(v_id, p_order, v_order_currency, p_amount, v_fx);
  IF v_account_currency = v_order_currency THEN
    EXECUTE pg_temp.t05_move_sql(v_id, p_account, v_account_currency, p_amount, v_fx, p_session => p_session);
  ELSE
    EXECUTE pg_temp.t05_move_sql(v_id, p_account, v_account_currency,
      pg_temp.t05_pyg(v_order_currency, p_amount, v_fx), 1, p_session => p_session);
  END IF;
  IF p_flush THEN
    PERFORM pg_temp.t05_flush();
  END IF;
  RETURN v_id;
END $$;

-- Dos sentencias como una sola (el pago y su movimiento), para probar un par sin dejar un pago huérfano.
CREATE OR REPLACE FUNCTION pg_temp.t05_pair(p_pay text, p_move text) RETURNS text LANGUAGE sql AS $$
  SELECT p_pay || '; ' || p_move
$$;

-- El id del movimiento de un pago.
CREATE OR REPLACE FUNCTION pg_temp.t05_movement_of(p_payment uuid) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM app.account_movements WHERE supplier_payment_id = p_payment
$$;

-- Anula un pago COMPLETO como dueño de la tabla: la fila inversa y el movimiento inverso.
CREATE OR REPLACE FUNCTION pg_temp.t05_unpay(p_payment uuid, p_session uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_pay record;
  v_move record;
BEGIN
  SELECT * INTO STRICT v_pay FROM app.supplier_payments WHERE id = p_payment;
  SELECT * INTO STRICT v_move FROM app.account_movements WHERE supplier_payment_id = p_payment;
  EXECUTE pg_temp.t05_pay_sql(v_id, v_pay.purchase_order_id, v_pay.currency::text, v_pay.amount_minor,
    v_pay.fx_rate_to_pyg, 'reversal', p_payment, p_reason => 'Anulado', p_pyg => v_pay.amount_pyg);
  EXECUTE pg_temp.t05_move_sql(v_id, v_move.account_id, v_move.currency::text, v_move.amount_minor,
    v_move.fx_rate_to_pyg, 'reversal', v_move.id, p_session, p_pyg => v_move.amount_pyg);
  PERFORM pg_temp.t05_flush();
  RETURN v_id;
END $$;

-- El INSERT de un gasto o ingreso manual (sin RETURNING) en una cuenta en guaraníes. La categoría es la
-- del sistema que se diga, o la que se pase.
CREATE OR REPLACE FUNCTION pg_temp.t05_entry_sql(
  p_account uuid, p_direction text, p_amount bigint, p_code text DEFAULT 'supplies',
  p_by uuid DEFAULT '22222222-2222-2222-2222-222222222222', p_at timestamptz DEFAULT now(),
  p_created timestamptz DEFAULT NULL, p_session uuid DEFAULT NULL, p_reference text DEFAULT NULL,
  p_tenant uuid DEFAULT '11111111-1111-1111-1111-111111111111', p_category uuid DEFAULT NULL,
  p_no_category boolean DEFAULT false
) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency,
        amount_minor, fx_rate_to_pyg, amount_pyg, concept, category_id, reference, occurred_at,
        created_at, created_by)
     VALUES (%L, %L, %L, ''regular'', %L, ''PYG'', %s, 1, %s, ''Gasto 366'', %L, %L, %L, %L, %L)',
    p_tenant, p_account, p_session, p_direction, p_amount, p_amount,
    CASE WHEN p_no_category THEN NULL ELSE COALESCE(p_category, pg_temp.t02_cat(p_code)) END,
    p_reference, p_at, COALESCE(p_created, p_at), p_by)
$$;

-- Corre `p_sql` como el actor y compara el resultado de `t02_as` con el esperado; si no, falla con `p_what`.
CREATE OR REPLACE FUNCTION pg_temp.t05_expect_as(p_actor int, p_sql text, p_expected text, p_what text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_result text := pg_temp.t02_as(p_actor, p_sql);
BEGIN
  IF v_result <> p_expected THEN
    RAISE EXCEPTION 'FALLO % (actor %): esperado %, resultado %', p_what, p_actor, p_expected, v_result;
  END IF;
END $$;

-- 366 ─ La forma (WP-T05). El control de «todo pago tiene su movimiento» es un disparador de restricción
-- diferido; las funciones nuevas no se ejecutan por PUBLIC y `joda_api` solo llama a una
-- (`supplier_order_balance`); `supplier_payments` tiene RLS forzada, solo lectura e inserción
-- (nunca UPDATE ni DELETE) y ninguna política abierta; hay seis políticas de INSERT sobre el ledger y
-- las de la caja y los ajustes excluyen los pagos; `accounting.entry:write` está en el catálogo y solo
-- en el dueño y el encargado; los índices que impiden dos movimientos por pago y un doble inverso existen.
WITH roles_sistema AS (
  SELECT id, code, tenant_id FROM app.roles WHERE is_system
), tiene AS (
  SELECT rp.role_id FROM app.role_permissions rp WHERE rp.permission_code = 'accounting.entry:write'
), faltan AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ')' AS descripcion
    FROM roles_sistema r
   WHERE r.code IN ('owner', 'manager') AND r.id NOT IN (SELECT role_id FROM tiene)
), sobran AS (
  SELECT r.code || ' (' || left(r.tenant_id::text, 8) || ')' AS descripcion
    FROM app.roles r JOIN tiene t ON t.role_id = r.id
   WHERE NOT (r.is_system AND r.code IN ('owner', 'manager'))
)
SELECT pg_temp.expect_true(366,
  'Egresos y pagos a proveedor: permiso solo en dueño y encargado, controles diferidos, políticas y funciones'
    || COALESCE(' — faltan: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM faltan), '')
    || COALESCE(' — sobran: ' || (SELECT string_agg(descripcion, ', ' ORDER BY descripcion) FROM sobran), ''),
  EXISTS (SELECT 1 FROM app.permissions WHERE code = 'accounting.entry:write')
  AND NOT EXISTS (SELECT 1 FROM faltan) AND NOT EXISTS (SELECT 1 FROM sobran)
  AND EXISTS (
    SELECT 1 FROM pg_trigger t JOIN pg_proc f ON f.oid = t.tgfoid
     WHERE t.tgname = 'trg_supplier_payment_movement_complete'
       AND t.tgrelid = 'app.supplier_payments'::regclass
       AND t.tgconstraint <> 0 AND t.tgdeferrable AND t.tginitdeferred
       AND (t.tgtype & 2) = 0 AND (t.tgtype & 4) = 4 AND (t.tgtype & 1) = 1
       AND f.proname = 'check_supplier_payment_movement'
       AND NOT has_function_privilege('public', f.oid, 'EXECUTE'))
  AND NOT EXISTS (
    SELECT 1 FROM pg_proc f
     WHERE f.proname IN ('guard_supplier_payment', 'check_supplier_payment_movement',
                         'entry_writer_allowed', 'supplier_payment_writer_allowed', 'po_due_minor',
                         'po_paid_minor', 'supplier_order_balance')
       AND f.pronamespace = 'app'::regnamespace
       AND has_function_privilege('public', f.oid, 'EXECUTE'))
  AND has_function_privilege('joda_api', 'app.supplier_order_balance(uuid)'::regprocedure, 'EXECUTE')
  AND NOT has_function_privilege('joda_api', 'app.po_due_minor(uuid, uuid)'::regprocedure, 'EXECUTE')
  AND NOT has_function_privilege('joda_api', 'app.po_paid_minor(uuid, uuid)'::regprocedure, 'EXECUTE')
  AND (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class
        WHERE oid = 'app.supplier_payments'::regclass)
  AND NOT has_table_privilege('joda_api', 'app.supplier_payments', 'UPDATE')
  AND NOT has_table_privilege('joda_api', 'app.supplier_payments', 'DELETE')
  AND (SELECT count(*) FROM pg_policy p WHERE p.polrelid = 'app.supplier_payments'::regclass AND p.polpermissive) = 2
  AND NOT EXISTS (
    SELECT 1 FROM pg_policy p
     WHERE p.polrelid = 'app.supplier_payments'::regclass AND p.polpermissive
       AND (p.polcmd = '*' OR (p.polcmd = 'r' AND COALESCE(pg_get_expr(p.polqual, p.polrelid), 'true') = 'true')))
  AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'app.supplier_payments'::regclass
                 AND p.polname = 'supplier_payments_read'
                 AND pg_get_expr(p.polqual, p.polrelid) LIKE '%accounting.account:read%')
  AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'app.supplier_payments'::regclass
                 AND p.polname = 'supplier_payments_insert'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.entry:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%market.purchase_order:read%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.account:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.account:read%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%created_by%')
  AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'app.account_movements'::regclass
                 AND p.polname = 'account_movements_insert_entry'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.entry:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.account:read%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.cashbox:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%transfer_id IS NULL%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) ~ '(^|[^_a-z])payment_id IS NULL'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%supplier_payment_id IS NULL%')
  AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'app.account_movements'::regclass
                 AND p.polname = 'account_movements_insert_supplier_payment'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%supplier_payment_id IS NOT NULL%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%transfer_id IS NULL%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) ~ '(^|[^_a-z])payment_id IS NULL'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.entry:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.account:write%'
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%accounting.cashbox:write%')
  AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = 'app.account_movements'::regclass
                 AND p.polname IN ('account_movements_insert_cashbox', 'account_movements_insert_manage')
                 AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%supplier_payment_id IS NULL%'
              HAVING count(*) = 2)
  -- La forma del movimiento de un pago: ni de un cobro (`payment_id`, que NO es `supplier_payment_id`) ni de una transferencia.
  AND EXISTS (SELECT 1 FROM pg_constraint c
               WHERE c.conrelid = 'app.account_movements'::regclass
                 AND c.conname = 'account_movement_supplier_payment_shape'
                 AND pg_get_constraintdef(c.oid) ~ '(^|[^_a-z])payment_id IS NULL'
                 AND pg_get_constraintdef(c.oid) LIKE '%transfer_id IS NULL%'
                 AND pg_get_constraintdef(c.oid) LIKE '%supplier_payment_id IS NULL%')
  AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'app'
                 AND indexname IN ('account_movements_supplier_payment_once', 'supplier_payments_reversed_once')
              HAVING count(*) = 2));

-- 367 ─ RN-TES-11, el estado de pago de una orden lo ve quien lee cuentas Y lee órdenes; nadie más, ni
-- una orden de otro tenant. Sin ninguno de los dos permisos o con uno solo (42501); el encargado lo ve
-- (deuda 20.500 = 19.000 + 1.500 de flete, pagado 0); una orden ajena no existe (0 filas).
SELECT pg_temp.expect_fail_like(367, 'El estado de pago de una orden pide leer cuentas y leer órdenes',
  $$DO $x$
    DECLARE
      v_peer uuid := pg_temp.c24_tenant(367);
      v_peer_user uuid := pg_temp.c24_user(367, 1, 'owner');
      v_foreign uuid := gen_random_uuid();
      v_sql text := 'SELECT * FROM app.supplier_order_balance(''77777777-7777-7777-7777-777777777777'')';
    BEGIN
      PERFORM pg_temp.t01_role(36701, 't05-solo-cuentas', ARRAY['accounting.account:read']);
      PERFORM pg_temp.t01_role(36702, 't05-solo-ordenes', ARRAY['market.purchase_order:read']);
      PERFORM pg_temp.b18_actor('vendedor', 36703);
      PERFORM pg_temp.b18_actor('manager', 36704);
      INSERT INTO app.suppliers (tenant_id, code, name) VALUES (v_peer, 'P367', 'Proveedor 367');
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency, created_by)
      SELECT v_foreign, v_peer, s.id, 'OC-367', 'draft', 'USD', v_peer_user
        FROM app.suppliers s WHERE s.tenant_id = v_peer;
      PERFORM pg_temp.t05_expect_as(36701, v_sql, 'error 42501', 'solo leer cuentas ve el estado de pago');
      PERFORM pg_temp.t05_expect_as(36702, v_sql, 'error 42501', 'solo leer órdenes ve el estado de pago');
      PERFORM pg_temp.t05_expect_as(36703, v_sql, 'error 42501', 'el vendedor ve el estado de pago');
      PERFORM pg_temp.t05_expect_as(36704, v_sql, 'ok 1', 'el encargado no ve el estado de pago');
      PERFORM pg_temp.t05_expect_as(36704, format('SELECT * FROM app.supplier_order_balance(%L)', v_foreign),
        'ok 0', 'el encargado ve una orden de otro tenant');
      IF pg_temp.b11g_scalar('SELECT due_minor FROM app.supplier_order_balance(''77777777-7777-7777-7777-777777777777'')', 36704) <> 20500
         OR pg_temp.b11g_scalar('SELECT paid_minor FROM app.supplier_order_balance(''77777777-7777-7777-7777-777777777777'')', 36704) <> 0 THEN
        RAISE EXCEPTION 'FALLO la deuda de la orden no es lineas + flete';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 368 ─ RN-TES-10, quién registra un gasto o un ingreso manual. Dueño y encargado (`accounting.entry:write`
-- más leer cuentas); el vendedor no, ni quien tiene un permiso de los dos, ni quien solo escribe en la
-- caja. Cada capa por separado: la política con el guarda apagado (réplica), y el guarda con la política
-- abierta. Un `INSERT` sin `RETURNING`, como lo escribe la API.
SELECT pg_temp.expect_fail_like(368, 'Un gasto lo registra quien tiene entry:write y lee cuentas: la política y el guarda lo exigen cada uno',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 368');
    BEGIN
      PERFORM pg_temp.t01_role(36801, 't05-solo-escribe', ARRAY['accounting.entry:write']);
      PERFORM pg_temp.t01_role(36802, 't05-solo-lee', ARRAY['accounting.account:read']);
      PERFORM pg_temp.t01_role(36806, 't05-solo-caja', ARRAY['accounting.cashbox:write', 'accounting.account:read']);
      PERFORM pg_temp.b18_actor('vendedor', 36803);
      PERFORM pg_temp.b18_actor('manager', 36804);
      PERFORM pg_temp.b18_actor('owner', 36805);

      -- Las dos capas.
      PERFORM pg_temp.t05_expect_as(36801, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36801)), 'error 42501', 'entry:write sin leer cuentas');
      PERFORM pg_temp.t05_expect_as(36802, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36802)), 'error 42501', 'leer cuentas sin entry:write');
      PERFORM pg_temp.t05_expect_as(36803, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36803)), 'error 42501', 'el vendedor registra un gasto');
      PERFORM pg_temp.t05_expect_as(36806, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36806)), 'error 42501', 'quien solo escribe en la caja registra un gasto fuera de la caja');
      PERFORM pg_temp.t05_expect_as(36804, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36804)), 'ok 1', 'el encargado no registra un gasto');
      PERFORM pg_temp.t05_expect_as(36805, pg_temp.t05_entry_sql(v_bank, 'in', 7000, 'other_income', p_by => pg_temp.t04_user(36805)), 'ok 1', 'el dueño no registra un ingreso');

      -- La política sola (sin disparadores; el bloque se deshace).
      BEGIN
        SET LOCAL session_replication_role = replica;
        PERFORM pg_temp.t05_expect_as(36801, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36801)), 'error 42501', 'la política deja entry:write sin leer cuentas');
        PERFORM pg_temp.t05_expect_as(36802, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36802)), 'error 42501', 'la política deja leer cuentas sin entry:write');
        PERFORM pg_temp.t05_expect_as(36803, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36803)), 'error 42501', 'la política deja al vendedor');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN RAISE; END IF;
      END;
      -- El guarda solo (la política de INSERT abierta; el bloque se deshace).
      BEGIN
        ALTER POLICY account_movements_insert_entry ON app.account_movements WITH CHECK (true);
        PERFORM pg_temp.t05_expect_as(36801, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36801)), 'error 42501', 'el guarda deja entry:write sin leer cuentas');
        PERFORM pg_temp.t05_expect_as(36802, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36802)), 'error 42501', 'el guarda deja leer cuentas sin entry:write');
        PERFORM pg_temp.t05_expect_as(36803, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36803)), 'error 42501', 'el guarda deja al vendedor');
        PERFORM pg_temp.t05_expect_as(36806, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36806)), 'error 42501', 'el guarda deja a quien solo escribe en la caja');
        PERFORM pg_temp.t05_expect_as(36804, pg_temp.t05_entry_sql(v_bank, 'out', 50000, p_by => pg_temp.t04_user(36804)), 'ok 1', 'el guarda rechaza al encargado');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN RAISE; END IF;
      END;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 369 ─ RN-TES-10, el gasto es del usuario de la sesión y del tenant de la sesión. Con el autor de
-- otro usuario (la política exige `created_by = app.current_user_id()`); con el `tenant_id` de otro
-- tenant (el aislamiento restrictivo y, con él abierto, el guarda); con una cuenta que no existe en el
-- tenant (el guarda). Control positivo: el encargado registra el suyo.
SELECT pg_temp.expect_fail_like(369, 'Un gasto es del usuario y del tenant de la sesión',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 369');
      v_peer uuid := pg_temp.c24_tenant(369);
    BEGIN
      PERFORM pg_temp.b18_actor('manager', 36904);
      PERFORM pg_temp.t05_expect_as(36904, pg_temp.t05_entry_sql(v_bank, 'out', 1000), 'error 42501', 'el encargado registra un gasto a nombre del dueño');
      PERFORM pg_temp.t05_expect_as(36904, pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_by => pg_temp.t04_user(36904), p_tenant => v_peer), 'error 23514', 'el encargado registra un gasto en otro tenant');
      PERFORM pg_temp.t05_expect_as(36904, pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_by => pg_temp.t04_user(36904)), 'ok 1', 'el encargado no registra el suyo');
      -- El aislamiento solo (sin disparadores; el bloque se deshace).
      BEGIN
        SET LOCAL session_replication_role = replica;
        PERFORM pg_temp.t05_expect_as(36904, pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_by => pg_temp.t04_user(36904), p_tenant => v_peer, p_category => pg_temp.t02_cat('supplies')), 'error 42501', 'el aislamiento deja un gasto de otro tenant');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN RAISE; END IF;
      END;
      -- El guarda solo, con el aislamiento restrictivo abierto (el bloque se deshace).
      BEGIN
        ALTER POLICY tenant_isolation ON app.account_movements WITH CHECK (true);
        PERFORM pg_temp.t05_expect_as(36904, pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_by => pg_temp.t04_user(36904), p_tenant => v_peer), 'error 23514', 'el guarda deja un gasto de otro tenant');
        PERFORM pg_temp.t05_expect_as(36904, pg_temp.t05_entry_sql(gen_random_uuid(), 'out', 1000, p_by => pg_temp.t04_user(36904)), 'error 23514', 'el guarda deja una cuenta que no existe en el tenant');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN RAISE; END IF;
      END;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 370 ─ RN-TES-10, las fechas de un gasto. La fecha en que ocurrió puede ser anterior y nunca futura (el
-- CHECK); la de registro es de ahora, con 5 minutos de holgura (el guarda: SQLSTATE JT001); un gasto de la
-- caja ocurre en el momento. Control positivo: ayer, y 200 segundos de desfase.
SELECT pg_temp.expect_fail_like(370, 'Un gasto no es futuro, su registro es de ahora y el de la caja ocurre en el momento',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 370');
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_session uuid := pg_temp.c22_session(1000000, 0);
    BEGIN
      PERFORM pg_temp.b18_actor('manager', 37004);
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_at => now() + interval '1 day', p_created => now()),
        '%account_movement_regular_date%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_cash, 'out', 1000, p_at => now() - interval '1 hour', p_created => now(), p_session => v_session),
        '%account_movement_regular_date%');
      -- Registro de otro momento: solo el guarda lo ve (la fecha del hecho es la del registro).
      PERFORM pg_temp.t05_expect_as(37004, pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_at => now() - interval '400 seconds', p_by => pg_temp.t04_user(37004)), 'error JT001', 'registro 400 segundos atrás');
      PERFORM pg_temp.t05_expect_as(37004, pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_at => now() + interval '1 hour', p_created => now(), p_by => pg_temp.t04_user(37004)), 'error 23514', 'ocurrió después de registrarse');
      PERFORM pg_temp.t05_expect_as(37004, pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_at => now() - interval '400 days', p_created => now() - interval '400 seconds', p_by => pg_temp.t04_user(37004)), 'error JT001', 'registro viejo');
      PERFORM pg_temp.t05_expect_as(37004, pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_at => now() - interval '200 seconds', p_by => pg_temp.t04_user(37004)), 'ok 1', 'registro dentro de la holgura');
      PERFORM pg_temp.t05_expect_as(37004, pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_at => now() - interval '1 day', p_created => now(), p_by => pg_temp.t04_user(37004)), 'ok 1', 'un gasto de ayer');
      EXECUTE pg_temp.t05_entry_sql(v_cash, 'out', 1000, p_session => v_session);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 371 ─ RN-TES-08 y RN-TES-10, la categoría de un gasto o ingreso manual. Tiene que traerla; del mismo
-- sentido, activa, del tenant y elegible: «Saldos y ajustes» y las tres que escribe el cobro
-- (devolución de venta, seña recibida y su devolución) no se eligen a mano. Control positivo: reposición,
-- retiro y devolución personal, otro ingreso, y una venta manual como en el v2.
SELECT pg_temp.expect_fail_like(371, 'La categoría de un gasto: del sentido, activa y no la que escribe el cobro',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 371');
      v_peer uuid := pg_temp.c24_tenant(371);
      v_off uuid := gen_random_uuid();
      v_foreign uuid := gen_random_uuid();
      v_code text;
    BEGIN
      INSERT INTO app.movement_categories (id, tenant_id, name, direction)
      VALUES (v_off, '11111111-1111-1111-1111-111111111111', 'Gasto apagado 371', 'out'),
             (v_foreign, v_peer, 'Gasto ajeno 371', 'out');
      UPDATE app.movement_categories SET deactivated_at = now(), deactivated_by = '22222222-2222-2222-2222-222222222222' WHERE id = v_off;
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_no_category => true), '%account_movement_has_category%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, 'other_income'), '%sentido contrario%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'in', 1000, 'other_expense'), '%sentido contrario%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_category => v_off), '%desactivada%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_category => v_foreign), '%no existe en el tenant%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, 'balance'), '%no corresponde a un movimiento%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'in', 1000, 'deposit'), '%la escribe el cobro%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, 'sale_refund'), '%la escribe el cobro%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, 'deposit_refund'), '%la escribe el cobro%');
      FOREACH v_code IN ARRAY ARRAY['restock', 'supplies', 'packaging', 'shipping', 'services', 'fees', 'personal_withdrawal', 'other_expense'] LOOP
        EXECUTE pg_temp.t05_entry_sql(v_bank, 'out', 1000, v_code);
      END LOOP;
      FOREACH v_code IN ARRAY ARRAY['sale', 'personal_return', 'other_income'] LOOP
        EXECUTE pg_temp.t05_entry_sql(v_bank, 'in', 1000, v_code);
      END LOOP;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 372 ─ RN-TES-10, el comprobante es una referencia de texto opcional, de 1 a 200 caracteres, solo de un gasto
-- o ingreso manual: ni vacío, ni solo espacios, ni de 201 caracteres, ni en un ajuste o un pago a
-- proveedor (el comprobante de un pago vive en el pago); y en el pago, solo en el pago y no en su inverso.
SELECT pg_temp.expect_fail_like(372, 'El comprobante: de 1 a 200 caracteres y solo de un gasto o de un pago, no de su inverso',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 372');
      v_order uuid := pg_temp.t05_order();
      v_pay uuid;
    BEGIN
      EXECUTE pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_reference => 'FAC 001-001-0001234');
      EXECUTE pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_reference => 'https://example.com/f/1');
      EXECUTE pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_reference => repeat('x', 200));
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_reference => ''), '%account_movement_reference%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_reference => '   '), '%account_movement_reference%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_bank, 'out', 1000, p_reference => repeat('x', 201)), '%account_movement_reference%');
      -- Un ajuste no lleva comprobante.
      PERFORM pg_temp.t01_rejects(
        'INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency, amount_minor, fx_rate_to_pyg,
            amount_pyg, concept, reference, created_by)
         VALUES (''11111111-1111-1111-1111-111111111111'', ''' || v_bank || ''', ''adjustment'', ''in'', ''PYG'', 1000, 1, 1000,
                 ''Ajuste 372'', ''FAC-1'', ''22222222-2222-2222-2222-222222222222'')',
        '%account_movement_reference%');
      -- Ni un cobro ni una pata de transferencia lo llevan: el CHECK solo (sin disparadores ni FK; el bloque se deshace).
      BEGIN
        SET LOCAL session_replication_role = replica;
        PERFORM pg_temp.t01_rejects(format(
          'INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency, amount_minor,
              fx_rate_to_pyg, amount_pyg, concept, category_id, payment_id, payment_component, reference, created_by)
           VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''regular'', ''in'', ''PYG'', 1000, 1, 1000, ''Cobro 372'',
                   %L, gen_random_uuid(), ''collection'', ''REC-9'', ''22222222-2222-2222-2222-222222222222'')',
          v_bank, pg_temp.t02_cat('sale')), '%account_movement_reference%');
        PERFORM pg_temp.t01_rejects(format(
          'INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency, amount_minor,
              fx_rate_to_pyg, amount_pyg, concept, transfer_id, reference, created_by)
           VALUES (''11111111-1111-1111-1111-111111111111'', %L, ''transfer'', ''in'', ''PYG'', 1000, 1, 1000, ''Pata 372'',
                   gen_random_uuid(), ''REC-9'', ''22222222-2222-2222-2222-222222222222'')',
          v_bank), '%account_movement_reference%');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN RAISE; END IF;
      END;
      -- El comprobante del pago va en el pago (no en su movimiento); el inverso no lo lleva.
      v_pay := gen_random_uuid();
      EXECUTE pg_temp.t05_pay_sql(v_pay, v_order, 'USD', 1000, 7300, p_ref => 'REC-77');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_move_sql(v_pay, v_bank, 'PYG', 73000, p_reference => 'REC-77'), '%account_movement_reference%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1000, 7300, p_ref => ''), '%supplier_payment_reference%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1000, 7300, p_ref => repeat('x', 201)), '%supplier_payment_reference%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1000, 7300, 'reversal', v_pay, p_ref => 'REC-78', p_reason => 'Error'), '%supplier_payment_reference%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1000, 7300, 'reversal', v_pay), '%supplier_payment_reason%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1000, 7300, p_reason => 'Motivo'), '%supplier_payment_reason%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 373 ─ RN-TES-11, un pago ligado a una orden y acotado a lo que falta. La orden del smoke (en dólares)
-- debe 20.500 centavos: un pago de 10.000 desde una cuenta en guaraníes guarda los cuatro campos
-- (dólares, cambio, guaraníes) y su movimiento es el valor en guaraníes con la categoría «Reposición» que
-- pone la base; otro de 10.500 la salda; un centavo más supera lo que falta. Control positivo: la cuenta
-- baja lo pagado en guaraníes. Una orden ajena, en borrador, en aprobación o cancelada no admite pagos;
-- una recibida, sí.
SELECT pg_temp.expect_fail_like(373, 'Un pago es de una orden del tenant, en un estado que se paga, y no supera lo que falta',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 373');
      v_order uuid := pg_temp.t05_order();
      v_peer uuid := pg_temp.c24_tenant(373);
      v_peer_user uuid := pg_temp.c24_user(373, 1, 'owner');
      v_foreign uuid := gen_random_uuid();
      v_pay uuid;
      v_status text;
    BEGIN
      v_pay := pg_temp.t05_pay(v_order, v_bank, 10000, 7300);
      IF pg_temp.t01_balance(v_bank) <> -730000 THEN
        RAISE EXCEPTION 'FALLO la cuenta no bajó el valor en guaraníes del pago: %', pg_temp.t01_balance(v_bank);
      END IF;
      IF pg_temp.t02_code(pg_temp.t05_movement_of(v_pay)) <> 'restock' THEN
        RAISE EXCEPTION 'FALLO el pago a proveedor no es de la categoría reposición';
      END IF;
      IF (SELECT (currency, amount_minor, fx_rate_to_pyg, amount_pyg)::text FROM app.supplier_payments WHERE id = v_pay)
         <> '(USD,10000,7300.00000000,730000)' THEN
        RAISE EXCEPTION 'FALLO el pago no guarda los cuatro campos de la orden';
      END IF;
      PERFORM pg_temp.t05_pay(v_order, v_bank, 10500, 7300);
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1, 7300), '%supera lo que falta%');
      -- Un pago de más de golpe, en una orden nueva.
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), pg_temp.t05_order(), 'USD', 20501, 7300), '%supera lo que falta%');
      -- En la moneda de la orden.
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), pg_temp.t05_order(), 'PYG', 1000, 1), '%en otra moneda%');
      -- El estado de la orden.
      FOREACH v_status IN ARRAY ARRAY['draft', 'pending_approval', 'cancelled'] LOOP
        PERFORM pg_temp.t05_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), pg_temp.t05_order(v_status), 'USD', 1000, 7300), '%no admite pagos%');
      END LOOP;
      FOREACH v_status IN ARRAY ARRAY['approved', 'sent', 'partially_received', 'received'] LOOP
        PERFORM pg_temp.t05_pay(pg_temp.t05_order(v_status), v_bank, 1000, 7300);
      END LOOP;
      -- Una orden de otro tenant (o inexistente) no es de este pago.
      INSERT INTO app.suppliers (tenant_id, code, name) VALUES (v_peer, 'P373', 'Proveedor 373');
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency, created_by)
      SELECT v_foreign, v_peer, s.id, 'OC-373', 'draft', 'USD', v_peer_user FROM app.suppliers s WHERE s.tenant_id = v_peer;
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_foreign, 'USD', 1000, 7300), '%no existe en el tenant del pago%');
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), gen_random_uuid(), 'USD', 1000, 7300), '%no existe en el tenant del pago%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 374 ─ RN-TES-11, el movimiento del pago es el del pago. Sin movimiento, con otro valor en guaraníes, con
-- otro importe o cambio en la misma moneda, un movimiento de entrada, una orden en guaraníes pagada desde
-- una cuenta en dólares, dos movimientos para un pago, o de otro tenant, el pago no entra al `COMMIT`.
-- Una orden en dólares pagada desde una cuenta en dólares guarda lo mismo en las dos; una en guaraníes, desde
-- guaraníes. Control positivo: cada uno.
SELECT pg_temp.expect_fail_like(374, 'Cada pago tiene su movimiento y es el que corresponde',
  $$DO $x$
    DECLARE
      v_pyg uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 374');
      v_usd uuid := pg_temp.t01_account('bank', 'USD', 'Banco USD 374');
      v_usd_order uuid := pg_temp.t05_order();
      v_pyg_order uuid := pg_temp.t05_order('approved', 'PYG', 1, 500000, 0);
      v_id uuid;
    BEGIN
      PERFORM pg_temp.b18_actor('manager', 37400);
      -- Controles positivos.
      PERFORM pg_temp.t05_pay(v_usd_order, v_usd, 5000, 7300);
      PERFORM pg_temp.t05_pay(v_usd_order, v_pyg, 5000, 7300);
      PERFORM pg_temp.t05_pay(v_pyg_order, v_pyg, 100000);
      IF pg_temp.t01_balance(v_usd) <> -5000 THEN
        RAISE EXCEPTION 'FALLO la cuenta en dólares no bajó el importe del pago';
      END IF;
      -- Sin movimiento.
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_usd_order, 'USD', 1000, 7300), '%no tiene su movimiento%');
      -- Otro valor en guaraníes.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pair(pg_temp.t05_pay_sql(v_id, v_usd_order, 'USD', 1000, 7300),
        pg_temp.t05_move_sql(v_id, v_pyg, 'PYG', 72999)), '%no es el del pago%');
      -- Otro importe o cambio en la misma moneda (el mismo valor en guaraníes con otro cambio).
      v_id := gen_random_uuid();
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pair(pg_temp.t05_pay_sql(v_id, v_usd_order, 'USD', 1000, 7300),
        pg_temp.t05_move_sql(v_id, v_usd, 'USD', 1000, 7300.00000001)), '%no es el del pago%');
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pair(pg_temp.t05_pay_sql(v_id, v_usd_order, 'USD', 1000, 7300),
        pg_temp.t05_move_sql(v_id, v_usd, 'USD', 999, 7300, p_pyg => 73000)), '%account_movement_pyg_snapshot%');
      -- Una entrada en lugar de una salida (el CHECK de la forma).
      v_id := gen_random_uuid();
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pair(pg_temp.t05_pay_sql(v_id, v_usd_order, 'USD', 1000, 7300),
        pg_temp.t05_move_sql(v_id, v_pyg, 'PYG', 73000, p_direction => 'in')), '%account_movement_supplier_payment_shape%');
      -- Una orden en guaraníes no sale de una cuenta en dólares.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pair(pg_temp.t05_pay_sql(v_id, v_pyg_order, 'PYG', 73000),
        pg_temp.t05_move_sql(v_id, v_usd, 'USD', 1000, 7300)), '%en guaraníes se paga desde una cuenta en guaraníes%');
      -- Dos movimientos para el mismo pago.
      v_id := pg_temp.t05_pay(v_usd_order, v_pyg, 1000, 7300);
      PERFORM pg_temp.t01_rejects(pg_temp.t05_move_sql(v_id, v_pyg, 'PYG', 73000), '%account_movements_supplier_payment_once%');
      -- Otra fecha que la del pago.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pair(pg_temp.t05_pay_sql(v_id, v_usd_order, 'USD', 1000, 7300),
        pg_temp.t05_move_sql(v_id, v_pyg, 'PYG', 73000, p_at => now() - interval '1 hour', p_created => now())), '%no es el del pago%');
      -- Otro autor que el del pago.
      v_id := gen_random_uuid();
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pair(pg_temp.t05_pay_sql(v_id, v_usd_order, 'USD', 1000, 7300),
        pg_temp.t05_move_sql(v_id, v_pyg, 'PYG', 73000, p_by => pg_temp.t04_user(37400))), '%no es el del pago%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 375 ─ RN-TES-11, quién paga a un proveedor, por capa. Pagar pide `entry:write`, leer cuentas y leer la
-- orden; anular el pago pide administrar cuentas (el dueño). El vendedor no, ni quien le falta uno de los
-- tres. Para la fila del pago y para su movimiento: normal, la política con el guarda apagado (réplica) y el
-- guarda con la política abierta. Leer la orden lo piden la política de la fila del pago y los guardas;
-- la política del movimiento no (el pago ya existe).
SELECT pg_temp.expect_fail_like(375, 'Pagar a un proveedor pide entry:write, leer cuentas y leer la orden; anularlo, administrar cuentas',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 375');
      v_order uuid := pg_temp.t05_order();
      v_orig uuid := pg_temp.t05_pay(v_order, v_bank, 1000, 7300);
      v_orig_move uuid := pg_temp.t05_movement_of(v_orig);
      v_fresh uuid := gen_random_uuid();
      v_rev uuid := gen_random_uuid();
      v_actor int;
      v_layer int;
    BEGIN
      PERFORM pg_temp.t01_role(37501, 't05-sin-orden', ARRAY['accounting.entry:write', 'accounting.account:read']);
      PERFORM pg_temp.t01_role(37502, 't05-sin-cuentas', ARRAY['accounting.entry:write', 'market.purchase_order:read']);
      PERFORM pg_temp.t01_role(37503, 't05-sin-escribir', ARRAY['accounting.account:read', 'market.purchase_order:read']);
      PERFORM pg_temp.b18_actor('vendedor', 37504);
      PERFORM pg_temp.b18_actor('manager', 37505);
      PERFORM pg_temp.b18_actor('owner', 37506);
      -- Un pago sin movimiento (como dueño de la tabla), para probar el movimiento de cada actor.
      EXECUTE pg_temp.t05_pay_sql(v_fresh, v_order, 'USD', 500, 7300);

      -- Capa 0: las dos juntas. Capa 1: la política sola. Capa 2: el guarda solo.
      FOR v_layer IN 0..2 LOOP
        BEGIN
          IF v_layer = 1 THEN SET LOCAL session_replication_role = replica; END IF;
          IF v_layer = 2 THEN
            ALTER POLICY supplier_payments_insert ON app.supplier_payments WITH CHECK (true);
            ALTER POLICY account_movements_insert_supplier_payment ON app.account_movements WITH CHECK (true);
          END IF;
          -- La fila del pago: quien no tiene los tres, no (en la capa de la política y en la del guarda).
          FOR v_actor IN 37501..37504 LOOP
            PERFORM pg_temp.t05_expect_as(v_actor, pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 500, 7300,
              p_by => pg_temp.t04_user(v_actor)), 'error 42501', 'la fila del pago de un actor sin los tres permisos');
          END LOOP;
          -- El movimiento del pago: sin escribir, sin leer cuentas y el vendedor; sin leer la orden, solo el guarda.
          FOR v_actor IN 37502..37504 LOOP
            PERFORM pg_temp.t05_expect_as(v_actor, pg_temp.t05_move_sql(v_fresh, v_bank, 'PYG', 36500,
              p_by => pg_temp.t04_user(v_actor)), 'error 42501', 'el movimiento del pago de un actor sin permisos');
          END LOOP;
          PERFORM pg_temp.t05_expect_as(37501, pg_temp.t05_move_sql(v_fresh, v_bank, 'PYG', 36500,
            p_by => pg_temp.t04_user(37501), p_category => pg_temp.t02_cat('restock')), CASE WHEN v_layer = 1 THEN 'ok 1' ELSE 'error 42501' END,
            'el movimiento del pago sin leer la orden');
          RAISE EXCEPTION 'pasada';
        EXCEPTION WHEN others THEN
          IF SQLERRM <> 'pasada' THEN RAISE; END IF;
        END;
        -- La anulación pide administrar cuentas: el encargado no, en ninguna capa.
        BEGIN
          IF v_layer = 1 THEN SET LOCAL session_replication_role = replica; END IF;
          IF v_layer = 2 THEN
            ALTER POLICY supplier_payments_insert ON app.supplier_payments WITH CHECK (true);
            ALTER POLICY account_movements_insert_supplier_payment ON app.account_movements WITH CHECK (true);
          END IF;
          PERFORM pg_temp.t05_expect_as(37505, pg_temp.t05_pay_sql(v_rev, v_order, 'USD', 1000, 7300, 'reversal', v_orig,
            p_by => pg_temp.t04_user(37505), p_reason => 'Error'), 'error 42501', 'el encargado anula un pago');
          PERFORM pg_temp.t05_expect_as(37505, pg_temp.t05_move_sql(v_rev, v_bank, 'PYG', 73000, 1, 'reversal', v_orig_move,
            p_by => pg_temp.t04_user(37505)), 'error 42501', 'el encargado anula el movimiento de un pago');
          RAISE EXCEPTION 'pasada';
        EXCEPTION WHEN others THEN
          IF SQLERRM <> 'pasada' THEN RAISE; END IF;
        END;
      END LOOP;
      -- Controles positivos: el encargado paga (fila y movimiento) y el dueño anula (fila y movimiento).
      PERFORM pg_temp.t05_expect_as(37505, pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 500, 7300,
        p_by => pg_temp.t04_user(37505)), 'ok 1', 'el encargado no paga');
      PERFORM pg_temp.t05_expect_as(37505, pg_temp.t05_move_sql(v_fresh, v_bank, 'PYG', 36500,
        p_by => pg_temp.t04_user(37505)), 'ok 1', 'el encargado no registra el movimiento del pago');
      PERFORM pg_temp.t05_expect_as(37506, pg_temp.t05_pay_sql(v_rev, v_order, 'USD', 1000, 7300, 'reversal', v_orig,
        p_by => pg_temp.t04_user(37506), p_reason => 'Error'), 'ok 1', 'el dueño no anula el pago');
      PERFORM pg_temp.t05_expect_as(37506, pg_temp.t05_move_sql(v_rev, v_bank, 'PYG', 73000, 1, 'reversal', v_orig_move,
        p_by => pg_temp.t04_user(37506)), 'ok 1', 'el dueño no anula el movimiento del pago');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 376 ─ RN-TES-11, el inverso de un pago. El dueño lo anula con la fila inversa y el movimiento inverso
-- (la cuenta recupera lo pagado y la orden vuelve a poder pagarse por completo); una sola vez; que espeje el
-- pago; de la misma orden; ahora; con su motivo; y el movimiento de un pago no se anula a mano, ni uno común
-- con el inverso de un pago.
SELECT pg_temp.expect_fail_like(376, 'El inverso de un pago espeja al pago, es de la misma orden, una sola vez, y no se anula a mano',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 376');
      v_order uuid := pg_temp.t05_order();
      v_other uuid := pg_temp.t05_order();
      v_pay uuid;
      v_move uuid;
      v_manual uuid := pg_temp.t01_movement(v_bank, 'adjustment', 'out', 1000);
      v_rev uuid;
      v_pay3 uuid;
    BEGIN
      v_pay := pg_temp.t05_pay(v_order, v_bank, 20500, 7300);
      v_move := pg_temp.t05_movement_of(v_pay);
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1, 7300), '%supera lo que falta%');
      -- El movimiento de un pago no se anula a mano.
      PERFORM pg_temp.t01_rejects(
        'INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency, amount_minor, fx_rate_to_pyg, amount_pyg,
            concept, reverses_movement_id, created_by)
         VALUES (''11111111-1111-1111-1111-111111111111'', ''' || v_bank || ''', ''reversal'', ''in'', ''PYG'', 1496500, 1, 1496500,
                 ''A mano'', ''' || v_move || ''', ''22222222-2222-2222-2222-222222222222'')',
        '%se anula con el pago, no a mano%');
      -- Ni el inverso de un pago anula un movimiento común.
      v_rev := gen_random_uuid();
      EXECUTE pg_temp.t05_pay_sql(v_rev, v_order, 'USD', 20500, 7300, 'reversal', v_pay, p_reason => 'Error');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_move_sql(v_rev, v_bank, 'PYG', 1000, 1, 'reversal', v_manual, p_pyg => 1000, p_direction => 'in'),
        '%se anula con el pago, no a mano%');
      -- Un inverso que no mirrorea el pago, de otra orden, o de un inverso.
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 20499, 7300, 'reversal', v_pay, p_reason => 'x'), '%espejar%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_other, 'USD', 20500, 7300, 'reversal', v_pay, p_reason => 'x'), '%no es de la orden%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 20500, 7300, 'reversal', v_rev, p_reason => 'x'), '%no es de la orden%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 20500, 7300, 'reversal', v_pay, p_reason => 'x', p_at => now() - interval '1 hour', p_created => now()), '%supplier_payment_date%');
      -- Anulado el pago con su movimiento, el inverso de un pago anula el movimiento de OTRO pago: no entra.
      EXECUTE pg_temp.t05_move_sql(v_rev, v_bank, 'PYG', 1496500, 1, 'reversal', v_move);
      PERFORM pg_temp.t05_flush();
      IF pg_temp.t01_balance(v_bank) <> -1000 THEN
        RAISE EXCEPTION 'FALLO la cuenta no recuperó lo pagado al anular el pago: %', pg_temp.t01_balance(v_bank);
      END IF;
      -- Una sola vez.
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 20500, 7300, 'reversal', v_pay, p_reason => 'x'), '%supplier_payments_reversed_once%');
      -- La orden vuelve a poder pagarse por completo.
      v_pay3 := pg_temp.t05_pay(v_order, v_bank, 20500, 7300);
      PERFORM pg_temp.t05_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1, 7300), '%supera lo que falta%');
      -- Un inverso cuyo movimiento anula el de OTRO pago (del mismo importe) no entra.
      v_pay := pg_temp.t05_pay(v_other, v_bank, 20500, 7300);
      v_rev := gen_random_uuid();
      EXECUTE pg_temp.t05_pay_sql(v_rev, v_other, 'USD', 20500, 7300, 'reversal', v_pay, p_reason => 'x');
      PERFORM pg_temp.t05_rejects(pg_temp.t05_move_sql(v_rev, v_bank, 'PYG', 1496500, 1, 'reversal', pg_temp.t05_movement_of(v_pay3)), '%anula el movimiento%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 377 ─ RN-TES-11 y RN-CAJ-05, la caja. Un gasto o un pago desde la cuenta de caja pide la sesión abierta (sin
-- ella, la base lo rechaza) y, en la caja, además `accounting.cashbox:write`: quien solo escribe gastos no
-- toca la caja (política y guarda por separado). El encargado paga una orden en dólares desde la caja en
-- guaraníes con su valor en guaraníes, y el gasto y el pago bajan el efectivo de la sesión.
SELECT pg_temp.expect_fail_like(377, 'La caja pide sesión abierta y su permiso para un gasto o un pago a proveedor',
  $$DO $x$
    DECLARE
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_session uuid := pg_temp.c22_session(2000000, 0);
      v_order uuid := pg_temp.t05_order();
      v_pay uuid := gen_random_uuid();
      v_layer int;
    BEGIN
      PERFORM pg_temp.t01_role(37701, 't05-sin-caja', ARRAY['accounting.entry:write', 'accounting.account:read', 'market.purchase_order:read']);
      PERFORM pg_temp.b18_actor('manager', 37702);
      -- Sin sesión, la cuenta de caja no se mueve (el pago, con su fila, se deshace).
      PERFORM pg_temp.t01_rejects(pg_temp.t05_entry_sql(v_cash, 'out', 1000), '%solo se mueve con una sesión%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pair(pg_temp.t05_pay_sql(v_pay, v_order, 'USD', 1000, 7300),
        pg_temp.t05_move_sql(v_pay, v_cash, 'PYG', 73000)), '%solo se mueve con una sesión%');
      -- Quien no escribe en la caja: ni el gasto ni el pago (la política, el guarda y las dos).
      FOR v_layer IN 0..2 LOOP
        BEGIN
          IF v_layer = 1 THEN SET LOCAL session_replication_role = replica; END IF;
          IF v_layer = 2 THEN
            ALTER POLICY account_movements_insert_entry ON app.account_movements WITH CHECK (true);
            ALTER POLICY account_movements_insert_supplier_payment ON app.account_movements WITH CHECK (true);
          END IF;
          EXECUTE pg_temp.t05_pay_sql(v_pay, v_order, 'USD', 1000, 7300);
          PERFORM pg_temp.t05_expect_as(37701, pg_temp.t05_entry_sql(v_cash, 'out', 1000, p_session => v_session,
            p_by => pg_temp.t04_user(37701), p_category => pg_temp.t02_cat('supplies')), 'error 42501', 'un gasto de la caja sin permiso de caja');
          PERFORM pg_temp.t05_expect_as(37701, pg_temp.t05_move_sql(v_pay, v_cash, 'PYG', 73000, p_session => v_session,
            p_by => pg_temp.t04_user(37701), p_category => pg_temp.t02_cat('restock')), 'error 42501', 'un pago de la caja sin permiso de caja');
          RAISE EXCEPTION 'pasada';
        EXCEPTION WHEN others THEN
          IF SQLERRM <> 'pasada' THEN RAISE; END IF;
        END;
      END LOOP;
      -- Con la sesión y el permiso de caja (el encargado): entra, y baja el efectivo de la sesión.
      PERFORM pg_temp.t05_expect_as(37702, pg_temp.t05_entry_sql(v_cash, 'out', 1000, p_session => v_session, p_by => pg_temp.t04_user(37702)), 'ok 1', 'el encargado no registra un gasto de la caja');
      PERFORM pg_temp.t05_expect_as(37702, pg_temp.t05_pay_sql(v_pay, v_order, 'USD', 1000, 7300, p_by => pg_temp.t04_user(37702)), 'ok 1', 'el encargado no registra el pago');
      PERFORM pg_temp.t05_expect_as(37702, pg_temp.t05_move_sql(v_pay, v_cash, 'PYG', 73000, p_session => v_session, p_by => pg_temp.t04_user(37702)), 'ok 1', 'el encargado no paga desde la caja');
      PERFORM pg_temp.t05_flush();
      IF pg_temp.t01_balance(v_cash) <> 2000000 - 1000 - 73000 THEN
        RAISE EXCEPTION 'FALLO el efectivo de la caja no bajó el gasto y el pago: %', pg_temp.t01_balance(v_cash);
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 378 ─ RN-TES-11, el pago a proveedor no se edita ni se borra: `joda_api` no actualiza ni borra pagos (un
-- UPDATE o un DELETE sin WHERE tampoco), y el dueño de la tabla tampoco (append-only).
SELECT pg_temp.expect_fail_like(378, 'Un pago a proveedor no se actualiza ni se borra',
  $$DO $x$
    DECLARE
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 378');
      v_pay uuid := pg_temp.t05_pay(pg_temp.t05_order(), v_bank, 1000, 7300);
    BEGIN
      PERFORM pg_temp.b18_actor('owner', 37801);
      PERFORM pg_temp.t05_expect_as(37801, 'UPDATE app.supplier_payments SET reference = ''x''', 'error 42501', 'el dueño actualiza pagos sin WHERE');
      PERFORM pg_temp.t05_expect_as(37801, 'DELETE FROM app.supplier_payments', 'error 42501', 'el dueño borra pagos sin WHERE');
      PERFORM pg_temp.t01_rejects('UPDATE app.supplier_payments SET reference = ''x'' WHERE id = ''' || v_pay || '''', '%append-only%');
      PERFORM pg_temp.t01_rejects('DELETE FROM app.supplier_payments WHERE id = ''' || v_pay || '''', '%append-only%');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 379 ─ RN-TES-11, lo que se debe de una orden: el valor de las líneas (la cantidad por el precio, redondeado
-- por línea media unidad hacia arriba) más el mayor entre los costos de la orden y los reales de sus
-- recepciones contabilizadas (una recepción en borrador no cuenta). 2,5 ml a 1.001 = 2.502,5 → 2.503, más 100
-- de flete; con una recepción contabilizada de 500, el flete real manda: 3.003.
SELECT pg_temp.expect_fail_like(379, 'Lo que se debe de una orden: líneas redondeadas más el mayor entre los costos de la orden y de sus recepciones',
  $$DO $x$
    DECLARE
      v_order uuid := pg_temp.t05_order('approved', 'PYG', 2.5, 1001, 100, '55555555-0000-0000-0000-000000000002', 'ml');
    BEGIN
      IF app.po_due_minor('11111111-1111-1111-1111-111111111111', v_order) <> 2603 THEN
        RAISE EXCEPTION 'FALLO la deuda de la orden sin recepciones: %', app.po_due_minor('11111111-1111-1111-1111-111111111111', v_order);
      END IF;
      INSERT INTO app.goods_receipts (tenant_id, purchase_order_id, code, status, fx_rate_to_pyg, freight_minor, received_by)
      VALUES ('11111111-1111-1111-1111-111111111111', v_order, 'REC-379-D', 'draft', 1, 9000, '22222222-2222-2222-2222-222222222222');
      IF app.po_due_minor('11111111-1111-1111-1111-111111111111', v_order) <> 2603 THEN
        RAISE EXCEPTION 'FALLO una recepción en borrador cambió la deuda';
      END IF;
      INSERT INTO app.goods_receipts (tenant_id, purchase_order_id, code, status, fx_rate_to_pyg, freight_minor, posted_at, received_by)
      VALUES ('11111111-1111-1111-1111-111111111111', v_order, 'REC-379-P', 'posted', 1, 500, now(), '22222222-2222-2222-2222-222222222222');
      IF app.po_due_minor('11111111-1111-1111-1111-111111111111', v_order) <> 3003 THEN
        RAISE EXCEPTION 'FALLO la deuda con el flete real de la recepción: %', app.po_due_minor('11111111-1111-1111-1111-111111111111', v_order);
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 380 ─ RN-TES-11, el pago es del tenant de la sesión (ronda 1 de revisión). Un actor de un tenant que inserta un
-- pago con el `tenant_id` de otro y la orden PAGABLE de ese otro: lo ve la guarda (23514, «no existe en el
-- tenant del pago»); con la guarda apagada, el aislamiento restrictivo (42501); con el aislamiento abierto, la
-- guarda sola. Sin la cláusula de tenant de la guarda, la orden ajena (aprobada) se encontraría y el pago
-- entraría. Control positivo: el mismo pago en el tenant propio.
SELECT pg_temp.expect_fail_like(380, 'Un pago a proveedor es del tenant de la sesión: la guarda y el aislamiento, cada uno por su lado',
  $$DO $x$
    DECLARE
      v_peer uuid := pg_temp.c24_tenant(380);
      v_peer_user uuid := pg_temp.c24_user(380, 1, 'owner');
      v_foreign uuid := gen_random_uuid();
      v_own uuid := pg_temp.t05_order('approved', 'PYG', 1, 100000, 0);
      v_sql text;
    BEGIN
      PERFORM pg_temp.b18_actor('manager', 38001);
      INSERT INTO app.suppliers (tenant_id, code, name) VALUES (v_peer, 'P380', 'Proveedor 380');
      -- Pagable: aprobada y con deuda (solo el flete, sin líneas: son del tenant ajeno).
      INSERT INTO app.purchase_orders (id, tenant_id, supplier_id, code, status, currency, freight_minor,
                                       created_by, approved_by, approved_at)
      SELECT v_foreign, v_peer, s.id, 'OC-380', 'approved', 'PYG', 50000, v_peer_user, v_peer_user, now()
        FROM app.suppliers s WHERE s.tenant_id = v_peer;
      v_sql := format(
        'INSERT INTO app.supplier_payments (tenant_id, purchase_order_id, kind, currency, amount_minor,
            fx_rate_to_pyg, amount_pyg, occurred_at, created_at, created_by)
         VALUES (%L, %L, ''payment'', ''PYG'', 1000, 1, 1000, now(), now(), %L)',
        v_peer, v_foreign, pg_temp.t04_user(38001));
      PERFORM pg_temp.t05_expect_as(38001, v_sql, 'error 23514', 'la guarda deja el pago a una orden de otro tenant');
      -- La guarda sola (el aislamiento restrictivo abierto; el bloque se deshace).
      BEGIN
        ALTER POLICY tenant_isolation ON app.supplier_payments WITH CHECK (true);
        PERFORM pg_temp.t05_expect_as(38001, v_sql, 'error 23514', 'la guarda sola deja el pago a una orden de otro tenant');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN RAISE; END IF;
      END;
      -- El aislamiento solo (sin disparadores; el bloque se deshace).
      BEGIN
        SET LOCAL session_replication_role = replica;
        PERFORM pg_temp.t05_expect_as(38001, v_sql, 'error 42501', 'el aislamiento deja el pago a una orden de otro tenant');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN RAISE; END IF;
      END;
      -- Control positivo: el pago al tenant propio.
      PERFORM pg_temp.t05_expect_as(38001, pg_temp.t05_pay_sql(gen_random_uuid(), v_own, 'PYG', 1000,
        p_by => pg_temp.t04_user(38001)), 'ok 1', 'el encargado no paga una orden propia');
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 381 ─ RN-TES-11 y RN-TES-02, un pago en efectivo se anula con la caja de ahora (ronda 1 de revisión). El
-- inverso de un pago de la caja entra en la sesión ABIERTA aunque la del pago ya cerró (la orden no puede
-- quedar pagada para siempre); no en la cerrada, no sin sesión, y el movimiento común sigue anulándose solo
-- dentro de su sesión. Control positivo: el efectivo vuelve a la caja, en la sesión nueva.
SELECT pg_temp.expect_fail_like(381, 'Un pago de la caja se anula en la sesión abierta de ahora, aunque la suya haya cerrado',
  $$DO $x$
    DECLARE
      v_cash uuid := pg_temp.t01_cashbox('PYG');
      v_s1 uuid := pg_temp.c22_session(2000000, 0);
      v_s2 uuid;
      v_order uuid := pg_temp.t05_order('approved', 'PYG', 1, 500000, 0);
      v_pay uuid;
      v_plain uuid;
      v_before bigint;
      v_rev uuid;
      v_layer int;
    BEGIN
      v_pay := pg_temp.t05_pay(v_order, v_cash, 100000, p_session => v_s1);
      PERFORM pg_temp.c22_movement(v_s1, 'out', 'PYG', 1000);
      SELECT id INTO v_plain FROM app.account_movements WHERE session_id = v_s1 AND concept = 'Invariante C22';
      PERFORM pg_temp.c22_close(v_s1, 1899000, 0, 1899000, 0);
      v_s2 := pg_temp.c22_session(1899000, 0);
      v_before := pg_temp.t01_balance(v_cash);
      -- No en la sesión cerrada, ni sin sesión.
      v_rev := gen_random_uuid();
      EXECUTE pg_temp.t05_pay_sql(v_rev, v_order, 'PYG', 100000, 1, 'reversal', v_pay, p_reason => 'Error');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_move_sql(v_rev, v_cash, 'PYG', 100000, 1, 'reversal', pg_temp.t05_movement_of(v_pay), p_session => v_s1),
        '%está cerrada%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_move_sql(v_rev, v_cash, 'PYG', 100000, 1, 'reversal', pg_temp.t05_movement_of(v_pay)),
        '%solo se mueve con una sesión%');
      -- Un movimiento común de la caja sigue anulándose solo dentro de su sesión.
      PERFORM pg_temp.t01_rejects(
        'INSERT INTO app.account_movements (tenant_id, account_id, session_id, kind, direction, currency, amount_minor,
            fx_rate_to_pyg, amount_pyg, concept, reverses_movement_id, created_by)
         VALUES (''11111111-1111-1111-1111-111111111111'', ''' || v_cash || ''', ''' || v_s2 || ''', ''reversal'', ''in'', ''PYG'', 1000, 1, 1000,
                 ''A mano'', ''' || v_plain || ''', ''22222222-2222-2222-2222-222222222222'')',
        '%solo dentro de su sesión abierta%');
      -- Anular en la sesión abierta mueve la caja: quien administra cuentas (anula) pero NO escribe en la
      -- caja no puede, en cada capa (las dos juntas, la política sola con la guarda apagada, y la guarda sola
      -- con la política abierta). Con el permiso de caja, sí (control positivo; el bloque se deshace).
      PERFORM pg_temp.t01_role(38101, 't05-anula-sin-caja', ARRAY['accounting.account:read', 'accounting.account:write', 'market.purchase_order:read']);
      PERFORM pg_temp.t01_role(38102, 't05-anula-con-caja', ARRAY['accounting.account:read', 'accounting.account:write', 'market.purchase_order:read', 'accounting.cashbox:write', 'accounting.cashbox:read']);
      FOR v_layer IN 0..2 LOOP
        BEGIN
          IF v_layer = 1 THEN SET LOCAL session_replication_role = replica; END IF;
          IF v_layer = 2 THEN
            ALTER POLICY account_movements_insert_supplier_payment ON app.account_movements WITH CHECK (true);
          END IF;
          PERFORM pg_temp.t05_expect_as(38101, pg_temp.t05_move_sql(v_rev, v_cash, 'PYG', 100000, 1, 'reversal', pg_temp.t05_movement_of(v_pay),
            p_session => v_s2, p_by => pg_temp.t04_user(38101)), 'error 42501', 'anular en la caja sin permiso de caja');
          RAISE EXCEPTION 'pasada';
        EXCEPTION WHEN others THEN
          IF SQLERRM <> 'pasada' THEN RAISE; END IF;
        END;
      END LOOP;
      BEGIN
        PERFORM pg_temp.t05_expect_as(38102, pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'PYG', 1000, p_by => pg_temp.t04_user(38102)), 'error 42501', 'quien anula pero no paga registra un pago');
        PERFORM pg_temp.t05_expect_as(38102, pg_temp.t05_move_sql(v_rev, v_cash, 'PYG', 100000, 1, 'reversal', pg_temp.t05_movement_of(v_pay),
          p_session => v_s2, p_by => pg_temp.t04_user(38102)), 'ok 1', 'anular en la caja con permiso de caja');
        RAISE EXCEPTION 'pasada';
      EXCEPTION WHEN others THEN
        IF SQLERRM <> 'pasada' THEN RAISE; END IF;
      END;
      -- Control positivo: en la sesión abierta de ahora.
      EXECUTE pg_temp.t05_move_sql(v_rev, v_cash, 'PYG', 100000, 1, 'reversal', pg_temp.t05_movement_of(v_pay), p_session => v_s2);
      PERFORM pg_temp.t05_flush();
      IF pg_temp.t01_balance(v_cash) <> v_before + 100000
         OR (SELECT session_id FROM app.account_movements WHERE supplier_payment_id = v_rev) <> v_s2 THEN
        RAISE EXCEPTION 'FALLO el efectivo del pago anulado no volvió a la caja abierta';
      END IF;
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');

-- 382 ─ RN-TES-11, el cambio de un pago en dólares es verosímil: de 1.000 (incluido) a 1.000.000 (excluido) guaraníes
-- por dólar, como la migración de saldos de T01. Un cambio de tipeo (7,3 o 7.300.000) deja el valor en guaraníes
-- absurdo. Control positivo: 1.000 y 999.999,99999999 entran.
SELECT pg_temp.expect_fail_like(382, 'El cambio de un pago a proveedor en dólares está entre 1.000 y 1.000.000',
  $$DO $x$
    DECLARE
      v_order uuid := pg_temp.t05_order();
      v_bank uuid := pg_temp.t01_account('bank', 'PYG', 'Banco 382');
    BEGIN
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1000, 7.3), '%supplier_payment_fx_range%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1000, 999.99999999), '%supplier_payment_fx_range%');
      PERFORM pg_temp.t01_rejects(pg_temp.t05_pay_sql(gen_random_uuid(), v_order, 'USD', 1000, 1000000), '%supplier_payment_fx_range%');
      PERFORM pg_temp.t05_pay(v_order, v_bank, 1000, 1000);
      PERFORM pg_temp.t05_pay(v_order, v_bank, 1000, 999999.99999999);
      RAISE EXCEPTION 'aceptado';
    END $x$
  $$,
  'aceptado');


\echo ''
\echo '=============================================================='
\echo ' INVARIANTES'
\echo '=============================================================='
SELECT n, nombre, resultado FROM results ORDER BY n;

SELECT count(*) FILTER (WHERE resultado LIKE 'OK%')    AS pasaron,
       count(*) FILTER (WHERE resultado LIKE 'FALLO%') AS fallaron,
       count(*)                                        AS total
  FROM results;

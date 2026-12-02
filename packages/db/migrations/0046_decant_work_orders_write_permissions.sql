-- =====================================================================
-- 0046_decant_work_orders_write_permissions.sql — WP-B18c (RN-FRA-01,
-- RN-EST-03; docs/security-spec.md §3.1; hallazgo B7 de la revisión de #112)
--
-- LA BASE EXIGE EL PERMISO PARA CREAR Y PARA EJECUTAR UNA ORDEN DE
-- FRACCIONAMIENTO. Hasta acá `decant_work_orders` solo tenía `tenant_access`
-- (`FOR ALL` con `true`, 0016) y `tenant_isolation`: cualquier staff del tenant,
-- sin `inventory.decant:plan` ni `:execute`, creaba una orden o la pasaba a
-- `done` por SQL. La API lo cerraba en la capa 2 (`requirePermission`) y la
-- capa 1 (RLS) no. Se reemplaza `tenant_access` por una política por comando
-- (nunca `FOR ALL`), como 0030, 0034, 0041 y 0044. `tenant_isolation`
-- (RESTRICTIVE, 0016) sigue combinándose con AND.
--
-- QUIÉN HACE QUÉ HOY (los permisos que ya pide la API; no cambia ninguno):
--   · `plan` (crea la orden, también al confirmar una venta): `inventory.decant:plan`.
--   · `start` y `execute` (`in_progress`, `done`): `inventory.decant:execute`.
--   · `cancel` y la cascada de cancelar una venta (`cancelled`): `inventory.decant:plan`,
--     el mismo permiso que creó la orden (WP-C13c).
--   Los cuatro roles de sistema tienen `plan` (owner, manager, vendedor, depósito);
--   `execute` lo tienen owner, manager y depósito, NO el vendedor.
--
-- 1. SELECT: por tenant y solo para el personal (`app.audience = 'staff'`). Decisión
--    provisional: el criterio deja abierto exigir `inventory.stock:read` si E07 lo
--    decide; mientras no, quien planifica una venta tiene que releer su orden
--    (`INSERT ... RETURNING` y `UPDATE ... WHERE` evalúan la política de SELECT: con un
--    permiso de lectura que el vendedor no tiene, planificar fallaría). La audiencia se
--    lee con `current_setting` y no con `app.current_audience()` (ver 0041: castea sin
--    calificar). Antes era `true`: un cliente (`customer`) leía las órdenes de su tenant.
--    Ningún camino de la API lee la tabla con otra audiencia. Ver docs/decisiones-provisionales.md.
--
-- 2. INSERT: `inventory.decant:execute`, o `inventory.decant:plan` con la orden
--    recién nacida: `pending` y sin ejecutor, fecha ni merma real. Sin esa
--    restricción, `plan` crearía una orden directamente `done` y `execute`
--    sería decorativo para quien tiene solo `plan` (el vendedor).
--
-- 3. UPDATE: el permiso se decide por lo que la fila ES y lo que queda siendo.
--      USING     (la fila vieja): `execute`, o `plan` sobre una orden `pending`/`in_progress`.
--      WITH CHECK (la fila nueva): `execute`, o `plan` si la orden queda `cancelled`.
--    Con eso `plan` solo puede cancelar (el motivo del permiso es deshacer su
--    compromiso), y pasar una orden a `in_progress` o `done` exige `execute`.
--    `execute` puede cancelar también (quien ejecuta no queda sin salida para una
--    orden que no puede ejecutar). Es la forma más estricta que no rompe ningún
--    camino de la API. NO limita qué otras columnas cambia ese mismo UPDATE (una
--    política ve filas, no columnas): `plan` puede, en una `pending` que cancela, cambiar
--    `qty_units`, `executed_by` o `waste_actual`, y `execute` puede cambiar `waste_actual`
--    de una `done` sin tocar el estado (el disparador de 0045 es `BEFORE UPDATE OF status`),
--    lo que mueve `v_decant_yield`. Congelar columnas es WP-B22 (un disparador); mientras
--    tanto lo cubre la API, y el estado imposible lo impide `trg_decant_wo_status_guard` (0045).
--
-- 4. DELETE: sin política, así que se deniega sin error (cero filas). Una orden se
--    cancela, no se borra: es el rastro de por qué se reservó un granel.
--
-- No cambia: `trg_decant_wo_status_guard` y la FK de 0045. La base no
-- reevalúa lo que no es suyo (qué lote, qué merma): eso es de `packages/domain`.
-- Ningún dato que migrar. Los escritores sin sesión de usuario (la migración, el
-- ETL, el seed y el humo, que corren con el dueño de las tablas o `service_role`)
-- no pasan por estas políticas.
-- =====================================================================
SET search_path = app, public;

DROP POLICY tenant_access ON app.decant_work_orders;

CREATE POLICY tenant_access_select ON app.decant_work_orders
  FOR SELECT USING (current_setting('app.audience', true) = 'staff');

CREATE POLICY decant_wo_insert ON app.decant_work_orders
  FOR INSERT WITH CHECK (
    app.has_permission('inventory.decant:execute')
    OR (app.has_permission('inventory.decant:plan')
        AND status = 'pending'
        AND executed_by IS NULL AND executed_at IS NULL AND waste_actual IS NULL)
  );

CREATE POLICY decant_wo_update ON app.decant_work_orders
  FOR UPDATE
  USING (
    app.has_permission('inventory.decant:execute')
    OR (app.has_permission('inventory.decant:plan') AND status IN ('pending', 'in_progress'))
  )
  WITH CHECK (
    app.has_permission('inventory.decant:execute')
    OR (app.has_permission('inventory.decant:plan') AND status = 'cancelled')
  );

-- Sin política de DELETE: una orden cancelada o ejecutada conserva su fila.

-- =====================================================================
-- 0055_staff_session_revocation_deactivated.sql  (WP-C24)
--
-- Un motivo nuevo de revocación de sesión de personal: `user_deactivated`.
-- Al desactivar a un usuario (RF-SEG-03, WP-C24), la API revoca TODAS sus
-- sesiones vivas en la misma transacción; sin una sesión viva,
-- `app.has_permission()` responde `false` (WP-B13, 0019) y la capa 2 deja de
-- resolverla en cuanto se borra su entrada del caché de Redis. Hasta ahora
-- el enum solo tenía `logout` y `reuse_detected`, y `staff_sessions` exige
-- un motivo junto con `revoked_at` (CHECK de 0011): anotar una baja
-- administrativa como `logout` mentiría en la bitácora de sesiones.
--
-- Va sola, en su propia migración (.claude/rules/database.md, expand/contract:
-- `ALTER TYPE ... ADD VALUE` no se usa en la misma transacción que lo crea).
-- La usa la API (`apps/api/src/modules/settings`).
--
-- Revertir: no se puede quitar un valor de un enum en PostgreSQL sin
-- recrear el tipo; sin filas que lo usen, queda inerte.
-- =====================================================================
SET search_path = app, public;

ALTER TYPE app.staff_session_revocation_reason ADD VALUE IF NOT EXISTS 'user_deactivated';

-- =====================================================================
-- serialized_units_variant_coherence.sql — WP-B20 (RN-SER-02)
--
-- Una unidad con número de serie solo existe en una variante con
-- `is_serialized = true`. Desde 0047 lo impone la base (trg_serial_unit_variant_flag y
-- trg_variant_serialized_unregistered), pero esos triggers no revisan lo que
-- YA estaba cargado: la guarda de WP-C08d vivía en el servicio y tenía huecos
-- (una carga directa, el ETL, un rol sin permisos de inventario sobre los
-- lotes). Esta consulta lista lo que quedó incoherente. Tiene que devolver
-- CERO filas; si devuelve alguna, se corrige a mano ANTES de seguir:
--   · variante_apagada_con_unidades: o se vuelve a encender la variante
--     (`UPDATE app.product_variants SET is_serialized = true`, solo si es de
--     unidades: uom = 'unit') o se revisan las unidades con el contador y el
--     depósito. No se borran unidades: tienen historia (RN-SER-03).
-- (La variante de una unidad es del tenant de la unidad por la FK compuesta de
-- 0023 en adelante: no hace falta mirarlo acá.)
--
-- Se corre con la conexión del dueño del esquema (la de migraciones), que
-- elude RLS: con `joda_api` vería solo su tenant y daría un cero falso (el script
-- `db:check:serials` lo verifica y aborta si el rol no es superusuario ni tiene BYPASSRLS).
--   pnpm --filter @joda/db db:check:serials
-- (o `psql -v ON_ERROR_STOP=1 -f packages/db/checks/serialized_units_variant_coherence.sql`).
-- Va en el guion de corte (WP-F02), antes de la carga masiva y otra vez
-- después, y siempre que se cargue un lote de unidades por fuera de la API.
-- =====================================================================
SELECT 'variante_apagada_con_unidades' AS problema,
       v.tenant_id,
       v.id                            AS variant_id,
       v.sku,
       count(*)::int                   AS unidades,
       string_agg(DISTINCT u.status::text, ', ' ORDER BY u.status::text) AS estados
  FROM app.serialized_units u
  JOIN app.product_variants v ON v.id = u.variant_id AND v.tenant_id = u.tenant_id
 WHERE NOT v.is_serialized
 GROUP BY v.tenant_id, v.id, v.sku
ORDER BY 2, 3;

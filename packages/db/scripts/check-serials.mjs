#!/usr/bin/env node
// WP-B20: corre checks/serialized_units_variant_coherence.sql y sale con código 1 si
// devuelve alguna fila. Ver el encabezado del SQL: qué mira y qué se hace con lo que halla.
//
// FALLA CERRADO. Con un rol que no elude RLS (`joda_api`), la consulta ve solo su tenant, o
// ninguno si no hay contexto, y daría «OK» sin haber mirado nada. Por eso exige que el rol
// conectado sea superusuario o tenga BYPASSRLS, y aborta con error si no lo es.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { withClient } from "./lib/client.mjs";

const file = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "checks",
  "serialized_units_variant_coherence.sql",
);

const rows = await withClient(async (client) => {
  const { rows: roles } = await client.query(
    "SELECT current_user AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
  );
  const role = roles[0];
  if (!role || !(role.rolsuper || role.rolbypassrls)) {
    throw new Error(
      `[db:check:serials] el rol «${role?.name ?? "desconocido"}» no es superusuario ni tiene BYPASSRLS: ` +
        "RLS le ocultaría filas y la consulta daría un cero falso. Corré esto con la conexión del " +
        "dueño del esquema (la de las migraciones), nunca con joda_api.",
    );
  }
  return (await client.query(readFileSync(file, "utf8"))).rows;
});

if (rows.length > 0) {
  console.table(rows);
  console.error(
    `[db:check:serials] ${rows.length} incoherencia(s) de unidades serializadas: ver el encabezado de ${file}`,
  );
  process.exit(1);
}
console.log("[db:check:serials] OK — ninguna unidad serializada en una variante que no lo es");

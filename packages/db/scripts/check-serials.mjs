#!/usr/bin/env node
// WP-B20: corre checks/serialized_units_variant_coherence.sql y sale con código 1 si
// devuelve alguna fila. Ver el encabezado del SQL: qué mira y qué se hace con lo que halla.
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

const rows = await withClient(
  async (client) => (await client.query(readFileSync(file, "utf8"))).rows,
);

if (rows.length > 0) {
  console.table(rows);
  console.error(
    `[db:check:serials] ${rows.length} incoherencia(s) de unidades serializadas: ver el encabezado de ${file}`,
  );
  process.exit(1);
}
console.log("[db:check:serials] OK — ninguna unidad serializada en una variante que no lo es");

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ALLOWED_KEYS, FORBIDDEN_KEYS, collectKeys } from "./privacy-rules.ts";

// Si alguien corrió `pnpm storefront:catalog`, el archivo real también pasa la
// lista blanca (en CI no existe: el snapshot nunca está en el repo).
const file = join(dirname(fileURLToPath(import.meta.url)), "../../.generated/catalog.json");

describe.skipIf(!existsSync(file))(
  "WP-S01 · el catalog.json generado cumple la lista blanca",
  () => {
    // Se lee dentro de cada prueba: el cuerpo del `describe` corre aunque se salte.
    const keys = () => collectKeys(JSON.parse(readFileSync(file, "utf8")));

    it("no contiene claves prohibidas", () => {
      expect(FORBIDDEN_KEYS.filter((key) => keys().has(key))).toEqual([]);
    });

    it("solo contiene claves de la lista blanca", () => {
      expect([...keys()].filter((key) => !ALLOWED_KEYS.has(key))).toEqual([]);
    });
  },
);

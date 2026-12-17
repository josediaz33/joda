import { defaultExclude, defineConfig } from "vitest/config";

// Pruebas del generador del catálogo (WP-S01); `.next` y `out` no son fuentes.
export default defineConfig({
  test: {
    include: ["scripts/**/*.test.ts", "src/**/*.test.ts"],
    exclude: [...defaultExclude, ".next/**", "out/**"],
  },
});

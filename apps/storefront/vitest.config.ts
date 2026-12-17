import { fileURLToPath } from "node:url";
import { defaultExclude, defineConfig } from "vitest/config";

// Pruebas del generador del catálogo (WP-S01) y de la estructura de las
// páginas de contenido (WP-S04); `.next` y `out` no son fuentes.
export default defineConfig({
  // Las páginas se renderizan a HTML en las pruebas: JSX automático y el alias `@/`.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["scripts/**/*.test.ts", "src/**/*.test.{ts,tsx}"],
    exclude: [...defaultExclude, ".next/**", "out/**"],
  },
});

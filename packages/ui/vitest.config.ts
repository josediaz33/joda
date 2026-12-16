import { defineConfig } from "vitest/config";

// WP-E18: las primitivas se importan entre sí con el alias `@ui/*` (tsconfig.json).
export default defineConfig({ resolve: { tsconfigPaths: true } });

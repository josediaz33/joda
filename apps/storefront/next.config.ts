import type { NextConfig } from "next";
import { assertBusinessComplete } from "./src/config/enforce";

// WP-S04: el build de producción con STOREFRONT_ENFORCE_BUSINESS=1 (lo activa
// `pnpm storefront:publish`) falla y lista los textos de negocio sin completar.
// El build normal y el de CI siguen en verde con los marcadores.
assertBusinessComplete(process.env);

const nextConfig: NextConfig = {
  // Next.js 16 escribe AGENTS.md/CLAUDE.md propios en este directorio en
  // cada `next dev`/`next build` (ver node_modules/next/dist/server/lib/
  // generate-agent-files.js). Este repo ya gobierna AGENTS.md/CLAUDE.md
  // desde la raíz (ver AGENTS.md § Herramientas) — un segundo
  // archivo con el mismo nombre acá adentro compite con esa fuente única.
  agentRules: false,

  // ADR-027: la tienda de temporada es 100 % estática. `next build` deja el
  // sitio listo para subir en `out/`: sin servidor, sin rutas dinámicas en
  // runtime y sin API routes. Sin servidor no hay optimizador de imágenes:
  // las variantes responsivas las genera el script del catálogo (WP-S01).
  output: "export",
  images: { unoptimized: true },

  // @joda/ui se consume desde su fuente TypeScript (exports de package.json).
  transpilePackages: ["@joda/ui"],
};

export default nextConfig;

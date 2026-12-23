import { defineConfig } from "@playwright/test";

// Humo y accesibilidad de la tienda de temporada (WP-S05, ADR-027): el EXPORT ESTÁTICO
// (`apps/storefront/out/`), sin API, base de datos ni Docker. Es independiente del humo del admin
// (`playwright.config.ts`): no necesita `pnpm dev:setup`.
//
//   pnpm --filter @joda/storefront build      (con el catálogo real o el de muestra)
//   pnpm storefront:e2e                       (escritorio y celular)
//
// Dos tamaños, como el humo del admin (WP-E14): 1280 px y 390 px. Los dos proyectos corren sobre el
// mismo export y no mutan nada: el carrito vive en el navegador de cada prueba.
const PORT = Number(process.env.STOREFRONT_E2E_PORT ?? 4310);

export default defineConfig({
  testDir: "./storefront",
  testMatch: "**/*.spec.ts",
  outputDir: "./test-results-storefront",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "./playwright-report-storefront" }]]
    : [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "es-PY",
    timezoneId: "America/Asuncion",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "escritorio",
      use: { browserName: "chromium", viewport: { width: 1280, height: 800 } },
    },
    {
      name: "celular",
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
  webServer: {
    command: `node storefront/serve-export.mjs --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});

import { expect, test, type Page } from "@playwright/test";

// Tarjetas y carga de fotos (WP-S25, MEJORAS-UI §5.5) sobre el export estático. No depende de qué
// productos haya.

const PHOTOS = "**/catalog-img/**";

/** Las fotos tardan: así se ve la silueta. */
async function slowPhotos(page: Page, delay = 1500) {
  await page.route(PHOTOS, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, delay));
    await route.continue();
  });
}

const pending = (page: Page) => page.locator(".product-card [data-foto]");

test.describe("las fotos cargan sin huecos (WP-S25, Mj5)", () => {
  test("silueta del mismo tamaño; lo visible al entrar no se funde", async ({ page }) => {
    await slowPhotos(page, 3000);
    await page.goto("/catalogo", { waitUntil: "domcontentloaded" });
    const first = page.locator(".product-card .product-image-link").first();
    await expect(first).toBeVisible();
    // Las cuatro primeras son prioritarias o visibles: nunca se ocultan.
    await expect(page.locator('.product-card:nth-child(-n + 2) [data-foto="fade"]')).toHaveCount(0);
    const before = await first.boundingBox();
    await expect(pending(page)).toHaveCount(0, { timeout: 30_000 });
    expect(await first.boundingBox()).toEqual(before);
  });

  test("debajo de la pantalla: silueta y fundido; al terminar no queda nada", async ({ page }) => {
    await slowPhotos(page, 3000);
    await page.goto("/catalogo", { waitUntil: "domcontentloaded" });
    const faded = page.locator('.product-card [data-foto="fade"]');
    await expect(faded.first()).toBeAttached();
    await faded.first().scrollIntoViewIfNeeded();
    await expect(pending(page)).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator(".product-card img").first()).toHaveCSS("opacity", "1");
  });

  test("sin JavaScript las fotos se ven", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await context.newPage();
    await page.goto("/catalogo");
    const photo = page.locator(".product-card img").first();
    await expect(photo).toBeVisible();
    await expect(photo).toHaveCSS("opacity", "1");
    await expect(page.locator("[data-foto]")).toHaveCount(0);
    await context.close();
  });

  test("con menos movimiento hay silueta, sin fundido ni brillo", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await slowPhotos(page, 3000);
    await page.goto("/catalogo", { waitUntil: "domcontentloaded" });
    await expect(pending(page).first()).toBeAttached();
    await expect(page.locator('[data-foto="fade"]')).toHaveCount(0);
  });
});

test.describe("filas de productos (WP-S25)", () => {
  test("sin barra de desplazamiento visible ni desborde de la página", async ({ page }) => {
    await page.goto("/");
    const row = page.locator(".product-row").first();
    await row.scrollIntoViewIfNeeded();
    await expect(row).toHaveCSS("scrollbar-width", "none");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

import { expect, test, type Locator, type Page } from "@playwright/test";

// Tarjetas y carga de fotos (WP-S25, MEJORAS-UI §5.5) sobre el export estático. No depende de qué
// productos haya.

const PHOTOS = "**/catalog-img/**";

/** Las fotos tardan: así se ve la silueta. */
async function slowPhotos(page: Page, delay = 3000) {
  await page.route(PHOTOS, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, delay));
    await route.continue();
  });
}

/** Cuenta los fundidos de fotos que de verdad se lanzan (Web Animations sobre una imagen). */
async function countFades(page: Page) {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    const state = window as unknown as { fades: number };
    state.fades = 0;
    Element.prototype.animate = function (...args) {
      if (this.tagName === "IMG") state.fades += 1;
      return animate.apply(this, args);
    };
  });
}

const fades = (page: Page) => page.evaluate(() => (window as unknown as { fades: number }).fades);

/** El brillo de la silueta es la animación de su `::after`. */
const sheen = (frame: Locator) =>
  frame.evaluate((element) => getComputedStyle(element, "::after").animationName);

test.describe("las fotos cargan sin huecos (WP-S25, Mj5)", () => {
  test("lo visible al entrar: silueta con brillo, sin fundido y del mismo tamaño", async ({
    page,
  }) => {
    await countFades(page);
    await slowPhotos(page);
    await page.goto("/catalogo", { waitUntil: "domcontentloaded" });
    const first = page.locator(".product-card .product-image-link").first();
    await expect(first).toHaveAttribute("data-foto", "skeleton");
    await expect(first).toHaveAttribute("data-brillo", "");
    expect(await sheen(first)).toBe("foto-sheen");
    const before = await first.boundingBox();
    await expect(first).not.toHaveAttribute("data-foto", /.*/, { timeout: 30_000 });
    expect(await first.boundingBox()).toEqual(before);
  });

  test("debajo de la pantalla: sin brillo hasta que se ve, y la foto entra con fundido", async ({
    page,
  }) => {
    await countFades(page);
    await slowPhotos(page, 5000);
    await page.goto("/catalogo", { waitUntil: "domcontentloaded" });
    await expect(page.locator('.product-card [data-foto="fade"]').first()).toBeAttached();
    // La última marcada es la que seguro está lejos de la pantalla.
    const last = page.locator(".product-card .product-image-link").last();
    await expect(last).toHaveAttribute("data-foto", "fade");
    await expect(last).not.toHaveAttribute("data-brillo", "");
    expect(await sheen(last)).toBe("none");
    await last.scrollIntoViewIfNeeded();
    await expect(last).toHaveAttribute("data-brillo", "");
    expect(await sheen(last)).toBe("foto-sheen");
    await expect(last).not.toHaveAttribute("data-foto", /.*/, { timeout: 30_000 });
    expect(await fades(page)).toBeGreaterThan(0);
    await expect(last.locator("img")).toHaveCSS("opacity", "1");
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
    await countFades(page);
    await slowPhotos(page);
    await page.goto("/catalogo", { waitUntil: "domcontentloaded" });
    const last = page.locator(".product-card .product-image-link").last();
    await expect(last).toHaveAttribute("data-foto", "skeleton");
    await last.scrollIntoViewIfNeeded();
    expect(await sheen(last)).toBe("none");
    await expect(last).not.toHaveAttribute("data-foto", /.*/, { timeout: 30_000 });
    expect(await fades(page)).toBe(0);
  });
});

test.describe("nombre de la tarjeta (WP-S25)", () => {
  test("el toque del enlace llega al final del título, aunque el nombre use una línea", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const title = page.locator(".product-card :is(h2, h3)").first();
    await title.scrollIntoViewIfNeeded();
    const hit = await title.evaluate((heading) => {
      const box = heading.getBoundingClientRect();
      return document.elementFromPoint(box.left + 8, box.bottom - 2)?.tagName;
    });
    expect(hit).toBe("A");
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

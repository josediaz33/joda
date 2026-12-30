import { expect, test, type Page } from "@playwright/test";

// Encabezado sobre el banner del inicio (WP-S26): transparente arriba, fijo, compacto y sólido al
// bajar, sin mover la página y sin tapar las secciones a las que se salta.

const background = (page: Page) =>
  page.locator(".header-bar").evaluate((bar) => getComputedStyle(bar).backgroundColor);
const TRANSPARENT = "rgba(0, 0, 0, 0)";
const SOLID = "rgb(255, 255, 255)";

/** Alto de la barra a la vista y lugar del banner en la página (no tiene que cambiar). */
const measure = (page: Page) =>
  page.evaluate(() => ({
    bar: document.querySelector(".header-bar")!.getBoundingClientRect().height,
    barTop: document.querySelector(".header-bar")!.getBoundingClientRect().top,
    banner: document.querySelector(".campaign-wrap")!.getBoundingClientRect().top + window.scrollY,
  }));

test.describe("encabezado sobre el banner (WP-S26)", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime("2026-12-30T12:00:00-03:00");
  });

  test("arriba es transparente sobre el banner; al bajar queda fijo, compacto y sólido", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator(".site-header[data-ready]")).toBeAttached();
    await expect.poll(() => background(page)).toBe(TRANSPARENT);
    const atTop = await measure(page);
    // El banner arranca donde arranca la barra: el encabezado va encima.
    expect(atTop.banner).toBe(atTop.barTop);

    await page.evaluate(() => window.scrollTo(0, 900));
    await expect.poll(() => background(page)).toBe(SOLID);
    await expect.poll(async () => (await measure(page)).bar).toBe(64);
    const scrolled = await measure(page);
    expect(scrolled.barTop).toBe(0);
    expect(scrolled.banner).toBe(atTop.banner);
    await expect(page.locator("#site-search")).toBeInViewport();

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => background(page)).toBe(TRANSPARENT);
  });

  test("el color del texto sigue a la diapositiva", async ({ page }) => {
    await page.goto("/");
    const color = () => page.locator(".header-bar").evaluate((bar) => getComputedStyle(bar).color);
    await expect.poll(color).toBe("rgb(255, 255, 255)");
    await page.getByRole("button", { name: "Ir a la diapositiva 2" }).click();
    await expect.poll(color).toBe("rgb(24, 24, 27)");
  });

  test("terminada la campaña, arranca con el texto oscuro de la diapositiva de decants", async ({
    page,
  }) => {
    await page.clock.setFixedTime("2027-01-02T12:00:00-03:00");
    // Sin el JavaScript de Next: actúa solo el script del <head>.
    await page.route("**/_next/static/**/*.js", (route) => route.abort());
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-hero-tone", "dark");
  });

  test("las demás páginas lo llevan sólido", async ({ page }) => {
    await page.goto("/catalogo");
    await expect.poll(() => background(page)).toBe(SOLID);
  });

  test("al saltar a una sección, el encabezado no la tapa", async ({ page }) => {
    await page.goto("/#combos");
    await expect(page.locator(".site-header[data-scrolled]")).toBeAttached();
    await expect
      .poll(async () => {
        const bar = (await page.locator(".header-bar").boundingBox())!;
        const section = (await page.locator("#combos").boundingBox())!;
        return section.y >= bar.y + bar.height;
      })
      .toBe(true);
  });

  test("sin JavaScript queda sólido, arriba del banner", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    expect(await background(page)).toBe(SOLID);
    const { bar, barTop, banner } = await measure(page);
    expect(banner).toBeGreaterThanOrEqual(barTop + bar);
    await context.close();
  });
});

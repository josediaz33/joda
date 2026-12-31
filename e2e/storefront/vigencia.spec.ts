import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { builtAfterCampaign, NO_OFFERS_REASON } from "./campaign-export";

// WP-S19: la tienda es un export estático, así que el HTML sale con la hora del build. Lo que ya venció
// (o no empezó) no puede verse mientras carga el JavaScript: se prueba con el JavaScript de Next
// bloqueado, para que actúe solo el script del <head>.

test.describe("lo vencido del HTML estático no se ve antes de hidratar (WP-S19)", () => {
  for (const [when, instant] of [
    ["terminada la campaña", "2027-01-02T12:00:00-03:00"],
    ["antes de que empiece", "2026-12-01T12:00:00-03:00"],
  ] as const) {
    test(`${when}, sin la diapositiva de Navidad ni las secciones de campaña`, async ({ page }) => {
      await page.clock.setFixedTime(instant);
      await page.route("**/_next/static/**/*.js", (route) => route.abort());
      await page.goto("/");
      await expect(page.locator(".campaign-slide-decants")).toBeVisible();
      await expect(page.locator(".campaign-slide-navidad:visible")).toHaveCount(0);
      await expect(page.locator("[data-campaign-only]:visible")).toHaveCount(0);
    });
  }

  test("terminada la campaña y ya hidratada, no quedan enlaces a ofertas ni precios rebajados (WP-S24)", async ({
    page,
  }) => {
    await page.clock.setFixedTime("2027-01-02T12:00:00-03:00");
    await page.goto("/");
    await expect(page.locator(".campaign-slide-decants")).toBeVisible();
    // Sin llegar por `#ofertas`, ni las ofertas ni el aviso de que terminaron.
    await expect(page.locator(".offer-section")).toHaveCount(0);
    await expect(page.locator("#ofertas:visible")).toHaveCount(0);
    await expect(page.locator('a[href="/#ofertas"]')).toHaveCount(0);
    await expect(page.locator("[data-offer-price]")).toHaveCount(0);
    const menu = page.getByRole("button", { name: "Abrir menú" });
    if (await menu.isVisible()) {
      await menu.click();
      await expect(page.locator("#mobile-nav")).toBeVisible();
      await expect(page.locator('#mobile-nav a[href="/#ofertas"]')).toHaveCount(0);
    }
  });

  test("terminada la campaña, la ficha muestra el precio de catálogo (WP-S24)", async ({
    page,
    request,
  }) => {
    test.skip(await builtAfterCampaign(request), NO_OFFERS_REASON);
    // Está en oferta en el catálogo real y en el de muestra del CI (WP-S25).
    const path = "/perfumes/rasasi-hawas-ice";
    const sitemap = await (await request.get("/sitemap.xml")).text();
    test.skip(!sitemap.includes(path), "El catálogo no tiene el producto en oferta.");
    const offered = page.locator(".product-summary .offer-saving");

    // La oferta es del frasco de 100 ml; la ficha puede abrir en un decant.
    const chooseBottle = async () => {
      const bottle = page.locator(".variant-options label", { hasText: "100 ml" });
      if (await bottle.count()) await bottle.first().click();
    };

    // En campaña se ve la oferta: sin esto, la comprobación de abajo pasaría en vacío.
    await page.clock.setFixedTime("2026-12-30T12:00:00-03:00");
    await page.goto(path);
    await chooseBottle();
    await expect(offered.first()).toBeVisible();

    await page.clock.setFixedTime("2027-01-02T12:00:00-03:00");
    await page.goto(path);
    await chooseBottle();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(offered).toHaveCount(0);
    await expect(page.locator(".product-summary [data-offer-price]")).toHaveCount(0);
    await expect(page.locator('a[href="/#ofertas"]')).toHaveCount(0);
  });

  test("quien llega a #ofertas con la campaña terminada ve que terminaron y va al catálogo (WP-S30)", async ({
    page,
  }) => {
    await page.clock.setFixedTime("2027-01-02T12:00:00-03:00");
    await page.goto("/#ofertas");
    const notice = page.locator("#ofertas");
    await expect(notice.getByRole("heading", { name: /terminaron/ })).toBeInViewport();
    await expect(notice).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).include("#ofertas").analyze();
    expect(violations).toEqual([]);
    await notice.getByRole("link", { name: "Ver el catálogo" }).click();
    await expect(page).toHaveURL(/\/catalogo$/);
  });

  test("con la página abierta cuando vence, las ofertas dan paso al aviso (WP-S30)", async ({
    page,
    request,
  }) => {
    test.skip(await builtAfterCampaign(request), NO_OFFERS_REASON);
    await page.clock.install({ time: "2027-01-01T23:59:00-03:00" });
    await page.goto("/");
    const all = page.getByRole("link", { name: "Ver todas las ofertas" });
    await expect(all).toHaveAttribute("href", "/catalogo?ofertas=1");
    // Hidratada antes de vencer: el contador ya marca la hora del navegador y no la del build.
    await expect(page.getByRole("timer")).toHaveText(/^00Días00Horas00Min/);
    await page.clock.fastForward("02:00");
    await expect(page.getByRole("heading", { name: /terminaron/ })).toBeVisible();
    await expect(all).toHaveCount(0);
  });

  test.describe("sin JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("en un export armado con la campaña terminada, #ofertas lo dice (WP-S30)", async ({
      page,
      request,
    }) => {
      test.skip(!(await builtAfterCampaign(request)), "Hace falta un export sin campaña.");
      await page.goto("/");
      await expect(page.locator("#ofertas")).toBeHidden();
      await page.goto("/#ofertas");
      await expect(page.getByRole("heading", { name: /terminaron/ })).toBeVisible();
    });
  });

  test("al navegar dentro de la tienda, el inicio no escribe errores en la consola", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto("/catalogo");
    await page.getByRole("link", { name: "JODA PARFUMS & DECANTS, inicio" }).first().click();
    await expect(page.locator(".campaign-slider")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

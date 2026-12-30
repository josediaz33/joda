import { expect, test } from "@playwright/test";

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
    await expect(page.locator("#ofertas")).toHaveCount(0);
    await expect(page.locator('a[href="/#ofertas"]')).toHaveCount(0);
    await expect(page.locator("[data-offer-price]")).toHaveCount(0);
    const menu = page.getByRole("button", { name: "Abrir menú" });
    if (await menu.isVisible()) {
      await menu.click();
      await expect(page.locator("#mobile-nav")).toBeVisible();
      await expect(page.locator('#mobile-nav a[href="/#ofertas"]')).toHaveCount(0);
    }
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

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Accesibilidad de la tienda de temporada (WP-S05, WCAG 2.1 AA, docs/frontend-spec.md): axe sobre las
// páginas clave en 390 px y 1280 px (los dos proyectos de `playwright.storefront.config.ts`). Cero
// violaciones serias o críticas; las menores se listan en el informe pero no cortan.

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"];

const PAGES = [
  ["inicio", "/"],
  ["catálogo", "/catalogo"],
  ["catálogo filtrado", "/catalogo?categoria=decants&genero=masculino"],
  ["catálogo con selección múltiple", "/catalogo?genero=masculino&genero=unisex&precio=50-150"],
  ["pedido vacío", "/pedido"],
  ["cómo funcionan los decants", "/como-funcionan-los-decants"],
  ["envíos y pagos", "/envios-y-pagos"],
  ["cambios y devoluciones", "/cambios-y-devoluciones"],
  ["contacto", "/contacto"],
] as const;

async function expectNoSeriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const serious = violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  expect(
    serious.map((violation) => ({
      rule: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.slice(0, 3).map((node) => node.target.join(" ")),
    })),
  ).toEqual([]);
}

test.describe("sin violaciones serias de accesibilidad en las páginas clave (WCAG 2.1 AA, WP-S05)", () => {
  for (const [name, path] of PAGES) {
    test(name, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      await expectNoSeriousViolations(page);
    });
  }

  test("ficha de producto, ficha con la bolsa abierta y pedido con productos", async ({
    page,
    request,
  }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    const product = /<loc>https?:\/\/[^/]+(\/(?:perfumes|relojes)\/[^<]+)<\/loc>/.exec(sitemap);
    if (!product) test.skip(true, "El catálogo está vacío: no hay fichas.");
    await page.goto(product![1] as string);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoSeriousViolations(page);

    // Hay decants «Consultar precio» sin botón de agregar (WP-S22): la primera tarjeta que se puede agregar.
    await page.goto("/catalogo");
    await page
      .locator("article.product-card")
      .filter({ has: page.locator("button.card-add") })
      .first()
      .getByRole("heading")
      .first()
      .getByRole("link")
      .click();
    await expect(page).toHaveURL(/\/(perfumes|relojes)\//);
    // Con la navegación del cliente, el título llega un instante después que la dirección.
    await expect(page).toHaveTitle(/JODA/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoSeriousViolations(page);

    await page.getByRole("button", { name: "Agregar a la bolsa" }).click();
    await page.getByRole("button", { name: "Ver mi bolsa" }).click();
    await expect(page.getByRole("dialog", { name: "Tu bolsa" })).toBeVisible();
    await expectNoSeriousViolations(page);

    await page
      .getByRole("dialog", { name: "Tu bolsa" })
      .getByRole("link", { name: "Finalizar pedido" })
      .click();
    await expect(page.getByRole("heading", { name: "Tu pedido", level: 2 })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("panel de filtros del celular abierto", async ({ page, isMobile }) => {
    test.skip(!isMobile, "El panel inferior es de celular.");
    await page.goto("/catalogo");
    await page.getByRole("button", { name: /^Filtros/ }).click();
    await expect(page.getByRole("dialog", { name: "Filtros" })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("página no encontrada", async ({ page }) => {
    const response = await page.goto("/esta-pagina-no-existe");
    expect(response?.status()).toBe(404);
    await expectNoSeriousViolations(page);
  });
});

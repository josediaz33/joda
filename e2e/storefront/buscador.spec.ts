import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Buscador en vivo de la tienda de temporada (WP-S13, ADR-027) sobre el export estático. No depende
// de qué productos haya: toma el primero del índice publicado.

async function firstProductName(page: Page): Promise<string> {
  const response = await page.request.get("/buscador-index.json");
  const index = (await response.json()) as { products: { name: string }[] };
  const [first] = index.products;
  if (!first) test.skip(true, "El catálogo está vacío: no hay qué buscar.");
  return first!.name;
}

const searchBox = (page: Page) =>
  page.getByRole("combobox", { name: "Buscar perfumes, aromas o relojes" });

test.describe("el buscador en vivo lleva a una ficha (WP-S13)", () => {
  test("pide el índice al enfocar, sugiere, busca y abre con el teclado", async ({
    page,
    isMobile,
  }) => {
    const name = await firstProductName(page);
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(requests).not.toContain("/buscador-index.json");

    await searchBox(page).focus();
    await expect(page.getByRole("group", { name: "Los más pedidos" })).toBeVisible();
    await searchBox(page).fill(name);
    const results = page.getByRole("group", { name: "Productos" }).getByRole("option");
    await expect(results.first()).toBeVisible();
    // En celular ocupa la pantalla y se puede salir sin elegir.
    await expect(page.getByRole("button", { name: "Cancelar" })).toBeVisible({
      visible: Boolean(isMobile),
    });

    await searchBox(page).press("ArrowDown");
    await expect(results.first()).toHaveAttribute("aria-selected", "true");
    await searchBox(page).press("Enter");
    await expect(page).toHaveURL(/\/(perfumes|relojes)\//);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(searchBox(page)).toHaveAttribute("aria-expanded", "false");
  });

  test("con la lista abierta no hay violaciones serias de accesibilidad", async ({ page }) => {
    await firstProductName(page);
    await page.goto("/catalogo");
    // Antes de hidratar, el campo del HTML estático todavía no escucha el foco.
    await page.waitForLoadState("networkidle");
    await searchBox(page).focus();
    await expect(
      page.getByRole("listbox", { name: "Sugerencias" }).getByRole("option").first(),
    ).toBeVisible();
    await searchBox(page).press("ArrowDown");
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
      .analyze();
    expect(
      violations
        .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
        .map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(" ")}`),
    ).toEqual([]);
  });
});

test.describe("en celular «atrás» cierra el buscador sin salir de la página (WP-S13)", () => {
  test("atrás, «Cancelar», perder el foco y elegir un resultado", async ({ page, isMobile }) => {
    test.skip(!isMobile, "La pantalla completa es solo de celular.");
    const name = await firstProductName(page);
    await page.goto("/");
    await page.goto("/catalogo");
    await page.waitForLoadState("networkidle");
    const dialog = page.getByRole("dialog", { name: "Buscador" });

    await searchBox(page).focus();
    await expect(dialog).toBeVisible();
    await searchBox(page).blur();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/catalogo$/);

    await searchBox(page).focus();
    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => page.evaluate(() => Boolean(history.state?.jodaSearch))).toBe(false);

    // Elegir un resultado: desde él, un solo «atrás» devuelve a donde se buscó.
    await searchBox(page).focus();
    await searchBox(page).fill(name);
    await page.getByRole("group", { name: "Productos" }).getByRole("option").first().click();
    await expect(page).toHaveURL(/\/(perfumes|relojes)\//);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/catalogo$/);
    await expect(dialog).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/:\d+\/$/);
  });
});

test.describe("el panel del buscador (WP-S28)", () => {
  test("con el índice lento hay siluetas; al llegar, resultados con lo buscado resaltado", async ({
    page,
  }) => {
    const name = await firstProductName(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/buscador-index.json", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/catalogo");
    await page.waitForLoadState("networkidle");
    await searchBox(page).focus();
    const skeleton = page.locator(".search-skeleton");
    await expect(skeleton).toBeVisible();
    await searchBox(page).fill(name);
    release();
    const results = page.getByRole("group", { name: "Productos" }).getByRole("option");
    await expect(results.first().locator("mark").first()).toBeVisible();
    await expect(skeleton).toHaveCount(0);
  });

  test("en escritorio oscurece el resto y un clic ahí lo cierra sin salir", async ({
    page,
    isMobile,
  }) => {
    test.skip(Boolean(isMobile), "En celular ocupa la pantalla.");
    await page.goto("/catalogo");
    await page.waitForLoadState("networkidle");
    await searchBox(page).focus();
    await expect(page.getByRole("listbox", { name: "Sugerencias" })).toBeVisible();
    await page.mouse.click(16, 600);
    await expect(searchBox(page)).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL(/\/catalogo$/);
  });

  for (const width of [360, 768, 1280, 1600]) {
    for (const instant of ["2026-12-30T12:00:00-03:00", "2027-01-02T12:00:00-03:00"]) {
      test(`filas parejas a ${width}px el ${instant.slice(0, 10)}`, async ({ page, isMobile }) => {
        test.skip(Boolean(isMobile), "Los anchos se fijan acá.");
        await page.setViewportSize({ width, height: 900 });
        await page.clock.setFixedTime(instant);
        await page.goto("/catalogo");
        await page.waitForLoadState("networkidle");
        await searchBox(page).focus();
        await searchBox(page).fill("a");
        const rows = page.locator(".search-panel a.search-row");
        await expect(rows.first()).toBeVisible();
        const shapes = await rows.evaluateAll((all) =>
          all.map((row) => {
            const { top, height } = row.getBoundingClientRect();
            const at = (selector: string) =>
              Math.round(row.querySelector(selector)!.getBoundingClientRect().top - top);
            // Un nombre de dos líneas solo corre la línea secundaria.
            const lines = row.querySelector(".search-name")!.getBoundingClientRect().height;
            const meta = at(".search-meta") - Math.round(lines);
            return [Math.round(height), at(".search-thumb"), meta, at(".search-amount")].join("/");
          }),
        );
        expect(new Set(shapes).size, shapes.join(" ")).toBe(1);
      });
    }
  }
});

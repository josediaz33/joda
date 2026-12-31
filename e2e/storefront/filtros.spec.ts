import { expect, test, type Page } from "@playwright/test";

// Filtros del catálogo (WP-S29): selección múltiple, las URL de siempre, «Solo ofertas» con y sin
// campaña, filas parejas y el panel del celular (atrás, scroll y foco).

const CAMPAIGN = "2026-12-30T12:00:00-03:00";
const NO_CAMPAIGN = "2027-01-02T12:00:00-03:00";

/** Los enlaces al catálogo que ya existen (inicio, menú, pie, banners y ficha). */
const LINKS = [
  "categoria=perfumes",
  "categoria=decants",
  "categoria=relojes",
  "categoria=decants&volumen=3",
  "categoria=decants&volumen=5",
  "categoria=decants&volumen=10",
  "genero=masculino",
  "genero=femenino",
  "tipo=nicho",
  "tipo=disenador",
  "tipo=arabe",
  "q=relojes",
];

const results = (page: Page) => page.locator(".result-count");
const amount = async (page: Page) => Number((await results(page).innerText()).split(" ")[0]);
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** En celular los grupos viven en el panel; en escritorio, en la columna. */
async function panel(page: Page, isMobile: boolean) {
  if (!isMobile) return page.locator("#catalog-filters");
  await page.getByRole("button", { name: /^Filtros/ }).click();
  return page.getByRole("dialog", { name: "Filtros" });
}

test.describe("filtros con selección múltiple (WP-S29)", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(CAMPAIGN);
  });

  test("las URL que ya existen siguen filtrando", async ({ page }) => {
    await page.goto("/catalogo");
    await page.locator(".product-card").first().waitFor();
    const all = await amount(page);
    for (const query of LINKS) {
      await page.goto(`/catalogo?${query}`);
      await expect.poll(() => amount(page), query).toBeLessThan(all);
      expect(await amount(page), query).toBeGreaterThan(0);
      expect(new URL(page.url()).search, query).toBe(`?${query}`);
    }
  });

  test("dos opciones del mismo grupo suman y «noindex» solo en la combinación", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/catalogo");
    const groups = await panel(page, isMobile);
    const gender = groups.getByRole("group", { name: "Género" });
    const offered = async (name: string) =>
      Number(
        await gender.locator(".facet-row", { hasText: name }).locator(".facet-count").innerText(),
      );
    const male = await offered("Masculino");
    const female = await offered("Femenino");

    await gender.getByText("Masculino").click();
    await expect(results(page)).toHaveText(`${male} productos`);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await gender.getByText("Femenino").click();
    await expect(results(page)).toHaveText(`${male + female} productos`);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    expect(new URL(page.url()).search).toBe("?genero=masculino&genero=femenino");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/catalogo$/);
  });

  test("«Solo ofertas» filtra durante la campaña y no existe fuera de ella", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/catalogo");
    const groups = await panel(page, isMobile);
    const offers = groups.getByRole("switch", { name: "Solo ofertas" });
    await offers.click();
    await expect(offers).toBeChecked();
    await expect(page).toHaveURL(/ofertas=1/);
    const discounted = await amount(page);
    expect(discounted).toBeGreaterThan(0);

    await page.clock.setFixedTime(NO_CAMPAIGN);
    await page.goto("/catalogo?ofertas=1");
    await page.locator(".product-card").first().waitFor();
    await expect.poll(() => amount(page)).toBeGreaterThan(discounted);
    const after = await panel(page, isMobile);
    await expect(after.getByRole("group", { name: "Precio" })).toBeVisible();
    await expect(after.getByRole("switch")).toHaveCount(0);
  });

  test("las filas de los grupos abiertos miden lo mismo y alinean la cantidad", async ({
    page,
    isMobile,
  }) => {
    await page.goto("/catalogo");
    const groups = await panel(page, isMobile);
    for (const name of ["Tipo", "Tamaño", "Precio", "Marca", "Familia olfativa"]) {
      const toggle = groups.getByRole("button", { name, exact: true });
      if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    }
    // El panel entra deslizándose: se mide cuando ya está quieto.
    if (isMobile) await page.waitForTimeout(500);
    const rows = await groups.locator(".facet-row").evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        const count = element.querySelector(".facet-count")!.getBoundingClientRect();
        return { height: Math.round(box.height), gap: Math.round(box.right - count.right) };
      }),
    );
    expect(rows.length).toBeGreaterThan(10);
    expect(new Set(rows.map((row) => row.height))).toEqual(new Set([isMobile ? 44 : 32]));
    expect(new Set(rows.map((row) => row.gap))).toEqual(new Set([0]));
  });

  test("elegir el primer filtro en escritorio no empuja las tarjetas", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "La fila reservada es de escritorio.");
    await page.goto("/catalogo");
    const card = page.locator(".product-card").first();
    await card.waitFor();
    await expect(page.getByText("Sin filtros aplicados")).toBeVisible();
    const top = (await card.boundingBox())!.y;
    await page.locator("#catalog-filters").getByText("Masculino").click();
    await expect(page.getByRole("button", { name: /^Quitar filtro/ })).toBeVisible();
    expect((await card.boundingBox())!.y).toBe(top);
    expect(await scrollY(page)).toBe(0);
  });
});

test.describe("panel de filtros del celular (WP-S29)", () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(!isMobile, "El panel inferior es de celular.");
    await page.clock.setFixedTime(CAMPAIGN);
  });

  const open = async (page: Page) => {
    await page.getByRole("button", { name: /^Filtros/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filtros" });
    await expect(sheet).toBeVisible();
    return sheet;
  };

  test("«atrás» lo cierra sin salir de la página y conserva lo elegido", async ({ page }) => {
    await page.goto("/");
    await page.goto("/catalogo");
    const sheet = await open(page);
    await sheet.getByText("Masculino").click();
    await page.goBack();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/\/catalogo\?genero=masculino$/);
    await expect(
      page.getByRole("button", { name: "Quitar filtro Género: Masculino" }),
    ).toBeVisible();

    // La entrada del panel no queda en el medio: otro «atrás» vuelve al inicio.
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/catalogo\?genero=masculino$/);
    await expect(
      page.getByRole("button", { name: "Quitar filtro Género: Masculino" }),
    ).toBeVisible();
  });

  test("cerrarlo no mueve la página y devuelve el foco", async ({ page }) => {
    await page.goto("/catalogo");
    await page.locator(".product-card").first().waitFor();
    // Poco desplazamiento: filtrar no vuelve al comienzo de la lista.
    await page.evaluate(() => window.scrollTo(0, 120));
    const at = await scrollY(page);
    for (const close of ["Escape", "boton", "ver"] as const) {
      const sheet = await open(page);
      await sheet.getByText("Masculino").click();
      if (close === "Escape") await page.keyboard.press("Escape");
      else if (close === "boton")
        await sheet.getByRole("button", { name: "Cerrar filtros" }).click();
      else await sheet.getByRole("button", { name: /^Ver \d+/ }).click();
      await expect(sheet).toBeHidden();
      await expect(page.getByRole("button", { name: /^Filtros/ })).toBeFocused();
      // Un instante para la vuelta del historial.
      await page.waitForTimeout(200);
      expect(await scrollY(page), close).toBe(at);
      expect(await page.evaluate(() => history.state?.jodaFilters ?? false), close).toBe(false);
    }
  });

  test("con el panel abierto la página no se desplaza y el foco queda adentro", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    await page.locator(".product-card").first().waitFor();
    const sheet = await open(page);
    await expect(page.locator("body")).toHaveAttribute("data-scroll-locked", "1");
    for (let step = 0; step < 20; step += 1) {
      await page.keyboard.press("Tab");
      expect(await sheet.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    }
    const buttons = await sheet
      .locator(".sheet-foot .button")
      .evaluateAll((elements) =>
        elements.map((element) => Math.round(element.getBoundingClientRect().height)),
      );
    expect(buttons).toEqual([48, 48]);
  });
});

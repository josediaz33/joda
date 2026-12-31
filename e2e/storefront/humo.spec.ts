import { expect, test } from "@playwright/test";

// Humo de la tienda de temporada sobre el export estático (WP-S05, ADR-027): el recorrido de una
// clienta, de punta a punta, en escritorio y en celular. No depende de qué productos haya: sirve
// con el catálogo real y con el de muestra del CI.

test.describe("la clienta llega al pedido desde el inicio (ADR-027, WP-S05)", () => {
  test("inicio → catálogo → ficha → agregar a la bolsa → pedido", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page
      .getByRole("link", { name: /Ver todos/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/catalogo/);
    await expect(
      page.getByRole("heading", { name: /Perfumes|Relojes|Toda la colección/, level: 1 }),
    ).toBeVisible();

    // Hay decants «Consultar precio» sin botón de agregar (WP-S22): la primera tarjeta que se puede agregar.
    const card = page
      .locator("article.product-card")
      .filter({ has: page.locator("button.card-add") })
      .first();
    await expect(card).toBeVisible();
    const productName = (await card.getByRole("heading").first().innerText()).trim();
    await card.getByRole("heading").first().getByRole("link").click();
    await expect(page).toHaveURL(/\/(perfumes|relojes)\//);
    await expect(page.getByRole("heading", { name: productName, level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Agregar a la bolsa" }).click();
    await page.getByRole("button", { name: "Ver mi bolsa" }).click();
    const bag = page.getByRole("dialog", { name: "Tu bolsa" });
    await expect(bag).toBeVisible();
    await expect(bag.getByText(productName).first()).toBeVisible();

    await bag.getByRole("link", { name: "Finalizar pedido" }).click();
    await expect(page).toHaveURL(/\/pedido$/);
    await expect(page.getByRole("heading", { name: "Finalizar pedido", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tu pedido", level: 2 })).toBeVisible();
    await expect(page.getByLabel(/Nombre/)).toBeVisible();
  });

  test("la bolsa sobrevive a una recarga del pedido", async ({ page }) => {
    await page.goto("/catalogo");
    await page
      .locator("article.product-card")
      .filter({ has: page.locator("button.card-add") })
      .first()
      .locator("button.card-add")
      .click();
    await page.goto("/pedido");
    await expect(page.getByRole("heading", { name: "Tu pedido", level: 2 })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Tu pedido", level: 2 })).toBeVisible();
  });
});

test.describe("el catálogo se muestra por tandas y filtra desde la URL (WP-S05)", () => {
  test("«Ver más productos» suma tarjetas y un filtro vuelve a la primera tanda", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const cards = page.locator("article.product-card");
    const first = await cards.count();
    const more = page.getByRole("button", { name: "Ver más productos" });
    // Con un catálogo corto no hay segunda tanda: el botón solo existe si hay más.
    if (await more.count()) {
      await more.click();
      expect(await cards.count()).toBeGreaterThan(first);
    }
    await page.goto("/catalogo?categoria=relojes");
    await expect(page.getByRole("heading", { name: "Relojes", level: 1 })).toBeVisible();
  });

  test("cada marca ofrecida deja la cantidad que anuncia, y filtrar no pide nada a la red (WP-S02b, WP-S20)", async ({
    page,
    isMobile,
  }) => {
    const requests: string[] = [];
    // Todo pedido de datos cuenta, salvo la precarga del enlace al inicio, que puede llegar tarde.
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      const homePrefetch = pathname.startsWith("/__next.") || pathname === "/index.txt";
      if (!homePrefetch && /_rsc=|\.txt(\?|$)/.test(request.url())) requests.push(request.url());
    });
    await page.goto("/catalogo?categoria=perfumes");
    // En celular los grupos viven en el panel inferior; en escritorio, en la columna.
    if (isMobile) await page.getByRole("button", { name: /^Filtros/ }).click();
    const panel = isMobile
      ? page.getByRole("dialog", { name: "Filtros" })
      : page.locator("#catalog-filters");
    const group = panel.getByRole("group", { name: "Marca" });
    await group.getByRole("button", { name: "Marca" }).click();
    const brands = group.locator(".facet-row");
    await expect(brands.first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    requests.length = 0;
    const total = await brands.count();
    for (let index = 0; index < Math.min(total, 4); index += 1) {
      const brand = brands.nth(index);
      const offered = (await brand.locator(".facet-count").innerText()).trim();
      await brand.click();
      await expect(brand.locator("input")).toBeChecked();
      await expect(page.locator(".result-count")).toHaveText(new RegExp(`^${offered} productos?$`));
      await brand.click();
      await expect(brand.locator("input")).not.toBeChecked();
    }
    expect(requests).toEqual([]);
  });

  test("las páginas del pedido no se indexan y la ficha trae JSON-LD", async ({
    page,
    request,
  }) => {
    await page.goto("/pedido");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    const sitemap = await (await request.get("/sitemap.xml")).text();
    const product = /<loc>https?:\/\/[^/]+(\/(?:perfumes|relojes)\/[^<]+)<\/loc>/.exec(sitemap);
    if (!product) test.skip(true, "El catálogo está vacío: no hay fichas.");
    await page.goto(product![1] as string);
    const json = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(JSON.parse(json ?? "{}")["@type"]).toBe("Product");
  });
});

test.describe("filtros a un clic en celular (WP-S20)", () => {
  test("la fila de accesos queda fija al bajar y «Filtros» abre el panel inferior", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "La fila y el panel son de celular.");
    await page.goto("/catalogo");
    const more = page.getByRole("button", { name: /^Filtros/ });
    await expect(more).toBeVisible();
    await expect(page.locator("#catalog-filters")).toBeHidden();

    await page.mouse.wheel(0, 2000);
    // Fija justo debajo de la cabecera compacta, con el buscador a la vista (WP-S26).
    await expect
      .poll(async () => {
        const bar = (await page.locator(".header-bar").boundingBox())!;
        const filters = (await page.locator(".quick-filters").boundingBox())!;
        return [Math.round(bar.y), Math.round(bar.height), Math.round(filters.y)];
      })
      .toEqual([0, 64, 64]);
    await expect(page.locator("#site-search")).toBeInViewport();

    await more.click();
    const sheet = page.getByRole("dialog", { name: "Filtros" });
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: /^Ver \d+ productos?$/ }).click();
    await expect(sheet).toBeHidden();
    await expect(more).toBeFocused();
  });
});

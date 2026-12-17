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

    const card = page.locator("article.product-card").first();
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
      .first()
      .getByRole("button", { name: /Agregar/ })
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

  test("cada marca que ofrece el desplegable deja productos, y filtrar no pide nada a la red (WP-S02b)", async ({
    page,
  }) => {
    const requests: string[] = [];
    page.on("request", (request) => {
      if (/_rsc=|\.txt(\?|$)/.test(request.url())) requests.push(request.url());
    });
    await page.goto("/catalogo?categoria=perfumes&filtros=1");
    const brand = page.locator("#catalog-filters").getByLabel("Marca");
    await expect(brand).toBeVisible();
    await page.waitForLoadState("networkidle");
    requests.length = 0;
    const options = await brand.locator("option").evaluateAll((nodes) =>
      nodes.map((node) => ({
        value: (node as HTMLOptionElement).value,
        label: node.textContent ?? "",
      })),
    );
    for (const option of options.filter((entry) => entry.value).slice(0, 4)) {
      const offered = Number(/\((\d+)\)$/.exec(option.label)?.[1]);
      await brand.selectOption(option.value);
      await expect(page.locator(".result-count")).toHaveText(new RegExp(`^${offered} productos?$`));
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

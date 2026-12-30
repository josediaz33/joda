import { expect, test, type Page } from "@playwright/test";

// WP-S06: la tienda publicada lleva una Content-Security-Policy (`public/_headers`, la que lee
// Cloudflare Pages). El servidor de las pruebas aplica ese mismo archivo: si algo del sitio la
// incumple (un script, una imagen o una fuente de otro origen), el navegador lo informa y la prueba falla.

type Collected = { violations: string[]; consoleProblems: string[] };

async function collect(page: Page): Promise<Collected> {
  const collected: Collected = { violations: [], consoleProblems: [] };
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { __csp: string[] }).__csp ??= [];
      (window as unknown as { __csp: string[] }).__csp.push(
        `${event.violatedDirective} ${event.blockedURI}`,
      );
    });
  });
  page.on("console", (message) => {
    if (/content security policy|refused to/i.test(message.text())) {
      collected.consoleProblems.push(message.text());
    }
  });
  return collected;
}

async function violationsOf(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []);
}

test.describe("la CSP del sitio no rompe ninguna pantalla (WP-S06)", () => {
  test("el sitio sale con la política y sus cabeceras de seguridad", async ({ request }) => {
    const response = await request.get("/");
    const csp = response.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  });

  test("la política sí bloquea un origen ajeno (la prueba no es vacía)", async ({ page }) => {
    await collect(page);
    await page.goto("/");
    await page.evaluate(() => {
      const img = document.createElement("img");
      img.src = "https://origen-ajeno.invalid/x.png";
      document.body.append(img);
    });
    await expect.poll(() => violationsOf(page)).toEqual([expect.stringContaining("img-src")]);
  });

  test("inicio, catálogo, ficha, bolsa y pedido sin violaciones de la política", async ({
    page,
  }) => {
    const collected = await collect(page);
    const seen: string[] = [];
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    seen.push(...(await violationsOf(page)));

    await page.goto("/catalogo");
    // Hay decants «Consultar precio» sin botón de agregar (WP-S22): la primera tarjeta que se puede agregar.
    const card = page
      .locator("article.product-card")
      .filter({ has: page.locator("button.card-add") })
      .first();
    await expect(card).toBeVisible();
    seen.push(...(await violationsOf(page)));

    await card.getByRole("heading").first().getByRole("link").click();
    await expect(page).toHaveURL(/\/(perfumes|relojes)\//);
    await page.getByRole("button", { name: "Agregar a la bolsa" }).click();
    await page.getByRole("button", { name: "Ver mi bolsa" }).click();
    await expect(page.getByRole("dialog", { name: "Tu bolsa" })).toBeVisible();
    seen.push(...(await violationsOf(page)));

    await page
      .getByRole("dialog", { name: "Tu bolsa" })
      .getByRole("link", { name: "Finalizar pedido" })
      .click();
    await expect(page).toHaveURL(/\/pedido$/);
    await expect(page.getByLabel(/Nombre/)).toBeVisible();
    seen.push(...(await violationsOf(page)));

    expect(seen).toEqual([]);
    expect(collected.consoleProblems).toEqual([]);
  });
});

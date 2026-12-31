import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { builtAfterCampaign, NO_OFFERS_REASON } from "./campaign-export";

// Ficha y agregar a la bolsa (WP-S27, Mj6 y Mj3): recuadros de formato, barra fija, vuelo y aviso.

const box = async (locator: Locator) => (await locator.boundingBox())!;

/** La primera ficha de perfume del catálogo con más de un formato. */
async function openPerfume(page: Page) {
  await page.goto("/catalogo?categoria=decants");
  await page
    .locator("article.product-card")
    .filter({ has: page.locator("button.card-add") })
    .filter({ has: page.locator("fieldset.card-sizes") })
    .first()
    .getByRole("heading")
    .first()
    .getByRole("link")
    .click();
  await expect(page).toHaveURL(/\/perfumes\//);
  await expect(page.locator(".variant-option").first()).toBeVisible();
}

const scrollPastAction = (page: Page) =>
  page.evaluate(() => {
    const action = document.querySelector(".purchase-action")!.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + action.bottom + 40, behavior: "instant" });
  });

test.describe("barra fija con oferta en pantallas angostas (WP-S27)", () => {
  for (const width of [360, 320]) {
    test(`a ${width}px el precio no se parte, la barra no crece y no tapa el pie`, async ({
      page,
      request,
    }) => {
      // Está en oferta en el catálogo real y en el de muestra del CI (como en `vigencia.spec.ts`).
      const path = "/perfumes/rasasi-hawas-ice";
      test.skip(await builtAfterCampaign(request), NO_OFFERS_REASON);
      const sitemap = await (await request.get("/sitemap.xml")).text();
      test.skip(!sitemap.includes(path), "El catálogo no tiene el producto en oferta.");
      await page.setViewportSize({ width, height: 740 });
      await page.clock.setFixedTime("2026-12-30T12:00:00-03:00");
      await page.goto(path);
      const bottle = page.locator(".variant-option", { hasText: "100 ml" });
      if (await bottle.count()) await bottle.first().click();
      await expect(page.locator(".product-summary .offer-saving")).toBeVisible();

      // Los recuadros: nada se sale ni parte un precio.
      const broken = await page.locator(".variant-option").evaluateAll((options) =>
        options.flatMap((option) => {
          const inner = option.getBoundingClientRect();
          return Array.from(option.querySelectorAll("span:not(.variant-tag), del"))
            .filter((node) => node.getBoundingClientRect().right > inner.right - 1)
            .map((node) => node.textContent);
        }),
      );
      expect(broken).toEqual([]);

      await scrollPastAction(page);
      const bar = page.getByRole("region", { name: "Compra rápida" });
      await expect(bar).toBeVisible();
      const measured = await bar.evaluate((element) => {
        const lines = (node: Element) =>
          Math.round(
            node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight),
          );
        const inner = element.querySelector(".buy-bar-inner")!;
        return {
          priceLines: Array.from(element.querySelectorAll(".buy-bar-price :is(strong, del)")).map(
            lines,
          ),
          overflow: inner.scrollHeight - inner.clientHeight,
          height: element.getBoundingClientRect().height,
        };
      });
      expect(measured).toEqual({ priceLines: [1, 1], overflow: 0, height: 81 });

      await page.evaluate(() =>
        window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
      );
      await expect
        .poll(async () => {
          const footer = await box(page.locator(".site-footer"));
          return Math.round(footer.y + footer.height - (await box(bar)).y);
        })
        .toBeLessThanOrEqual(0);
    });
  }
});

test.describe("ficha: formatos y barra fija (WP-S27)", () => {
  test("los recuadros de una fila quedan alineados y la marca se desliza al elegido", async ({
    page,
  }) => {
    await openPerfume(page);
    const misaligned = await page.locator(".variant-option").evaluateAll((options) => {
      const rows = new Map<number, number[][]>();
      for (const option of options) {
        const tops = [".variant-name", ".variant-amount", ".variant-per-ml"].map((selector) =>
          Math.round(option.querySelector(selector)?.getBoundingClientRect().top ?? 0),
        );
        const { top, height } = option.getBoundingClientRect();
        const row = Math.round(top);
        rows.set(row, [...(rows.get(row) ?? []), [...tops, Math.round(height)]]);
      }
      return [...rows.values()].filter((row) => new Set(row.map(String)).size > 1);
    });
    expect(misaligned).toEqual([]);

    const option = page.locator(".variant-option").nth(1);
    await option.click();
    await expect.poll(() => box(page.locator(".variant-mark"))).toEqual(await box(option));
  });

  test("la barra sube al pasar el botón, agrega el formato elegido y no tapa el pie", async ({
    page,
  }) => {
    await openPerfume(page);
    const bar = page.getByRole("region", { name: "Compra rápida" });
    await expect(bar).toBeHidden();
    const chosen = page.locator(".variant-option").nth(1);
    const label = (await chosen.locator(".variant-name").innerText()).trim();
    await chosen.click();

    await scrollPastAction(page);
    await expect(bar).toBeVisible();
    await expect(bar).toContainText(label);
    await bar.getByRole("button", { name: "Agregar a la bolsa" }).click();
    await expect(bar.getByRole("button", { name: "Agregado" })).toBeVisible();

    // El aviso no tapa la cabecera ni la barra.
    const toast = page.locator(".added-toast");
    await expect(toast).toBeVisible();
    // Con el mouse encima no se va mientras se mide.
    await toast.hover();
    await page.waitForTimeout(400);
    const header = await box(page.locator(".header-bar"));
    const toastBox = await box(toast);
    expect(toastBox.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect(toastBox.y + toastBox.height).toBeLessThanOrEqual((await box(bar)).y);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
      .analyze();
    expect(
      violations.filter(({ impact }) => impact === "serious" || impact === "critical"),
    ).toEqual([]);

    await page.evaluate(() =>
      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }),
    );
    await expect
      .poll(async () => {
        const footer = await box(page.locator(".site-footer"));
        return footer.y + footer.height <= (await box(bar)).y + 1;
      })
      .toBe(true);

    await toast.getByRole("button", { name: "Ver bolsa" }).click();
    await expect(page.getByRole("dialog", { name: "Tu bolsa" })).toBeVisible();
  });

  test("«Ver bolsa» desde una tarjeta, y cerrar la bolsa, no mueven la página", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    await expect(page.locator(".site-header[data-ready]")).toBeAttached();
    const add = page.locator("article.product-card button.card-add").nth(6);
    await add.evaluate((button) => button.scrollIntoView({ block: "center", behavior: "instant" }));
    await add.click();
    // Recién con el aviso puesto y quieto: si no, Playwright reintenta desplazando la página.
    const toast = page.locator(".added-toast");
    await expect(toast).toBeVisible();
    await page.waitForTimeout(300);
    // Se sigue bajando: el botón con el que se agregó ya no está a la vista.
    await page.evaluate(() => window.scrollBy({ top: 900, behavior: "instant" }));
    await expect(add).not.toBeInViewport();
    const at = await page.evaluate(() => window.scrollY);
    await toast.getByRole("button", { name: "Ver bolsa" }).click();
    const bag = page.getByRole("dialog", { name: "Tu bolsa" });
    await expect(bag).toBeVisible();
    await bag.getByRole("button", { name: "Cerrar bolsa" }).click();
    await expect(bag).toBeHidden();
    await expect(add).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(at);
  });

  test("la foto vuela a la bolsa, y con «menos movimiento» no", async ({ page }) => {
    await openPerfume(page);
    const add = page.locator(".purchase-action button");
    await add.click();
    await expect(page.locator(".fly-photo")).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator(".fly-photo")).toHaveCount(0);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await add.click();
    await expect(page.locator(".added-toast")).toBeVisible();
    await expect(page.locator(".fly-photo")).toHaveCount(0);
  });
});

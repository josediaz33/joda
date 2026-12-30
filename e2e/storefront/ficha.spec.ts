import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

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
    // Con el mouse encima no se va mientras se mide. Sin `hover()`: Playwright desplazaría la página
    // para «ver» un elemento de la cabecera fija.
    await page.waitForTimeout(300);
    const middle = await box(toast);
    await page.mouse.move(middle.x + middle.width / 2, middle.y + middle.height / 2);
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

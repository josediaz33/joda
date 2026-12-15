import { expect, test, type Page } from "@playwright/test";
import { drainSmokeDecantOrders, planSmokeDecantOrder, restoreSmokeBulk } from "../helpers/decants";
import {
  fixtureLotId,
  INVENTORY_FIXTURE_BULK_LOT_CODE,
  INVENTORY_FIXTURE_SEALED_LOT_CODE,
} from "../helpers/inventory";
import { loginAs } from "../helpers/login";
import { expectResponsive } from "../helpers/responsive";
import {
  INSPECTION_SERIAL,
  restoreInspectionFixture,
  returnInspectionWatch,
} from "../helpers/serials";

// Pasada responsiva de catálogo, categorías, inventario, lote, fraccionamiento y devueltos, con sus
// diálogos (WP-E17, docs/frontend-spec.md §3.4 y §7). Corre en los dos proyectos: en el celular
// (360 px) verifica objetivos de 44 px y tarjetas; en escritorio, que la tabla siga siendo tabla.
// Los datos se preparan por la API y se dejan como estaban (saldo neto cero), así que se puede repetir.

test.describe("las pantallas de catálogo e inventario se usan de 360 px a escritorio (WP-E17)", () => {
  test.beforeEach(async () => {
    await restoreInspectionFixture();
  });
  test.afterEach(async () => {
    await drainSmokeDecantOrders();
    await restoreSmokeBulk();
    await restoreInspectionFixture();
  });

  async function closeDialog(page: Page) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }

  test("catálogo y categorías, con sus diálogos", async ({ page }) => {
    await loginAs(page, "owner");

    await page.goto("/vista-catalogo");
    await expect(page.getByTestId("product-row").first()).toBeVisible();
    await expectResponsive(page);
    await page.getByRole("button", { name: "Nuevo perfume" }).click();
    await expect(page.getByRole("dialog", { name: "Nuevo perfume" })).toBeVisible();
    await expectResponsive(page);
    await closeDialog(page);
    await page.getByRole("button", { name: "Nueva variante" }).first().click();
    await expect(page.getByRole("dialog", { name: "Nueva variante" })).toBeVisible();
    await expectResponsive(page);
    await closeDialog(page);

    await page.goto("/categorias");
    await expect(page.getByRole("list", { name: "Árbol de categorías" })).toBeVisible();
    await expectResponsive(page);
    await page.getByRole("button", { name: "Nueva categoría raíz" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectResponsive(page);
  });

  test("inventario, lote y sus diálogos", async ({ page }) => {
    await loginAs(page, "owner");

    await page.goto("/inventario");
    const product = page.getByLabel("Producto", { exact: true });
    await expect(product).toBeVisible();
    await product.selectOption(
      (await product.locator("option", { hasText: "F-91W" }).getAttribute("value"))!,
    );
    const variant = page.getByLabel("Variante", { exact: true });
    await variant.selectOption(
      (await variant.locator("option", { hasText: "CASIO-F91W" }).getAttribute("value"))!,
    );
    await expect(page.getByText("F91W-DEV-0001")).toBeVisible();
    await expectResponsive(page, { cardTables: true });

    await page.goto(`/inventario/lotes/${await fixtureLotId(INVENTORY_FIXTURE_BULK_LOT_CODE)}`);
    await expect(page.getByRole("table")).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await page.getByRole("button", { name: "Registrar ajuste" }).click();
    await expect(page.getByRole("dialog", { name: /^Ajustar el lote/ })).toBeVisible();
    await expectResponsive(page);
    await closeDialog(page);

    await page.goto(`/inventario/lotes/${await fixtureLotId(INVENTORY_FIXTURE_SEALED_LOT_CODE)}`);
    await page.getByRole("button", { name: "Abrir frasco" }).click();
    await expect(page.getByRole("dialog", { name: /^Abrir el frasco/ })).toBeVisible();
    await expectResponsive(page);
  });

  test("fraccionamiento y relojes devueltos, con sus diálogos", async ({ page }) => {
    await planSmokeDecantOrder();
    await returnInspectionWatch();
    await loginAs(page, "owner");

    await page.goto("/fraccionamiento");
    await page
      .getByRole("button", { name: /^Iniciar orden/ })
      .first()
      .click();
    const execute = page.getByRole("button", { name: /^Ejecutar orden/ }).first();
    await expect(execute).toBeVisible();
    await expectResponsive(page);
    await execute.click();
    await expect(page.getByRole("dialog", { name: /^Ejecutar orden/ })).toBeVisible();
    await expectResponsive(page);
    await closeDialog(page);

    await page.goto("/inventario/devueltos");
    await expect(
      page.getByRole("button", { name: `Inspeccionar ${INSPECTION_SERIAL}` }),
    ).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await page.getByRole("button", { name: `Inspeccionar ${INSPECTION_SERIAL}` }).click();
    await expect(
      page.getByRole("dialog", { name: `Inspeccionar ${INSPECTION_SERIAL}` }),
    ).toBeVisible();
    await expectResponsive(page);
  });
});

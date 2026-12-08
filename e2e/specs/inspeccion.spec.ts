import { expect, test } from "@playwright/test";
import { loginAs } from "../helpers/login";
import {
  INSPECTION_SERIAL,
  restoreInspectionFixture,
  returnInspectionWatch,
} from "../helpers/serials";

// Inspección de relojes devueltos (WP-E08b, caso borde 14, RN-SER-05), contra los datos de muestra
// (scripts/dev/lib/sampleData.mjs: Casio F-91W serializado).
//
// RE-EJECUTABLE POR DISEÑO: la venta y la anulación del reloj se preparan por la API (no son el
// objeto del spec, regla 5 de e2e/helpers/login.ts); la pantalla solo inspecciona. El reloj vuelve a
// `available`, como lo sembró la muestra: cada corrida deja su venta anulada y su `return_in` (el
// ledger es append-only) con saldo neto cero. `restoreInspectionFixture` limpia también lo que dejó
// una corrida cortada.

test.describe("el de depósito inspecciona un reloj devuelto y lo libera con el motivo (RN-SER-05, WP-E08b)", () => {
  test.beforeEach(async () => {
    await restoreInspectionFixture();
  });
  test.afterEach(async () => {
    await restoreInspectionFixture();
  });

  test("ve la unidad con su lote y el pedido anulado, exige destino y motivo, y la devuelve a la venta", async ({
    page,
  }) => {
    const orderCode = await returnInspectionWatch();

    await loginAs(page, "deposito");
    await page
      .getByRole("navigation", { name: "Principal" })
      .getByRole("link", { name: "Devueltos" })
      .click();
    await expect(page.getByRole("heading", { name: "Relojes devueltos", level: 1 })).toBeVisible();

    const row = page
      .getByRole("table", { name: "Relojes pendientes de inspección" })
      .getByRole("row", { name: new RegExp(INSPECTION_SERIAL) });
    await expect(row).toContainText("CASIO-F91W");
    await expect(row).toContainText(orderCode);
    await expect(row).not.toContainText("Gs.");

    await row.getByRole("button", { name: `Inspeccionar ${INSPECTION_SERIAL}` }).click();
    const dialog = page.getByRole("dialog", { name: `Inspeccionar ${INSPECTION_SERIAL}` });
    const reason = dialog.getByLabel("Motivo de la inspección");
    await expect(reason).toHaveValue("");
    await dialog.getByRole("button", { name: "Registrar la inspección" }).click();
    await expect(dialog.getByRole("alert").first()).toContainText("Elegí el destino");

    await dialog.getByRole("radio", { name: /Disponible/ }).check();
    await reason.fill("Humo e2e: sin marcas, funciona");
    const released = page.waitForResponse(
      (response) =>
        response.url().includes("/trpc/inventory.serial.release") &&
        response.request().method() === "POST",
    );
    await dialog.getByRole("button", { name: "Registrar la inspección" }).click();
    const response = await released;
    expect(response.ok()).toBe(true);
    expect(response.request().headers()["idempotency-key"]).toBeTruthy();

    const done = page.getByRole("dialog", { name: "Inspección registrada" });
    await expect(done).toContainText("Vuelve a contar como disponible");
    // «Cerrar» está dos veces: el botón del diálogo (primero) y la X de la esquina.
    await done.getByRole("button", { name: "Cerrar" }).first().click();
    await expect(done).toBeHidden();
    await expect(page.getByRole("row", { name: new RegExp(INSPECTION_SERIAL) })).toHaveCount(0);
  });
});

test.describe("quien no puede liberar no ve la inspección (docs/security-spec.md §2.1, WP-E08b)", () => {
  test("el vendedor no ve el enlace y la URL directa lo devuelve al inicio", async ({ page }) => {
    await loginAs(page, "vendedor");
    await expect(
      page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Devueltos" }),
    ).toHaveCount(0);
    await page.goto("/inventario/devueltos");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: /^Buen día/ })).toBeVisible();
  });
});

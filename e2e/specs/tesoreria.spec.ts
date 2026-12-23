import { expect, test, type Page } from "@playwright/test";
import { loginAs } from "../helpers/login";
import { goToSection, openMainNav } from "../helpers/navigation";
import { expectResponsive } from "../helpers/responsive";

// Tesorería en el admin (WP-T06, RN-TES-01, 02, 09 y 10). Crea dos cuentas con nombre único, registra
// un gasto, transfiere, anula la transferencia y deja las dos en cero y archivadas: se puede repetir.
// El historial queda (el ledger es append-only).

/** Elige en un `<select>` la opción cuyo texto empieza con `name` (lleva además el saldo). */
async function choose(page: Page, label: string, name: string) {
  const select = page.getByRole("dialog").getByLabel(label, { exact: true });
  const value = await select.locator("option", { hasText: name }).first().getAttribute("value");
  await select.selectOption(value!);
}

async function newAccount(page: Page, name: string, opening: string) {
  await page.getByRole("button", { name: "Nueva cuenta" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nombre").fill(name);
  await dialog.getByLabel(/Saldo inicial/).fill(opening);
  await dialog.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
}

const card = (page: Page, name: string) =>
  page.getByRole("list", { name: "Cuentas" }).getByRole("listitem").filter({ hasText: name });

test("el dueño administra cuentas, registra un gasto, transfiere y anula (RN-TES-01, 02, 09 y 10)", async ({
  page,
}) => {
  const stamp = `${Date.now()}`;
  const bank = `Humo banco ${stamp}`;
  const wallet = `Humo billetera ${stamp}`;
  await loginAs(page, "owner");
  await goToSection(page, "Cuentas");
  await expect(page.getByRole("heading", { name: "Cuentas", level: 1 })).toBeVisible();

  await page.getByRole("link", { name: "Administrar categorías" }).click();
  await expect(page.getByRole("table", { name: "Categorías de movimiento" })).toBeVisible();
  await expectResponsive(page, { cardTables: true });
  await goToSection(page, "Cuentas");

  await newAccount(page, bank, "500.000");
  await newAccount(page, wallet, "0");
  await expect(card(page, bank)).toContainText("Gs. 500.000");
  await expectResponsive(page);

  await page.getByRole("button", { name: "Registrar egreso o ingreso" }).click();
  const entry = page.getByRole("dialog");
  await choose(page, "Cuenta", bank);
  await choose(page, "Categoría", "Servicios");
  await entry.getByLabel("Importe (Gs.)").fill("30.000");
  await entry.getByLabel("Descripción").fill("Humo e2e: luz");
  await entry.getByLabel("Comprobante (opcional)").fill(`FAC ${stamp}`);
  await expectResponsive(page);
  await entry.getByRole("button", { name: "Registrar" }).click();
  await expect(entry).toHaveCount(0);
  await expect(card(page, bank)).toContainText("Gs. 470.000");

  await page.getByRole("button", { name: "Transferir" }).click();
  const transfer = page.getByRole("dialog");
  await choose(page, "Desde", bank);
  await choose(page, "Hacia", wallet);
  await transfer.getByLabel("Importe (Gs.)").fill("70.000");
  await transfer.getByRole("button", { name: "Transferir" }).click();
  await expect(transfer).toHaveCount(0);
  await expect(card(page, wallet)).toContainText("Gs. 70.000");

  await card(page, bank)
    .getByRole("link", { name: `Ver movimientos de ${bank}` })
    .click();
  await expect(page.getByRole("heading", { name: "Movimientos", level: 1 })).toBeVisible();
  const table = page.getByRole("table", { name: "Movimientos" });
  await expect(table).toContainText("Humo e2e: luz");
  await expect(table).toContainText("Servicios");
  await expect(table).toContainText(`Transferencia a ${wallet}`);
  await expectResponsive(page, { cardTables: true });

  await table.getByRole("button", { name: /^Anular transferencia/ }).click();
  const reverse = page.getByRole("dialog");
  await reverse.getByLabel("Motivo").fill("Humo e2e: cuenta equivocada");
  await reverse.getByRole("button", { name: "Anular transferencia" }).click();
  await expect(reverse).toHaveCount(0);
  await expect(table).toContainText("Anulado");

  // Se deja todo en cero y archivado.
  await goToSection(page, "Cuentas");
  await card(page, bank)
    .getByRole("button", { name: `Ajustar ${bank}` })
    .click();
  const adjust = page.getByRole("dialog");
  await adjust.getByRole("radio", { name: "Baja" }).check();
  await adjust.getByLabel("Diferencia (Gs.)").fill("470.000");
  await adjust.getByLabel("Motivo").fill("Humo e2e: se vacía la cuenta");
  await adjust.getByRole("button", { name: "Registrar el ajuste" }).click();
  await expect(adjust).toHaveCount(0);
  await expect(card(page, bank)).toContainText("Gs. 0");

  for (const name of [bank, wallet]) {
    await card(page, name)
      .getByRole("button", { name: `Archivar ${name}` })
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Archivar" }).click();
    await expect(card(page, name)).toHaveCount(0);
  }
});

test("el encargado ve el diario y las cuentas, sin administrarlas", async ({ page }) => {
  await loginAs(page, "manager");
  await goToSection(page, "Movimientos");
  await expect(page.getByRole("heading", { name: "Movimientos", level: 1 })).toBeVisible();
  await expect(page.getByRole("form", { name: "Filtros" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Transferir" })).toBeVisible();
  await expectResponsive(page);
  await goToSection(page, "Cuentas");
  await expect(page.getByRole("button", { name: "Transferir" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nueva cuenta" })).toHaveCount(0);
});

test("el vendedor no ve tesorería (docs/security-spec.md §2.1)", async ({ page }) => {
  await loginAs(page, "vendedor");
  const nav = await openMainNav(page);
  await expect(nav.getByRole("link", { name: "Cuentas" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Movimientos" })).toHaveCount(0);
  for (const path of ["/cuentas", "/cuentas/movimientos", "/cuentas/categorias"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/$/);
  }
});

import { expect, test } from "@playwright/test";
import { closeOpenCashSession, resetCashBox } from "../helpers/cashbox";
import { loginAs } from "../helpers/login";
import { goToSection, openMainNav } from "../helpers/navigation";

// Caja y arqueo diario (WP-C22, RN-CAJ-01 a RN-CAJ-04).
//
// RE-EJECUTABLE POR DISEÑO: la caja es una por tenant, así que antes y después se cierra por la API
// la que haya quedado abierta (contando lo esperado). Cada corrida deja una sesión cerrada en el
// historial: es append-only y no se borra. Por eso la nota del arqueo lleva la hora de la corrida
// (si no, la segunda corrida encontraría dos filas con la misma nota y el locator fallaría), y el
// flujo corre DOS veces seguidas contra la misma base: es lo que prueba que se puede repetir.

test.describe("el encargado abre la caja, registra un movimiento y la cierra con el arqueo (RN-CAJ-01 a RN-CAJ-04)", () => {
  test.beforeEach(async () => {
    await resetCashBox();
  });
  test.afterEach(async () => {
    await closeOpenCashSession();
  });

  for (const round of [1, 2]) {
    test(`el esperado sale de los movimientos y la diferencia exige nota (corrida ${round})`, async ({
      page,
    }) => {
      const closingNote = `Humo e2e: vuelto mal dado ${Date.now()}-${round}`;
      await loginAs(page, "manager");
      await goToSection(page, "Caja");
      await expect(page.getByRole("heading", { name: "Caja", level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Caja cerrada" })).toBeVisible();

      const openForm = page.getByRole("form", { name: "Abrir la caja" });
      await openForm.getByLabel("Fondo inicial en guaraníes").fill("100.000");
      await openForm.getByLabel("Fondo inicial en dólares").fill("0");
      await openForm
        .getByLabel("Nota de apertura (obligatoria si no coincide)")
        .fill("Humo e2e: fondo repuesto");
      const opened = page.waitForResponse(
        (response) =>
          response.url().includes("/trpc/accounting.cashbox.open") &&
          response.request().method() === "POST",
      );
      await openForm.getByRole("button", { name: "Abrir la caja" }).click();
      const openResponse = await opened;
      expect(openResponse.ok()).toBe(true);
      expect(openResponse.request().headers()["idempotency-key"]).toBeTruthy();
      await expect(page.getByRole("heading", { name: "Caja abierta" })).toBeVisible();

      const movement = page.getByRole("form", { name: "Registrar un movimiento" });
      await movement.getByRole("radio", { name: "Salida" }).check();
      await movement.getByLabel("Importe (Gs.)").fill("30.000");
      await movement.getByLabel("Concepto").fill("Humo e2e: compra de bolsas");
      await movement.getByRole("button", { name: "Registrar el movimiento" }).click();
      const movements = page.getByRole("table", { name: "Movimientos de la caja abierta" });
      await expect(movements).toContainText("Humo e2e: compra de bolsas");
      await expect(movements).toContainText("Salida");

      const close = page.getByRole("form", { name: "Cerrar la caja con el arqueo" });
      await close.getByLabel("Contado en guaraníes").fill("65.000");
      await close.getByLabel("Contado en dólares").fill("0");
      await expect(close).toContainText("Gs. 5.000 de faltante en guaraníes");
      await close.getByRole("button", { name: "Cerrar la caja" }).click();
      await expect(close.getByText(/explicá la diferencia/)).toBeVisible();
      await close.getByLabel("Nota del arqueo (obligatoria si no cuadra)").fill(closingNote);
      await close.getByRole("button", { name: "Cerrar la caja" }).click();

      await expect(page.getByRole("heading", { name: "Caja cerrada" })).toBeVisible();
      const history = page.getByRole("table", { name: "Arqueos anteriores" });
      const row = history.getByRole("row", { name: new RegExp(closingNote) });
      await expect(row).toContainText("Gs. 70.000");
      await expect(row).toContainText("Gs. 65.000");
      await expect(row).toContainText("Gs. 5.000 de faltante");
    });
  }
});

test.describe("quien no maneja la caja no la ve (docs/security-spec.md §2.1, WP-C22)", () => {
  test("el vendedor no ve el enlace y la URL directa lo devuelve al inicio", async ({ page }) => {
    await loginAs(page, "vendedor");
    await expect((await openMainNav(page)).getByRole("link", { name: "Caja" })).toHaveCount(0);
    await page.goto("/caja");
    await expect(page).toHaveURL(/\/$/);
  });
});

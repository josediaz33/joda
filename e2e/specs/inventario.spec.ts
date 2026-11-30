import { expect, test, type Page } from "@playwright/test";
import {
  fixtureLotId,
  INVENTORY_FIXTURE_BULK_LOT_CODE,
  INVENTORY_FIXTURE_SEALED_LOT_CODE,
  lotState,
  restoreInventoryFixture,
} from "../helpers/inventory";
import { loginAs } from "../helpers/login";

// Módulo inventario del admin (RF-INV-03…05, RF-INV-08, WP-E06), contra los datos de muestra
// (scripts/dev/lib/sampleData.mjs).
//
// RE-EJECUTABLE POR DISEÑO (lección de WP-E07):
//   - Los ajustes van sobre un granel que solo este spec toca (Aventus, 50 ml): +0,001 ml y después
//     -0,001 ml, neto cero. El ledger es append-only: cada corrida deja 2 movimientos y Gs. 17
//     de costo (el negativo consume 0,001 ml a Gs. 16.500 por ml = 16,5, que redondea a 17); no se borran, y la
//     tabla del historial los muestra del más nuevo al más viejo. `restoreInventoryFixture` repone
//     el saldo antes y después de cada corrida, también si una quedó cortada.
//   - La APERTURA DE FRASCO NO SE EJECUTA acá: consume un frasco sellado para siempre y crea un
//     lote de granel, y la API todavía no recibe mercadería (WP-C15) para fabricar uno por corrida.
//     El humo llega hasta el diálogo de confirmación, comprueba que no se envía sin la confirmación
//     explícita y cancela; la ejecución real la cubren las pruebas de componente del admin y las de
//     integración de la API (`inventory.lot.open`). Decisión registrada en docs/decisiones-provisionales.md.

const BULK_LOT_NAME = INVENTORY_FIXTURE_BULK_LOT_CODE;

/** Va a «Inventario» por el menú y de ahí al lote por su identificador (no hay un listado de lotes: WP-C27). */
async function openLot(page: Page, lotId: string) {
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: "Inventario" })
    .click();
  await expect(page.getByRole("heading", { name: "Inventario", level: 1 })).toBeVisible();
  await page.getByLabel("Identificador del lote").fill(lotId);
  await page.getByRole("button", { name: "Ver lote" }).click();
}

/** Registra un ajuste por el diálogo de dos pasos y espera la respuesta de la API antes de seguir (regla 3). */
async function adjust(page: Page, lotName: string, qty: string, reason: string) {
  await page.getByRole("button", { name: "Registrar ajuste" }).click();
  const form = page.getByRole("dialog", { name: `Ajustar el lote ${lotName}` });
  await form.getByLabel("Cantidad (ml)").fill(qty);
  await form.getByLabel("Motivo").fill(reason);
  await form.getByRole("button", { name: "Revisar ajuste" }).click();

  const review = page.getByRole("dialog", { name: "Confirmar ajuste" });
  await expect(review).toContainText(reason);
  const created = page.waitForResponse(
    (response) =>
      response.url().includes("/trpc/inventory.adjustment.create") &&
      response.request().method() === "POST",
  );
  await review.getByRole("button", { name: "Confirmar ajuste" }).click();
  expect((await created).ok()).toBe(true);
  const done = page.getByRole("dialog", { name: "Ajuste registrado" });
  await expect(done).toBeVisible();
  // «Cerrar» está dos veces: el botón del diálogo (primero) y la X de la esquina.
  await done.getByRole("button", { name: "Cerrar" }).first().click();
  await expect(done).toBeHidden();
}

test.describe("el de depósito consulta saldos y ajusta un lote sin editar el saldo (RF-INV-03…05, ADR-007, WP-E06)", () => {
  // Antes y después de CADA corrida (también con --repeat-each): el granel vuelve a sus 50 ml.
  test.beforeEach(async () => {
    await restoreInventoryFixture();
  });
  test.afterEach(async () => {
    await restoreInventoryFixture();
  });

  test("ve el saldo de una variante, ajusta +0,001 ml y -0,001 ml con motivo, y el historial lo muestra", async ({
    page,
  }) => {
    const lotId = await fixtureLotId(INVENTORY_FIXTURE_BULK_LOT_CODE);
    await loginAs(page, "deposito");

    // Saldo por variante.
    await page
      .getByRole("navigation", { name: "Principal" })
      .getByRole("link", { name: "Inventario" })
      .click();
    await expect(page.getByRole("heading", { name: "Inventario", level: 1 })).toBeVisible();
    await page.getByLabel("Producto", { exact: true }).selectOption({ label: "Aventus — Creed" });
    await page
      .getByLabel("Variante", { exact: true })
      .selectOption({ label: "AVENTUS-GRANEL · Granel" });
    await expect(
      page
        .getByLabel("Saldo de AVENTUS-GRANEL")
        .getByText("En existencia", { exact: true })
        .locator("xpath=following-sibling::dd"),
    ).toHaveText("50 ml");

    // Al lote, por su identificador.
    await page.getByLabel("Identificador del lote").fill(lotId);
    await page.getByRole("button", { name: "Ver lote" }).click();
    await expect(
      page.getByRole("heading", { name: `Lote ${BULK_LOT_NAME}`, level: 1 }),
    ).toBeVisible();
    await expect(page.getByText("Granel (ml)")).toBeVisible();
    // Quien lee el inventario ve también el costo del lote (docs/security-spec.md §2.1).
    await expect(page.getByText("Gs. 16.500", { exact: true })).toBeVisible();
    const onHand = page
      .getByText("En existencia", { exact: true })
      .locator("xpath=following-sibling::dd");
    await expect(onHand).toHaveText("50 ml");

    // El motivo es obligatorio y el campo no viene precargado.
    await page.getByRole("button", { name: "Registrar ajuste" }).click();
    const form = page.getByRole("dialog", { name: `Ajustar el lote ${BULK_LOT_NAME}` });
    await expect(form.getByLabel("Motivo")).toHaveValue("");
    await form.getByLabel("Cantidad (ml)").fill("0,001");
    await form.getByRole("button", { name: "Revisar ajuste" }).click();
    await expect(form.getByRole("alert")).toContainText("Escribí el motivo del ajuste");
    await form.getByRole("button", { name: "Cancelar" }).click();
    await expect(form).toBeHidden();

    // +0,001 ml: sube el saldo y aparece primero en el historial.
    await adjust(page, BULK_LOT_NAME, "+0,001", "Humo e2e: ajuste positivo");
    const newest = page.getByRole("row").nth(1);
    await expect(newest).toContainText("Ajuste");
    await expect(newest).toContainText("+0,001 ml");
    await expect(newest).toContainText("Humo e2e: ajuste positivo");
    await expect(onHand).toHaveText("50,001 ml");

    // -0,001 ml: vuelve a 50 ml; el ajuste es un movimiento nuevo, el anterior sigue en el historial.
    await adjust(page, BULK_LOT_NAME, "-0,001", "Humo e2e: ajuste negativo");
    await expect(newest).toContainText("-0,001 ml");
    await expect(newest).toContainText("Humo e2e: ajuste negativo");
    await expect(page.getByRole("row").nth(2)).toContainText("+0,001 ml");
    await expect(onHand).toHaveText("50 ml");
  });

  test("el ajuste que dejaría el saldo en negativo se frena y no se registra", async ({ page }) => {
    const lotId = await fixtureLotId(INVENTORY_FIXTURE_BULK_LOT_CODE);
    await loginAs(page, "deposito");
    await openLot(page, lotId);
    await expect(
      page.getByRole("heading", { name: `Lote ${BULK_LOT_NAME}`, level: 1 }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Registrar ajuste" }).click();
    const form = page.getByRole("dialog", { name: `Ajustar el lote ${BULK_LOT_NAME}` });
    await form.getByLabel("Cantidad (ml)").fill("-51");
    await form.getByLabel("Motivo").fill("Humo e2e: de más");
    await form.getByRole("button", { name: "Revisar ajuste" }).click();

    await expect(form.getByRole("alert")).toContainText("dejaría el saldo en negativo");
    expect((await lotState(lotId)).onHand).toBe(50);
  });
});

test.describe("el de depósito llega hasta la confirmación de la apertura de un frasco, sin ejecutarla (RN-LOT-02, ADR-009, WP-E06)", () => {
  test("la apertura exige confirmar que no se puede deshacer y cancelar no toca el lote", async ({
    page,
  }) => {
    const lotId = await fixtureLotId(INVENTORY_FIXTURE_SEALED_LOT_CODE);
    const before = await lotState(lotId);
    await loginAs(page, "deposito");
    await openLot(page, lotId);

    await expect(
      page.getByRole("heading", { name: `Lote ${INVENTORY_FIXTURE_SEALED_LOT_CODE}`, level: 1 }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Abrir frasco" }).click();
    const dialog = page.getByRole("dialog", {
      name: `Abrir el frasco del lote ${INVENTORY_FIXTURE_SEALED_LOT_CODE}`,
    });
    await expect(dialog).toContainText("Se descuenta");
    await expect(dialog).toContainText("Se crea");
    await expect(dialog).toContainText("No se puede deshacer.");

    // Sin la confirmación explícita no se puede enviar.
    const confirm = dialog.getByRole("button", { name: "Abrir frasco" });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel("Entiendo que la apertura no se puede deshacer.").check();
    await expect(confirm).toBeEnabled();

    // NO se confirma: se cancela, y el lote queda como estaba.
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toBeHidden();
    expect(await lotState(lotId)).toEqual(before);
    expect(before.status).toBe("available");
  });
});

test.describe("quien no puede leer inventario no ve el módulo (docs/security-spec.md §2.1, RF-SEG-02)", () => {
  test("el vendedor no ve el enlace y la URL directa lo devuelve al inicio", async ({ page }) => {
    await loginAs(page, "vendedor");

    await expect(
      page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Inventario" }),
    ).toHaveCount(0);
    await page.goto("/inventario");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: /^Buen día/ })).toBeVisible();
  });
});

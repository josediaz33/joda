import { expect, test, type Page } from "@playwright/test";
import { loginAs } from "../helpers/login";
import { expectResponsive } from "../helpers/responsive";
import { ensureSmokeBank, SMOKE_BANK } from "../helpers/sales";
import { goToSection, openMainNav } from "../helpers/navigation";
import {
  cancelSmokeReceiptDrafts,
  closeSmokeOrders,
  createDraftOrder,
  createSmokeReceiptDraft,
  removeSmokeScenarios,
  SAMPLE_ORDER_CODE,
  sampleOrder,
  uniqueCode,
} from "../helpers/purchasing";

// Módulo compras y sourcing del admin (RF-MKT-01…07, RF-SRC-01…05, WP-E09), contra los datos de
// muestra (scripts/dev/lib/sampleData.mjs: proveedor SUP-DEV-01 y la orden enviada OC-DEV-0001).
//
// RE-EJECUTABLE POR DISEÑO: todo lo que se crea lleva el prefijo «E2E-» y un sufijo único, y el
// afterEach lo cierra (la orden se cancela o se borra, el borrador de recepción se cancela, el
// escenario se borra). La CONTABILIZACIÓN de una recepción NO se ejecuta: crea lotes y un asiento para
// siempre y cambiaría el stock de los demás specs. El humo llega hasta la confirmación con el costo
// puesto recalculado en vivo y vuelve atrás; contabilizar lo cubren las pruebas de componente del admin
// y las de integración de la API (`market.receipt.post`). Mismo criterio que la apertura de frasco
// (e2e/specs/inventario.spec.ts), registrado en docs/decisiones/WP-E09.md.

/** Espera la respuesta de una mutación (regla 3 de e2e/helpers/login.ts). */
function mutation(page: Page, procedure: string) {
  return page.waitForResponse(
    (response) =>
      response.url().includes(`/trpc/${procedure}`) && response.request().method() === "POST",
  );
}

async function transition(page: Page, label: string, reason?: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
  const dialog = page.getByRole("dialog");
  if (reason) await dialog.getByLabel("Motivo").fill(reason);
  const done = mutation(
    page,
    label === "Aprobar" ? "market.purchaseOrder.approve" : "market.purchaseOrder.transition",
  );
  await dialog.getByRole("button", { name: label, exact: true }).click();
  expect((await done).ok()).toBe(true);
  await expect(dialog).toBeHidden();
}

test.afterEach(async () => {
  await cancelSmokeReceiptDrafts();
  await closeSmokeOrders();
  await removeSmokeScenarios();
});

test.describe("el dueño mueve una orden de compra por la máquina de estados (RF-MKT-01…03, RN-EST-01, WP-E09)", () => {
  test("lista las órdenes, envía una a aprobación, la aprueba y la cancela con motivo", async ({
    page,
  }) => {
    const code = uniqueCode("OC");
    const orderId = await createDraftOrder(code);
    await loginAs(page, "owner");

    await goToSection(page, "Compras");
    await expect(page.getByRole("heading", { name: "Compras", level: 1 })).toBeVisible();
    await page.getByLabel("Estado").selectOption({ label: "Enviada al proveedor" });
    await expect(
      page.getByRole("table", { name: "Órdenes de compra" }).getByRole("link", {
        name: SAMPLE_ORDER_CODE,
      }),
    ).toBeVisible();

    await page.goto(`/compras/${orderId}`);
    await expect(page.getByRole("heading", { name: `Orden ${code}`, level: 1 })).toBeVisible();
    await expect(page.getByText("Borrador", { exact: true }).first()).toBeVisible();

    await transition(page, "Enviar a aprobación");
    await expect(page.getByText("Esperando aprobación", { exact: true }).first()).toBeVisible();
    await transition(page, "Aprobar");
    await expect(page.getByText("Aprobada", { exact: true }).first()).toBeVisible();
    await transition(page, "Cancelar orden", "Humo e2e: cancelación");
    await expect(page.getByText("Cancelada", { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/Humo e2e: cancelación/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancelar orden" })).toHaveCount(0);
  });
});

test.describe("el dueño aprueba y paga una orden desde la compra (RN-TES-11, WP-T06b)", () => {
  test("«Aprobar y pagar», del pago a su movimiento y anulación", async ({ page }) => {
    const code = uniqueCode("OC");
    const orderId = await createDraftOrder(code);
    await ensureSmokeBank();
    await loginAs(page, "owner");

    await page.goto(`/compras/${orderId}`);
    await transition(page, "Enviar a aprobación");
    await page.getByRole("button", { name: "Aprobar y pagar" }).click();
    const dialog = page.getByRole("dialog", { name: "Aprobar y pagar" });
    const accounts = dialog.getByLabel("Desde la cuenta");
    const bank = accounts.locator("option", { hasText: SMOKE_BANK });
    await accounts.selectOption((await bank.getAttribute("value")) ?? "");
    const fx = dialog.getByLabel("Tipo de cambio (Gs. por dólar)");
    if (await fx.isVisible()) await fx.fill("7.300");
    await expectResponsive(page);
    const paid = mutation(page, "accounting.supplierPayments.create");
    await dialog.getByRole("button", { name: "Aprobar y pagar" }).click();
    expect((await paid).ok()).toBe(true);
    await expect(dialog).toBeHidden();
    await expect(page.getByLabel("Resumen de pagos")).toContainText("Pagada");
    await expectResponsive(page, { cardTables: true });

    await page.getByRole("link", { name: /^Ver el movimiento/ }).click();
    await expect(page.getByText("Solo los pagos de una orden de compra.")).toBeVisible();
    await page.getByRole("link", { name: /^Ver la orden de compra/ }).click();

    // Se anula para dejar la orden y la cuenta como estaban.
    await page.getByRole("button", { name: /^Anular el pago/ }).click();
    const reverse = page.getByRole("dialog", { name: "Anular pago" });
    await reverse.getByLabel("Motivo").fill("Humo e2e: anulación del pago");
    const reversed = mutation(page, "accounting.supplierPayments.reverse");
    await reverse.getByRole("button", { name: "Anular pago" }).click();
    expect((await reversed).ok()).toBe(true);
    await expect(page.getByLabel("Resumen de pagos")).toContainText("Sin pagar");
  });
});

test.describe("el depósito carga una recepción sin ver precios (RF-MKT-04/05, WP-E09)", () => {
  test("busca la orden por código, carga una unidad y guarda el borrador", async ({ page }) => {
    const code = uniqueCode("REC");
    await loginAs(page, "deposito");

    const nav = await openMainNav(page);
    await expect(nav.getByRole("link", { name: "Compras" })).toHaveCount(0);
    await nav.getByRole("link", { name: "Recepción" }).click();
    await expect(
      page.getByRole("heading", { name: "Recepción de mercadería", level: 1 }),
    ).toBeVisible();
    await page.getByLabel("Código de la orden").fill(SAMPLE_ORDER_CODE);
    await page.getByRole("button", { name: "Buscar orden" }).click();
    const table = page.getByRole("table", { name: "Líneas a recibir" });
    await expect(table).toBeVisible();
    const firstQty = table.getByLabel(/^Recibido ahora de /).first();
    await expect(firstQty).toBeVisible();
    // El depósito no ve ningún precio, gasto ni moneda (docs/security-spec.md §2.1).
    await expect(page.getByRole("main")).not.toContainText(/Gs\.|USD|precio/i);

    await firstQty.fill("1");
    await page.getByLabel("Código de la recepción").fill(code);
    const saved = mutation(page, "market.receipt.createDraft");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByRole("status")).toContainText(`Borrador ${code} guardado`);
    await expect(
      page.getByRole("region", { name: "Borradores sin contabilizar" }).getByText(code),
    ).toBeVisible();
  });
});

test.describe("el dueño ve el costo puesto recalculado en vivo antes de contabilizar (RN-REC-02, frontend-spec §8.7, WP-E09)", () => {
  test("abre el borrador desde la orden, carga tipo de cambio y flete, y vuelve sin contabilizar", async ({
    page,
  }) => {
    const code = uniqueCode("REC");
    await createSmokeReceiptDraft(code);
    const sample = await sampleOrder();
    await loginAs(page, "owner");

    await page.goto(`/compras/${sample.id}`);
    await expect(
      page.getByRole("heading", { name: `Orden ${SAMPLE_ORDER_CODE}`, level: 1 }),
    ).toBeVisible();
    await page.getByRole("link", { name: code }).click();
    await expect(page.getByRole("heading", { name: `Recepción ${code}`, level: 1 })).toBeVisible();

    const table = page.getByRole("table", { name: "Costo puesto proyectado por línea" });
    const landed = table.locator("tbody tr").first().locator("td").nth(3);
    await expect(landed).toHaveText("—");
    await page.getByLabel(/Tipo de cambio real/).fill("7300");
    await expect(landed).toHaveText(/^Gs\. [\d.]+$/);
    const withoutFreight = await landed.textContent();

    await page.getByLabel(/^Flete \(/).fill("350");
    await expect(landed).not.toHaveText(withoutFreight ?? "");
    await expect(landed).toHaveText(/^Gs\. [\d.]+$/);
    await expect(page.getByText(/Costo puesto total:/)).toBeVisible();

    await page.getByRole("button", { name: "Revisar y contabilizar" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("No se puede deshacer");
    await dialog.getByRole("button", { name: "Volver" }).click();
    await expect(dialog).toBeHidden();
  });
});

test.describe("el dueño guarda un escenario de sourcing (RF-SRC-01/02, WP-C16d, WP-E09)", () => {
  test("calcula en vivo, guarda y lo ve en la lista con la proyección del servidor", async ({
    page,
  }) => {
    const name = uniqueCode("ESC");
    const sample = await sampleOrder();
    await loginAs(page, "owner");

    await goToSection(page, "Sourcing");
    await expect(
      page.getByRole("heading", { name: "Escenarios de compra", level: 1 }),
    ).toBeVisible();
    await page.getByLabel("Nombre del escenario").fill(name);
    await page.getByLabel("Flete total").fill("2000");
    await page.getByLabel("Id de variante").fill(sample.lines[0]!.variantId);
    await page.getByLabel("Precio proveedor (centavos)").fill("30000");
    await page.getByLabel("Precio de venta (Gs.) proyectado").fill("3500000");
    await expect(page.getByRole("button", { name: "Guardar escenario" })).toBeEnabled();

    const saved = mutation(page, "market.sourcing.create");
    await page.getByRole("button", { name: "Guardar escenario" }).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByText("Escenario guardado.", { exact: false })).toBeVisible();

    await page.getByRole("button", { name }).click();
    await expect(
      page.getByRole("table", { name: new RegExp(`${name}: proyección guardada`) }),
    ).toBeVisible();
  });
});

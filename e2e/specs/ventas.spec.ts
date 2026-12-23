import { expect, test, type Page } from "@playwright/test";
import { apiAs, statusOfQuery } from "../helpers/api";
import { loginAs } from "../helpers/login";
import { expectResponsive } from "../helpers/responsive";
import { goToSection, openMainNav } from "../helpers/navigation";
import { SAMPLE_CUSTOMER } from "../../scripts/dev/lib/sampleData.mjs";
import {
  depositIdByNotes,
  drainSmokeSales,
  ensureDepositSmokeOrder,
  ensureSmokeBank,
  SMOKE_BANK,
  SMOKE_NOTE,
} from "../helpers/sales";

// Módulo ventas del admin (RF-VTA-01…09, WP-E08), contra los datos de muestra
// (scripts/dev/lib/sampleData.mjs: Aventus sellado con stock).
//
// RE-EJECUTABLE POR DISEÑO: el pedido recorre borrador → esperando el pago → cobrada → anulada. Cobrar
// descuenta una unidad sellada de Aventus y anular la devuelve por reversión (`return_in`, mismo lote y
// costo): el saldo neto de cada corrida es cero y los movimientos no se borran (el ledger es append-only).
// WP-E08c: el vendedor arma un pedido eligiendo el cliente de muestra con el buscador y el reloj de la
// lista de unidades vendibles (sin lote ni costo), y el dueño registra, aplica y devuelve una seña sobre
// el pedido de las señas (`ensureDepositSmokeOrder`: uno solo, reutilizado, porque un pedido con una
// seña aplicada ya no se cancela ni se anula). WP-E08d: el pedido del dueño verifica el total estimado
// antes de crear, que viaje como `totalPyg` y que el detalle muestre el mismo.

const PRODUCT_NAME = "Aventus — Creed";
const WATCH_NAME = "Casio F-91W";
const WATCH_SKU = "CASIO-F91W";
const CUSTOMER_LABEL = `${SAMPLE_CUSTOMER.fullName} · ${SAMPLE_CUSTOMER.docType} ${SAMPLE_CUSTOMER.docNumber}`;
const VARIANT_SKU = "AVENTUS-100";

function statusLine(page: Page) {
  return page.locator("p", { hasText: "Estado:" });
}

/** Espera la respuesta de una mutación de la API (regla 3 de e2e/helpers/login.ts). */
function mutation(page: Page, procedure: string) {
  return page.waitForResponse(
    (response) =>
      response.url().includes(`/trpc/${procedure}`) && response.request().method() === "POST",
  );
}

test.describe("el dueño lleva un pedido de mostrador del borrador a la anulación (RF-VTA-01…09, RN-VTA-02, RN-VTA-03, WP-E08)", () => {
  // Una corrida cortada entre «Confirmar el pago» y «Anular» dejaría una venta cobrada: se anula acá.
  test.afterEach(async () => {
    await drainSmokeSales();
  });

  test("crea el pedido, lo reserva, lo cobra y lo anula con motivo", async ({ page }) => {
    await loginAs(page, "owner");
    await goToSection(page, "Ventas");
    await expect(page.getByRole("heading", { name: "Ventas", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "Nuevo pedido" }).click();
    await expect(page.getByRole("heading", { name: "Nuevo pedido", level: 1 })).toBeVisible();

    // El único canal activo (presencial) se elige solo; el precio sale del servidor.
    await page.getByLabel("Producto de la línea 1").selectOption({ label: PRODUCT_NAME });
    // Por SKU, sin el precio escrito a mano: un cambio de la muestra no rompe el humo.
    const variantOption = page
      .getByLabel("Variante de la línea 1")
      .locator("option", { hasText: new RegExp(`^${VARIANT_SKU}`) });
    const variantValue = await variantOption.getAttribute("value");
    // La opción se lee «SKU · Gs. 1.450.000»: el precio de lista que muestra el catálogo.
    const listPrice = ((await variantOption.textContent()) ?? "").split(" · ")[1] ?? "";
    await page.getByLabel("Variante de la línea 1").selectOption(variantValue ?? "");

    // WP-E08d: el total estimado (una unidad, sin descuento) es el precio de lista, y es el que se manda.
    const estimate = page.getByRole("region", { name: "Total estimado" });
    await expect(estimate.getByLabel("Total", { exact: true })).toHaveText(listPrice);
    await expect(estimate).toContainText("IVA 10% incluido");
    await page.getByLabel("Notas (opcional)").fill(SMOKE_NOTE);
    const created = mutation(page, "sales.order.create");
    await page.getByRole("button", { name: "Crear pedido" }).click();
    const createResponse = await created;
    expect(createResponse.ok()).toBe(true);
    expect(createResponse.request().postData() ?? "").toContain(
      `"totalPyg":"${listPrice.replace(/\D/g, "")}"`,
    );

    await expect(page.getByRole("heading", { name: /^Pedido / })).toBeVisible();
    await expect(statusLine(page)).toContainText("Borrador");
    await expect(page.getByRole("region", { name: "Totales" })).toContainText(listPrice);
    await expect(page.getByRole("table", { name: "Líneas del pedido" })).toContainText(VARIANT_SKU);

    // Reservar: pasa a «esperando el pago» y aparece la reserva con su vencimiento.
    const reserved = mutation(page, "sales.order.transition");
    await page.getByRole("button", { name: "Reservar y esperar el pago" }).click();
    expect((await reserved).ok()).toBe(true);
    await expect(statusLine(page)).toContainText("Esperando el pago");
    await expect(page.getByRole("heading", { name: "Reservas" })).toBeVisible();

    // Cobrar: confirmar el pago descuenta el inventario y la plata entra a la cuenta elegida.
    await ensureSmokeBank();
    await page.getByRole("button", { name: "Confirmar el pago" }).click();
    const confirmDialog = page.getByRole("dialog", { name: "Confirmar el pago" });
    await confirmDialog.getByLabel("Medio de cobro").selectOption({ label: "Transferencia" });
    await confirmDialog.getByLabel("Cuenta donde entra").selectOption({ label: SMOKE_BANK });
    const confirmed = mutation(page, "sales.order.confirm");
    await confirmDialog.getByRole("button", { name: "Confirmar el pago" }).click();
    expect((await confirmed).ok()).toBe(true);
    await expect(statusLine(page)).toContainText("Cobrada");

    // WP-T06b: del pedido a su movimiento en el extracto, y del movimiento de vuelta al pedido.
    await page.getByRole("link", { name: "Ver el cobro en Tesorería" }).click();
    await expect(page.getByText("Solo el dinero de un pedido.")).toBeVisible();
    await expect(page.getByRole("table", { name: "Movimientos" })).toContainText(SMOKE_BANK);
    await expectResponsive(page, { cardTables: true });
    await page
      .getByRole("link", { name: /^Ver el pedido/ })
      .first()
      .click();
    await expect(statusLine(page)).toContainText("Cobrada");

    // Anular: el motivo es obligatorio y no viene escrito.
    await page.getByRole("button", { name: "Anular la venta" }).click();
    const refundDialog = page.getByRole("dialog", { name: "Anular la venta" });
    const reason = refundDialog.getByLabel("Motivo de la anulación");
    await expect(reason).toHaveValue("");
    await refundDialog.getByRole("button", { name: "Anular la venta" }).click();
    await expect(refundDialog.getByRole("alert")).toContainText("Escribí el motivo");
    await reason.fill("Humo e2e: anulación de la venta de prueba");
    const refunded = mutation(page, "sales.order.refund");
    await refundDialog.getByRole("button", { name: "Anular la venta" }).click();
    expect((await refunded).ok()).toBe(true);
    await expect(statusLine(page)).toContainText("Anulada");
  });
});

test.describe("cada rol ve de ventas lo que su permiso deja (docs/security-spec.md §2.1, WP-E08)", () => {
  test("el de depósito llega a «Cobradas sin entrega» sin ver pedidos, y no puede reembolsar", async ({
    page,
  }) => {
    await loginAs(page, "deposito");
    const nav = await openMainNav(page);
    await expect(nav.getByRole("link", { name: "Ventas" })).toHaveCount(0);

    await nav.getByRole("link", { name: "Sin entrega" }).click();
    await expect(
      page.getByRole("heading", { name: "Cobradas sin entrega", level: 1 }),
    ).toBeVisible();
    await expect(page.getByText(/Tu rol puede replanificar pero no reembolsar/)).toBeVisible();

    // La lista de pedidos no es suya: por URL directa vuelve al inicio, y la API responde 404.
    await page.goto("/ventas");
    await expect(page).toHaveURL(/\/$/);
    const deposito = await apiAs("deposito");
    expect(await statusOfQuery(deposito, "sales.order.list", { limit: 1 })).toBe(404);
  });

  test("el vendedor ve la lista de pedidos y puede armar uno nuevo", async ({ page }) => {
    await loginAs(page, "vendedor");
    await goToSection(page, "Ventas");
    await expect(page.getByRole("heading", { name: "Ventas", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Nuevo pedido" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Cobradas sin entrega" })).toBeVisible();
  });
});

test.describe("el vendedor arma un pedido con cliente y reloj sin pegar identificadores (RF-VTA-01, RN-VTA-04, WP-E08c)", () => {
  test.afterEach(async () => {
    await drainSmokeSales();
  });

  test("busca el cliente por documento y elige la unidad de la lista, sin ver lote ni costo", async ({
    page,
  }) => {
    await loginAs(page, "vendedor");
    await goToSection(page, "Ventas");
    await page.getByRole("link", { name: "Nuevo pedido" }).click();
    await expect(page.getByRole("heading", { name: "Nuevo pedido", level: 1 })).toBeVisible();

    await page.getByLabel("Buscar cliente (opcional)").fill(SAMPLE_CUSTOMER.docNumber);
    await page.getByRole("button", { name: `Elegir a ${CUSTOMER_LABEL}` }).click();
    await expect(page.getByText(CUSTOMER_LABEL)).toBeVisible();

    await page.getByLabel("Producto de la línea 1").selectOption({ label: WATCH_NAME });
    const variant = page.getByLabel("Variante de la línea 1");
    const variantId =
      (await variant
        .locator("option", { hasText: new RegExp(`^${WATCH_SKU}`) })
        .getAttribute("value")) ?? "";
    await variant.selectOption(variantId);
    // La lista de unidades vendibles: la primera que haya (otro humo puede haber vendido alguna).
    const serial = page.getByLabel("Unidad serializada de la línea 1");
    await expect(serial.locator("option")).not.toHaveCount(1);
    const unitId = (await serial.locator("option").nth(1).getAttribute("value")) ?? "";
    await serial.selectOption(unitId);
    await page.getByLabel("Notas (opcional)").fill(SMOKE_NOTE);
    const created = mutation(page, "sales.order.create");
    await page.getByRole("button", { name: "Crear pedido" }).click();
    expect((await created).ok()).toBe(true);

    const heading = page.getByRole("heading", { name: /^Pedido / });
    await expect(heading).toBeVisible();
    const code = ((await heading.textContent()) ?? "").replace(/^Pedido /, "").trim();
    await expect(page.getByText(`Cliente: ${SAMPLE_CUSTOMER.fullName}`)).toBeVisible();
    await expect(page.getByRole("table", { name: "Líneas del pedido" })).toContainText(WATCH_SKU);

    // La lista de pedidos muestra el nombre del cliente en la fila de ESTE pedido.
    await page.getByRole("link", { name: "Ventas" }).first().click();
    const row = page
      .getByRole("table", { name: "Pedidos de venta" })
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: code, exact: true }) });
    await expect(row).toContainText(SAMPLE_CUSTOMER.fullName);

    // Por la API: el vendedor lee las unidades sin lote ni costo; el depósito no ve el procedimiento.
    const vendedor = await apiAs("vendedor");
    const units: { items: Record<string, unknown>[] } = await vendedor.query(
      "sales.serial.available",
      { variantId },
    );
    for (const unit of units.items) {
      expect(Object.keys(unit).sort()).toEqual(["id", "serialNumber", "warrantyUntil"]);
    }
    const deposito = await apiAs("deposito");
    expect(await statusOfQuery(deposito, "sales.serial.available", { variantId })).toBe(404);
    expect(
      await statusOfQuery(deposito, "sales.customer.search", { query: SAMPLE_CUSTOMER.docNumber }),
    ).toBe(404);
  });
});

test.describe("el dueño registra, aplica y devuelve una seña del cliente de muestra (RF-VTA-07, RF-VTA-08, RN-SEN, WP-E08c)", () => {
  test("registra Gs. 5.000, aplica Gs. 1.000 al pedido y devuelve los Gs. 4.000 restantes", async ({
    page,
  }) => {
    const { orderId, customerId } = await ensureDepositSmokeOrder();
    // Única por corrida: así se encuentra la seña de ESTA corrida entre las de las anteriores.
    const depositNotes = `Humo e2e: seña ${Date.now()}`;

    await loginAs(page, "owner");
    await page.goto(`/ventas/${orderId}`);
    await expect(page.getByText(`Cliente: ${SAMPLE_CUSTOMER.fullName}`)).toBeVisible();
    await expect(statusLine(page)).toContainText("Esperando el pago");

    await page.getByRole("button", { name: "Registrar seña" }).click();
    const createDialog = page.getByRole("dialog", { name: "Registrar una seña" });
    await createDialog.getByLabel("Importe (Gs.)").fill("5000");
    await createDialog.getByLabel("Notas (opcional)").fill(depositNotes);
    await ensureSmokeBank();
    await createDialog.getByLabel("Medio de cobro").selectOption({ label: "Transferencia" });
    await createDialog.getByLabel("Cuenta donde entra").selectOption({ label: SMOKE_BANK });
    const registered = mutation(page, "sales.deposit.create");
    await createDialog.getByRole("button", { name: "Registrar seña" }).click();
    expect((await registered).ok()).toBe(true);

    const ref = `#${(await depositIdByNotes(customerId, depositNotes)).slice(0, 8)}`;
    const item = page.getByRole("listitem").filter({ hasText: `Seña ${ref}` });
    await expect(item).toContainText("disponible Gs. 5.000");

    await page.getByRole("button", { name: `Aplicar al pedido la seña ${ref}` }).click();
    const applyDialog = page.getByRole("dialog", { name: "Aplicar la seña al pedido" });
    await applyDialog.getByLabel("Importe (Gs.)").fill("1000");
    const applied = mutation(page, "sales.deposit.applyToOrder");
    await applyDialog.getByRole("button", { name: "Aplicar seña" }).click();
    expect((await applied).ok()).toBe(true);
    await expect(item).toContainText("Aplicado Gs. 1.000");

    await page.getByRole("button", { name: `Devolver parte de la seña ${ref}` }).click();
    const refundDialog = page.getByRole("dialog", { name: "Devolver parte de la seña" });
    await refundDialog.getByLabel("Importe (Gs.)").fill("4000");
    await refundDialog.getByLabel("Motivo").fill("Humo e2e: devolución del resto de la seña");
    const refunded = mutation(page, "sales.deposit.refund");
    await refundDialog.getByRole("button", { name: "Devolver" }).click();
    expect((await refunded).ok()).toBe(true);
    await expect(item).toContainText("devuelto Gs. 4.000");
    await expect(item).toContainText("disponible Gs. 0");
  });
});

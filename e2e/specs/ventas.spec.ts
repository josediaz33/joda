import { expect, test, type Page } from "@playwright/test";
import { apiAs, statusOfQuery } from "../helpers/api";
import { loginAs } from "../helpers/login";
import { drainSmokeSales, SMOKE_NOTE } from "../helpers/sales";

// Módulo ventas del admin (RF-VTA-01…09, WP-E08), contra los datos de muestra
// (scripts/dev/lib/sampleData.mjs: Aventus sellado con stock).
//
// RE-EJECUTABLE POR DISEÑO: el pedido recorre borrador → esperando el pago → cobrada → anulada. Cobrar
// descuenta una unidad sellada de Aventus y anular la devuelve por reversión (`return_in`, mismo lote y
// costo): el saldo neto de cada corrida es cero y los movimientos no se borran (el ledger es append-only).
// Las señas no entran al humo: el entorno de muestra no tiene clientes y la API todavía no los crea
// (las cubren las pruebas de componente del admin y las de integración de la API).

const PRODUCT_NAME = "Aventus — Creed";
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
    await page
      .getByRole("navigation", { name: "Principal" })
      .getByRole("link", { name: "Ventas" })
      .click();
    await expect(page.getByRole("heading", { name: "Ventas", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "Nuevo pedido" }).click();
    await expect(page.getByRole("heading", { name: "Nuevo pedido", level: 1 })).toBeVisible();

    // El único canal activo (presencial) se elige solo; el precio sale del servidor.
    await page.getByLabel("Producto de la línea 1").selectOption({ label: PRODUCT_NAME });
    // Por SKU, sin el precio escrito a mano: un cambio de la muestra no rompe el humo.
    const variantValue = await page
      .getByLabel("Variante de la línea 1")
      .locator("option", { hasText: new RegExp(`^${VARIANT_SKU}`) })
      .getAttribute("value");
    await page.getByLabel("Variante de la línea 1").selectOption(variantValue ?? "");
    await page.getByLabel("Notas (opcional)").fill(SMOKE_NOTE);
    const created = mutation(page, "sales.order.create");
    await page.getByRole("button", { name: "Crear pedido" }).click();
    expect((await created).ok()).toBe(true);

    await expect(page.getByRole("heading", { name: /^Pedido / })).toBeVisible();
    await expect(statusLine(page)).toContainText("Borrador");
    await expect(page.getByRole("table", { name: "Líneas del pedido" })).toContainText(VARIANT_SKU);

    // Reservar: pasa a «esperando el pago» y aparece la reserva con su vencimiento.
    const reserved = mutation(page, "sales.order.transition");
    await page.getByRole("button", { name: "Reservar y esperar el pago" }).click();
    expect((await reserved).ok()).toBe(true);
    await expect(statusLine(page)).toContainText("Esperando el pago");
    await expect(page.getByRole("heading", { name: "Reservas" })).toBeVisible();

    // Cobrar: confirmar el pago descuenta el inventario.
    await page.getByRole("button", { name: "Confirmar el pago" }).click();
    const confirmDialog = page.getByRole("dialog", { name: "Confirmar el pago" });
    const confirmed = mutation(page, "sales.order.confirm");
    await confirmDialog.getByRole("button", { name: "Confirmar el pago" }).click();
    expect((await confirmed).ok()).toBe(true);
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
    const nav = page.getByRole("navigation", { name: "Principal" });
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
    await page
      .getByRole("navigation", { name: "Principal" })
      .getByRole("link", { name: "Ventas" })
      .click();
    await expect(page.getByRole("heading", { name: "Ventas", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Nuevo pedido" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Cobradas sin entrega" })).toBeVisible();
  });
});

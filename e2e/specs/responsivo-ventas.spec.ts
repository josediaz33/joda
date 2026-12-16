import { expect, test } from "@playwright/test";
import {
  closeOpenCashSession,
  ensureCashHistory,
  openCashSession,
  recordCashOut,
} from "../helpers/cashbox";
import {
  cancelSmokeDecantSale,
  drainSmokeDecantOrders,
  planSmokeDecantOrder,
  refundSmokeUndeliveredSales,
  restoreSmokeBulk,
} from "../helpers/decants";
import { loginAs } from "../helpers/login";
import { expectResponsive } from "../helpers/responsive";
import {
  createResponsiveDeposit,
  drainSmokeSales,
  ensureDepositSmokeOrder,
  refundResponsiveDeposit,
} from "../helpers/sales";

// Pasada responsiva de ventas (lista, nuevo pedido, detalle y venta rápida), «Cobradas sin entrega» y
// caja, con sus diálogos (WP-E17b, docs/frontend-spec.md §3.4 y §7). Corre en los dos proyectos: en el
// celular (360 px) verifica objetivos de 44 px y tarjetas; en escritorio, que la tabla siga siendo
// tabla. Solo mira y abre diálogos: lo que prepara por la API lo deja como estaba (la seña se devuelve
// entera, las ventas sin entrega se anulan, la caja se cierra), así que se puede repetir.

test.describe("ventas, sin entrega y caja se usan de 360 px a escritorio (WP-E17b)", () => {
  let depositId = "";
  let depositCustomerId = "";

  test.afterEach(async () => {
    if (depositId) await refundResponsiveDeposit(depositCustomerId, depositId);
    depositId = "";
    await drainSmokeSales();
    await refundSmokeUndeliveredSales();
    await drainSmokeDecantOrders();
    await restoreSmokeBulk();
    await closeOpenCashSession();
  });

  test("lista y pedido nuevo del dueño", async ({ page }) => {
    await loginAs(page, "owner");

    await page.goto("/ventas");
    await expect(page.getByRole("table", { name: "Pedidos de venta" })).toBeVisible();
    await expectResponsive(page, { cardTables: true });

    await page.goto("/ventas/nueva");
    await page.getByLabel("Producto de la línea 1").selectOption({ label: "Aventus — Creed" });
    const variant = page.getByLabel("Variante de la línea 1");
    await variant.selectOption(
      (await variant.locator("option", { hasText: /^AVENTUS-100/ }).getAttribute("value")) ?? "",
    );
    await page.getByRole("button", { name: "Agregar línea" }).click();
    await expect(page.getByLabel("Producto de la línea 2")).toBeVisible();
    await expect(page.getByRole("region", { name: "Total estimado" })).toBeVisible();
    await expectResponsive(page);
  });

  test("detalle de un pedido con seña, con sus diálogos", async ({ page }) => {
    const { orderId, customerId } = await ensureDepositSmokeOrder();
    depositCustomerId = customerId;
    depositId = await createResponsiveDeposit(customerId);
    await loginAs(page, "owner");

    await page.goto(`/ventas/${orderId}`);
    await expect(page.getByRole("heading", { name: "Señas del cliente" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Aplicar al pedido la seña/ }).first(),
    ).toBeVisible();
    await expect(page.getByRole("table", { name: "Líneas del pedido" })).toBeVisible();
    await expectResponsive(page, { cardTables: true });

    const dialogs: Array<[RegExp | string, string]> = [
      ["Confirmar el pago", "Confirmar el pago"],
      ["Cancelar el pedido", "Cancelar el pedido"],
      ["Registrar seña", "Registrar una seña"],
      [/^Aplicar al pedido la seña/, "Aplicar la seña al pedido"],
      [/^Devolver parte de la seña/, "Devolver parte de la seña"],
    ];
    for (const [button, title] of dialogs) {
      await page.getByRole("button", { name: button }).first().click();
      await expect(page.getByRole("dialog", { name: title })).toBeVisible();
      await expectResponsive(page);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  });

  test("sin entrega y su diálogo de replanificar", async ({ page }) => {
    const { orderId } = await planSmokeDecantOrder();
    const code = await cancelSmokeDecantSale(orderId);
    await loginAs(page, "owner");

    await page.goto("/ventas/sin-entrega");
    const replan = page.getByRole("button", { name: `Replanificar ${code}` });
    await expect(replan).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await replan.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectResponsive(page);
  });

  test("caja cerrada y abierta, con su historial", async ({ page }) => {
    await ensureCashHistory();
    await loginAs(page, "manager");

    await page.goto("/caja");
    await expect(page.getByRole("heading", { name: "Caja cerrada" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Arqueos anteriores" })).toBeVisible();
    await expectResponsive(page, { cardTables: true });

    await recordCashOut((await openCashSession()).id);
    await page.goto("/caja");
    await expect(page.getByRole("heading", { name: "Caja abierta" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Movimientos de la caja abierta" })).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    const movement = page.getByRole("form", { name: "Registrar un movimiento" });
    await movement.getByRole("radio", { name: "Dólares" }).check();
    await expect(movement.getByLabel("Tipo de cambio (Gs. por dólar)")).toBeVisible();
    await expectResponsive(page);
  });

  test("el vendedor: lista, pedido nuevo, detalle y venta rápida", async ({ page }) => {
    const { orderId } = await ensureDepositSmokeOrder();
    await loginAs(page, "vendedor");

    await page.goto("/ventas");
    await expect(page.getByRole("table", { name: "Pedidos de venta" })).toBeVisible();
    await expectResponsive(page, { cardTables: true });

    await page.goto("/ventas/nueva");
    await expect(page.getByLabel("Producto de la línea 1")).toBeVisible();
    await expectResponsive(page);

    await page.goto(`/ventas/${orderId}`);
    await expect(page.getByRole("table", { name: "Líneas del pedido" })).toBeVisible();
    await expectResponsive(page, { cardTables: true });

    await page.goto("/ventas/rapida");
    await page.getByLabel("Buscar producto").fill("aventus");
    await page.getByRole("button", { name: /^Agregar Aventus.*AVENTUS-100\b/ }).click();
    await page.getByRole("radio", { name: "Tarjeta" }).check();
    await expectResponsive(page);
    await page.getByRole("button", { name: /^Cobrar Gs\./ }).click();
    await expect(page.getByRole("dialog", { name: "Confirmar la venta" })).toBeVisible();
    await expectResponsive(page);
  });
});

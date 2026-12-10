import { expect, test, type Page } from "@playwright/test";
import { apiAs, statusOfQuery } from "../helpers/api";
import { loginAs } from "../helpers/login";
import { drainSmokeSales, SMOKE_NOTE } from "../helpers/sales";

// El inicio como tablero por rol (WP-E15), contra los datos de muestra
// (scripts/dev/lib/sampleData.mjs: Baccarat Rouge 540 por debajo de su stock mínimo; Aventus sellado
// con stock). La venta que arma el vendedor por la API se anula al terminar (`drainSmokeSales`).

const LOW_STOCK_SKU = "BR540-70";
const SOLD_SKU = "AVENTUS-100";

/** Un pedido de un Aventus sellado, cobrado por el vendedor. Devuelve su código. */
async function collectSale(): Promise<string> {
  const seller = await apiAs("vendedor");
  const products = await seller.query("catalog.product.list", { limit: 100 });
  const variant = products.items
    .flatMap((product: { variants: Array<{ id: string; sku: string }> }) => product.variants)
    .find((item: { sku: string }) => item.sku === SOLD_SKU);
  const channels = await seller.query("sales.channel.list", undefined);
  const channel = channels.items.find((item: { code: string }) => item.code === "presencial");
  const order = await seller.mutation("sales.order.create", {
    channelId: channel.id,
    notes: SMOKE_NOTE,
    lines: [{ variantId: variant.id, qty: "1" }],
  });
  await seller.mutation("sales.order.transition", { id: order.id, toStatus: "awaiting_payment" });
  await seller.mutation("sales.order.confirm", { id: order.id });
  return order.code;
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("el inicio muestra a cada rol solo lo suyo (docs/security-spec.md §3, RN-VTA-13, RF-INV-11, WP-E15)", () => {
  test.afterEach(async () => {
    await drainSmokeSales();
  });

  test("el vendedor ve su venta en las últimas, sin margen ni stock, y la API se los niega", async ({
    page,
  }) => {
    const code = await collectSale();
    await loginAs(page, "vendedor");

    const recent = page.getByRole("region", { name: "Últimas ventas" });
    await expect(recent.getByRole("link", { name: new RegExp(code) })).toBeVisible();
    await expect(page.getByRole("region", { name: "Ventas de los últimos 7 días" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Pedidos esperando el pago/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Cobradas sin entrega/ })).toBeVisible();
    await expect(page.getByText(/Margen|del mes/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Stock bajo/ })).toHaveCount(0);
    await expectNoHorizontalScroll(page);

    const seller = await apiAs("vendedor");
    expect([
      await statusOfQuery(seller, "dashboard.margin", {}),
      await statusOfQuery(seller, "dashboard.inventory", {}),
    ]).toEqual([403, 404]);
  });

  test("el dueño ve además el margen y el stock bajo", async ({ page }) => {
    await collectSale();
    await loginAs(page, "owner");

    await expect(page.getByText("Margen bruto del mes")).toBeVisible();
    await expect(page.getByText("Ventas del mes")).toBeVisible();
    await expect(page.getByRole("link", { name: /Stock bajo/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "Variantes con stock bajo" })).toContainText(
      LOW_STOCK_SKU,
    );
    await expect(page.getByRole("link", { name: /Decants por preparar/ })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test("depósito ve las alertas de inventario y ninguna venta", async ({ page }) => {
    await loginAs(page, "deposito");

    await expect(page.getByRole("link", { name: /Stock bajo/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Cobradas sin entrega/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Últimas ventas" })).toHaveCount(0);
    await expectNoHorizontalScroll(page);

    const warehouse = await apiAs("deposito");
    expect([
      await statusOfQuery(warehouse, "dashboard.sales", {}),
      await statusOfQuery(warehouse, "dashboard.margin", {}),
    ]).toEqual([404, 404]);
  });
});

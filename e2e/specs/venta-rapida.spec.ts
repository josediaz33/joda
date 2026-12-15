import { expect, test, type Page, type Request } from "@playwright/test";
import { SAMPLE_CUSTOMER } from "../../scripts/dev/lib/sampleData.mjs";
import { apiAs } from "../helpers/api";
import { loginAs } from "../helpers/login";
import { goToSection, openMainNav } from "../helpers/navigation";
import { drainSalesWithNotes } from "../helpers/sales";

// Venta rápida de mostrador (WP-E16): una pantalla que crea el pedido, reserva y confirma el pago
// (RN-VTA-02, RN-VTA-07). El humo corta la respuesta de la creación y de la confirmación DESPUÉS de
// que el servidor las aplicó, que es el caso que duplicaría una venta o un cobro, y comprueba por la
// API que quedó un solo pedido, cobrado una vez. Lo que vende se anula al terminar (saldo neto cero).

const CUSTOMER_LABEL = `${SAMPLE_CUSTOMER.fullName} · ${SAMPLE_CUSTOMER.docType} ${SAMPLE_CUSTOMER.docNumber}`;
const created: string[] = [];

/** El servidor procesa el pedido, pero el navegador no recibe la respuesta. Solo la primera vez. */
async function loseResponseOnce(
  page: Page,
  procedure: string,
  onRequest?: (sent: Request) => void,
) {
  await page.route(
    `**/trpc/${procedure}**`,
    async (route) => {
      onRequest?.(route.request());
      expect((await route.fetch()).ok()).toBe(true);
      await route.abort("failed");
    },
    { times: 1 },
  );
}

/** Sin scroll horizontal de página y, en el celular, botones de 44 px o más (docs/frontend-spec.md §7). */
async function expectResponsive(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  if ((page.viewportSize()?.width ?? 1280) >= 640) return;
  for (const control of await page.locator("main button:visible, main input[type=search]").all()) {
    expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
}

test.describe("el vendedor vende en el mostrador desde una sola pantalla (RF-VTA-01…06, RN-VTA-02, WP-E16)", () => {
  test.afterEach(async () => {
    await drainSalesWithNotes(created.splice(0));
  });

  test("cobra una vez aunque se pierdan las respuestas de crear y de confirmar", async ({
    page,
  }) => {
    await loginAs(page, "vendedor");
    await goToSection(page, "Venta rápida");
    await expect(page.getByRole("heading", { name: "Venta rápida", level: 1 })).toBeVisible();

    await page.getByLabel("Buscar producto").fill("aventus");
    await page.getByRole("button", { name: /^Agregar Aventus.*AVENTUS-100$/ }).click();
    await page.getByLabel("Buscar cliente (opcional)").fill(SAMPLE_CUSTOMER.docNumber);
    const option = page.getByRole("button", { name: `Elegir a ${CUSTOMER_LABEL}` });
    await expect(option).toBeVisible();
    // Antes de elegirlo: el buscador y sus resultados desaparecen al elegir.
    await expectResponsive(page);
    await option.click();
    await page.getByRole("radio", { name: "Tarjeta" }).check();
    await expectResponsive(page);

    await page.getByRole("button", { name: /^Cobrar Gs\./ }).click();
    const dialog = page.getByRole("dialog", { name: "Confirmar la venta" });
    await expect(dialog).toContainText(CUSTOMER_LABEL);

    let notes = "";
    await loseResponseOnce(page, "sales.order.create", (sent) => {
      notes = /Venta rápida · ref [0-9a-f]{12}/.exec(sent.postData() ?? "")?.[0] ?? "";
      created.push(notes);
    });
    await dialog.getByRole("button", { name: "Confirmar el cobro" }).dblclick();

    const unfinished = page.getByRole("heading", { name: "La venta quedó sin terminar" });
    await expect(unfinished).toBeVisible();
    await expectResponsive(page);

    // El reintento encuentra el pedido que ya se creó, lo reserva y confirma; se pierde esa respuesta.
    await loseResponseOnce(page, "sales.order.confirm");
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(unfinished).toBeVisible();
    await expect(page.getByRole("link", { name: /^Abrir el pedido VTA-/ })).toBeVisible();

    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("heading", { name: "Venta cobrada" })).toBeVisible();
    await expect(page.getByText("Venta rápida · medio de pago: Tarjeta")).toBeVisible();
    await expectResponsive(page);

    expect(notes).not.toBe("");
    const vendedor = await apiAs("vendedor");
    const list: {
      items: Array<{ notes: string | null; status: string; transitions: { toStatus: string }[] }>;
    } = await vendedor.query("sales.order.list", { limit: 100 });
    const mine = list.items.filter((order) => order.notes === notes);
    expect(mine.map((order) => order.status)).toEqual(["paid"]);
    expect(mine[0]!.transitions.filter((item) => item.toStatus === "paid")).toHaveLength(1);

    await page.getByRole("button", { name: "Nueva venta" }).click();
    await expect(page.getByText("Todavía no agregaste productos.")).toBeVisible();
  });

  test("con dos pestañas, lo cobrado en una no vuelve a quedar para cobrar en la otra", async ({
    page,
  }) => {
    page.context().on("request", (sent) => {
      if (!sent.url().includes("/trpc/sales.order.create")) return;
      created.push(/Venta rápida · ref [0-9a-f]{12}/.exec(sent.postData() ?? "")?.[0] ?? "");
    });
    await loginAs(page, "vendedor");
    await page.goto("/ventas/rapida");
    const other = await page.context().newPage();
    await other.goto("/ventas/rapida");

    async function load(tab: Page) {
      await tab.getByLabel("Buscar producto").fill("aventus");
      await tab.getByRole("button", { name: /^Agregar Aventus.*AVENTUS-100$/ }).click();
      await tab.getByRole("radio", { name: "Tarjeta" }).check();
    }
    async function charge(tab: Page) {
      await tab.getByRole("button", { name: /^Cobrar Gs\./ }).click();
      await tab.getByRole("button", { name: "Confirmar el cobro" }).click();
      await expect(tab.getByRole("heading", { name: "Venta cobrada" })).toBeVisible();
    }
    async function expectNothingToCharge(tab: Page) {
      await expect(tab.getByText("Todavía no agregaste productos.")).toBeVisible();
      await expect(tab.getByRole("button", { name: "Cobrar", exact: true })).toBeVisible();
      await expect(tab.getByRole("radio", { name: "Tarjeta" })).not.toBeChecked();
    }

    // Cobra esta pestaña y la otra pasa a una venta nueva.
    await load(page);
    await charge(page);
    await other.getByRole("button", { name: "Nueva venta" }).click();
    await expectNothingToCharge(page);

    // Esta tiene un carrito sin confirmar mientras la otra cobra.
    await load(page);
    await load(other);
    await charge(other);
    await other.getByRole("button", { name: "Nueva venta" }).click();
    await expectNothingToCharge(page);
    await expect(page.getByRole("alert")).toContainText("Vaciamos lo que tenías armado");

    expect(created).toHaveLength(2);
  });

  test("un cliente de nombre larguísimo no ensancha la página", async ({ page }) => {
    await loginAs(page, "vendedor");
    // La muestra no tiene uno así y no hay alta de clientes por la API: se responde la búsqueda.
    const customer = {
      id: "55555555-5555-4555-a555-555555555555",
      fullName: "Maximiliano".repeat(8),
      docType: "CI",
      docNumber: "1234567",
    };
    await page.route("**/trpc/sales.customer.search**", (route) =>
      route.fulfill({ json: [{ result: { data: { items: [customer] } } }] }),
    );
    await page.goto("/ventas/rapida");
    await page.getByLabel("Buscar producto").fill("aventus");
    await page.getByRole("button", { name: /^Agregar Aventus.*AVENTUS-100$/ }).click();

    await page.getByLabel("Buscar cliente (opcional)").fill("max");
    const option = page.getByRole("button", { name: /^Elegir a Maximiliano/ });
    await expect(option).toBeVisible();
    await expectResponsive(page);
    await option.click();
    await expectResponsive(page);
    await page.getByRole("radio", { name: "Otro" }).check();
    await page.getByRole("button", { name: /^Cobrar Gs\./ }).click();
    const dialog = page.getByRole("dialog", { name: "Confirmar la venta" });
    expect(
      await dialog.evaluate((element) => element.scrollWidth - element.clientWidth),
    ).toBeLessThanOrEqual(0);
    await dialog.getByRole("button", { name: "Volver" }).click();
  });

  test("quien no puede vender no ve la entrada ni entra por la dirección", async ({ page }) => {
    await loginAs(page, "deposito");
    const nav = await openMainNav(page);
    await expect(nav.getByRole("link", { name: "Venta rápida" })).toHaveCount(0);

    await page.goto("/ventas/rapida");
    await expect(page).toHaveURL(/\/$/);
  });
});

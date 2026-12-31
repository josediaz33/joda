import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Pedido por pasos (WP-S21, ADR-027) sobre el export estático: avanzar, volver, «atrás» del
// navegador, errores, que el mensaje de WhatsApp no cambie y que los datos no se guarden.

const NAME = "Ana Benítez";
const step = (page: Page, name: string) => page.getByRole("heading", { level: 2, name });
const next = (page: Page, name: string) => page.getByRole("button", { name }).click();

async function openCheckout(page: Page) {
  // WhatsApp no se abre de verdad: se guarda el enlace para leer el mensaje.
  await page.addInitScript(() => {
    window.open = (url) => {
      (window as unknown as { opened: string }).opened = String(url);
      return null;
    };
  });
  await page.goto("/catalogo");
  // Hay decants «Consultar precio» sin botón de agregar (WP-S22): la primera tarjeta que se puede agregar.
  const add = page
    .locator("article.product-card")
    .filter({ has: page.locator("button.card-add") })
    .first()
    .locator("button.card-add");
  // Antes de hidratar el clic se pierde: se repite hasta que la tarjeta confirma.
  await expect(async () => {
    await add.click();
    await expect(add).toContainText("Agregado", { timeout: 1000 });
  }).toPass();
  // El paso por la bolsa ya lo cubre el humo.
  await page.goto("/pedido");
  await expect(step(page, "Entrega")).toBeVisible();
}

async function fillDelivery(page: Page) {
  await page.getByLabel("Nombre y apellido").fill(NAME);
  await page.getByLabel("Teléfono (WhatsApp)").fill("0981 123 456");
  await page.getByRole("radio", { name: "Delivery" }).check();
  await page.getByRole("radio", { name: "Encarnación" }).check();
}

async function fillPayment(page: Page) {
  await page.getByRole("radio", { name: "Transferencia bancaria" }).check();
  await page.getByLabel("Notas (opcional)").fill("Después de las 16.");
}

async function expectNoSeriousViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(
    violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => ({ rule: v.id, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")) })),
  ).toEqual([]);
}

test.describe("el pedido avanza por pasos sin perder datos (WP-S21)", () => {
  test("valida al avanzar, con el error junto al campo y sin violaciones de axe", async ({
    page,
  }) => {
    await openCheckout(page);
    await next(page, "Continuar al pago");
    await expect(step(page, "Entrega")).toBeVisible();
    await expect(page.locator("#error-name")).toHaveText("Escribí tu nombre y apellido.");
    await expect(page.getByLabel("Nombre y apellido")).toBeFocused();
    // Ni la barra fija del celular puede tapar el campo con el error.
    await expect(page.getByLabel("Nombre y apellido")).toBeInViewport({ ratio: 1 });
    const covered = await page.getByLabel("Nombre y apellido").evaluate((field) => {
      const box = field.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.bottom - 4) !== field;
    });
    expect(covered).toBe(false);
    await expectNoSeriousViolations(page);

    await fillDelivery(page);
    await expect(page.locator("#error-name")).toHaveCount(0);
    await next(page, "Continuar al pago");
    await expect(step(page, "Pago")).toBeFocused();
    await next(page, "Revisar pedido");
    await expect(page.locator("#error-payment")).toHaveText("Elegí cómo vas a pagar.");
    await expectNoSeriousViolations(page);

    await fillPayment(page);
    await next(page, "Revisar pedido");
    await expect(step(page, "Revisar y enviar")).toBeFocused();
    await expectNoSeriousViolations(page);
  });

  test("«atrás» del navegador, «Volver» y «Editar» vuelven de a un paso con los datos puestos", async ({
    page,
  }) => {
    await openCheckout(page);
    await fillDelivery(page);
    await next(page, "Continuar al pago");
    await fillPayment(page);
    await next(page, "Revisar pedido");
    await expect(step(page, "Revisar y enviar")).toBeVisible();

    await page.goBack();
    await expect(step(page, "Pago")).toBeFocused();
    await expect(page.getByLabel("Notas (opcional)")).toHaveValue("Después de las 16.");
    await page.goBack();
    await expect(step(page, "Entrega")).toBeFocused();
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue(NAME);
    await expect(page).toHaveURL(/\/pedido$/);
    await page.goForward();
    await expect(step(page, "Pago")).toBeVisible();

    await page.getByRole("button", { name: "Volver" }).click();
    await expect(step(page, "Entrega")).toBeVisible();
    await next(page, "Continuar al pago");
    await next(page, "Revisar pedido");
    await page.getByRole("button", { name: "Editar entrega" }).click();
    await expect(step(page, "Entrega")).toBeVisible();
    await next(page, "Continuar al pago");
    await next(page, "Revisar pedido");
    await page.getByRole("button", { name: "Editar pago" }).click();
    await expect(step(page, "Pago")).toBeVisible();
  });

  test("el mensaje de WhatsApp lleva lo cargado, con el formato de siempre", async ({ page }) => {
    await openCheckout(page);
    await fillDelivery(page);
    await next(page, "Continuar al pago");
    await fillPayment(page);
    await next(page, "Revisar pedido");
    await next(page, "Enviar pedido por WhatsApp");
    await expect(page).toHaveURL(/\/pedido\/confirmacion$/);
    // Confirmación (WP-S30): tres pasos numerados y botones del mismo ancho.
    await expect(page.locator(".next-step-number")).toHaveText(["1", "2", "3"]);
    const widths = await page
      .locator(".confirmation-actions .button")
      .evaluateAll((all) => all.map((node) => Math.round(node.getBoundingClientRect().width)));
    expect(widths).toHaveLength(3);
    expect(new Set(widths).size).toBe(1);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((violation) => violation.impact !== "minor")).toEqual([]);

    const url = await page.evaluate(() => (window as unknown as { opened: string }).opened);
    expect(url).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    const message = new URL(url).searchParams.get("text") ?? "";
    expect(message).toMatch(/^\*Pedido para JODA Parfums\*\n\n\*Productos\*\n1\. /);
    expect(message).toContain(
      ["El total no incluye el costo de envío; lo confirmamos por este chat."].join("\n"),
    );
    expect(message).toContain(
      [
        "*Mis datos*",
        `Nombre: ${NAME}`,
        "Teléfono: +595981123456",
        "Entrega: Delivery · Zona: Encarnación",
        "Pago: Transferencia bancaria",
        "Los datos para transferir se envían por WhatsApp al confirmar el pedido.",
        "",
        "*Notas*",
        "Después de las 16.",
        "",
        "Entiendo que el pedido se confirma por WhatsApp y que no hay stock reservado hasta que lo confirmen.",
      ].join("\n"),
    );
  });

  test("los datos no van a la URL ni al navegador, y recargar vuelve al primer paso", async ({
    page,
  }) => {
    await openCheckout(page);
    await fillDelivery(page);
    await next(page, "Continuar al pago");
    await fillPayment(page);
    const stored = await page.evaluate(() =>
      JSON.stringify([location.href, history.state, { ...localStorage }, { ...sessionStorage }]),
    );
    expect(stored).not.toContain(NAME);
    expect(stored).not.toContain("123 456");
    expect(stored).not.toContain("123456");
    expect(stored).not.toContain("16.");

    await page.reload();
    await expect(step(page, "Entrega")).toBeVisible();
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue("");
    // Sin entradas de más: un solo «atrás» sale del pedido.
    await page.goBack();
    await expect(page).toHaveURL(/\/catalogo$/);
  });

  test("«Saltar al contenido» no desordena «Volver» ni «Editar»", async ({ page }) => {
    await openCheckout(page);
    await fillDelivery(page);
    await next(page, "Continuar al pago");
    const skip = page.getByRole("link", { name: "Saltar al contenido" });
    await skip.focus();
    await skip.press("Enter");
    await expect(page.locator("#main")).toBeFocused();
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(step(page, "Entrega")).toBeVisible();

    await next(page, "Continuar al pago");
    await fillPayment(page);
    await next(page, "Revisar pedido");
    await skip.focus();
    await skip.press("Enter");
    await page.getByRole("button", { name: "Editar entrega" }).click();
    await expect(step(page, "Entrega")).toBeVisible();
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue(NAME);
  });

  test("dos activaciones seguidas de «Volver» retroceden un solo paso", async ({ page }) => {
    await openCheckout(page);
    await fillDelivery(page);
    await next(page, "Continuar al pago");
    await page.getByRole("button", { name: "Volver" }).dblclick();
    await expect(step(page, "Entrega")).toBeVisible();

    await next(page, "Continuar al pago");
    // Sin «detail»: dos activaciones antes de que el navegador llegue a la entrada anterior.
    await page.getByRole("button", { name: "Volver" }).evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(step(page, "Entrega")).toBeVisible();
    await expect(page).toHaveURL(/\/pedido$/);
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue(NAME);
  });

  test("un doble clic en «Continuar» no dispara la validación del paso siguiente", async ({
    page,
  }) => {
    await openCheckout(page);
    await fillDelivery(page);
    await page.getByRole("button", { name: "Continuar al pago" }).dblclick();
    await expect(step(page, "Pago")).toBeVisible();
    await expect(page.locator("#error-payment")).toHaveCount(0);
  });

  test("en el celular el resumen se pliega con el total a la vista y el botón queda abajo", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "Solo en el celular: en escritorio el resumen está siempre abierto.");
    await openCheckout(page);
    const toggle = page.getByRole("button", { name: /Tu pedido/ });
    await expect(toggle).toContainText("Gs.");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("button", { name: "Editar mi bolsa" })).toBeHidden();
    await toggle.click();
    await expect(page.getByRole("button", { name: "Editar mi bolsa" })).toBeVisible();
    await expect(page.locator(".summary-photo").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Continuar al pago" })).toBeInViewport();
    await toggle.click();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.locator(".checkout-bar-total")).toContainText("Gs.");
    await expect(page.locator(".checkout-bar-total")).toBeInViewport();
  });
});

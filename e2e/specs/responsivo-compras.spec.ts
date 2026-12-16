import { expect, test, type Page } from "@playwright/test";
import { apiAs } from "../helpers/api";
import { loginAs, submitPassword } from "../helpers/login";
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
import { expectResponsive } from "../helpers/responsive";

// Pasada responsiva de compras, recepción, sourcing, usuarios, roles, contabilidad e ingreso, con sus
// diálogos (WP-E17c, docs/frontend-spec.md §3.4 y §7). Corre en los dos proyectos: en el celular
// (360 px) verifica objetivos de 44 px y tarjetas; en escritorio, que la tabla siga siendo tabla.
// Todo lo que crea lleva el prefijo «E2E-» y se cierra al terminar (como compras.spec.ts). La
// contabilización NO se ejecuta (crea lotes y un asiento para siempre): la vista de una recepción
// ya cerrada se comprueba con un borrador cancelado, que usa la misma tabla (`ReceiptLines`).

test.afterEach(async () => {
  await cancelSmokeReceiptDrafts();
  await closeSmokeOrders();
  await removeSmokeScenarios();
});

async function closeDialog(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test.describe("las pantallas de ingreso se usan de 360 px a escritorio (WP-E17c)", () => {
  test("ingreso, verificación y inscripción del segundo factor", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Ingresar", level: 1 })).toBeVisible();
    await expectResponsive(page);

    await submitPassword(page, "owner");
    await expect(page.getByRole("heading", { name: "Verificar segundo factor" })).toBeVisible();
    await expectResponsive(page);

    // La inscripción se mira con una sesión que la API responde como «sin segundo factor»: el humo
    // no tiene un usuario así (todos están inscriptos) y no se les toca el factor.
    await page.route("**/trpc/auth.session.current*", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const patch = (item: { result?: { data?: { profile?: { mfaStatus: string } } } }) => {
        if (item.result?.data?.profile) item.result.data.profile.mfaStatus = "pending_enrollment";
      };
      if (Array.isArray(body)) body.forEach(patch);
      else patch(body);
      await route.fulfill({ response, json: body });
    });
    await page.route("**/trpc/auth.mfa.enroll*", (route) =>
      route.fulfill({
        json: {
          result: {
            data: {
              secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
              otpauthUri: "otpauth://totp/JODA:humo?secret=JBSWY3DPEHPK3PXP",
            },
          },
        },
      }),
    );
    await page.goto("/inscribir-mfa");
    await expect(page.getByRole("heading", { name: "Inscribir segundo factor" })).toBeVisible();
    await expectResponsive(page);
    await page.getByRole("button", { name: "Generar clave de inscripción" }).click();
    await expect(page.getByLabel("Código de 6 dígitos")).toBeVisible();
    await expectResponsive(page);
  });
});

test.describe("compras y recepción se usan de 360 px a escritorio (WP-E17c)", () => {
  test("lista, orden y recepciones del dueño, con sus diálogos", async ({ page }) => {
    const code = uniqueCode("OC");
    const orderId = await createDraftOrder(code);
    const sample = await sampleOrder();
    const receiptCode = uniqueCode("REC");
    await createSmokeReceiptDraft(receiptCode);
    await loginAs(page, "owner");

    await page.goto("/compras");
    await expect(page.getByRole("link", { name: SAMPLE_ORDER_CODE })).toBeVisible();
    await expectResponsive(page, { cardTables: true });

    await page.goto(`/compras/${orderId}`);
    await expect(page.getByRole("heading", { name: `Orden ${code}`, level: 1 })).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await page.getByRole("button", { name: "Cancelar orden" }).click();
    await expect(
      page.getByRole("dialog", { name: new RegExp(`^Cancelar orden: ${code}`) }),
    ).toBeVisible();
    await expectResponsive(page);
    await closeDialog(page);

    // El borrador de recepción: costo puesto en vivo, con y sin gastos manuales, y su confirmación.
    await page.goto(`/compras/${sample.id}`);
    await expect(page.getByRole("heading", { name: `Orden ${SAMPLE_ORDER_CODE}` })).toBeVisible();
    await page.getByRole("link", { name: receiptCode }).click();
    await expect(
      page.getByRole("heading", { name: `Recepción ${receiptCode}`, level: 1 }),
    ).toBeVisible();
    await page.getByLabel(/Tipo de cambio real/).fill("7300");
    await page.getByLabel(/^Flete \(/).fill("350");
    await expect(page.getByText(/Costo puesto total:/)).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await page.getByLabel("Prorrateo").selectOption("manual");
    await expect(page.getByLabel(/^Gastos de la línea /).first()).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await page.getByLabel("Prorrateo").selectOption("by_value");
    await page.getByRole("button", { name: "Revisar y contabilizar" }).click();
    await expect(page.getByRole("dialog", { name: /^Contabilizar la recepción/ })).toBeVisible();
    await expectResponsive(page);
    await closeDialog(page);
  });

  test("recepción ya cerrada (misma tabla que la contabilizada)", async ({ page }) => {
    const code = uniqueCode("REC");
    await createSmokeReceiptDraft(code);
    await cancelSmokeReceiptDrafts();
    const sample = await sampleOrder();
    await loginAs(page, "owner");

    await page.goto(`/compras/${sample.id}`);
    await page.getByRole("link", { name: code }).click();
    await expect(page.getByRole("heading", { name: `Recepción ${code}`, level: 1 })).toBeVisible();
    await expect(page.getByRole("table", { name: "Líneas de la recepción" })).toBeVisible();
    await expectResponsive(page, { cardTables: true });
  });

  test("recepción del depósito, con el diálogo de cancelar un borrador", async ({ page }) => {
    await createSmokeReceiptDraft(uniqueCode("REC"));
    await loginAs(page, "deposito");

    await page.goto("/recepcion");
    await page.getByLabel("Código de la orden").fill(SAMPLE_ORDER_CODE);
    await page.getByRole("button", { name: "Buscar orden" }).click();
    await expect(page.getByRole("table", { name: "Líneas a recibir" })).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await page
      .getByRole("button", { name: /^Cancelar borrador/ })
      .first()
      .click();
    await expect(page.getByRole("dialog", { name: /^Cancelar el borrador/ })).toBeVisible();
    await expectResponsive(page);
  });

  test("sourcing: líneas, escenario guardado y diálogo de conversión", async ({ page }) => {
    const name = uniqueCode("ESC");
    const sample = await sampleOrder();
    const variantId = sample.lines[0]!.variantId;
    await loginAs(page, "owner");

    await page.goto("/sourcing");
    await expect(
      page.getByRole("heading", { name: "Escenarios de compra", level: 1 }),
    ).toBeVisible();
    await page.getByLabel("Nombre del escenario").fill(name);
    await page.getByLabel("Flete total").fill("2000");
    await page.getByLabel("Id de variante").fill(variantId);
    await page.getByLabel("Etiqueta (A/B)").fill("A");
    await page.getByLabel("Precio proveedor (centavos)").fill("30000");
    await page.getByLabel("Precio de venta (Gs.) proyectado").fill("3500000");
    await page.getByRole("button", { name: "Agregar línea" }).click();
    await page.getByLabel("Id de variante").nth(1).fill(variantId);
    await page.getByLabel("Etiqueta (A/B)").nth(1).fill("B");
    await page.getByLabel("Precio proveedor (centavos)").nth(1).fill("28000");
    await page.getByLabel("Precio de venta (Gs.) proyectado").nth(1).fill("3500000");
    await expect(page.getByRole("button", { name: "Guardar escenario" })).toBeEnabled();
    await expectResponsive(page, { cardTables: true });
    await page.getByLabel("Método de prorrateo").selectOption("manual");
    await expect(page.getByLabel("Flete manual (centavos)").first()).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await page.getByLabel("Método de prorrateo").selectOption("by_volume");
    await expect(page.getByLabel("Volumen").first()).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await page.getByLabel("Método de prorrateo").selectOption("by_value");

    const saved = page.waitForResponse(
      (response) =>
        response.url().includes("/trpc/market.sourcing.create") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Guardar escenario" }).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByText("Escenario guardado.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name, exact: true }).click();
    await expect(
      page.getByRole("table", { name: new RegExp(`${name}: proyección guardada`) }),
    ).toBeVisible();
    await expectResponsive(page, { cardTables: true });
    await page.getByRole("button", { name: "Convertir en orden", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: /^Convertir/ })).toBeVisible();
    await expectResponsive(page);
  });
});

test.describe("usuarios, roles y contabilidad se usan de 360 px a escritorio (WP-E17c)", () => {
  test("usuarios, roles y contabilidad del dueño", async ({ page }) => {
    await loginAs(page, "owner");

    await page.goto("/usuarios");
    await expect(page.getByRole("table", { name: "Usuarios del personal" })).toBeVisible();
    await expectResponsive(page, { cardTables: true });

    await page.goto("/roles");
    await expect(page.getByRole("heading", { name: "Nuevo rol personalizado" })).toBeVisible();
    await page.locator("details > summary").first().click();
    await expectResponsive(page);

    await page.goto("/contabilidad");
    await expect(page.getByRole("heading", { name: "Contabilidad", level: 1 })).toBeVisible();
    await expectResponsive(page);
  });

  test("editar un rol personalizado", async ({ page }) => {
    const owner = await apiAs("owner");
    const code = `e2e_resp_${Date.now()}`;
    const role: { id: string } = await owner.mutation("settings.role.create", {
      code,
      name: `E2E responsivo ${code}`,
      permissions: ["catalog.product:read"],
    });
    try {
      await loginAs(page, "owner");
      await page.goto("/roles");
      await page.getByRole("button", { name: `Editar el rol E2E responsivo ${code}` }).click();
      await expect(page.getByRole("button", { name: "Guardar rol" })).toBeVisible();
      await expectResponsive(page);
    } finally {
      await owner.mutation("settings.role.remove", { id: role.id });
    }
  });
});

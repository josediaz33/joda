import { expect, test } from "@playwright/test";
import { apiAs, statusOfQuery } from "../helpers/api";
import {
  drainSmokeDecantOrders,
  orderRef,
  planSmokeDecantOrder,
  restoreSmokeBulk,
} from "../helpers/decants";
import { loginAs } from "../helpers/login";

// Módulo fraccionamiento del admin (RF-FRA-06, WP-E07), contra los datos de muestra
// (scripts/dev/lib/sampleData.mjs: el frasco de Layton abierto y un pedido borrador para
// colgarle órdenes). La orden se planifica POR LA API (regla 5 de e2e/helpers/login.ts) y
// se identifica en pantalla por su referencia corta, así que el spec convive con cualquier
// otra orden de la cola. Al terminar cada corrida se cierra lo que haya quedado y se repone el granel.
test.describe("el de depósito lleva una orden de fraccionamiento de la cola al resultado (RF-FRA-06, RN-FRA-03, WP-E07)", () => {
  // Tras CADA corrida (también con --repeat-each): cierra lo que haya quedado y repone el granel
  // consumido con un ajuste, así el frasco de la muestra no se agota.
  test.afterEach(async () => {
    // Si fallan las dos cosas, se informan las dos (la reposición no tapa el error del barrido).
    const failures: string[] = [];
    for (const cleanup of [drainSmokeDecantOrders, restoreSmokeBulk]) {
      try {
        await cleanup();
      } catch (error) {
        failures.push(String(error));
      }
    }
    if (failures.length > 0) throw new Error(failures.join(" | "));
  });

  test("ve la cola, inicia la orden, la ejecuta con la merma real que escribe y desaparece de la cola", async ({
    page,
  }) => {
    const { orderId } = await planSmokeDecantOrder();
    const ref = orderRef(orderId);
    await loginAs(page, "deposito");

    await page
      .getByRole("navigation", { name: "Principal" })
      .getByRole("link", { name: "Fraccionamiento" })
      .click();
    await expect(page.getByRole("heading", { name: "Fraccionamiento", level: 1 })).toBeVisible();
    const row = page.getByRole("listitem").filter({ hasText: ref });
    await expect(row).toContainText("Pendiente");
    await expect(row).toContainText("1 × 5 ml");

    // Iniciar: se espera la respuesta antes de seguir (regla 3).
    const started = page.waitForResponse(
      (response) =>
        response.url().includes("/trpc/inventory.decant.start") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: `Iniciar orden ${ref}` }).click();
    expect((await started).ok()).toBe(true);
    await expect(row).toContainText("En curso");

    // Ejecutar: el campo de la merma real empieza vacío y la esperada es solo una pista.
    await page.getByRole("button", { name: `Ejecutar orden ${ref}` }).click();
    const dialog = page.getByRole("dialog", { name: `Ejecutar orden ${ref}` });
    const waste = dialog.getByLabel("Merma real (ml)");
    await expect(waste).toHaveValue("");
    await expect(dialog).toContainText("Merma esperada: 0,1 ml");

    // Sin escribir la merma real no se ejecuta.
    await dialog.getByRole("button", { name: "Ejecutar orden" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Indicá la merma real");

    await waste.fill("0,15");
    const executed = page.waitForResponse(
      (response) =>
        response.url().includes("/trpc/inventory.decant.execute") &&
        response.request().method() === "POST",
    );
    await dialog.getByRole("button", { name: "Ejecutar orden" }).click();
    expect((await executed).ok()).toBe(true);

    const result = page.getByRole("dialog", { name: `Orden ${ref} ejecutada` });
    await expect(result).toContainText("Se descontaron 5 ml de líquido y 0,15 ml de merma real");
    await expect(result).toContainText("Costo del decant");
    await result.getByRole("button", { name: "Cerrar" }).first().click();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row).toHaveCount(0);
  });
});

// RF-SEG-02 (docs/security-spec.md §2.1): sin inventory.stock:read no hay módulo, y la API
// lo confirma con un 404 (docs/api-conventions.md §4.3).
test.describe("quien no puede leer el stock no ve el fraccionamiento (RF-SEG-02, WP-E07)", () => {
  test("el vendedor no tiene el enlace, la URL directa lo devuelve al inicio y la API responde 404", async ({
    page,
  }) => {
    await loginAs(page, "vendedor");
    await expect(
      page
        .getByRole("navigation", { name: "Principal" })
        .getByRole("link", { name: "Fraccionamiento" }),
    ).toHaveCount(0);

    await page.goto("/fraccionamiento");

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: /^Buen día/ })).toBeVisible();
    expect(await statusOfQuery(await apiAs("vendedor"), "inventory.decant.list", {})).toBe(404);
  });
});

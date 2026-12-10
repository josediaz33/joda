import { expect, test, type Page } from "@playwright/test";
import { apiAs, statusOfQuery } from "../helpers/api";
import { loginAs } from "../helpers/login";
import { devUser } from "../helpers/roles";

// Usuarios y roles del personal (RF-SEG-03, RF-SEG-06, WP-C24), contra los usuarios de desarrollo
// (scripts/dev/lib/devUsers.mjs).
//
// RE-EJECUTABLE POR DISEÑO: el único dato que se crea es un rol personalizado con el prefijo
// «e2e_» y un sufijo único, que el mismo spec borra. No se cambian los roles ni el estado de los
// usuarios de desarrollo: los demás specs entran con ellos. Quitar roles, desactivar y la regla
// del último dueño los cubren las pruebas de integración de la API (settings.integration.test.ts y
// lastOwner.integration.test.ts) y las de componente del admin.

const E2E_ROLE_PREFIX = "e2e_";

function nav(page: Page, name: string) {
  return page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name });
}

/** Espera la respuesta de una mutación (regla 3 de e2e/helpers/login.ts). */
function mutation(page: Page, procedure: string) {
  return page.waitForResponse(
    (response) =>
      response.url().includes(`/trpc/${procedure}`) && response.request().method() === "POST",
  );
}

/** Borra los roles que un intento anterior del spec haya dejado (si falló antes de borrarlos). */
async function removeLeftoverRoles() {
  const owner = await apiAs("owner");
  const { items } = await owner.query("settings.role.list", undefined);
  for (const role of items as { id: string; code: string }[]) {
    if (role.code.startsWith(E2E_ROLE_PREFIX)) {
      await owner.mutation("settings.role.remove", { id: role.id });
    }
  }
}

test.describe("usuarios y roles del personal (RF-SEG-03, WP-C24)", () => {
  test.afterEach(removeLeftoverRoles);

  test("el dueño ve al personal con sus roles", async ({ page }) => {
    await loginAs(page, "owner");

    await nav(page, "Usuarios").click();

    await expect(page.getByRole("heading", { name: "Usuarios", level: 1 })).toBeVisible();
    const table = page.getByRole("table", { name: "Usuarios del personal" });
    const seller = table.getByRole("row").filter({ hasText: devUser("vendedor").fullName });
    await expect(seller).toContainText("Vendedor");
    await expect(seller.getByRole("button", { name: "Desactivar" })).toBeVisible();
    // Nadie se desactiva a sí mismo (decisión provisional de WP-C24).
    const self = table.getByRole("row").filter({ hasText: devUser("owner").fullName });
    await expect(self.getByRole("button", { name: "Desactivar" })).toHaveCount(0);
  });

  test("el dueño crea un rol personalizado con su par de lectura y lo borra", async ({ page }) => {
    const code = `${E2E_ROLE_PREFIX}${Date.now()}`;
    await loginAs(page, "owner");
    await nav(page, "Roles").click();
    await expect(page.getByRole("heading", { name: "Nuevo rol personalizado" })).toBeVisible();

    const form = page.locator("form").filter({ has: page.getByLabel("Código *") });
    await form.getByLabel("Código *").fill(code);
    await form.getByLabel("Nombre *").fill(`Rol ${code}`);
    await form.getByRole("checkbox", { name: /\(market\.supplier:write\)/ }).check();
    // Sin la lectura de su par, el formulario avisa y no deja enviar.
    await expect(form.getByText(/lo exige/)).toBeVisible();
    await expect(form.getByRole("button", { name: "Crear rol" })).toBeDisabled();
    await form.getByRole("checkbox", { name: /\(market\.supplier:read\)/ }).check();
    const created = mutation(page, "settings.role.create");
    await form.getByRole("button", { name: "Crear rol" }).click();
    await created;
    await expect(page.getByRole("status")).toContainText(`Se creó el rol Rol ${code}.`);

    page.once("dialog", (dialog) => void dialog.accept());
    const removed = mutation(page, "settings.role.remove");
    await page.getByRole("button", { name: `Borrar el rol Rol ${code}` }).click();
    await removed;
    await expect(page.getByRole("status")).toContainText(`Se borró el rol Rol ${code}.`);
  });

  test("la API rechaza un rol con una escritura sin su lectura (docs/security-spec.md §3.1)", async () => {
    const owner = await apiAs("owner");

    const outcome = await owner
      .mutation("settings.role.create", {
        code: `${E2E_ROLE_PREFIX}${Date.now()}`,
        name: "Sin lectura",
        permissions: ["market.supplier:write"],
      })
      .then(
        () => null,
        (error: { status?: number }) => error.status,
      );

    expect(outcome).toBe(400);
  });

  test("el vendedor no llega a usuarios ni por URL ni por la API", async ({ page }) => {
    await loginAs(page, "vendedor");

    await page.goto("/usuarios");
    await expect(page).toHaveURL(/\/$/);

    const vendedor = await apiAs("vendedor");
    expect(await statusOfQuery(vendedor, "settings.user.list", {})).toBe(404);
  });
});

import { expect, test } from "@playwright/test";
import { apiAs } from "../helpers/api";
import { archiveSmokeProducts, createSmokeDraftProduct, findProductRow } from "../helpers/catalog";
import { expectFocusedAndVisible } from "../helpers/focus";
import { loginAs } from "../helpers/login";

// WP-M17 · el foco de las acciones del admin, en un navegador real (docs/frontend-spec.md §10,
// regla «foco visible siempre»). Las pantallas de categorías y de catálogo devuelven el foco
// tras una acción (el botón se deshabilita, o desaparece, al releer la lista); las pruebas de
// jsdom no evalúan CSS ni el orden real de los renders y de las notificaciones de React Query,
// así que el arreglo solo se comprueba acá. Todo con el teclado: foco por script y Enter.
test.describe("el foco vuelve tras una acción, con teclado (WP-M17)", () => {
  test.afterAll(async () => {
    await archiveSmokeProducts();
  });

  test("subir y ocultar una categoría deja el foco en un botón de esa fila, con el anillo visible", async ({
    page,
  }) => {
    await loginAs(page, "owner");
    await page.goto("/categorias");
    await expect(page.getByRole("heading", { name: "Categorías" })).toBeVisible();

    // De las raíces sembradas, la que no es la primera: es la que puede «subir».
    const tree = page.getByRole("list", { name: "Árbol de categorías" });
    const up = tree.getByRole("button", { name: /^Subir /, disabled: false }).first();
    await expect(up).toBeVisible();
    const name = (await up.getAttribute("aria-label"))?.replace(/^Subir /, "") ?? "";
    expect(name).not.toBe("");

    try {
      // Subir: queda primera, «Subir» se deshabilita y el foco pasa a «Bajar» de la misma fila.
      await up.focus();
      await page.keyboard.press("Enter");
      await expectFocusedAndVisible(tree.getByRole("button", { name: `Bajar ${name}` }));

      // Bajar la devuelve a su lugar: ahora es «Bajar» el que se deshabilita.
      await page.keyboard.press("Enter");
      await expectFocusedAndVisible(tree.getByRole("button", { name: `Subir ${name}` }));

      // Ocultar: el mismo botón pasa a decir «Mostrar» y conserva el foco; y al revés.
      await tree.getByRole("button", { name: `Ocultar ${name}` }).focus();
      await page.keyboard.press("Enter");
      await expectFocusedAndVisible(tree.getByRole("button", { name: `Mostrar ${name}` }));
      await page.keyboard.press("Enter");
      await expectFocusedAndVisible(tree.getByRole("button", { name: `Ocultar ${name}` }));
    } finally {
      // Si el spec se cortó con la categoría oculta, no se la deja así para los demás.
      const owner = await apiAs("owner");
      const categories: { items: Array<{ id: string; name: string; isVisible: boolean }> } =
        await owner.query("catalog.category.list", { limit: 200 });
      const hidden = categories.items.find((item) => item.name === name && !item.isVisible);
      if (hidden) {
        await owner.mutation("catalog.category.update", { id: hidden.id, isVisible: true });
      }
    }
  });

  test("activar un producto con el teclado deja el foco en su nombre, con el anillo visible", async ({
    page,
  }) => {
    const { id, name } = await createSmokeDraftProduct(Date.now().toString(36));
    await loginAs(page, "owner");
    await page.goto("/vista-catalogo");
    const row = await findProductRow(page, name);

    // «Activar» desaparece de la fila (ya no es borrador): el foco no puede quedar en <body>.
    const activate = row.getByRole("button", { name: `Activar ${name}` });
    await activate.focus();
    await page.keyboard.press("Enter");

    await expect(row).toContainText("Estado interno: Activo");
    await expect(activate).toHaveCount(0);
    await expectFocusedAndVisible(page.locator(`[id="product-name-${id}"]`));
  });
});

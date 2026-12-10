import { expect, type Locator, type Page } from "@playwright/test";

/**
 * El menú del admin en escritorio y en el celular (WP-E14). Por debajo de 1024 px la navegación
 * «Principal» está dentro de un panel que se abre con «Abrir menú» y se cierra al navegar.
 * Un spec que navega por el menú, o que afirma que algo NO está en él, pasa por acá: así corre
 * en los dos proyectos (`chromium` y `celular`).
 */
function isNarrow(page: Page): boolean {
  const viewport = page.viewportSize();
  return viewport !== null && viewport.width < 1024;
}

/** Lo que solo existe con la sesión completa: el menú fijo o, en el celular, su botón. */
export function sessionShell(page: Page): Locator {
  return isNarrow(page)
    ? page.getByRole("button", { name: "Abrir menú" })
    : page.getByRole("navigation", { name: "Principal" });
}

/**
 * La navegación «Principal», abierta y visible. En el celular queda un panel modal encima de la
 * pantalla: para seguir usando la página hay que navegar con un enlace o cerrarlo
 * (`closeMainNav`). No la llames dos veces sin cerrar.
 */
export async function openMainNav(page: Page): Promise<Locator> {
  if (isNarrow(page)) await page.getByRole("button", { name: "Abrir menú" }).click();
  const nav = page.getByRole("navigation", { name: "Principal" });
  await expect(nav).toBeVisible();
  return nav;
}

export async function closeMainNav(page: Page): Promise<void> {
  if (!isNarrow(page)) return;
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Menú" })).toHaveCount(0);
}

/** Navega a una sección por su enlace del menú. */
export async function goToSection(page: Page, name: string): Promise<void> {
  const nav = await openMainNav(page);
  await nav.getByRole("link", { name, exact: true }).click();
}

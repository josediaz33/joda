// El callback de `evaluate` corre en el navegador: necesita los tipos del DOM.
/// <reference lib="dom" />
import { expect, type Locator } from "@playwright/test";

/**
 * WP-M17. El elemento tiene el foco Y el foco se ve: coincide con `:focus-visible` y dibuja
 * algo, sea un contorno (`outline`, el de `focus-visible:outline-2`) o un anillo de sombra
 * (`ring`, el de los botones de `@joda/ui`). jsdom no evalúa nada de esto: el CSS y el
 * orden real de los renders solo existen en un navegador.
 */
export async function expectFocusedAndVisible(target: Locator): Promise<void> {
  await expect(target).toBeFocused();
  await expect
    .poll(async () =>
      target.evaluate((element) => {
        const style = getComputedStyle(element);
        const outline = style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0;
        const ring = style.boxShadow !== "none";
        return element.matches(":focus-visible") && (outline || ring);
      }),
    )
    .toBe(true);
}

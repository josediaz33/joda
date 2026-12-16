import { expect, type Page } from "@playwright/test";

/** Por debajo de este ancho los botones y campos deben medir 44 px (el `md` de Tailwind, WP-E18). */
const TOUCH_BELOW = 768;
/** Por debajo de este ancho las `CardTable` son tarjetas (el `md` de Tailwind). */
const CARDS_BELOW = 768;

interface ResponsiveReport {
  pageOverflow: number;
  dialogOverflow: number;
  small: string[];
  cardTables: number;
  badRows: string[];
  badLabels: string[];
  closeProblem: string;
  tabOrder: string[];
}

export interface ResponsiveOptions {
  /** Exige al menos una `CardTable` visible en la pantalla (para las que muestran una tabla). */
  cardTables?: boolean;
}

/**
 * Comprobación responsiva de la pantalla (y del diálogo abierto, si hay) que corre en los dos
 * proyectos de Playwright (WP-E17, docs/frontend-spec.md §3.4 y §7):
 *   1. sin scroll horizontal de página ni del diálogo (siempre);
 *   2. por debajo de 768 px, todo botón, enlace suelto, campo y casilla mide 44 px o más (los
 *      enlaces dentro de un párrafo están exceptuados: es el texto);
 *   3. en un diálogo: el botón «Cerrar» queda a la vista aunque el diálogo scrollee hasta el final, y el
 *      orden de Tab sigue al orden visual (de arriba abajo y de izquierda a derecha; WP-E18);
 *   4. cada `CardTable` (components/layout/CardTable.tsx): por debajo de 768 px sus filas son
 *      tarjetas (`display: block`) y desde 768 px siguen siendo filas de tabla; y el rótulo de cada
 *      celda (`data-label`) es el texto de su encabezado de columna.
 * Se llama con la pantalla ya dibujada (después de esperar sus datos): mide el instante.
 */
export async function expectResponsive(page: Page, options: ResponsiveOptions = {}): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
  // Un diálogo que se abre anima su tamaño (zoom de 95 % a 100 %, WP-E18): se mide ya asentado.
  await page.evaluate(() =>
    Promise.race([
      Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))),
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ]),
  );
  const report = await page.evaluate(
    ({ touchBelow, cardsBelow }): ResponsiveReport => {
      const root = document.documentElement;
      const dialog = document.querySelector('[role="dialog"]');
      const scope: ParentNode = dialog ?? document.querySelector("main") ?? document.body;
      const small: string[] = [];
      if (window.innerWidth < touchBelow) {
        const selector =
          'a, button, input:not([type="hidden"]), select, textarea, [role="combobox"]';
        for (const element of Array.from(scope.querySelectorAll(selector))) {
          if (element.tagName === "A" && element.closest("p")) continue;
          const target: Element =
            element instanceof HTMLInputElement && ["checkbox", "radio"].includes(element.type)
              ? (element.labels?.[0] ?? element)
              : element;
          const box = target.getBoundingClientRect();
          if (box.width <= 1 || box.height === 0) continue;
          if (box.height < 43.5 || box.width < 43.5) {
            const name = (element.getAttribute("aria-label") ?? element.textContent ?? "").trim();
            small.push(
              `${element.tagName.toLowerCase()} «${name.slice(0, 30) || element.id}» ${Math.round(box.width)}x${Math.round(box.height)}`,
            );
          }
        }
      }
      const tables = Array.from(scope.querySelectorAll("table.card-table")).filter(
        (table) => (table as HTMLElement).offsetParent !== null,
      );
      const badRows: string[] = [];
      const badLabels: string[] = [];
      const wanted = window.innerWidth < cardsBelow ? "block" : "table-row";
      for (const table of tables) {
        const headers = Array.from(table.querySelectorAll("thead th")).map((th) =>
          (th.textContent ?? "").trim(),
        );
        for (const row of Array.from(table.querySelectorAll("tbody > tr"))) {
          const display = getComputedStyle(row).display;
          if (display !== wanted) badRows.push(`${display} (se esperaba ${wanted})`);
          Array.from(row.children).forEach((cell, index) => {
            const label = cell.getAttribute("data-label");
            if (label !== null && label !== headers[index]) {
              badLabels.push(`«${label}» en la columna «${headers[index] ?? "?"}»`);
            }
          });
        }
      }
      // Diálogo: «Cerrar» alcanzable y orden de Tab = orden visual.
      let closeProblem = "";
      const tabOrder: string[] = [];
      if (dialog instanceof HTMLElement && dialog.dataset.slot === "dialog-content") {
        dialog.scrollTop = dialog.scrollHeight;
        const close = dialog.querySelector<HTMLElement>('[data-slot="dialog-close-anchor"] button');
        if (!close) {
          closeProblem = "el diálogo no tiene su botón «Cerrar» fijo";
        } else {
          const closeBox = close.getBoundingClientRect();
          const dialogBox = dialog.getBoundingClientRect();
          if (
            closeBox.top < Math.max(dialogBox.top, 0) - 1 ||
            closeBox.bottom > Math.min(dialogBox.bottom, window.innerHeight) + 1
          ) {
            closeProblem = `«Cerrar» fuera de la vista con el diálogo scrolleado al final (top ${Math.round(closeBox.top)}, diálogo ${Math.round(dialogBox.top)}–${Math.round(dialogBox.bottom)})`;
          }
        }
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex="0"]',
          ),
        ).filter(
          (element) =>
            !element.hasAttribute("disabled") &&
            !element.closest('[data-slot="dialog-close-anchor"]') &&
            element.getBoundingClientRect().width > 1,
        );
        for (let index = 1; index < focusables.length; index++) {
          const before = focusables[index - 1]!.getBoundingClientRect();
          const after = focusables[index]!.getBoundingClientRect();
          const name = (element: HTMLElement) =>
            (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 24) ||
            element.id;
          if (
            after.top < before.top - 8 ||
            (Math.abs(after.top - before.top) <= 8 && after.left < before.left - 8)
          ) {
            tabOrder.push(
              `«${name(focusables[index - 1]!)}» → «${name(focusables[index]!)}» va contra el orden visual`,
            );
          }
        }
        dialog.scrollTop = 0;
      }
      return {
        closeProblem,
        tabOrder,
        pageOverflow: root.scrollWidth - root.clientWidth,
        dialogOverflow: dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
        small,
        cardTables: tables.length,
        badRows,
        badLabels,
      };
    },
    { touchBelow: TOUCH_BELOW, cardsBelow: CARDS_BELOW },
  );

  expect(report.pageOverflow, `scroll horizontal de la página a ${width} px`).toBeLessThanOrEqual(
    0,
  );
  expect(report.dialogOverflow, `scroll horizontal del diálogo a ${width} px`).toBeLessThanOrEqual(
    0,
  );
  expect(report.closeProblem, "botón «Cerrar» del diálogo").toBe("");
  expect(report.tabOrder, "orden de Tab del diálogo").toEqual([]);
  expect(report.small, `objetivos de menos de 44 px a ${width} px`).toEqual([]);
  expect(report.badRows, `filas de CardTable a ${width} px`).toEqual([]);
  expect(report.badLabels, "rótulos de CardTable distintos de su encabezado").toEqual([]);
  if (options.cardTables) {
    expect(report.cardTables, "no hay ninguna CardTable visible").toBeGreaterThan(0);
  }
}

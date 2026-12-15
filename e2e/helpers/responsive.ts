import { expect, type Page } from "@playwright/test";

/** Por debajo de este ancho los botones y campos deben medir 44 px (el `sm` de Tailwind). */
const TOUCH_BELOW = 640;
/** Por debajo de este ancho las `CardTable` son tarjetas (el `md` de Tailwind). */
const CARDS_BELOW = 768;

interface ResponsiveReport {
  pageOverflow: number;
  dialogOverflow: number;
  small: string[];
  cardTables: number;
  badRows: string[];
  badLabels: string[];
}

export interface ResponsiveOptions {
  /** Exige al menos una `CardTable` visible en la pantalla (para las que muestran una tabla). */
  cardTables?: boolean;
}

/**
 * Comprobación responsiva de la pantalla (y del diálogo abierto, si hay) que corre en los dos
 * proyectos de Playwright (WP-E17, docs/frontend-spec.md §3.4 y §7):
 *   1. sin scroll horizontal de página ni del diálogo (siempre);
 *   2. por debajo de 640 px, todo botón, enlace suelto, campo y casilla mide 44 px o más (los
 *      enlaces dentro de un párrafo están exceptuados: es el texto);
 *   3. cada `CardTable` (components/layout/CardTable.tsx): por debajo de 768 px sus filas son
 *      tarjetas (`display: block`) y desde 768 px siguen siendo filas de tabla; y el rótulo de cada
 *      celda (`data-label`) es el texto de su encabezado de columna.
 * Se llama con la pantalla ya dibujada (después de esperar sus datos): mide el instante.
 */
export async function expectResponsive(page: Page, options: ResponsiveOptions = {}): Promise<void> {
  const width = page.viewportSize()?.width ?? 1280;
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
      return {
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
  expect(report.small, `objetivos de menos de 44 px a ${width} px`).toEqual([]);
  expect(report.badRows, `filas de CardTable a ${width} px`).toEqual([]);
  expect(report.badLabels, "rótulos de CardTable distintos de su encabezado").toEqual([]);
  if (options.cardTables) {
    expect(report.cardTables, "no hay ninguna CardTable visible").toBeGreaterThan(0);
  }
}

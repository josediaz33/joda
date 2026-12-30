import { expect, test, type Page } from "@playwright/test";

// Tarjetas vecinas alineadas (WP-S25, pedido de José): en una misma fila, cada dato empieza a la misma
// altura, le falte o no a alguna (ahorro, precio anterior, disponibilidad) o le ocupe más líneas.

const PARTS = {
  foto: ".product-media",
  "marca o lista": ".product-info > .product-brand, .product-info > .product-meta",
  nombre: ".product-info > :is(h2, h3)",
  selector: ".product-info > .card-sizes, .product-info > .card-size",
  precio: ".card-amount",
  detalle: ".card-price > small",
  "por separado": ".card-price > .offer-before",
  ahorro: ".card-price > .offer-saving",
  disponibilidad: ".product-info > .availability",
  boton: ".card-add",
};

const INSTANTS = {
  "con campaña": "2026-12-30T12:00:00-03:00",
  "sin campaña": "2027-01-02T12:00:00-03:00",
};

/** Compara, fila por fila, el borde superior de cada parte entre las tarjetas que la tienen. */
async function measure(page: Page) {
  await page.locator(".product-card").first().waitFor();
  await page.waitForLoadState("networkidle");
  return page.evaluate((parts) => {
    const off: string[] = [];
    let compared = 0;
    for (const list of Array.from(document.querySelectorAll(".product-grid"))) {
      const rows = new Map<number, Element[]>();
      for (const card of Array.from(list.querySelectorAll<HTMLElement>(".product-card"))) {
        if (!card.offsetParent) continue;
        const top = Math.round(card.getBoundingClientRect().top);
        rows.set(top, [...(rows.get(top) ?? []), card]);
      }
      for (const row of rows.values()) {
        for (const [name, selector] of Object.entries(parts)) {
          const tops = row.flatMap((card) => {
            const part = card.querySelector(selector);
            return part ? [part.getBoundingClientRect().top] : [];
          });
          if (tops.length < 2) continue;
          compared += 1;
          if (Math.max(...tops) - Math.min(...tops) > 1)
            off.push(`${name} ${tops.map(Math.round).join("/")}: ${row[0]?.textContent}`);
        }
      }
    }
    return { off, compared };
  }, PARTS);
}

async function check(page: Page, surface: string) {
  const { off, compared } = await measure(page);
  expect(compared, `${surface}: no se comparó nada`).toBeGreaterThan(0);
  expect(off, surface).toEqual([]);
}

test.describe("las tarjetas de una fila quedan alineadas (WP-S25)", () => {
  // Las medidas las fija la prueba: con un solo proyecto alcanza.
  test.skip(({ isMobile }) => isMobile, "Los anchos se fijan acá.");

  for (const width of [360, 768, 1280, 1600]) {
    for (const [state, instant] of Object.entries(INSTANTS)) {
      test(`a ${width}px, ${state}`, async ({ page, request }) => {
        test.slow();
        await page.setViewportSize({ width, height: 900 });
        await page.clock.setFixedTime(instant);

        await page.goto("/");
        await expect(page.locator(".combo-card").first()).toBeAttached();
        await check(page, "inicio");
        for (const tab of ["Decants", "Relojes"]) {
          await page.locator("label.card-format", { hasText: tab }).click();
          await check(page, `más vendidos, ${tab}`);
        }

        for (const query of ["", "?categoria=decants", "?categoria=relojes", "?q=de"]) {
          await page.goto(`/catalogo${query}`);
          await check(page, `catálogo ${query}`);
        }

        const sitemap = await (await request.get("/sitemap.xml")).text();
        const path = sitemap.match(/<loc>https?:\/\/[^/]+(\/perfumes\/[^<]+)<\/loc>/)?.[1];
        expect(path).toBeDefined();
        await page.goto(path!);
        await check(page, "relacionados");
      });
    }
  }
});

import { expect, test, type Page } from "@playwright/test";

// Encabezado sobre el banner del inicio (WP-S26): transparente arriba, fijo, compacto y sólido al
// bajar, sin mover la página y sin tapar las secciones a las que se salta.

const background = (page: Page) =>
  page.locator(".header-bar").evaluate((bar) => getComputedStyle(bar).backgroundColor);
const TRANSPARENT = "rgba(0, 0, 0, 0)";
const SOLID = "rgb(255, 255, 255)";

/** Alto de la barra a la vista y lugar del banner en la página (no tiene que cambiar). */
const measure = (page: Page) =>
  page.evaluate(() => ({
    bar: document.querySelector(".header-bar")!.getBoundingClientRect().height,
    barTop: document.querySelector(".header-bar")!.getBoundingClientRect().top,
    banner: document.querySelector(".campaign-wrap")!.getBoundingClientRect().top + window.scrollY,
  }));

/** Un clic antes de que el slider termine de cargar se pierde: se repite hasta que quede. */
async function goToSlide(page: Page, index: number) {
  const dot = page.locator(".campaign-dots button").nth(index);
  await expect(async () => {
    await dot.evaluate((button: HTMLElement) => button.click());
    await expect(dot).toHaveAttribute("aria-current", "true", { timeout: 1000 });
  }).toPass();
}

test.describe("encabezado sobre el banner (WP-S26)", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime("2026-12-30T12:00:00-03:00");
  });

  test("arriba es transparente sobre el banner; al bajar queda fijo, compacto y sólido", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator(".site-header[data-ready]")).toBeAttached();
    await expect.poll(() => background(page)).toBe(TRANSPARENT);
    const atTop = await measure(page);
    // El banner arranca donde arranca la barra: el encabezado va encima.
    expect(atTop.banner).toBe(atTop.barTop);

    await page.evaluate(() => window.scrollTo(0, 900));
    await expect.poll(() => background(page)).toBe(SOLID);
    await expect.poll(async () => (await measure(page)).bar).toBe(64);
    const scrolled = await measure(page);
    expect(scrolled.barTop).toBe(0);
    expect(scrolled.banner).toBe(atTop.banner);
    await expect(page.locator("#site-search")).toBeInViewport();

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => background(page)).toBe(TRANSPARENT);
  });

  test("el color del texto sigue a la diapositiva", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".site-header[data-ready]")).toBeAttached();
    const color = () => page.locator(".header-bar").evaluate((bar) => getComputedStyle(bar).color);
    await expect.poll(color).toBe("rgb(255, 255, 255)");
    await goToSlide(page, 1);
    await expect.poll(color).toBe("rgb(24, 24, 27)");
  });

  test("terminada la campaña, arranca con el texto oscuro de la diapositiva de decants", async ({
    page,
  }) => {
    await page.clock.setFixedTime("2027-01-02T12:00:00-03:00");
    // Sin el JavaScript de Next: actúa solo el script del <head>.
    await page.route("**/_next/static/**/*.js", (route) => route.abort());
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-hero-tone", "dark");
  });

  test("las demás páginas lo llevan sólido", async ({ page }) => {
    await page.goto("/catalogo");
    await expect.poll(() => background(page)).toBe(SOLID);
  });

  test("al saltar a una sección, el encabezado no la tapa", async ({ page }) => {
    await page.goto("/#combos");
    await expect(page.locator(".site-header[data-scrolled]")).toBeAttached();
    await expect
      .poll(async () => {
        const bar = (await page.locator(".header-bar").boundingBox())!;
        const section = (await page.locator("#combos").boundingBox())!;
        return section.y >= bar.y + bar.height;
      })
      .toBe(true);
  });

  test("sin JavaScript queda sólido, arriba del banner", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/");
    expect(await background(page)).toBe(SOLID);
    const { bar, barTop, banner } = await measure(page);
    expect(banner).toBeGreaterThanOrEqual(barTop + bar);
    await context.close();
  });
});

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** Borde de abajo de lo que queda pegado arriba: la cabecera y, en el catálogo, la fila de filtros. */
const coveredUntil = (page: Page) =>
  page.evaluate(() =>
    Math.max(
      ...Array.from(document.querySelectorAll(".header-bar, .quick-filters")).map(
        (element) => element.getBoundingClientRect().bottom,
      ),
    ),
  );

test.describe("la cabecera fija no mueve la página ni tapa el foco (WP-S26)", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime("2026-12-30T12:00:00-03:00");
  });

  for (const path of ["/", "/catalogo"]) {
    test(`con la página bajada, usar el encabezado no la mueve (${path})`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator(".site-header[data-ready]")).toBeAttached();
      await page.evaluate(() => window.scrollTo(0, 1500));
      await expect(page.locator(".site-header[data-scrolled]")).toBeAttached();
      await expect
        .poll(async () => (await page.locator(".header-bar").boundingBox())!.height)
        .toBe(64);
      const at = await scrollY(page);

      await page.locator(".header-bar .brand").focus();
      for (let step = 0; step < 4; step += 1) {
        await page.keyboard.press("Tab");
        expect(await scrollY(page)).toBe(at);
      }
      await page.locator("#site-search").click();
      await page.keyboard.type("9pm");
      await expect(page.locator(".search-box.is-open")).toBeAttached();
      expect(await scrollY(page)).toBe(at);
    });
  }

  for (const [path, selector] of [
    ["/", "#combos a, #combos button:enabled"],
    ["/catalogo", ".catalog-results > .product-grid a"],
  ] as const) {
    test(`lo que recibe el foco no queda detrás de lo pegado arriba (${path})`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(page.locator(".site-header[data-ready]")).toBeAttached();
      // El último: en el catálogo de muestra la fila de combos tiene pocos.
      const all = page.locator(selector).filter({ visible: true });
      const target = all.nth(Math.min(3, (await all.count()) - 1));
      // Se lo deja justo debajo del borde de arriba, donde la cabecera lo taparía.
      await target.evaluate((element) =>
        window.scrollTo(0, window.scrollY + element.getBoundingClientRect().top - 4),
      );
      await expect(page.locator(".site-header[data-scrolled]")).toBeAttached();
      await target.focus();
      await expect
        .poll(async () => (await target.boundingBox())!.y - (await coveredUntil(page)))
        .toBeGreaterThanOrEqual(0);
    });
  }
});

/**
 * Luminancia relativa de cada píxel de una captura, leída en el navegador (sin dependencias; un
 * `Blob` no pasa por la CSP como pasaría una imagen `data:`).
 */
const luminances = (page: Page, png: Buffer) =>
  page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const linear = (value: number) =>
      value <= 10 ? value / 3294.6 : ((value / 255 + 0.055) / 1.055) ** 2.4;
    const result: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      result.push(
        0.2126 * linear(data[i]!) + 0.7152 * linear(data[i + 1]!) + 0.0722 * linear(data[i + 2]!),
      );
    }
    return result;
  }, png.toString("base64"));

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const INK = 0.0091;

test.describe("contraste sobre el banner (WP-S26)", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime("2026-12-30T12:00:00-03:00");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator(".site-header[data-ready]")).toBeAttached();
  });

  // Cada color de texto sobre el fondo de cada diapositiva: el propio y el peor de una transición.
  test("el texto del encabezado da 4,5:1 sobre cualquier diapositiva", async ({ page }) => {
    await page.addStyleTag({
      content: `.header-inner * { color: transparent !important; border-color: transparent !important; }
        .header-inner :is(svg, b, .brand-logo), .header-inner input::placeholder { opacity: 0 !important; }`,
    });
    const dots = page.locator(".campaign-dots button");
    for (let slide = 0; slide < (await dots.count()); slide += 1) {
      await goToSlide(page, slide);
      for (const tone of ["light", "dark"]) {
        await page.evaluate((value) => (document.documentElement.dataset.heroTone = value), tone);
        const parts = page
          .locator(
            ".header-inner .brand-wordmark, .desktop-nav a, .header-inner .header-search, .header-action",
          )
          .filter({ visible: true });
        for (const part of await parts.all()) {
          const box = (await part.boundingBox())!;
          const png = await part.page().screenshot({
            scale: "css",
            clip: { x: box.x, y: box.y + box.height / 2 - 8, width: box.width, height: 16 },
          });
          const sorted = (await luminances(page, png)).sort((a, b) => a - b);
          // El fondo menos favorable, sin contar los píxeles sueltos de la foto.
          const worst = sorted[Math.floor(sorted.length * (tone === "light" ? 0.98 : 0.02))]!;
          expect(
            contrast(tone === "light" ? 1 : INK, worst),
            `diapositiva ${slide + 1}, texto ${tone}, ${await part.getAttribute("class")}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  test("los puntos del banner dan 3:1 en cada diapositiva", async ({ page }) => {
    const dots = page.locator(".campaign-dots button");
    for (let slide = 0; slide < (await dots.count()); slide += 1) {
      await goToSlide(page, slide);
      for (let dot = 0; dot < (await dots.count()); dot += 1) {
        const box = (await dots.nth(dot).boundingBox())!;
        // El centro del punto y la pastilla justo encima de él.
        const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const at = async (y: number) =>
          (
            await luminances(
              page,
              await page.screenshot({
                scale: "css",
                clip: { x: center.x - 1, y, width: 2, height: 2 },
              }),
            )
          )[0]!;
        expect(
          contrast(await at(center.y - 1), await at(center.y - 8)),
          `diapositiva ${slide + 1}, punto ${dot + 1}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

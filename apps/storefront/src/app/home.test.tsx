import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  CHRISTMAS_WINDOW,
  HERO_IMAGE_SIZE,
  HERO_SLIDES,
  PRODUCT_COVERS,
  STYLE_COVERS,
} from "@/config/home";
import { hasEnded, hideInactiveScript, isActive, SLIDES_HIDDEN_ID } from "@/lib/home/schedule";

const publicFile = (path: string) => join(__dirname, "..", "..", "public", path);

/** Ejecuta el script del HTML estático con un reloj fijo y devuelve lo que deja en la página. */
function runAt(script: string, instant: string) {
  const added: string[] = [];
  let tone = "";
  const document = {
    createElement: () => ({ textContent: "" }),
    head: { appendChild: (node: { textContent: string }) => added.push(node.textContent) },
    documentElement: {
      setAttribute: (name: string, value: string) => {
        if (name === "data-hero-tone") tone = value;
      },
    },
  };
  new Function("document", "Date", script)(document, { now: () => Date.parse(instant) });
  return { css: added.join(""), tone };
}

const hiddenAt = (script: string, instant: string) => runAt(script, instant).css;

describe("WP-S11 · inicio con las secciones de la maqueta", () => {
  it("tiene como máximo tres slides: Navidad, decants y relojes, en ese orden", () => {
    expect(HERO_SLIDES.map((slide) => slide.id)).toEqual(["navidad", "decants", "relojes"]);
  });

  it("Navidad vence el 01/01/2027 23:59 de Paraguay y lo vencido no se muestra", () => {
    const last = Date.parse("2027-01-01T23:59:59-03:00");
    expect(isActive(CHRISTMAS_WINDOW, last)).toBe(true);
    expect(isActive(CHRISTMAS_WINDOW, last + 1000)).toBe(false);
    expect(hasEnded(CHRISTMAS_WINDOW, last + 1000)).toBe(true);
    expect(isActive(CHRISTMAS_WINDOW, Date.parse("2026-12-20T12:00:00-03:00"))).toBe(false);
  });

  it("antes de hidratar, un script oculta lo vencido o no empezado y nada más", () => {
    const script = hideInactiveScript(HERO_SLIDES) ?? "";
    expect(hiddenAt(script, "2026-12-23T12:00:00-03:00")).toBe("");
    expect(hiddenAt(script, "2027-01-02T00:00:00-03:00")).toBe(
      ".campaign-slide-navidad{display:none}",
    );
    expect(hiddenAt(script, "2026-12-01T12:00:00-03:00")).toBe(
      ".campaign-slide-navidad{display:none}",
    );
  });

  it("el script deja en <html> el color de texto de la primera diapositiva vigente (WP-S26)", () => {
    const script = hideInactiveScript(HERO_SLIDES) ?? "";
    expect(runAt(script, "2026-12-23T12:00:00-03:00").tone).toBe("light");
    expect(runAt(script, "2027-01-02T00:00:00-03:00").tone).toBe("dark");
  });

  it("el estilo que oculta diapositivas lleva un id para quitarlo al hidratar (WP-S19)", () => {
    expect(hideInactiveScript(HERO_SLIDES)).toContain(`e.id="${SLIDES_HIDDEN_ID}"`);
  });

  it.each(HERO_SLIDES)("$id: las dos imágenes existen con el tamaño declarado", async (slide) => {
    for (const [variant, budget] of [
      ["desktop", 120 * 1024],
      ["mobile", 90 * 1024],
    ] as const) {
      const file = publicFile(slide.image[variant]);
      const { width, height } = await sharp(file).metadata();
      expect({ width, height }).toEqual(HERO_IMAGE_SIZE[variant]);
      expect(statSync(file).size).toBeLessThanOrEqual(budget);
    }
  });

  it("las portadas existen con las medidas que declara el HTML", async () => {
    for (const cover of PRODUCT_COVERS.items) {
      const { width, height } = await sharp(publicFile(cover.image)).metadata();
      expect({ width, height }).toEqual({
        width: PRODUCT_COVERS.width,
        height: PRODUCT_COVERS.height,
      });
    }
    const files = STYLE_COVERS.items.flatMap((cover) =>
      STYLE_COVERS.widths.map((width) => `${cover.base}-${width}.webp`),
    );
    expect(files.filter((file) => !existsSync(publicFile(file)))).toEqual([]);
  });
});

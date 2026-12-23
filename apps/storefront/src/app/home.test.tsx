import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { Community } from "@/components/home/sections";
import {
  CHRISTMAS_WINDOW,
  HERO_IMAGE_SIZE,
  HERO_SLIDES,
  MAIN_NAV,
  PRODUCT_COVERS,
  STYLE_COVERS,
  hasHref,
} from "@/config/home";
import { hasEnded, isActive } from "@/lib/home/schedule";

const publicFile = (path: string) => join(__dirname, "..", "..", "public", path);

describe("WP-S11 · inicio según la maqueta", () => {
  it("tiene como máximo tres slides: Navidad, decants y relojes, en ese orden", () => {
    expect(HERO_SLIDES.map((slide) => slide.id)).toEqual(["navidad", "decants", "relojes"]);
  });

  it("Navidad vence el 31/12/2026 23:59 de Paraguay y lo vencido no se muestra", () => {
    const last = Date.parse("2026-12-31T23:59:59-03:00");
    expect(isActive(CHRISTMAS_WINDOW, last)).toBe(true);
    expect(isActive(CHRISTMAS_WINDOW, last + 1000)).toBe(false);
    expect(hasEnded(CHRISTMAS_WINDOW, last + 1000)).toBe(true);
    expect(isActive(CHRISTMAS_WINDOW, Date.parse("2026-12-20T12:00:00-03:00"))).toBe(false);
  });

  it("Combos y Navidad no se enlazan mientras no tengan destino", () => {
    expect(MAIN_NAV.filter(hasHref).map((link) => link.label)).toEqual([
      "Perfumes",
      "Decants",
      "Relojes",
    ]);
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

  it("clientes e Instagram no existen sin contenido real", () => {
    expect(renderToStaticMarkup(<Community />)).toBe("");
  });
});

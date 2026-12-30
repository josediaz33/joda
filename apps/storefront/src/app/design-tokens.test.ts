// Sistema de color de la tienda (WP-S24, MEJORAS-UI §3): contraste AA y ningún resto del tema crema.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const tokens = read("../../../../packages/ui/src/styles/storefront-tokens.css");
const globals = read("./globals.css");

const COLORS = new Map(
  [...tokens.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [
    match[1],
    match[2],
  ]),
);

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const channel = parseInt(hex.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (first: string, second: string) => {
  const [dark, light] = [first, second]
    .map((name) => luminance(COLORS.get(name) as string))
    .sort((a, b) => a - b) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

describe("WP-S24 · los colores de la tienda cumplen AA", () => {
  it.each([
    ["ink", "page"],
    ["ink", "surface"],
    ["muted", "page"],
    ["muted", "surface"],
    ["muted", "pine-soft"],
    ["pine", "page"],
    ["pine", "pine-soft"],
    ["sale", "page"],
    ["sale-strong", "sale-soft"],
    ["page", "error-strong"],
    ["page", "sale"],
    ["ink", "orange"],
    ["success", "success-soft"],
    ["warning", "warning-soft"],
    ["error", "error-soft"],
    ["info", "info-soft"],
    ["on-dark", "ink"],
  ])("texto %s sobre %s: 4,5:1 o más", (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it("el borde de los campos se distingue del fondo (3:1)", () => {
    expect(contrast("line-strong", "page")).toBeGreaterThanOrEqual(3);
  });

  it("el dorado nunca es color de texto en la hoja de estilos", () => {
    expect(globals).not.toMatch(/[^-]color:\s*var\(--color-gold\)/);
  });

  it("el dorado solo es fondo de la selección de texto y de la barra de carga", () => {
    const rules = globals.replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors = [...rules.matchAll(/([^{}]+)\{[^{}]*background[^;{}]*var\(--color-gold\)/g)];
    expect(selectors.map((match) => match[1]?.trim())).toEqual(["::selection", ".loading-line"]);
  });

  it("el champagne nunca es un fondo", () => {
    expect(globals).not.toMatch(/background[^;{}]*var\(--color-champagne\)/);
  });
});

describe("WP-S24 · la tienda no usa los colores crema y beige anteriores", () => {
  it.each(["porcelain", "stone", "mint", "bronze", "accent-text"])("sin el token %s", (name) => {
    expect(globals + tokens).not.toContain(`--color-${name}`);
  });

  it.each(["#fbfaf7", "#f0ede7", "#d6ccc0", "#dce8dd", "#fffefa", "#eee4d3", "#19171c"])(
    "sin el valor %s",
    (value) => {
      expect((globals + tokens).toLowerCase()).not.toContain(value);
    },
  );

  it("todo color que se usa está definido", () => {
    const used = [...globals.matchAll(/var\(--color-([a-z-]+)\)/g)].map((match) => match[1]);
    expect(used.filter((name) => !COLORS.has(name as string))).toEqual([]);
  });
});

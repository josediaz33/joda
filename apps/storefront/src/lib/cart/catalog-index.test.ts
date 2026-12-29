import { describe, expect, it } from "vitest";
import { sampleCatalog } from "../catalog/fixtures";
import { buildCatalogIndex, parseCatalogIndex } from "./catalog-index";

describe("WP-S03 · índice público del catálogo para el carrito (ADR-027)", () => {
  const index = buildCatalogIndex(sampleCatalog());

  it("trae un registro por formato de perfume y por reloj, solo con campos públicos", () => {
    expect(index.length).toBeGreaterThan(0);
    const keys = index.flatMap((entry) => Object.keys(entry));
    expect([...new Set(keys)].sort()).toEqual([
      "availability",
      "id",
      "image",
      "label",
      "name",
      "pricePyg",
    ]);
    expect(new Set(index.map((entry) => entry.id)).size).toBe(index.length);
  });

  it("el reloj es una «Unidad» con su id de producto", () => {
    const watch = index.find((entry) => entry.id === "casio-mtp");
    expect(watch?.label).toBe("Unidad");
  });

  it("solo conserva miniaturas servidas por el propio sitio (WP-S21)", () => {
    const [entry] = index;
    const parsed = parseCatalogIndex([
      { ...entry, id: "local", image: "/catalog-img/a-240.webp" },
      { ...entry, id: "ajena", image: "//otro.example/a.webp" },
    ]);

    expect(parsed.get("local")?.image).toBe("/catalog-img/a-240.webp");
    expect(parsed.get("ajena")?.image).toBeUndefined();
  });

  it("sobrevive al viaje JSON y descarta registros mal formados", () => {
    const parsed = parseCatalogIndex(
      JSON.parse(JSON.stringify([...index, { id: 1 }, null, { ...index[0], pricePyg: "1.5" }])),
    );
    expect(parsed.size).toBe(index.length);
    expect(parseCatalogIndex({ no: "lista" }).size).toBe(0);
  });
});

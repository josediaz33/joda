import { describe, expect, it } from "vitest";
import {
  featuredProducts,
  findProduct,
  productAvailability,
  productPath,
  relatedProducts,
  startingPrice,
} from "./queries";
import { sampleCatalog } from "./fixtures";

const products = sampleCatalog();
const get = (id: string) => {
  const found = products.find((product) => product.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("WP-S02 · URL de cada ficha (ADR-027)", () => {
  it("perfumes en /perfumes/<slug> y relojes en /relojes/<slug>", () => {
    expect(productPath(get("dior-sauvage"))).toBe("/perfumes/dior-sauvage");
    expect(productPath(get("casio-mtp"))).toBe("/relojes/casio-mtp");
  });

  it("busca por tipo y slug", () => {
    expect(findProduct(products, "perfume", "dior-sauvage")?.id).toBe("dior-sauvage");
    expect(findProduct(products, "watch", "dior-sauvage")).toBeUndefined();
  });
});

describe("WP-S02 · disponibilidad como estado, nunca como cantidad", () => {
  it("resume un perfume con su mejor formato", () => {
    expect(productAvailability(get("dior-sauvage"))).toBe("available");
    expect(productAvailability(get("sin-familia"))).toBe("low");
    expect(productAvailability(get("casio-aq-230"))).toBe("consult");
  });

  it("el precio «desde» salta el formato a consultar", () => {
    expect(startingPrice(get("dior-sauvage"))).toBe("110000");
    expect(startingPrice(get("casio-mtp"))).toBe("250000");
  });
});

describe("WP-S02 · destacados y relacionados", () => {
  it("destaca primero lo que tiene foto y está disponible, sin repetir el orden entre builds", () => {
    const ids = featuredProducts(products, "perfume", 3).map((p) => p.id);
    expect(ids).toEqual(["dior-sauvage", "armaf-club", "sin-familia"]);
    expect(featuredProducts(products, "perfume", 3).map((p) => p.id)).toEqual(ids);
  });

  it("respeta el límite y excluye el producto actual", () => {
    expect(featuredProducts(products, "watch", 1)).toHaveLength(1);
    const current = get("casio-mtp");
    expect(featuredProducts(products, "watch", 5, current).map((p) => p.id)).toEqual([
      "casio-aq-230",
    ]);
  });

  it("los relacionados son del mismo tipo, con foto, y primero los de la misma marca", () => {
    const related = relatedProducts(products, get("casio-aq-230"), 4).map((p) => p.id);
    expect(related).toEqual(["casio-mtp"]);
    const perfumes = relatedProducts(products, get("armaf-club"), 4).map((p) => p.id);
    expect(perfumes).not.toContain("armaf-club");
    expect(perfumes).not.toContain("lattafa-khamrah");
  });
});

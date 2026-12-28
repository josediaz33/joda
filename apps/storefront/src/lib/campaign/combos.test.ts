import { describe, expect, it } from "vitest";
import type { ComboConfig } from "../../config/combos";
import { buildCatalogIndex, parseCatalogIndex } from "../cart/catalog-index";
import { buildOrderMessage, type OrderData } from "../cart/order";
import { perfume, variant } from "../catalog/fixtures";
import { comboCartProduct, resolveCombos } from "./combos";

const decants = (slug: string, five: number, ten: number, state: "available" | "consult") =>
  perfume(slug, {
    variants: [variant(slug, "decant", 5, five, state), variant(slug, "decant", 10, ten, state)],
  });

const products = [
  decants("uno", 40000, 70000, "available"),
  decants("dos", 60000, 100000, "consult"),
];

function combo(overrides: Partial<ComboConfig> = {}): ComboConfig {
  return {
    id: "duo",
    name: "Dúo",
    visible: true,
    pricesPyg: { 5: "90000", 10: "150000" },
    items: [
      { slug: "uno", label: "Uno" },
      { slug: "dos", label: "Dos" },
    ],
    ...overrides,
  };
}

describe("WP-S12 · combos: «por separado» y ahorro salen del catálogo", () => {
  it("suma los decants de cada tamaño y toma el peor estado", () => {
    const [resolved] = resolveCombos(products, [combo()]).shown;
    expect(resolved?.sizes[0]).toMatchObject({
      separatePyg: "100000",
      savingPyg: "10000",
      availability: "consult",
    });
    expect(resolved?.sizes[1]?.separatePyg).toBe("170000");
  });

  it("no muestra el tamaño que no resulta más barato", () => {
    const resolution = resolveCombos(products, [
      combo({ pricesPyg: { 5: "100000", 10: "150000" } }),
    ]);
    expect(resolution.shown[0]?.sizes.map((size) => size.ml)).toEqual([10]);
  });

  it.each([
    ["falta un perfume", combo({ items: [{ slug: "tres", label: "Tres" }] })],
    ["está oculto", combo({ visible: false })],
  ])("no muestra el combo si %s", (_why, config) => {
    expect(resolveCombos(products, [config]).shown).toEqual([]);
  });
});

describe("WP-S12 · combos en la bolsa y en el mensaje de WhatsApp", () => {
  const combos = resolveCombos(products, [combo()]).shown;
  const line = comboCartProduct(combos[0]!, combos[0]!.sizes[0]!);
  const order: OrderData = {
    name: "Ana",
    phone: "+595981123456",
    fulfillment: "pickup",
    payment: "cash",
    notes: "",
  };

  it("el índice de la bolsa los trae con su detalle y sobrevive al viaje JSON", () => {
    const index = parseCatalogIndex(
      JSON.parse(JSON.stringify(buildCatalogIndex(products, combos))),
    );
    expect(index.get("combo-duo-5")).toEqual(line);
  });

  it("el mensaje dice qué incluye y suma su precio", () => {
    const message = buildOrderMessage({
      businessName: "JODA",
      items: [{ ...line, quantity: 2 }],
      order,
    });
    expect(message).toContain("Combo Dúo · 2 decants de 5 ml (a confirmar)");
    expect(message).toContain("Incluye: Uno, Dos");
    expect(message).toContain("*Total: Gs. 180.000*");
  });
});

import { describe, expect, it } from "vitest";
import {
  MAX_QUANTITY,
  addLine,
  cartTotal,
  changeQuantity,
  itemCount,
  lineTotal,
  reconcile,
  removeLine,
  sanitizeStoredLines,
  type BagItem,
  type CartProduct,
} from "./cart";

const product = (id: string, pricePyg: string, label = "Decant 5 ml"): CartProduct => ({
  id,
  name: `Perfume ${id}`,
  label,
  pricePyg,
  availability: "available",
});
const bagItem = (id: string, pricePyg: string, quantity: number): BagItem => ({
  ...product(id, pricePyg),
  quantity,
});

describe("WP-S03 · carrito: total en guaraníes con BigInt (ADR-027)", () => {
  it("suma precio por cantidad sin perder exactitud más allá de 2^53", () => {
    const items = [bagItem("a", "9007199254740993", 3), bagItem("b", "150000", 2)];
    expect(cartTotal(items)).toBe(27021597764222979n + 300000n);
    expect(lineTotal(items[0]!)).toBe(27021597764222979n);
  });

  it("un carrito vacío suma cero", () => {
    expect(cartTotal([])).toBe(0n);
  });
});

describe("WP-S03 · carrito: líneas y cantidades (ADR-027)", () => {
  it("agrega una línea nueva y suma una repetida", () => {
    const once = addLine([], "x");
    expect(once).toEqual([{ id: "x", quantity: 1 }]);
    expect(addLine(once, "x")).toEqual([{ id: "x", quantity: 2 }]);
  });

  it("la cantidad nunca pasa de 9 ni baja de 1", () => {
    const full = [{ id: "x", quantity: MAX_QUANTITY }];
    expect(addLine(full, "x")[0]!.quantity).toBe(MAX_QUANTITY);
    expect(changeQuantity(full, "x", 5)[0]!.quantity).toBe(MAX_QUANTITY);
    expect(changeQuantity([{ id: "x", quantity: 1 }], "x", -1)[0]!.quantity).toBe(1);
  });

  it("quita una línea y cuenta las unidades", () => {
    const lines = [
      { id: "a", quantity: 2 },
      { id: "b", quantity: 3 },
    ];
    expect(removeLine(lines, "a")).toEqual([{ id: "b", quantity: 3 }]);
    expect(itemCount(lines)).toBe(5);
  });
});

describe("WP-S03 · carrito guardado: se sanea lo que se lee del navegador (ADR-027)", () => {
  it("descarta lo que no es una lista de líneas válidas", () => {
    expect(sanitizeStoredLines(null)).toEqual([]);
    expect(sanitizeStoredLines({ id: "a", quantity: 1 })).toEqual([]);
    expect(
      sanitizeStoredLines([
        null,
        "texto",
        { id: 5, quantity: 1 },
        { id: "a b", quantity: 1 },
        { id: "ok", quantity: 0 },
        { id: "ok", quantity: "2" },
        { id: "ok", quantity: Number.NaN },
        { id: "bueno", quantity: 2 },
      ]),
    ).toEqual([{ id: "bueno", quantity: 2 }]);
  });

  it("acota las cantidades, suma ids repetidos y no deja pasar campos de más", () => {
    expect(
      sanitizeStoredLines([
        { id: "a", quantity: 40 },
        { id: "b", quantity: 2.9, name: "Juan Pérez", phone: "0981" },
        { id: "b", quantity: 3 },
      ]),
    ).toEqual([
      { id: "a", quantity: MAX_QUANTITY },
      { id: "b", quantity: 5 },
    ]);
  });
});

describe("WP-S03 · carrito guardado se reconcilia con el catálogo vigente (ADR-027)", () => {
  const catalog = new Map([
    ["vigente", product("vigente", "200000")],
    ["otro", product("otro", "50000")],
  ]);

  it("conserva lo vigente con el precio de hoy y descarta lo que ya no existe", () => {
    const { items, removed } = reconcile(
      [
        { id: "vigente", quantity: 2 },
        { id: "viejo", quantity: 1 },
        { id: "otro", quantity: 4 },
      ],
      catalog,
    );
    expect(items.map((item) => [item.id, item.quantity, item.pricePyg])).toEqual([
      ["vigente", 2, "200000"],
      ["otro", 4, "50000"],
    ]);
    expect(removed).toEqual([{ id: "viejo", quantity: 1 }]);
  });
});

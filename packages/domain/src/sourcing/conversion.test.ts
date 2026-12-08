import { describe, expect, it } from "vitest";
import { Money } from "../shared/money.js";
import { Percentage } from "../shared/percentage.js";
import { Quantity } from "../shared/quantity.js";
import {
  deriveOrderFromScenario,
  type ConversionLine,
  type ScenarioConversionInput,
} from "./conversion.js";

function buildLine(overrides: Partial<ConversionLine> = {}): ConversionLine {
  return {
    id: "line-1",
    qty: Quantity.units(1),
    unitPrice: Money.of(30_000n, "USD"), // 300,00
    fxRateToPyg: 7300,
    ...overrides,
  };
}

function buildInput(overrides: Partial<ScenarioConversionInput> = {}): ScenarioConversionInput {
  return {
    lines: [buildLine()],
    assumptions: {
      freightTotal: Money.of(2_000n, "USD"), // 20,00
      freightMethod: "by_value",
      tariffRate: Percentage.of(0.1),
    },
    ...overrides,
  };
}

/** Dos alternativas del mismo reloj: A (USD 300, la de RN-SRC-01) y B (USD 200). */
function twoAlternatives(): ScenarioConversionInput {
  return buildInput({
    lines: [
      buildLine({ id: "a", variantLabel: "A" }),
      buildLine({ id: "b", variantLabel: "B", unitPrice: Money.of(20_000n, "USD") }),
    ],
  });
}

function expectTerms(result: ReturnType<typeof deriveOrderFromScenario>) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("expected ok");
  return result.value;
}

describe("RN-SRC-05 · términos de la orden de compra que sale de un escenario", () => {
  it("un escenario de una sola alternativa pasa entero: flete USD 20 y arancel 10% de USD 300 (USD 30), en la moneda y el fx de las líneas", () => {
    const terms = expectTerms(deriveOrderFromScenario(buildInput()));

    expect(terms.lineIds).toEqual(["line-1"]);
    expect(terms.currency).toBe("USD");
    expect(terms.fxRateToPyg).toBe(7300);
    expect(terms.freight).toEqual(Money.of(2_000n, "USD"));
    expect(terms.customs).toEqual(Money.of(3_000n, "USD"));
    expect(terms.freightMethod).toBe("by_value");
  });

  it("sin etiqueta, todas las líneas con la misma alternativa se convierten juntas", () => {
    const input = buildInput({
      lines: [
        buildLine({ id: "a1", variantLabel: "A" }),
        buildLine({ id: "a2", variantLabel: "A", unitPrice: Money.of(10_000n, "USD") }),
      ],
    });

    expect(expectTerms(deriveOrderFromScenario(input)).lineIds).toEqual(["a1", "a2"]);
  });

  it("con dos alternativas, convertir la A lleva solo su parte del flete (por valor: 30.000 de 50.000 de USD 20 = USD 12) y su arancel", () => {
    const terms = expectTerms(deriveOrderFromScenario({ ...twoAlternatives(), variantLabel: "A" }));

    expect(terms.lineIds).toEqual(["a"]);
    expect(terms.freight).toEqual(Money.of(1_200n, "USD"));
    expect(terms.customs).toEqual(Money.of(3_000n, "USD"));
  });

  it("el flete de las dos alternativas juntas vuelve a ser el total: nada se pierde al repartir", () => {
    const base = twoAlternatives();
    const a = expectTerms(deriveOrderFromScenario({ ...base, variantLabel: "A" }));
    const b = expectTerms(deriveOrderFromScenario({ ...base, variantLabel: "B" }));

    expect(a.freight.plus(b.freight)).toEqual(Money.of(2_000n, "USD"));
    expect(b.customs).toEqual(Money.of(2_000n, "USD"));
  });

  it("el arancel se redondea línea por línea con la función de redondeo del dominio (una línea de USD 0,15 al 10% son USD 0,015: 2 centavos)", () => {
    const input = buildInput({
      lines: [
        buildLine({ id: "x", unitPrice: Money.of(15n, "USD") }),
        buildLine({ id: "y", unitPrice: Money.of(15n, "USD") }),
      ],
    });

    expect(expectTerms(deriveOrderFromScenario(input)).customs).toEqual(Money.of(4n, "USD"));
  });

  it("una línea sin alternativa junto a otra con alternativa es ambigua: pide la etiqueta", () => {
    const input = buildInput({
      lines: [buildLine({ id: "sin" }), buildLine({ id: "a", variantLabel: "A" })],
    });

    expect(deriveOrderFromScenario(input)).toEqual({
      ok: false,
      error: { code: "LABEL_REQUIRED", labels: ["A"] },
    });
  });

  it("dos alternativas sin decir cuál convertir se rechaza (restrictivo: no elige por el usuario)", () => {
    expect(deriveOrderFromScenario(twoAlternatives())).toEqual({
      ok: false,
      error: { code: "LABEL_REQUIRED", labels: ["A", "B"] },
    });
  });

  it("una etiqueta que ninguna línea tiene se rechaza", () => {
    expect(deriveOrderFromScenario({ ...twoAlternatives(), variantLabel: "C" })).toEqual({
      ok: false,
      error: { code: "NO_LINES_FOR_LABEL", variantLabel: "C" },
    });
  });

  it("un escenario sin líneas no tiene qué convertir", () => {
    expect(deriveOrderFromScenario(buildInput({ lines: [] }))).toEqual({
      ok: false,
      error: { code: "NO_LINES" },
    });
  });

  it("líneas en dos monedas no caben en una orden", () => {
    const input = buildInput({
      lines: [buildLine({ id: "usd" }), buildLine({ id: "brl", unitPrice: Money.of(1n, "BRL") })],
    });

    expect(deriveOrderFromScenario(input)).toEqual({
      ok: false,
      error: { code: "MIXED_CURRENCY", currencies: ["USD", "BRL"] },
    });
  });

  it("un flete en otra moneda que las líneas no se suma a la orden", () => {
    const input = buildInput({
      assumptions: {
        freightTotal: Money.of(2_000n, "BRL"),
        freightMethod: "by_value",
        tariffRate: Percentage.of(0.1),
      },
    });

    expect(deriveOrderFromScenario(input)).toEqual({
      ok: false,
      error: { code: "MIXED_CURRENCY", currencies: ["BRL", "USD"] },
    });
  });

  it("líneas elegidas con fx distintos no se promedian: la orden tiene un solo fx estimado", () => {
    const input = buildInput({
      lines: [buildLine({ id: "p" }), buildLine({ id: "q", fxRateToPyg: 7350 })],
    });

    expect(deriveOrderFromScenario(input)).toEqual({
      ok: false,
      error: { code: "MIXED_FX", rates: [7300, 7350] },
    });
  });

  it("el fx de las líneas que NO se convierten no cuenta", () => {
    const input = {
      ...buildInput({
        lines: [
          buildLine({ id: "a", variantLabel: "A" }),
          buildLine({ id: "b", variantLabel: "B", fxRateToPyg: 7350 }),
        ],
      }),
      variantLabel: "A",
    };

    expect(expectTerms(deriveOrderFromScenario(input)).fxRateToPyg).toBe(7300);
  });

  it("un método de flete que necesita datos que el escenario no guarda (por volumen) falla en vez de inventarlos", () => {
    const input = buildInput({
      assumptions: {
        freightTotal: Money.of(2_000n, "USD"),
        freightMethod: "by_volume",
        tariffRate: Percentage.of(0.1),
      },
    });

    expect(deriveOrderFromScenario(input)).toEqual({
      ok: false,
      error: {
        code: "FREIGHT_ALLOCATION_FAILED",
        reason: { code: "MISSING_VOLUME", lineId: "line-1" },
      },
    });
  });
});

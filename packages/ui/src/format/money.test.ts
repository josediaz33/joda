import { describe, expect, it } from "vitest";
import { formatMoneyMinor, formatPyg } from "./money";

describe("frontend-spec.md §4 · presentación de guaraníes", () => {
  it("usa el prefijo y los puntos exigidos, con espacio normal", () => {
    expect(formatPyg("245000")).toBe("Gs. 245.000");
    expect(formatPyg("0")).toBe("Gs. 0");
    expect(formatPyg("-245000")).toBe("-Gs. 245.000");
  });

  it("conserva los dígitos que exceden la precisión segura de Number", () => {
    expect(formatPyg("9007199254740993")).toBe("Gs. 9.007.199.254.740.993");
  });

  it("rechaza strings que no representan unidades enteras", () => {
    expect(() => formatPyg("")).toThrow(RangeError);
    expect(() => formatPyg("245000.5")).toThrow(RangeError);
  });
});

describe("frontend-spec.md §4 · importes de compra en moneda extranjera (WP-E09)", () => {
  it("presenta centavos con dos decimales, coma decimal y puntos de miles", () => {
    expect(formatMoneyMinor("14000", "USD")).toBe("USD 140,00");
    expect(formatMoneyMinor("123456789", "BRL")).toBe("BRL 1.234.567,89");
    expect(formatMoneyMinor("5", "ARS")).toBe("ARS 0,05");
    expect(formatMoneyMinor("0", "USD")).toBe("USD 0,00");
    expect(formatMoneyMinor("-250", "USD")).toBe("-USD 2,50");
    expect(formatMoneyMinor("0007", "USD")).toBe("USD 0,07");
  });

  it("en guaraníes es formatPyg, sin decimales", () => {
    expect(formatMoneyMinor("245000", "PYG")).toBe("Gs. 245.000");
  });

  it("rechaza strings que no son unidades menores enteras", () => {
    expect(() => formatMoneyMinor("1.5", "USD")).toThrow(RangeError);
    expect(() => formatMoneyMinor("", "USD")).toThrow(RangeError);
  });
});

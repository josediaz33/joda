import { describe, expect, it } from "vitest";
import { formatDecimal, formatMoneyMinor, formatPyg } from "./money";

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

describe("WP-E09 · importes de compra en moneda extranjera, desde el formateo compartido (frontend-spec.md §4, format/)", () => {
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

describe("WP-E09 · tipos de cambio en es-PY, desde el formateo compartido (frontend-spec.md §4, format/)", () => {
  it("agrupa los miles con punto y usa coma decimal, sin ceros de más", () => {
    expect(formatDecimal("7300")).toBe("7.300");
    expect(formatDecimal("7300.25000000")).toBe("7.300,25");
    expect(formatDecimal("1.00000000")).toBe("1");
    expect(formatDecimal("0.5")).toBe("0,5");
    expect(formatDecimal("-1234.5")).toBe("-1.234,5");
  });

  it("rechaza lo que no es un decimal con punto", () => {
    expect(() => formatDecimal("7.300,25")).toThrow(RangeError);
    expect(() => formatDecimal("")).toThrow(RangeError);
  });
});

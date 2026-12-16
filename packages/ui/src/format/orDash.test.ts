import { describe, expect, it } from "vitest";
import {
  calendarDateOrDash,
  dateOrDash,
  dateTimeOrDash,
  fxOrDash,
  moneyOrDash,
  pygOrDash,
  quantityOrDash,
} from "./orDash";

describe("frontend-spec.md §7 · formateadores que no rompen la pantalla (WP-E18)", () => {
  it("presentan igual que los formateadores de packages/ui/format", () => {
    expect(pygOrDash("1450000")).toBe("Gs. 1.450.000");
    expect(moneyOrDash("14000", "USD")).toBe("USD 140,00");
    expect(moneyOrDash("14000", "PYG")).toBe("Gs. 14.000");
    expect(fxOrDash("7300.25")).toBe("7.300,25");
    expect(quantityOrDash("0.15", "ml")).toBe("0,15 ml");
    expect(dateOrDash("2025-01-01T02:30:00Z")).toBe("31/12/2024");
    expect(dateTimeOrDash("2025-01-01T12:30:00Z")).toContain("01/01/2025");
    expect(calendarDateOrDash("2025-01-01")).toBe("01/01/2025");
  });

  it("un dato ausente o inválido se ve «—»", () => {
    expect(pygOrDash("abc")).toBe("—");
    expect(moneyOrDash("1,5", "USD")).toBe("—");
    expect(fxOrDash(null)).toBe("—");
    expect(fxOrDash("x")).toBe("—");
    expect(quantityOrDash("no", "unit")).toBe("—");
    expect(dateOrDash(null)).toBe("—");
    expect(dateOrDash("ayer")).toBe("—");
    expect(dateTimeOrDash(null)).toBe("—");
    expect(calendarDateOrDash("2025-02-30")).toBe("—");
  });

  it("una fecha calendario sin hora que no es un instante se muestra igual", () => {
    expect(dateOrDash("2027-03-04")).toBe("04/03/2027");
  });
});

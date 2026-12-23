import { describe, expect, it } from "vitest";
import {
  asuncionDay,
  asuncionInstant,
  formatCalendarDate,
  formatInstantDate,
  formatInstantDateTime,
} from "./date";

describe("frontend-spec.md §4 · fechas en America/Asuncion", () => {
  it("conserva una fecha calendario del DTO de inventario", () => {
    expect(formatCalendarDate("2025-01-01T00:00:00.000Z")).toBe("01/01/2025");
    expect(formatCalendarDate("2025-01-01")).toBe("01/01/2025");
  });

  it("usa UTC−3 en enero luego del cambio legal de 2024", () => {
    expect(formatInstantDate("2025-01-01T03:30:00Z")).toBe("01/01/2025");
    expect(formatInstantDate("2025-01-01T02:30:00Z")).toBe("31/12/2024");
  });

  it("usa UTC−3 también en julio", () => {
    expect(formatInstantDate(new Date("2025-07-01T03:30:00Z"))).toBe("01/07/2025");
    expect(formatInstantDate("2025-07-01T02:30:00Z")).toBe("30/06/2025");
  });

  it("rechaza fechas calendario imposibles y representaciones ambiguas", () => {
    expect(() => formatCalendarDate("2025-02-30")).toThrow(RangeError);
    expect(() => formatCalendarDate("2025-02-30T00:00:00.000Z")).toThrow(RangeError);
    expect(() => formatCalendarDate("2025-01-01T03:00:00.000Z")).toThrow(RangeError);
  });

  it("rechaza instantes sin zona y fechas imposibles", () => {
    expect(() => formatInstantDate("2025-01-01")).toThrow(RangeError);
    expect(() => formatInstantDate("2025-01-01T03:30:00")).toThrow(RangeError);
    expect(() => formatInstantDate("2025-02-30T12:00:00Z")).toThrow(RangeError);
    expect(() => formatInstantDate(new Date(Number.NaN))).toThrow(RangeError);
  });
});

describe("frontend-spec.md §4 · fecha y hora de un instante en America/Asuncion", () => {
  it("convierte a UTC−3 con la hora de 24 horas", () => {
    expect(formatInstantDateTime("2025-01-01T03:30:00Z")).toBe("01/01/2025 00:30");
    expect(formatInstantDateTime("2025-01-01T02:30:00Z")).toBe("31/12/2024 23:30");
    expect(formatInstantDateTime(new Date("2025-07-01T15:05:00Z"))).toBe("01/07/2025 12:05");
  });

  it("rechaza un instante sin zona", () => {
    expect(() => formatInstantDateTime("2025-01-01T03:30:00")).toThrow(RangeError);
  });
});

describe("frontend-spec.md §4 · el día calendario de Asunción para filtrar y fechar (WP-T06)", () => {
  it("el comienzo de un día es las 03:00 UTC desde que Paraguay quedó en UTC-3", () => {
    expect(asuncionInstant("2026-12-01")).toBe("2026-12-01T03:00:00.000Z");
    expect(asuncionInstant("2026-12-01", 12)).toBe("2026-12-01T15:00:00.000Z");
  });

  it("antes de 2024, en invierno, el desfase era UTC-4", () => {
    expect(asuncionInstant("2023-07-01")).toBe("2023-07-01T04:00:00.000Z");
  });

  it("el día de un instante es el de Asunción, no el de UTC", () => {
    expect(asuncionDay("2026-12-02T02:30:00.000Z")).toBe("2026-12-01");
    expect(asuncionDay("2026-12-02T03:00:00.000Z")).toBe("2026-12-02");
  });

  it("un día que no existe se rechaza", () => {
    expect(() => asuncionInstant("2026-02-30")).toThrow(RangeError);
  });
});

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { dashboardInventorySchema, dashboardSalesSchema } from "./dashboard.js";

/** Todas las claves que un esquema puede emitir, en cualquier nivel. */
function keysOf(schema: z.ZodType): string[] {
  const keys: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node !== "object" || node === null) return;
    const record = node as Record<string, unknown>;
    if (typeof record.properties === "object" && record.properties !== null) {
      keys.push(...Object.keys(record.properties));
    }
    Object.values(record).forEach(walk);
  };
  walk(z.toJSONSchema(schema));
  return keys;
}

const FORBIDDEN = /cost|cogs|landed|supplier|margin|profit|fx/i;

describe("docs/security-spec.md §3 · el tablero sin `sales.cogs:read` no lleva costos ni márgenes (RN-VTA-13)", () => {
  it.each([
    ["ventas", dashboardSalesSchema],
    ["inventario", dashboardInventorySchema],
  ])("el esquema de %s no declara ninguna clave prohibida, en ningún nivel", (_name, schema) => {
    const keys = keysOf(schema);

    expect(keys.length).toBeGreaterThan(5);
    expect(keys.filter((key) => FORBIDDEN.test(key))).toEqual([]);
  });

  it("el total del mes no es parte de las ventas que lee el vendedor (WP-E15)", () => {
    expect(keysOf(dashboardSalesSchema)).not.toContain("month");
  });

  it("rechaza un campo de costo agregado a una venta reciente", () => {
    const result = dashboardSalesSchema.shape.recent.element.safeParse({
      id: "11111111-1111-4111-a111-111111111111",
      code: "VTA-2026-0001",
      customerName: null,
      totalPyg: "110000",
      confirmedAt: "2026-12-10T12:00:00.000Z",
      cogsPyg: "50000",
    });

    expect(result.success).toBe(false);
  });

  it("el importe es un string entero, nunca un número", () => {
    const total = dashboardSalesSchema.shape.today;

    expect(total.safeParse({ count: 1, totalPyg: "9007199254740993" }).success).toBe(true);
    expect(total.safeParse({ count: 1, totalPyg: 110000 }).success).toBe(false);
  });
});

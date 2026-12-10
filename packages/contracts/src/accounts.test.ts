import { describe, expect, it } from "vitest";
import {
  accountOptionSchema,
  accountSchema,
  adjustAccountInput,
  createAccountInput,
  listAccountMovementsInput,
} from "./accounts.js";

const ID = "11111111-1111-4111-a111-111111111111";

const option = {
  id: ID,
  name: "Banco",
  type: "bank",
  currency: "PYG",
  isCashbox: false,
};

describe("RN-TES-06 · la lista para cobrar no lleva saldos ni datos contables", () => {
  it("acepta solo sus cinco campos", () => {
    expect(accountOptionSchema.parse(option)).toEqual(option);
  });

  it.each([
    "balanceMinor",
    "chartAccountId",
    "chartAccountCode",
    "chartAccountName",
    "movements",
    "amountPyg",
    "unitLandedCostPyg",
    "supplierId",
  ])("rechaza la clave prohibida %s", (key) => {
    expect(accountOptionSchema.safeParse({ ...option, [key]: "1" }).success).toBe(false);
  });

  it("el DTO administrativo exige el saldo: no es el mismo con campos opcionales", () => {
    expect(accountSchema.safeParse(option).success).toBe(false);
  });
});

describe("RN-TES-01 · entradas de las cuentas", () => {
  const input = { name: "  Banco  ", type: "bank", currency: "PYG" };

  it("recorta el nombre y no admite claves de más", () => {
    expect(createAccountInput.parse(input)).toMatchObject({ name: "Banco" });
    expect(createAccountInput.safeParse({ ...input, isCashbox: true }).success).toBe(false);
    expect(createAccountInput.safeParse({ ...input, balanceMinor: "5" }).success).toBe(false);
  });

  it.each(["0", "-5", "1.5", "100000000000000", 100])(
    "rechaza %s como importe del saldo inicial",
    (amountMinor) => {
      const parsed = createAccountInput.safeParse({ ...input, openingBalance: { amountMinor } });
      expect(parsed.success).toBe(false);
    },
  );

  it("el ajuste exige motivo", () => {
    const adjust = { accountId: ID, change: "decrease", amountMinor: "10", reason: "   " };
    expect(adjustAccountInput.safeParse(adjust).success).toBe(false);
    expect(adjustAccountInput.safeParse({ ...adjust, reason: "Error de carga" }).success).toBe(
      true,
    );
  });

  it("el extracto filtra por instantes ISO", () => {
    expect(listAccountMovementsInput.safeParse({ accountId: ID, from: "2026-12-01" }).success).toBe(
      false,
    );
    expect(
      listAccountMovementsInput.safeParse({ accountId: ID, from: "2026-12-01T00:00:00.000Z" })
        .success,
    ).toBe(true);
  });
});

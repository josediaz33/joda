import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";
import { translateRoleWriteError } from "./service.js";

function appCodeOf(fn: () => never): unknown {
  try {
    fn();
  } catch (error) {
    return error instanceof TRPCError ? (error.cause as { code?: string }).code : error;
  }
  return undefined;
}

describe("WP-B11c · el 23514 de tocar un rol de sistema se responde con un mensaje (0033)", () => {
  it("el 23514 de `guard_system_roles` por SQL crudo (P2010) es CONFLICT_SYSTEM_ROLE", () => {
    const error = { name: "PrismaClientKnownRequestError", code: "P2010", meta: { code: "23514" } };

    expect(appCodeOf(() => translateRoleWriteError(error))).toBe("CONFLICT_SYSTEM_ROLE");
  });

  it("un código de rol repetido (23505) es CONFLICT_DUPLICATE_ROLE", () => {
    expect(appCodeOf(() => translateRoleWriteError({ code: "23505" }))).toBe(
      "CONFLICT_DUPLICATE_ROLE",
    );
  });

  it("cualquier otro error sigue de largo, sin traducir (el 42501 lo responde el mapeo general)", () => {
    const error = { code: "42501" };

    expect(appCodeOf(() => translateRoleWriteError(error))).toBe(error);
  });
});

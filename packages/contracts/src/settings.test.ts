import { describe, expect, it } from "vitest";
import {
  createRoleInput,
  createStaffUserInput,
  setStaffUserActiveInput,
  updateRoleInput,
} from "./settings.js";

const roleId = "77777777-7777-4777-a777-777777777781";

describe("docs/api-conventions.md §3 · contratos de administración de usuarios y roles (WP-C24)", () => {
  it("el alta de un usuario rechaza atributos ajenos, como un rol o `is_active` metidos de más", () => {
    const result = createStaffUserInput.safeParse({
      email: "nueva@joda.test",
      fullName: "Nueva Persona",
      authSubject: "auth|nueva",
      isActive: false,
    });

    expect(result.success).toBe(false);
  });

  it("el alta exige un correo válido y el identificador del proveedor", () => {
    expect(
      createStaffUserInput.safeParse({ email: "no-es-correo", fullName: "X", authSubject: "a" })
        .success,
    ).toBe(false);
    expect(
      createStaffUserInput.safeParse({ email: "a@joda.test", fullName: "X", authSubject: "" })
        .success,
    ).toBe(false);
  });

  it("un rol solo acepta permisos del catálogo", () => {
    const result = createRoleInput.safeParse({
      code: "cajero",
      name: "Cajero",
      permissions: ["accounting.cashbox:write", "settings.superuser:write"],
    });

    expect(result.success).toBe(false);
  });

  it("el código de un rol es una palabra en minúsculas, sin espacios", () => {
    expect(
      createRoleInput.safeParse({ code: "Cajero Nocturno", name: "Cajero", permissions: [] })
        .success,
    ).toBe(false);
    expect(
      createRoleInput.safeParse({ code: "cajero_nocturno", name: "Cajero", permissions: [] })
        .success,
    ).toBe(true);
  });

  it("editar un rol no deja cambiar su código ni su marca de sistema", () => {
    const result = updateRoleInput.safeParse({
      id: roleId,
      name: "Cajero",
      permissions: [],
      isSystem: true,
    });

    expect(result.success).toBe(false);
  });

  it("activar o desactivar exige un booleano, no un texto", () => {
    expect(setStaffUserActiveInput.safeParse({ userId: roleId, isActive: "false" }).success).toBe(
      false,
    );
  });
});

describe("docs/api-conventions.md §3 · un texto de solo espacios no es un nombre (WP-C24)", () => {
  it("el nombre, el identificador del proveedor y el nombre de un rol no aceptan solo espacios", () => {
    expect(
      createStaffUserInput.safeParse({
        email: "a@joda.test",
        fullName: "   ",
        authSubject: "auth|a",
      }).success,
    ).toBe(false);
    expect(
      createStaffUserInput.safeParse({
        email: "a@joda.test",
        fullName: "Ana",
        authSubject: "   ",
      }).success,
    ).toBe(false);
    expect(
      createRoleInput.safeParse({ code: "caja_ext", name: "   ", permissions: [] }).success,
    ).toBe(false);
    expect(updateRoleInput.safeParse({ id: roleId, name: "  ", permissions: [] }).success).toBe(
      false,
    );
  });

  it("recorta los espacios de los bordes de lo que sí es un nombre", () => {
    const parsed = createStaffUserInput.parse({
      email: "a@joda.test",
      fullName: "  Ana Gómez ",
      authSubject: " auth|ana ",
    });

    expect(parsed.fullName).toBe("Ana Gómez");
    expect(parsed.authSubject).toBe("auth|ana");
  });
});

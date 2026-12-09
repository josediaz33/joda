import { TRPCError } from "@trpc/server";
import { DatabaseError } from "pg";
import { describe, expect, it } from "vitest";
import {
  DATABASE_MESSAGE_OMITTED,
  originalErrorOf,
  rememberOriginalError,
  reportUnhandledError,
  scrubQueryStrings,
  serializeErrorForLog,
} from "./errorLog.js";

// docs/security-spec.md §9 y RNF-OBS-04 (WP-C25): el serializador de errores de la bitácora.

describe("docs/security-spec.md §9 · un error de la base entra en la bitácora sin sus datos", () => {
  it("de un error de pg quedan el tipo, el SQLSTATE, la restricción y los marcos de la traza; no el mensaje ni detail", () => {
    const error = Object.assign(new Error('duplicate key "ana@correo.com"'), {
      name: "DatabaseError",
      code: "23505",
      constraint: "customers_email_key",
      detail: "Key (email)=(ana@correo.com) already exists.",
    });

    const logged = serializeErrorForLog(error);

    expect(logged).toMatchObject({
      type: "DatabaseError",
      message: DATABASE_MESSAGE_OMITTED,
      code: "23505",
      constraint: "customers_email_key",
    });
    expect(logged.stack).toMatch(/^\s+at /);
    expect(JSON.stringify(logged)).not.toContain("ana@correo.com");
  });

  it('de un DatabaseError real de pg (name "error") quedan el SQLSTATE y la restricción, no el mensaje ni detail', () => {
    const error = new DatabaseError('duplicate key "ana@correo.com"', 0, "error");
    error.code = "23505";
    error.constraint = "customers_email_key";
    error.detail = "Key (email)=(ana@correo.com) already exists.";

    const logged = serializeErrorForLog(error);

    expect(logged).toMatchObject({
      type: "error",
      message: DATABASE_MESSAGE_OMITTED,
      code: "23505",
      constraint: "customers_email_key",
    });
    expect(JSON.stringify(logged)).not.toContain("ana@correo.com");
  });

  it('un error con name "error" y sin SQLSTATE (el del driver sin código) tampoco registra el mensaje', () => {
    const error = Object.assign(new Error("valor 4567890 inválido"), { name: "error" });

    expect(JSON.stringify(serializeErrorForLog(error))).not.toContain("4567890");
  });

  it("de un error de Prisma (que pone los argumentos de la consulta en el mensaje) no queda el mensaje", () => {
    const error = Object.assign(
      new Error(
        "Invalid `prisma.customer.create()` invocation:\n{ data: { name: 'Ana Benítez' } }",
      ),
      { name: "PrismaClientValidationError" },
    );

    expect(JSON.stringify(serializeErrorForLog(error))).not.toContain("Benítez");
  });

  it("un P2010 lleva el código de Prisma y el SQLSTATE", () => {
    const error = Object.assign(new Error("Raw query failed. Code: `23514`. Message: `x`"), {
      name: "PrismaClientKnownRequestError",
      code: "P2010",
      meta: { code: "23514" },
    });

    expect(serializeErrorForLog(error)).toMatchObject({ code: "P2010/23514" });
  });

  it("un TRPCError que envuelve un error de la base tampoco registra el mensaje copiado", () => {
    const pgError = Object.assign(new Error("valor 4567890 duplicado"), { code: "23505" });
    const wrapped = new TRPCError({ code: "INTERNAL_SERVER_ERROR", cause: pgError });

    const text = JSON.stringify(serializeErrorForLog(wrapped));

    expect(text).not.toContain("4567890");
    expect(serializeErrorForLog(wrapped)).toMatchObject({
      type: "TRPCError",
      cause: { code: "23505" },
    });
  });
});

describe("RNF-OBS-04 · un error que no es de la base conserva su mensaje, sin query string", () => {
  it("el mensaje y la traza pierden el query string de cualquier ruta", () => {
    const error = new Error('falló GET "/trpc/sales.customer.search?input=Ben%C3%ADtez" (GET)');

    const logged = serializeErrorForLog(error);

    expect(logged.message).toBe('falló GET "/trpc/sales.customer.search" (GET)');
    expect(logged.stack).not.toContain("input=");
  });

  it("lo que no es un objeto se registra solo por su tipo", () => {
    expect(serializeErrorForLog("texto con datos")).toEqual({
      type: "string",
      message: "",
      stack: "",
    });
  });

  it("una cadena de causas cíclica no cuelga el serializador", () => {
    const first = new Error("uno") as Error & { cause?: unknown };
    const second = new Error("dos", { cause: first });
    first.cause = second;

    expect(() => serializeErrorForLog(first)).not.toThrow();
  });

  it("el query string se corta entero aunque lleve una comilla simple (O'Brien)", () => {
    expect(
      scrubQueryStrings("falló /trpc/sales.customer.search?input=O'Brien%204567890 otra vez"),
    ).toBe("falló /trpc/sales.customer.search otra vez");
    expect(scrubQueryStrings("en '/ruta/o'brien?x=O'Brien' sigue")).not.toContain("Brien");
  });

  it("un texto sin rutas queda igual; ¿preguntas? incluidas", () => {
    expect(scrubQueryStrings("¿Seguro? sí")).toBe("¿Seguro? sí");
    expect(scrubQueryStrings("ver https://h/x?a=1 y /y#z")).toBe("ver https://h/x y /y");
  });
});

describe("RNF-OBS-04 · el reporte usa el error crudo que el mapeador dejó recordado", () => {
  it("el reporte de un 500 traducido lleva el SQLSTATE original, no el ApiError genérico", () => {
    const original = Object.assign(new Error("x"), { code: "XX000" });
    const translated = rememberOriginalError(
      new TRPCError({ code: "INTERNAL_SERVER_ERROR" }),
      original,
    );
    const reports: Record<string, unknown>[] = [];

    reportUnhandledError({ error: (details) => reports.push(details) }, translated, {
      procedure: "a.b",
    });

    expect(originalErrorOf(translated)).toBe(original);
    expect(reports).toEqual([{ procedure: "a.b", err: original }]);
    expect(Object.keys(translated)).not.toContain("joda.originalError");
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { usarMensajesDeZodEnEspanol } from "./locale.js";

// Vuelve al inglés por defecto para no contaminar los demás archivos de prueba.
afterEach(() => z.config(z.locales.en()));

describe("WP-M14 · mensajes de validación de Zod en español", () => {
  const nonEmpty = z.string().min(1);

  it("sin configurar, Zod habla inglés", () => {
    const result = nonEmpty.safeParse("");
    expect(result.success ? "" : result.error.issues[0]?.message).toMatch(/too small/i);
  });

  it("configurado, un texto vacío y un tipo equivocado dan un mensaje en español", () => {
    usarMensajesDeZodEnEspanol();
    const empty = nonEmpty.safeParse("");
    const wrongType = nonEmpty.safeParse(5);
    expect(empty.success ? "" : empty.error.issues[0]?.message).toMatch(/pequeño|caracter/i);
    expect(wrongType.success ? "" : wrongType.error.issues[0]?.message).toMatch(/inválid/i);
  });

  it("llamarlo dos veces no cambia nada", () => {
    usarMensajesDeZodEnEspanol();
    usarMensajesDeZodEnEspanol();
    const result = nonEmpty.safeParse("");
    expect(result.success ? "" : result.error.issues[0]?.message).toMatch(/pequeño|caracter/i);
  });
});

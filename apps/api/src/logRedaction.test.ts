import { describe, expect, it } from "vitest";
import { REDACTED, isSensitiveLogKey, redactLogObject } from "./logRedaction.js";

// docs/security-spec.md §9 (WP-C25): la tachadura recursiva de la bitácora.
describe("docs/security-spec.md §9 · redactLogObject recorre los objetos de la línea sin equivocarse", () => {
  it("un objeto referido desde dos claves (x e y) no es un ciclo", () => {
    const shared = { valor: 1, password: "p" };

    const result = redactLogObject({ x: shared, y: shared, z: [shared, shared] });

    expect(result).toEqual({
      x: { valor: 1, password: REDACTED },
      y: { valor: 1, password: REDACTED },
      z: [
        { valor: 1, password: REDACTED },
        { valor: 1, password: REDACTED },
      ],
    });
  });

  it("un ciclo verdadero se corta y no cuelga ni lanza", () => {
    const ciclico: Record<string, unknown> = { nombre: "a" };
    ciclico.yo = ciclico;

    const result = redactLogObject({ ciclico });

    expect(result).toEqual({ ciclico: { nombre: "a", yo: "[circular]" } });
  });

  it("más allá de la profundidad máxima el árbol se corta, y un secreto profundo no se escribe", () => {
    let nodo: Record<string, unknown> = { password: "valor-profundo" };
    for (let nivel = 0; nivel < 20; nivel++) nodo = { dentro: nodo };

    const text = JSON.stringify(redactLogObject({ raiz: nodo }));

    expect(text).toContain("[demasiado profundo]");
    expect(text).not.toContain("valor-profundo");
  });

  it("statusCode y appCode no se tachan; code, solo exacto", () => {
    expect(isSensitiveLogKey("statusCode")).toBe(false);
    expect(isSensitiveLogKey("appCode")).toBe(false);
    expect(isSensitiveLogKey("code")).toBe(true);
    expect(isSensitiveLogKey("Code")).toBe(true);
  });
});

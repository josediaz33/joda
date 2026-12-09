import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import {
  CSRF_COOKIE,
  CSRF_HEADER,
  csrfTokensMatch,
  generateCsrfToken,
  isCsrfRequestValid,
} from "./csrf.js";

// docs/security-spec.md §5 (fila «CSRF»), WP-C26. Sin regla RN-XXX: es
// transporte, misma excepción que trpc/router.test.ts.
const TOKEN = "a".repeat(43);

function request(
  method: string,
  cookie: string | undefined,
  header: string | string[] | undefined,
): FastifyRequest {
  return {
    method,
    cookies: cookie === undefined ? {} : { [CSRF_COOKIE]: cookie },
    headers: header === undefined ? {} : { [CSRF_HEADER]: header },
  } as unknown as FastifyRequest;
}

describe("docs/security-spec.md §5 · token CSRF de doble envío (WP-C26)", () => {
  it("el token generado tiene 32 bytes en base64url y no se repite", () => {
    const first = generateCsrfToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateCsrfToken()).not.toBe(first);
  });

  it("la comparación distingue tokens distintos, incluso de largo distinto, sin lanzar", () => {
    expect(csrfTokensMatch(TOKEN, TOKEN)).toBe(true);
    expect(csrfTokensMatch(TOKEN, "b".repeat(43))).toBe(false);
    expect(csrfTokensMatch(TOKEN, "a".repeat(42))).toBe(false);
    expect(csrfTokensMatch(TOKEN, "")).toBe(false);
  });

  it("GET, HEAD y OPTIONS no exigen token", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      expect(isCsrfRequestValid(request(method, undefined, undefined))).toBe(true);
    }
  });

  it("toda escritura exige cookie y cabecera iguales y bien formadas", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(isCsrfRequestValid(request(method, TOKEN, TOKEN))).toBe(true);
      expect(isCsrfRequestValid(request(method, undefined, undefined))).toBe(false);
      expect(isCsrfRequestValid(request(method, TOKEN, undefined))).toBe(false);
      expect(isCsrfRequestValid(request(method, undefined, TOKEN))).toBe(false);
      expect(isCsrfRequestValid(request(method, TOKEN, "b".repeat(43)))).toBe(false);
    }
  });

  it("un valor que no tiene la forma de un token no vale, aunque cookie y cabecera coincidan", () => {
    for (const value of ["", "corto", "a".repeat(44), `${"a".repeat(42)}=`, "a".repeat(42) + " "]) {
      expect(isCsrfRequestValid(request("POST", value, value))).toBe(false);
    }
  });

  it("una cabecera repetida (arreglo) se rechaza en vez de elegir una", () => {
    expect(isCsrfRequestValid(request("POST", TOKEN, [TOKEN, TOKEN]))).toBe(false);
  });
});

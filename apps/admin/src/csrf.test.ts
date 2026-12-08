// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCsrfFetch, readCsrfToken } from "./csrf";

// docs/security-spec.md §5 (fila «CSRF»), WP-C26: el admin copia el token de la cookie a la cabecera
// en toda petición que escribe. jsdom no acepta cookies `__Host-` desde http: se simula la lectura.
const TOKEN = "t".repeat(43);

function stubCookie(value: string) {
  vi.spyOn(document, "cookie", "get").mockReturnValue(value);
}

function okResponse() {
  return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
}

afterEach(() => vi.restoreAllMocks());

describe("docs/security-spec.md §5 · el admin manda el token CSRF de doble envío (WP-C26)", () => {
  it("lee la cookie CSRF entre otras y devuelve null si no está", () => {
    expect(readCsrfToken(`otra=1; __Host-joda_csrf=${TOKEN}; x=y`)).toBe(TOKEN);
    expect(readCsrfToken("otra=1")).toBeNull();
    expect(readCsrfToken("")).toBeNull();
    expect(readCsrfToken("__Host-joda_csrf=")).toBeNull();
  });

  it("una escritura lleva la cabecera con el valor de la cookie y la cookie de sesión", async () => {
    stubCookie(`__Host-joda_csrf=${TOKEN}`);
    const baseFetch = vi.fn().mockResolvedValue(okResponse());

    await createCsrfFetch(baseFetch)("/trpc/catalog.category.create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });

    expect(baseFetch).toHaveBeenCalledTimes(1);
    const init = baseFetch.mock.calls[0]![1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get("x-csrf-token")).toBe(TOKEN);
    expect(headers.get("content-type")).toBe("application/json");
    expect(init.credentials).toBe("include");
  });

  it("una lectura no lleva la cabecera", async () => {
    stubCookie(`__Host-joda_csrf=${TOKEN}`);
    const baseFetch = vi.fn().mockResolvedValue(okResponse());

    await createCsrfFetch(baseFetch)("/trpc/catalog.product.list?input=%7B%7D");

    const init = baseFetch.mock.calls[0]![1] as RequestInit;
    expect(new Headers(init.headers).get("x-csrf-token")).toBeNull();
    expect(init.credentials).toBe("include");
  });

  it("sin cookie, pide una con una lectura antes de escribir y usa la que llega", async () => {
    const cookie = vi.spyOn(document, "cookie", "get");
    cookie.mockReturnValueOnce("").mockReturnValue(`__Host-joda_csrf=${TOKEN}`);
    const baseFetch = vi.fn().mockResolvedValue(okResponse());

    await createCsrfFetch(baseFetch)("/trpc/auth.session.login", { method: "POST", body: "{}" });

    expect(baseFetch).toHaveBeenCalledTimes(2);
    expect(baseFetch.mock.calls[0]![0]).toBe("/trpc/auth.session.current");
    const init = baseFetch.mock.calls[1]![1] as RequestInit;
    expect(new Headers(init.headers).get("x-csrf-token")).toBe(TOKEN);
  });

  it("si ni así hay cookie, la escritura sale sin cabecera y decide la API", async () => {
    stubCookie("");
    const baseFetch = vi.fn().mockResolvedValue(okResponse());

    await createCsrfFetch(baseFetch)("/trpc/auth.session.login", { method: "POST", body: "{}" });

    const init = baseFetch.mock.calls[1]![1] as RequestInit;
    expect(new Headers(init.headers).get("x-csrf-token")).toBeNull();
  });
});

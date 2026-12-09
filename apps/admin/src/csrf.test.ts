// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { decantErrorMessage } from "./components/decants/decantErrors";
import { inventoryErrorMessage } from "./components/inventory/inventoryErrors";
import { releaseErrorMessage } from "./components/inventory/serialErrors";
import { purchasingErrorMessage } from "./components/purchasing/purchasingErrors";
import { saleErrorMessage } from "./components/sales/salesErrors";
import { CSRF_RELOAD_MESSAGE, createCsrfFetch, readCsrfToken } from "./csrf";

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

  it("dos escrituras simultáneas sin cookie comparten una sola lectura para pedirla", async () => {
    const cookie = vi.spyOn(document, "cookie", "get");
    cookie
      .mockReturnValueOnce("")
      .mockReturnValueOnce("")
      .mockReturnValue(`__Host-joda_csrf=${TOKEN}`);
    const baseFetch = vi.fn().mockResolvedValue(okResponse());
    const csrfFetch = createCsrfFetch(baseFetch);

    await Promise.all([
      csrfFetch("/trpc/a", { method: "POST", body: "{}" }),
      csrfFetch("/trpc/b", { method: "POST", body: "{}" }),
    ]);

    const urls = baseFetch.mock.calls.map((call) => call[0]);
    expect(urls.filter((url) => url === "/trpc/auth.session.current")).toHaveLength(1);
    expect(urls).toHaveLength(3);
  });

  it("el valor de la cookie se copia tal cual, sin decodificar", () => {
    expect(readCsrfToken("__Host-joda_csrf=a%2Bb")).toBe("a%2Bb");
  });

  it("todo mapeador de errores de escritura muestra «recargá la página» ante FORBIDDEN_CSRF", () => {
    const cause = Object.assign(new Error("texto de la API"), {
      data: { appCode: "FORBIDDEN_CSRF" },
    });
    expect(decantErrorMessage(cause, "x")).toBe(CSRF_RELOAD_MESSAGE);
    expect(inventoryErrorMessage(cause, "x", { action: "adjust", uom: "unit" })).toBe(
      CSRF_RELOAD_MESSAGE,
    );
    expect(releaseErrorMessage(cause)).toBe(CSRF_RELOAD_MESSAGE);
    expect(purchasingErrorMessage(cause, "x")).toBe(CSRF_RELOAD_MESSAGE);
    expect(saleErrorMessage(cause, "x")).toBe(CSRF_RELOAD_MESSAGE);
  });
});

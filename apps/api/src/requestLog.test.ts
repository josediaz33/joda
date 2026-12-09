import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { buildServer } from "./index.js";
import { pathWithoutQuery } from "./requestLog.js";
import { withCsrf } from "./trpc/testCsrf.js";

// docs/security-spec.md §9 (WP-E08c): las bitácoras no llevan datos personales. La búsqueda de
// clientes viaja por GET con el texto en `?input=…`; el log de la petición no lo puede registrar.
describe("docs/security-spec.md §9 · el log de las peticiones no registra el query string", () => {
  it("una búsqueda de clientes por GET no deja el texto buscado en el log, en ninguna forma", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildServer(null, null, undefined, stream);
    const input = JSON.stringify({ query: "Benítez 4567890" });
    try {
      await app.inject({
        method: "GET",
        url: `/trpc/sales.customer.search?input=${encodeURIComponent(input)}`,
      });
      await app.inject({ method: "GET", url: "/?q=Benítez%204567890" });
    } finally {
      await app.close();
    }

    const log = lines.join("");
    expect(log).toContain('"url":"/trpc/sales.customer.search"');
    for (const leaked of ["4567890", "Ben", encodeURIComponent("Benítez"), "input="]) {
      expect(log).not.toContain(leaked);
    }
  });

  it("una ruta que no existe, por GET y por POST (con token CSRF y sin él), no deja el texto en el log", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      },
    });
    const app = buildServer(null, null, undefined, stream);
    // Con el token CSRF el POST llega al 404; sin él, la guarda de WP-C26 lo corta antes con 403.
    const withToken = withCsrf(buildServer(null, null, undefined, stream));
    const query = `input=${encodeURIComponent(JSON.stringify({ query: "Benítez 4567890" }))}`;
    const url = `/api/trpc/sales.customer.search?${query}`;
    const responses = [];
    try {
      responses.push(await app.inject({ method: "GET", url }));
      responses.push(await withToken.inject({ method: "POST", url, payload: {} }));
      responses.push(await app.inject({ method: "POST", url, payload: {} }));
    } finally {
      await app.close();
      await withToken.close();
    }

    for (const [response, method] of [
      [responses[0]!, "GET"],
      [responses[1]!, "POST"],
    ] as const) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({
        message: `Route ${method}:${url} not found`,
        error: "Not Found",
        statusCode: 404,
      });
    }
    expect(responses[2]!.statusCode).toBe(403);
    expect(responses[2]!.json()).toMatchObject({ code: "FORBIDDEN_CSRF" });
    const log = lines.join("");
    expect(log).toContain("Route GET:/api/trpc/sales.customer.search not found");
    expect(log).toContain("Route POST:/api/trpc/sales.customer.search not found");
    for (const leaked of ["4567890", "Ben", "input="]) {
      expect(log).not.toContain(leaked);
    }
  });

  it("la ruta se corta en el primer ? o #", () => {
    expect(pathWithoutQuery("/trpc/a.b?input=x")).toBe("/trpc/a.b");
    expect(pathWithoutQuery("/a#b?c")).toBe("/a");
    expect(pathWithoutQuery("/sin-query")).toBe("/sin-query");
  });
});

import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { buildServer } from "./index.js";
import { pathWithoutQuery } from "./requestLog.js";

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

  it("la ruta se corta en el primer ? o #", () => {
    expect(pathWithoutQuery("/trpc/a.b?input=x")).toBe("/trpc/a.b");
    expect(pathWithoutQuery("/a#b?c")).toBe("/a");
    expect(pathWithoutQuery("/sin-query")).toBe("/sin-query");
  });
});

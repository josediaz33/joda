// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";

afterEach(() => vi.unstubAllGlobals());

// WP-E15. La API rechaza con 414 un lote cuya ruta pasa de 100 caracteres (WP-E15c), y el inicio pide
// varios bloques en el mismo instante: los de `dashboard.*` salen cada uno en su petición.
describe("docs/api-conventions.md §1 · el inicio no agrupa sus consultas en un lote (WP-E15)", () => {
  it("tres bloques pedidos a la vez son tres peticiones, sin lote", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ result: { data: {} } }), {
        headers: { "content-type": "application/json" },
      });
    });

    await Promise.allSettled([
      api.dashboardSales(),
      api.dashboardMargin(),
      api.dashboardInventory(),
    ]);

    expect(urls.map((url) => url.split("?")[0])).toEqual([
      "/trpc/dashboard.sales",
      "/trpc/dashboard.margin",
      "/trpc/dashboard.inventory",
    ]);
  });
});

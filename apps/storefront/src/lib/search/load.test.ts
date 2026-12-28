import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSearch } from "./load";

afterEach(() => vi.unstubAllGlobals());

describe("WP-S13 · el índice se pide una sola vez y un fallo no deja el buscador roto", () => {
  it("tras un error reintenta, y después reutiliza lo que ya trajo", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValue(new Response('{"products":[],"suggested":[]}'));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadSearch()).rejects.toThrow("HTTP 500");
    await loadSearch();
    await loadSearch();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledWith("/buscador-index.json");
  });
});

import { describe, expect, it, vi } from "vitest";

const configure = vi.hoisted(() => vi.fn());

vi.mock("@joda/contracts", () => ({ usarMensajesDeZodEnEspanol: configure }));
vi.mock("./App", () => ({ App: () => null }));
vi.mock("react-dom/client", () => ({ createRoot: () => ({ render: vi.fn() }) }));

describe("WP-M14 · el admin configura los mensajes de Zod en español al arrancar", () => {
  it("main.tsx llama usarMensajesDeZodEnEspanol una vez", async () => {
    vi.stubGlobal("document", { getElementById: () => ({}) });

    await import("./main");

    expect(configure).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

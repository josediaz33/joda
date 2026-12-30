// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEARCH_PRODUCTS } from "@/lib/search/fixtures";
import { buildSearchIndex } from "@/lib/search/index-data";
import { HeaderSearch, SKELETON_DELAY } from "./header-search";
import { OffersProvider } from "./offers-provider";
import { CASCADE_MAX_DELAY } from "./use-cascade";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const INDEX = buildSearchIndex(SEARCH_PRODUCTS, {
  decants: ["lattafa-khamrah"],
  watches: ["casio-mtp"],
  perfumes: [],
});

/** El índice queda en el aire hasta que la prueba lo entrega (o lo rechaza). */
let deliver: () => void;
let fail: () => void;
const animate = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    () =>
      new Promise<Response>((resolve, reject) => {
        deliver = () => resolve(new Response(JSON.stringify(INDEX)));
        fail = () => reject(new Error("sin red"));
      }),
  );
  animate.mockClear();
  Element.prototype.animate = animate;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "animate");
});

const input = () => screen.getByRole("combobox");
const panel = () => document.querySelector<HTMLElement>(".search-panel")!;
const skeleton = () => document.querySelector(".search-skeleton");
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Espera a que terminen las promesas de la carga (incluida la del motor, que es un import). */
const settle = async (done: () => boolean) => {
  for (let i = 0; i < 100 && !done(); i += 1) await wait(10);
};

async function open() {
  render(
    <OffersProvider
      data={{
        window: { startsAt: null, endsAt: null },
        navLabel: "Navidad",
        buildTime: 0,
        offers: [],
        hasCombos: false,
      }}
    >
      <HeaderSearch />
    </OffersProvider>,
  );
  act(() => input().focus());
}

// Va primera: la carga fallida no queda guardada y las que siguen vuelven a pedir el índice.
describe("WP-S28 · el error de carga sigue a la vista", () => {
  it("si el índice falla después de las siluetas, lo dice en el panel", async () => {
    await open();
    await wait(SKELETON_DELAY);
    await act(async () => fail());
    await settle(() => !skeleton());
    expect([skeleton(), panel().hidden]).toEqual([null, false]);
    expect(panel().textContent).toContain("No pudimos cargar las sugerencias");
  });
});

describe("WP-S28 · las siluetas salen solo si el índice tarda", () => {
  // El pedido es uno por visita (módulo): esta prueba deja cargado el índice para las siguientes.
  it("antes del umbral no hay nada; después, siluetas; al llegar, resultados", async () => {
    await open();
    await wait(SKELETON_DELAY - 1);
    expect([skeleton(), panel().hidden]).toEqual([null, true]);
    await wait(1);
    expect([skeleton() !== null, panel().hidden]).toEqual([true, false]);
    expect(screen.getByRole("status").textContent).toBe("Cargando…");
    await act(async () => deliver());
    await settle(() => !skeleton());
    expect([skeleton(), screen.queryAllByRole("option").length > 0]).toEqual([null, true]);
  });
});

describe("WP-S28 · los resultados entran en cascada corta", () => {
  it("el último no se retrasa más del tope y escribir de a una letra no la repite", async () => {
    await open();
    await act(async () => deliver());
    await settle(() => screen.queryAllByRole("option").length > 0);
    animate.mockClear();
    fireEvent.change(input(), { target: { value: "a" } });
    const delays = animate.mock.calls.map(([, options]) => options.delay as number);
    expect(delays.length).toBe(screen.getAllByRole("option").length);
    expect(Math.max(...delays)).toBeLessThanOrEqual(CASCADE_MAX_DELAY);
    animate.mockClear();
    fireEvent.change(input(), { target: { value: "am" } });
    expect(animate).not.toHaveBeenCalled();
  });

  it("con «menos movimiento» no hay cascada", async () => {
    vi.stubGlobal("matchMedia", (media: string) => ({ matches: media.includes("reduced") }));
    await open();
    await settle(() => screen.queryAllByRole("option").length > 0);
    fireEvent.change(input(), { target: { value: "amber" } });
    expect(animate).not.toHaveBeenCalled();
  });
});

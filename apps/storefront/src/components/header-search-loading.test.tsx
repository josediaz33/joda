// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEngine } from "@/lib/search/engine";
import { SEARCH_PRODUCTS } from "@/lib/search/fixtures";
import type { SearchData } from "@/lib/search/load";
import { HeaderSearch, SKELETON_DELAY } from "./header-search";
import { OffersProvider } from "./offers-provider";
import { CASCADE_MAX_DELAY } from "./use-cascade";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

/** La carga se sustituye entera: cada prueba decide cuándo llega y nada queda guardado entre ellas. */
const loadSearch = vi.fn<() => Promise<SearchData>>();
vi.mock("@/lib/search/load", () => ({ loadSearch: () => loadSearch() }));

const DATA: SearchData = {
  products: SEARCH_PRODUCTS,
  suggested: SEARCH_PRODUCTS.slice(0, 2),
  search: createEngine(SEARCH_PRODUCTS),
};

let deliver: () => void;
let fail: () => void;
const animate = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  loadSearch.mockReset();
  loadSearch.mockImplementation(
    () =>
      new Promise<SearchData>((resolve, reject) => {
        deliver = () => resolve(DATA);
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
const scrim = () => document.querySelector(".search-scrim");
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const type = (value: string) => fireEvent.change(input(), { target: { value } });

function open() {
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

async function openLoaded() {
  open();
  await act(async () => deliver());
}

describe("WP-S28 · las siluetas salen solo si el índice tarda", () => {
  it("antes del umbral no hay nada; después, siluetas; al llegar, resultados", async () => {
    open();
    await wait(SKELETON_DELAY - 1);
    expect([skeleton(), panel().hidden]).toEqual([null, true]);
    await wait(1);
    expect([skeleton() !== null, panel().hidden]).toEqual([true, false]);
    expect(screen.getByRole("status").textContent).toBe("Cargando…");
    await act(async () => deliver());
    expect([skeleton(), screen.queryAllByRole("option").length > 0]).toEqual([null, true]);
  });

  it("si llega enseguida no se muestran", async () => {
    await openLoaded();
    await wait(SKELETON_DELAY);
    expect(skeleton()).toBeNull();
  });

  it("si falla después de las siluetas, el panel lo dice", async () => {
    open();
    await wait(SKELETON_DELAY);
    await act(async () => fail());
    expect([skeleton(), panel().hidden]).toEqual([null, false]);
    expect(panel().textContent).toContain("No pudimos cargar las sugerencias");
  });
});

describe("WP-S28 · los resultados entran en cascada corta, una sola vez", () => {
  it("el último no se retrasa más del tope", async () => {
    await openLoaded();
    animate.mockClear();
    type("a");
    const delays = animate.mock.calls.map(([, options]) => options.delay as number);
    expect(delays.length).toBe(screen.getAllByRole("option").length);
    expect(Math.max(...delays)).toBeLessThanOrEqual(CASCADE_MAX_DELAY);
  });

  it("no se repite con cada letra, al pasar por «sin resultados» ni al vaciar", async () => {
    await openLoaded();
    type("a");
    animate.mockClear();
    for (const value of ["am", "amzzz", "am", "", "a"]) type(value);
    expect(animate).not.toHaveBeenCalled();
  });

  it("al volver a abrir corre de nuevo", async () => {
    await openLoaded();
    fireEvent.keyDown(input(), { key: "Escape" });
    animate.mockClear();
    fireEvent.click(input());
    expect(animate).toHaveBeenCalled();
  });

  it("con «menos movimiento» no hay cascada", async () => {
    vi.stubGlobal("matchMedia", (media: string) => ({ matches: media.includes("reduced") }));
    await openLoaded();
    type("amber");
    expect(animate).not.toHaveBeenCalled();
  });
});

describe("WP-S28 · tocar lo oscurecido cierra aunque el campo conserve el foco", () => {
  // Como WebKit táctil: llega el clic sin que el campo pierda el foco antes.
  it("cierra con el clic, sin que el `mousedown` lo haga antes", async () => {
    await openLoaded();
    expect(fireEvent.mouseDown(scrim()!)).toBe(false);
    expect(input().getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(scrim()!);
    expect([input().getAttribute("aria-expanded"), scrim()]).toEqual(["false", null]);
  });
});

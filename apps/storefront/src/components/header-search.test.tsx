// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResolvedOffer } from "@/lib/campaign/offers";
import { SEARCH_PRODUCTS } from "@/lib/search/fixtures";
import { buildSearchIndex } from "@/lib/search/index-data";
import { HeaderSearch } from "./header-search";
import { OffersProvider } from "./offers-provider";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(),
}));

const DURING = new Date("2026-12-23T12:00:00-03:00");
const AFTER = new Date("2027-01-02T00:00:00-03:00");
const WINDOW = { startsAt: null, endsAt: "2026-12-31T23:59:59-03:00" };
const OFFER: ResolvedOffer = {
  key: "khamrah",
  id: "lattafa-khamrah-decant-5",
  slug: "lattafa-khamrah",
  beforePyg: "40000",
  offerPyg: "30000",
  catalogPyg: "40000",
  offerPricePerMlPyg: "6000",
};
const INDEX = buildSearchIndex(SEARCH_PRODUCTS, {
  decants: ["lattafa-khamrah"],
  watches: ["casio-mtp"],
  perfumes: [],
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(DURING);
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(INDEX)));
  push.mockClear();
  replace.mockClear();
  window.history.replaceState(null, "", "/");
});

afterEach(async () => {
  cleanup();
  // El «atrás» que dispara el desmontaje llega después: que no caiga en la prueba siguiente.
  await new Promise((resolve) => setTimeout(resolve, 20));
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const input = () => screen.getByRole("combobox");
const names = () =>
  screen.queryAllByRole("option").map((option) => option.textContent?.replace(/\s+/g, " "));

async function open() {
  render(
    <OffersProvider
      data={{
        window: WINDOW,
        navLabel: "Navidad",
        buildTime: DURING.getTime(),
        offers: [OFFER],
        hasCombos: true,
      }}
    >
      <HeaderSearch />
    </OffersProvider>,
  );
  act(() => input().focus());
  await screen.findByRole("group", { name: "Los más pedidos" });
}

const type = (value: string) => fireEvent.change(input(), { target: { value } });
const press = (key: string) => fireEvent.keyDown(input(), { key });

describe("WP-S13 · el buscador en vivo se usa entero con el teclado (patrón combobox)", () => {
  it("al enfocar ofrece los más pedidos y accesos, sin haber escrito", async () => {
    await open();
    expect(input().getAttribute("aria-expanded")).toBe("true");
    expect(names()).toHaveLength(7);
    expect(screen.getByRole("option", { name: "Combos" })).toBeTruthy();
  });

  it("muestra marca, nombre y precio de lo que se escribe", async () => {
    await open();
    type("kamrah");
    expect(names()[0]).toContain("Lattafa, cítrico Khamrah");
    expect(names()[0]).toContain("30.000");
  });

  it("las flechas recorren las opciones y marcan la activa; Enter la abre", async () => {
    await open();
    type("khamrah");
    press("ArrowDown");
    const [first] = screen.getAllByRole("option");
    expect(first?.getAttribute("aria-selected")).toBe("true");
    expect(input().getAttribute("aria-activedescendant")).toBe(first?.id);
    press("Enter");
    expect(push).toHaveBeenCalledWith("/perfumes/lattafa-khamrah");
    expect(input().getAttribute("aria-expanded")).toBe("false");
  });

  it("flecha arriba desde el campo va a la última opción", async () => {
    await open();
    press("ArrowUp");
    expect(screen.getAllByRole("option").at(-1)?.getAttribute("aria-selected")).toBe("true");
  });

  it("el primer Escape cierra y el segundo limpia el campo", async () => {
    await open();
    type("casio");
    press("Escape");
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect((input() as HTMLInputElement).value).toBe("casio");
    press("Escape");
    expect((input() as HTMLInputElement).value).toBe("");
  });

  it("enviar sin elegir va al catálogo con el texto", async () => {
    await open();
    type("  casio  ");
    fireEvent.submit(screen.getByRole("search"));
    expect(push).toHaveBeenCalledWith("/catalogo?q=casio");
  });

  it("con un error de tipeo que el catálogo no entiende, enviar abre el primer resultado", async () => {
    await open();
    type("kamrah");
    fireEvent.submit(screen.getByRole("search"));
    expect(push).toHaveBeenCalledWith("/perfumes/lattafa-khamrah");
  });

  it("sin coincidencias lo dice y ofrece el catálogo", async () => {
    await open();
    type("zzzz");
    expect(screen.getByRole("status").textContent).toContain("No encontramos «zzzz»");
    expect(names()).toEqual(["Ver todo el catálogo"]);
  });
});

describe("WP-S13 · el precio del buscador es el de la tienda y la oferta vence sola (WP-S12)", () => {
  it("en campaña muestra el precio de oferta y el anterior", async () => {
    await open();
    type("khamrah");
    expect(names()[0]).toContain("Antes Gs. 40.000");
    expect(names()[0]).toContain("Gs. 30.000");
  });

  it("vencida la campaña muestra el precio de catálogo", async () => {
    vi.setSystemTime(AFTER);
    await open();
    type("khamrah");
    expect(names()[0]).not.toContain("30.000");
    expect(names()[0]).toContain("Gs. 40.000");
  });
});

/** La entrada de historial que suma el buscador a pantalla completa. */
const searchEntry = () => Boolean(window.history.state?.jodaSearch);
const expanded = () => input().getAttribute("aria-expanded");
const cancel = () => screen.getByRole("button", { name: "Cancelar" });

async function openOnPhone() {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  await open();
}

describe("WP-S13 · en celular el buscador es un diálogo a pantalla completa", () => {
  it("«atrás» lo cierra sin salir de la página", async () => {
    await openOnPhone();
    expect(searchEntry()).toBe(true);
    window.history.back();
    await vi.waitFor(() => expect(expanded()).toBe("false"));
    expect([window.location.pathname, searchEntry()]).toEqual(["/", false]);
  });

  it("«Cancelar» lo cierra y quita su entrada del historial", async () => {
    await openOnPhone();
    fireEvent.click(cancel());
    expect(expanded()).toBe("false");
    await vi.waitFor(() => expect(searchEntry()).toBe(false));
  });

  it("perder el foco no lo cierra; en escritorio sí", async () => {
    await openOnPhone();
    act(() => input().blur());
    expect(expanded()).toBe("true");
    cleanup();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    await open();
    act(() => input().blur());
    expect(expanded()).toBe("false");
  });

  it("Tab no lo cierra y Escape desde «Cancelar» sí", async () => {
    await openOnPhone();
    press("Tab");
    expect(expanded()).toBe("true");
    act(() => cancel().focus());
    fireEvent.keyDown(cancel(), { key: "Escape" });
    expect(expanded()).toBe("false");
  });

  it("es un diálogo modal y el resto de la página queda inerte mientras está abierto", async () => {
    const outside = document.body.appendChild(document.createElement("main"));
    await openOnPhone();
    expect(screen.getByRole("dialog", { name: "Buscador" }).getAttribute("aria-modal")).toBe(
      "true",
    );
    expect(outside.hasAttribute("inert")).toBe(true);
    fireEvent.click(cancel());
    expect(outside.hasAttribute("inert")).toBe(false);
    outside.remove();
  });

  it("al elegir un resultado, el destino reemplaza la entrada en vez de volver atrás", async () => {
    await openOnPhone();
    const back = vi.spyOn(window.history, "back");
    type("khamrah");
    press("ArrowDown");
    press("Enter");
    expect(replace).toHaveBeenCalledWith("/perfumes/lattafa-khamrah");
    expect(push).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
  });

  it("enviar va al catálogo también reemplazando la entrada", async () => {
    await openOnPhone();
    type("casio");
    const submit = screen.getByRole("button", { name: "Buscar productos" });
    expect(fireEvent.mouseDown(submit)).toBe(false);
    fireEvent.submit(screen.getByRole("search"));
    expect(replace).toHaveBeenCalledWith("/catalogo?q=casio");
  });
});

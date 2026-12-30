// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHRISTMAS_WINDOW } from "@/config/home";
import { Header } from "./header";
import { OffersProvider } from "./offers-provider";
import { StoreProvider } from "./store-provider";

let pathname = "/";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
}));

const observers: ((visible: boolean) => void)[] = [];

beforeEach(() => {
  pathname = "/";
  observers.length = 0;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        observers.push((visible) =>
          callback(
            [{ isIntersecting: visible } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          ),
        );
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const data = {
  window: CHRISTMAS_WINDOW,
  navLabel: "Navidad",
  buildTime: Date.parse("2027-01-02T12:00:00-03:00"),
  offers: [],
  hasCombos: true,
};

const renderHeader = () =>
  render(
    <OffersProvider data={data}>
      <StoreProvider whatsapp="595000000000">
        <Header />
      </StoreProvider>
    </OffersProvider>,
  );

const header = () => screen.getByRole("banner");
const scrollTo = (top: boolean) => act(() => observers.forEach((report) => report(top)));

describe("WP-S26 · encabezado sobre el banner y compacto al bajar", () => {
  it("solo el inicio lleva el banner por debajo", () => {
    renderHeader();
    expect(header().hasAttribute("data-overlay")).toBe(true);
    cleanup();
    pathname = "/catalogo";
    renderHeader();
    expect(header().hasAttribute("data-overlay")).toBe(false);
  });

  it("el centinela manda: compacta al bajar y vuelve al subir", () => {
    renderHeader();
    scrollTo(true);
    expect(header().hasAttribute("data-ready")).toBe(true);
    expect(header().hasAttribute("data-scrolled")).toBe(false);
    scrollTo(false);
    expect(header().hasAttribute("data-scrolled")).toBe(true);
    scrollTo(true);
    expect(header().hasAttribute("data-scrolled")).toBe(false);
  });

  it("lo que la barra no muestra sigue en el menú de celular", () => {
    renderHeader();
    const desktop = screen.getByRole("navigation", { name: "Navegación principal" });
    expect(within(desktop).queryByRole("link", { name: "Todos los productos" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }));
    const menu = within(screen.getByRole("navigation", { name: "Navegación móvil" }));
    for (const name of [
      "Todos los productos",
      "Cómo funcionan los decants",
      "Envíos y pagos",
      "Cambios y devoluciones",
      "Contacto",
    ]) {
      expect(menu.getByRole("link", { name })).toBeTruthy();
    }
  });
});

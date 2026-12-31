// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { formatPyg } from "@joda/ui/format/money";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { perfume, variant } from "@/lib/catalog/fixtures";
import type { Perfume } from "@/lib/catalog/types";
import { PerfumePurchase } from "./purchase-panel";
import { StoreProvider } from "./store-provider";

const product = perfume("hawas", {
  name: "Hawas Ice",
  variants: [
    variant("hawas", "decant", 3, 30000),
    variant("hawas", "decant", 5, 40000),
    variant("hawas", "sealed", 100, 162000),
  ],
}) as Perfume;
product.variants[1]!.availability = "low";
product.variants[2]!.offer = { beforePyg: "235000", catalogPyg: "225000" };

let seen: (entries: { isIntersecting: boolean }[]) => void = () => {};

beforeEach(async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: typeof seen) {
        seen = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  render(
    <StoreProvider whatsapp="595000000000">
      <PerfumePurchase product={product} />
    </StoreProvider>,
  );
  await act(async () => {});
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

const bar = () => document.querySelector<HTMLElement>(".buy-bar")!;
const scrollPast = () => act(() => seen([{ isIntersecting: false }]));
const choose = (label: RegExp) => fireEvent.click(screen.getByRole("radio", { name: label }));

describe("WP-S27 · recuadros de formato de la ficha", () => {
  it("cada recuadro lleva precio y precio por ml, y la oferta su porcentaje y el anterior", () => {
    const sealed = screen.getByRole("radio", { name: /100 ml/ }).closest("label")!;
    expect(sealed.textContent).toContain(formatPyg("162000"));
    expect(sealed.textContent).toContain(`${formatPyg("1620")} / ml`);
    expect(sealed.textContent).toContain(`Antes ${formatPyg("235000")}`);
    expect(sealed.textContent).toContain("Descuento -31%");
  });

  it("el estado del elegido se ve siempre, también «Disponible»", () => {
    const state = () => document.querySelector(".variant-state")?.textContent;
    expect(state()).toBe("Disponible");
    choose(/5 ml/);
    expect(state()).toBe("Últimas unidades");
  });
});

describe("WP-S27 · barra fija de compra", () => {
  it("no aparece hasta que el botón principal sale de la pantalla", () => {
    expect(bar().hasAttribute("data-visible")).toBe(false);
    scrollPast();
    expect(bar().hasAttribute("data-visible")).toBe(true);
    act(() => seen([{ isIntersecting: true }]));
    expect(bar().hasAttribute("data-visible")).toBe(false);
  });

  it("usa el formato elegido y comparte el estado «Agregado» con el botón principal", () => {
    choose(/5 ml/);
    scrollPast();
    expect(bar().textContent).toContain("Decant 5 ml");
    expect(bar().textContent).toContain(formatPyg("40000"));
    fireEvent.click(within(bar()).getByRole("button", { name: "Agregar a la bolsa" }));
    expect(screen.getAllByRole("button", { name: "Agregado" })).toHaveLength(2);
    expect(screen.getByRole("status").textContent).toContain("Decant 5 ml, añadido a tu bolsa.");
  });
});

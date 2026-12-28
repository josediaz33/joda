// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RevealSections } from "./reveal-sections";

let intersect: (targets: Element[]) => void = () => {};
let reducedMotion = false;

beforeEach(() => {
  reducedMotion = false;
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: { isIntersecting: boolean; target: Element }[]) => void) {
        intersect = (targets) =>
          callback(targets.map((target) => ({ isIntersecting: true, target })));
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // La primera sección está a la vista y la segunda, muy abajo.
  document.body.innerHTML = '<main id="main"><section></section><section></section></main>';
  document.querySelectorAll("section").forEach((section, index) => {
    section.getBoundingClientRect = () => ({ top: index * 5000 }) as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const classes = () => [...document.querySelectorAll("section")].map((section) => section.className);

describe("WP-S13 · las secciones del inicio aparecen al llegar a ellas", () => {
  it("solo oculta las que no se ven, y las muestra al entrar en pantalla", () => {
    render(<RevealSections />);
    expect(classes()).toEqual(["", "reveal-pending"]);
    intersect([document.querySelectorAll("section")[1]!]);
    expect(classes()).toEqual(["", "reveal-in"]);
  });

  it("al salir de la página no deja ninguna oculta", () => {
    render(<RevealSections />).unmount();
    expect(classes()).toEqual(["", ""]);
  });

  it("con «menos movimiento» no oculta nada", () => {
    reducedMotion = true;
    render(<RevealSections />);
    expect(classes()).toEqual(["", ""]);
  });
});

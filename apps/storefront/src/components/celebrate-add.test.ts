// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { celebrateAdd, FLIGHT_MS, flightDelay } from "./celebrate-add";

const animate = vi.fn<(keyframes: Keyframe[], options: KeyframeAnimationOptions) => object>(
  () => ({}),
);
let reduced = false;
let button: HTMLButtonElement;

beforeEach(() => {
  reduced = false;
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.spyOn(performance, "now").mockReturnValue(1000);
  Element.prototype.animate = animate as unknown as Element["animate"];
  document.body.innerHTML = `
    <header class="header-bar"><svg data-bag-target></svg></header>
    <article><img src="/foto.webp" alt="9PM"><button>Agregar</button></article>`;
  const photo = document.querySelector("img")!;
  Object.defineProperties(photo, {
    complete: { value: true },
    naturalWidth: { value: 600 },
  });
  button = document.querySelector("button")!;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  animate.mockClear();
  Reflect.deleteProperty(Element.prototype, "animate");
});

const copies = () => document.querySelectorAll(".fly-photo");

describe("WP-S27 · vuelo de la foto a la bolsa", () => {
  it("con «menos movimiento» no se hunde el botón ni vuela nada", () => {
    reduced = true;
    celebrateAdd(button);
    expect(animate).not.toHaveBeenCalled();
    expect(copies()).toHaveLength(0);
  });

  it("vuela una copia decorativa y el contador espera a que llegue", () => {
    celebrateAdd(button);
    expect(copies()).toHaveLength(1);
    expect(copies()[0]?.getAttribute("aria-hidden")).toBe("true");
    expect(copies()[0]?.getAttribute("alt")).toBe("");
    expect(flightDelay()).toBe(FLIGHT_MS);
  });

  it("varios clics seguidos no acumulan copias", () => {
    celebrateAdd(button);
    celebrateAdd(button);
    celebrateAdd(button);
    expect(copies()).toHaveLength(1);
  });

  it("solo anima transform y opacity", () => {
    celebrateAdd(button);
    const properties = animate.mock.calls
      .flatMap(([keyframes]) => keyframes)
      .flatMap((frame) => Object.keys(frame))
      .filter((property) => property !== "offset");
    expect([...new Set(properties)].sort()).toEqual(["opacity", "transform"]);
  });
});

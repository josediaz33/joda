// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { formatPyg } from "@joda/ui/format/money";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { perfume, variant, watch } from "@/lib/catalog/fixtures";
import type { Perfume, Watch } from "@/lib/catalog/types";
import { PerfumeCard, WatchCard } from "./product-cards";
import { StoreProvider } from "./store-provider";
import { photoPlan, staggerDelay } from "./use-photo-reveal";

const decants = perfume("nueve", {
  name: "9PM",
  variants: [variant("nueve", "decant", 3, 20000), variant("nueve", "decant", 5, 30000)],
}) as Perfume;
const onSale: Perfume = {
  ...(perfume("hawas", { variants: [variant("hawas", "sealed", 100, 162000)] }) as Perfume),
};
onSale.variants[0].offer = { beforePyg: "235000", catalogPyg: "225000" };

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function show(card: React.ReactNode) {
  render(<StoreProvider>{card}</StoreProvider>);
  await act(async () => {});
}

const text = () => document.body.textContent ?? "";
const badges = () =>
  [...document.querySelectorAll(".product-badge")].map((node) => node.textContent);

const card = (product: Perfume, rank?: number) => (
  <PerfumeCard
    product={product}
    options={[...product.variants]}
    initial={product.variants[0]}
    rank={rank}
  />
);

describe("WP-S25 · una sola etiqueta sobre la foto (DsEtiquetas)", () => {
  it.each([
    [1, "Puesto #1 más vendido", "badge-top"],
    [3, "Puesto #3", "badge-top"],
    [4, "Puesto #4", "badge-rank"],
  ])("el puesto %i dice «%s»", async (rank, label, tone) => {
    await show(card(decants, rank));
    expect(badges()).toEqual([label]);
    expect(document.querySelector(".product-badge")?.classList.contains(tone)).toBe(true);
  });

  it("sin puesto ni oferta no hay etiqueta", async () => {
    await show(card(decants));
    expect(badges()).toEqual([]);
  });

  it("con oferta y puesto gana la oferta, con el porcentaje del precio real", async () => {
    await show(card(onSale, 1));
    expect(badges()).toEqual(["Descuento -31%"]);
    expect(text()).toContain(`Ahorrás ${formatPyg("73000")}`);
    expect(text()).toContain(`Antes ${formatPyg("235000")}`);
  });
});

describe("WP-S25 · lo que dice la tarjeta", () => {
  it("el decant cambia precio y precio por ml al elegir otro tamaño", async () => {
    await show(card(decants));
    expect(text()).toContain(formatPyg("20000"));
    fireEvent.click(screen.getByRole("radio", { name: "5 ml" }));
    expect(text()).toContain(formatPyg("30000"));
    expect(text()).toContain(`${formatPyg("6000")} por ml`);
  });

  it("con un solo formato no hay selector", async () => {
    await show(card(onSale));
    expect(screen.queryAllByRole("radio")).toEqual([]);
    expect(text()).toContain("100 ml");
  });

  it.each([
    ["available", []],
    ["low", ["Últimas unidades"]],
    ["consult", ["Consultar disponibilidad"]],
  ] as const)("disponibilidad %s: %j", async (availability, shown) => {
    const product = watch("reloj", { availability }) as Watch;
    await show(<WatchCard product={product} />);
    const found = [...document.querySelectorAll(".availability")].map((node) => node.textContent);
    expect(found).toEqual(shown);
    expect(text()).not.toContain("Disponible");
  });
});

const VIEWPORT = { width: 360, height: 780 };
const box = (top: number, left = 0) => ({ top, bottom: top + 150, left, right: left + 150 });
const base = { loaded: false, priority: false, reduced: false, viewport: VIEWPORT };

describe("WP-S25 · carga de fotos (Mj5)", () => {
  it("una foto ya cargada o en caché no se toca", () => {
    expect(photoPlan({ ...base, loaded: true, box: box(2000) })).toBe("none");
  });

  it.each([
    ["visible al entrar", { box: box(100) }],
    ["prioritaria", { box: box(2000), priority: true }],
    ["con menos movimiento", { box: box(2000), reduced: true }],
  ])("%s: silueta, sin fundido", (_name, over) => {
    expect(photoPlan({ ...base, ...over })).toBe("skeleton");
  });

  it.each([
    ["debajo de la pantalla", box(900)],
    ["a la derecha, fuera de la fila visible", box(100, 400)],
  ])("%s: silueta y fundido", (_name, rect) => {
    expect(photoPlan({ ...base, box: rect })).toBe("fade");
  });

  it("escalona por columna, de izquierda a derecha y con tope", () => {
    expect([0, 250, 500, 750, 5000].map((left) => staggerDelay(left, 250))).toEqual([
      0, 80, 160, 240, 320,
    ]);
  });
});

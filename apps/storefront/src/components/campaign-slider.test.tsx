// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CHRISTMAS_WINDOW, HERO_AUTOPLAY_MS, HERO_SLIDES } from "@/config/home";
import { SLIDES_HIDDEN_ID } from "@/lib/home/schedule";
import { CampaignSlider } from "./campaign-slider";
import { OffersProvider } from "./offers-provider";

const DURING_CAMPAIGN = new Date("2026-12-23T12:00:00-03:00");
const AFTER_CAMPAIGN = new Date("2027-01-02T00:00:05-03:00");
const WIDTH = 1000;

let reducedMotion = false;

/** jsdom no implementa puntero, medios ni desplazamiento: lo mínimo que usa el slider. */
class TestPointerEvent extends MouseEvent {
  readonly pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? "";
  }
}

beforeEach(() => {
  reducedMotion = false;
  vi.useFakeTimers();
  vi.setSystemTime(DURING_CAMPAIGN);
  vi.stubGlobal("PointerEvent", TestPointerEvent);
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(WIDTH);
  HTMLElement.prototype.scrollTo = function (
    this: HTMLElement,
    options?: ScrollToOptions | number,
  ) {
    const left = typeof options === "object" ? (options.left ?? 0) : 0;
    Object.defineProperty(this, "scrollLeft", { configurable: true, value: left });
    fireEvent.scroll(this);
  } as typeof HTMLElement.prototype.scrollTo;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const renderSlider = () =>
  render(<CampaignSlider slides={[...HERO_SLIDES]} buildTime={DURING_CAMPAIGN.getTime()} />);

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const rail = () => document.querySelector(".campaign-rail") as HTMLElement;
const slider = () => screen.getByRole("region", { name: "Destacados" });
/** Número (desde 1) de la diapositiva marcada en los puntos. */
const current = () =>
  [...document.querySelectorAll(".campaign-dots button")].findIndex(
    (dot) => dot.getAttribute("aria-current") === "true",
  ) + 1;
const waitOneTurn = () => act(() => vi.advanceTimersByTime(HERO_AUTOPLAY_MS));
const titles = () => [...document.querySelectorAll(".campaign-slide h2")].length;

describe("WP-S11 · el slider del inicio avanza solo hasta que la persona lo frena", () => {
  it("avanza a la diapositiva siguiente después de la espera", () => {
    renderSlider();
    waitOneTurn();
    expect(current()).toBe(2);
  });

  it("espera 4,5 segundos antes de avanzar", () => {
    renderSlider();
    act(() => vi.advanceTimersByTime(4499));
    expect(current()).toBe(1);
    act(() => vi.advanceTimersByTime(1));
    expect(current()).toBe(2);
  });

  it("no tiene botón de pausa (WP-S19)", () => {
    renderSlider();
    expect(screen.queryByRole("button", { name: /Pausar|Reanudar/ })).toBeNull();
  });

  it("el dedo apoyado en las fotos lo detiene y, al soltar (scroll vertical), sigue", () => {
    renderSlider();
    fireEvent.touchStart(rail());
    waitOneTurn();
    expect(current()).toBe(1);
    fireEvent.touchCancel(rail());
    waitOneTurn();
    expect(current()).toBe(2);
  });

  it("con «menos movimiento» no avanza solo", () => {
    reducedMotion = true;
    renderSlider();
    waitOneTurn();
    waitOneTurn();
    expect(current()).toBe(1);
  });

  it("el mouse encima lo detiene y al salir sigue", () => {
    renderSlider();
    fireEvent.pointerEnter(slider(), { pointerType: "mouse" });
    waitOneTurn();
    expect(current()).toBe(1);
    fireEvent.pointerLeave(slider(), { pointerType: "mouse" });
    waitOneTurn();
    expect(current()).toBe(2);
  });

  it("con el foco de teclado dentro no avanza aunque el mouse entre y salga", () => {
    renderSlider();
    const link = screen.getByRole("link", { name: /Ver ofertas de Navidad/ });
    act(() => link.focus());
    fireEvent.pointerEnter(slider(), { pointerType: "mouse" });
    fireEvent.pointerLeave(slider(), { pointerType: "mouse" });
    waitOneTurn();
    expect(current()).toBe(1);
    expect(document.activeElement).toBe(link);
    act(() => link.blur());
    waitOneTurn();
    expect(current()).toBe(2);
  });

  it("las flechas son lo primero que alcanza el teclado", () => {
    renderSlider();
    const first = slider().querySelector("a[href], button");
    expect(first).toBe(button("Diapositiva anterior"));
  });
});

describe("WP-S11 · el navegador vuelve a filtrar las diapositivas por fecha", () => {
  it("al montarse ya usa la hora que la tienda conoce, sin esperar efectos (WP-S19)", () => {
    const data = {
      window: CHRISTMAS_WINDOW,
      navLabel: "Navidad",
      buildTime: AFTER_CAMPAIGN.getTime(),
      offers: [],
      hasCombos: false,
    };
    const html = renderToStaticMarkup(
      <OffersProvider data={data}>
        <CampaignSlider slides={[...HERO_SLIDES]} buildTime={DURING_CAMPAIGN.getTime()} />
      </OffersProvider>,
    );
    expect(html).not.toContain("campaign-slide-navidad");
    expect(html).toContain("campaign-slide-decants");
  });

  it("los enlaces por tamaño van a una vista que no se indexa: llevan «nofollow» (§6.3)", () => {
    renderSlider();
    const sizes = [...document.querySelectorAll(".campaign-formats a")];
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.map((link) => link.getAttribute("rel"))).toEqual(sizes.map(() => "nofollow"));
  });

  it("con el HTML armado en campaña, muestra las tres", () => {
    renderSlider();
    expect(titles()).toBe(3);
  });

  it("con la hora real pintada, quita el estilo que puso el HTML estático (WP-S19)", () => {
    const style = document.createElement("style");
    style.id = SLIDES_HIDDEN_ID;
    document.head.appendChild(style);
    renderSlider();
    expect(document.getElementById(SLIDES_HIDDEN_ID)).toBeNull();
  });

  it("deja en <html> el color del encabezado de la diapositiva que se ve (WP-S26)", () => {
    renderSlider();
    expect(document.documentElement.dataset.heroTone).toBe("light");
    fireEvent.click(button("Ir a la diapositiva 2"));
    expect(document.documentElement.dataset.heroTone).toBe("dark");
    fireEvent.click(button("Ir a la diapositiva 3"));
    expect(document.documentElement.dataset.heroTone).toBe("light");
  });

  it("vencida la campaña, Navidad no se muestra aunque el build sea anterior", () => {
    vi.setSystemTime(AFTER_CAMPAIGN);
    renderSlider();
    expect(titles()).toBe(2);
    expect(document.querySelector(".campaign-slide-navidad")).toBeNull();
  });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HERO_SLIDES } from "@/config/home";
import { CampaignSlider } from "./campaign-slider";

const DURING = new Date("2026-12-23T12:00:00-03:00");

const api = vi.hoisted(() => ({
  scrollTo: vi.fn(),
  destroy: vi.fn(),
  selected: 0,
  onSelect: () => {},
}));

vi.mock("embla-carousel", () => ({
  default: () => ({
    scrollTo: api.scrollTo,
    destroy: api.destroy,
    selectedScrollSnap: () => api.selected,
    on: (_event: string, listener: () => void) => {
      api.onSelect = listener;
    },
  }),
}));

beforeEach(() => {
  api.selected = 0;
  api.scrollTo.mockClear();
  api.destroy.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(DURING);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("IntersectionObserver", class {});
  vi.stubGlobal("ResizeObserver", class {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderEnhanced() {
  const view = render(<CampaignSlider slides={[...HERO_SLIDES]} buildTime={DURING.getTime()} />);
  await vi.waitFor(() => expect(document.querySelector(".is-embla")).not.toBeNull());
  return view;
}

describe("WP-S13 · con Embla el slider da la vuelta sin rebobinar y conserva sus controles", () => {
  it("las flechas mueven a Embla, también de la primera a la última", async () => {
    await renderEnhanced();
    fireEvent.click(screen.getByRole("button", { name: "Diapositiva anterior" }));
    expect(api.scrollTo).toHaveBeenCalledWith(2, false);
  });

  it("los puntos siguen a la diapositiva que Embla muestra", async () => {
    await renderEnhanced();
    api.selected = 2;
    act(() => api.onSelect());
    expect(
      screen.getByRole("button", { name: "Ir a la diapositiva 3" }).getAttribute("aria-current"),
    ).toBe("true");
  });

  it("al salir de la página se desarma", async () => {
    const view = await renderEnhanced();
    view.unmount();
    expect(api.destroy).toHaveBeenCalled();
  });
});

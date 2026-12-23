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
  starts: [] as number[],
  onSelect: () => {},
}));

vi.mock("embla-carousel", () => ({
  default: (_node: HTMLElement, options: { startIndex: number }) => {
    api.selected = options.startIndex;
    api.starts.push(options.startIndex);
    return {
      scrollTo: api.scrollTo,
      destroy: api.destroy,
      selectedScrollSnap: () => api.selected,
      on: (_event: string, listener: () => void) => {
        api.onSelect = listener;
      },
    };
  },
}));

beforeEach(() => {
  api.selected = 0;
  api.starts.length = 0;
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

  it("si vence una diapositiva, los puntos y la vista siguen de acuerdo", async () => {
    await renderEnhanced();
    api.selected = 2;
    act(() => api.onSelect());
    vi.setSystemTime(new Date("2027-01-01T00:00:05-03:00"));
    act(() => void window.dispatchEvent(new Event("focus")));
    // Quedan dos: Embla se rearma en la última y esa es la que se marca y la única no inerte.
    await vi.waitFor(() => expect(api.starts).toEqual([0, 1]));
    expect(
      screen.getByRole("button", { name: "Ir a la diapositiva 2" }).getAttribute("aria-current"),
    ).toBe("true");
    const inert = [...document.querySelectorAll(".campaign-slide")].map((slide) =>
      slide.hasAttribute("inert"),
    );
    expect(inert).toEqual([true, false]);
  });

  it("al salir de la página se desarma", async () => {
    const view = await renderEnhanced();
    view.unmount();
    expect(api.destroy).toHaveBeenCalled();
  });
});

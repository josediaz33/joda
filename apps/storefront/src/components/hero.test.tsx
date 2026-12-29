// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HERO_SLIDES, STYLE_COVERS } from "@/config/home";
import { Hero, StyleCovers } from "./hero";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("WP-S19 · el inicio se puede pintar en el navegador sin errores de React", () => {
  it("el slider no lleva <script> en el árbol de React ni escribe errores", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { container } = render(
      <Hero slides={[...HERO_SLIDES]} buildTime={Date.parse("2026-12-23T12:00:00-03:00")} />,
    );
    expect(container.querySelector("script")).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it("«Elegí tu estilo» nombra cada portada sobre la foto, sin texto debajo", () => {
    const { container } = render(<StyleCovers />);
    const titles = [...container.querySelectorAll(".style-cover-title")].map(
      (title) => title.textContent,
    );
    expect(titles).toEqual(STYLE_COVERS.items.map((cover) => cover.title));
    expect(container.querySelector(".category-description")).toBeNull();
  });
});

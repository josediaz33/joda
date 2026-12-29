// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScheduleGuard } from "./schedule-guard";

const server = vi.hoisted(() => ({ insert: null as null | (() => ReactNode) }));
vi.mock("next/navigation", () => ({
  useServerInsertedHTML: (insert: () => ReactNode) => {
    server.insert = insert;
  },
}));

afterEach(cleanup);

describe("WP-S19 · el script de vigencias va solo en el HTML del servidor", () => {
  it("en el navegador no pinta nada", () => {
    const { container } = render(<ScheduleGuard script="window.x=1" />);
    expect(container.innerHTML).toBe("");
    expect(document.querySelector("script")).toBeNull();
  });

  it("al servidor le entrega el script una sola vez", () => {
    render(<ScheduleGuard script="window.x=1" />);
    expect(renderToStaticMarkup(<>{server.insert?.()}</>)).toBe("<script>window.x=1</script>");
    expect(server.insert?.()).toBeNull();
  });
});

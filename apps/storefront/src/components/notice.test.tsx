// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Notice } from "./notice";

afterEach(cleanup);

describe("WP-S24 · los avisos llevan siempre ícono y texto, no solo color", () => {
  it.each([
    ["success", "lucide-circle-check"],
    ["warning", "lucide-triangle-alert"],
    ["error", "lucide-circle-x"],
    ["info", "lucide-info"],
  ] as const)("el tono %s tiene su ícono, escondido al lector de pantalla", (tone, icon) => {
    const { container } = render(<Notice tone={tone}>Texto del aviso.</Notice>);
    const svg = container.querySelector(`.notice-${tone} svg.${icon}`);
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("Texto del aviso.")).toBeDefined();
  });

  it("anuncia con el rol que le pasan y muestra el título y la acción", () => {
    render(
      <Notice tone="error" role="alert" title="Falta un dato" action={<button>Reintentar</button>}>
        Escribilo para poder responderte.
      </Notice>,
    );
    expect(screen.getByRole("alert").textContent).toContain("Falta un dato");
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeDefined();
  });
});

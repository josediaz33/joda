// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmptyNotice, ErrorNotice, QueryStatus, requestIdOf } from "./QueryStatus";

afterEach(cleanup);

const query = (state: Partial<Parameters<typeof QueryStatus>[0]["query"]>) => ({
  isPending: false,
  isError: false,
  error: null,
  refetch: vi.fn(),
  ...state,
});

describe("frontend-spec.md §7 · estados cargando, vacío y error iguales en todas las pantallas (WP-E18)", () => {
  it("cargando: «Cargando <qué>…» y nada más", () => {
    render(
      <QueryStatus query={query({ isPending: true })} loading="los pedidos" message={() => "x"} />,
    );

    expect(screen.getByText("Cargando los pedidos…")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("con datos no dibuja nada: la pantalla pone lo suyo", () => {
    const { container } = render(
      <QueryStatus query={query({})} loading="los pedidos" message={() => "x"} />,
    );

    expect(container.textContent).toBe("");
  });

  it("error: el mensaje como alerta, el código de la petición y «Reintentar», que vuelve a leer", async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    const error = Object.assign(new Error("boom"), { data: { requestId: "req-123" } });
    render(
      <QueryStatus
        query={query({ isError: true, error, refetch })}
        loading="los pedidos"
        message={() => "No se pudo consultar los pedidos."}
      />,
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "No se pudo consultar los pedidos.",
    );
    expect(screen.getByText("req-123")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("error sin código de petición: no inventa uno", () => {
    render(<ErrorNotice message="Falló." error={new Error("x")} onRetry={() => {}} />);

    expect(screen.queryByText(/Código de la petición/)).toBeNull();
    expect(requestIdOf(new Error("x"))).toBeNull();
    expect(requestIdOf({ data: { requestId: "  " } })).toBeNull();
    expect(requestIdOf({ data: { requestId: 5 } })).toBeNull();
  });

  it("sin acción de reintento no hay botón", () => {
    render(<ErrorNotice message="Falló." />);

    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("vacío: un texto en gris", () => {
    render(<EmptyNotice>Todavía no hay nada.</EmptyNotice>);

    expect(screen.getByText("Todavía no hay nada.").className).toContain("text-text-secondary");
  });
});

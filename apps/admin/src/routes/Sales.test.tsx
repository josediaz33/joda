// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { SaleOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import Sales from "./Sales";

vi.mock("../api", () => ({
  api: { current: vi.fn(), listSaleOrders: vi.fn() },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

// WP-E08 · RF-VTA-01…03 (la lista de pedidos se filtra por estado y se pagina) y RN-VTA-13 (sin costos).

const ORDER = (code: string, status: SaleOrderDto["status"]) =>
  ({
    id: `33333333-3333-4333-a333-33333333333${code.slice(-1)}`,
    code,
    status,
    customerId: null,
    totalPyg: "1450000",
    createdAt: "2026-12-01T12:00:00.000Z",
  }) as SaleOrderDto;

function renderScreen(permissions: readonly string[], url = "/ventas") {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Operador", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[url]}>
        <Sales />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.listSaleOrders).mockResolvedValue({
    items: [ORDER("VTA-0001", "draft"), ORDER("VTA-0002", "paid")],
    nextCursor: null,
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RF-VTA-01…03 · la lista de pedidos del mostrador (WP-E08)", () => {
  it("abre filtrada por el estado de la URL e ignora uno que no existe (WP-E15)", async () => {
    renderScreen(["sales.order:read"], "/ventas?estado=awaiting_payment");
    await screen.findByRole("table", { name: "Pedidos de venta" });
    cleanup();
    renderScreen(["sales.order:read"], "/ventas?estado=cualquiera");
    await screen.findByRole("table", { name: "Pedidos de venta" });

    expect(vi.mocked(api.listSaleOrders).mock.calls.map(([input]) => input.status)).toEqual([
      "awaiting_payment",
      undefined,
    ]);
  });

  it("lista los pedidos con su estado y total, sin costos", async () => {
    renderScreen(["sales.order:read"]);

    const table = await screen.findByRole("table", { name: "Pedidos de venta" });
    expect(within(table).getByRole("link", { name: "VTA-0001" })).toBeTruthy();
    expect(within(table).getByText("Borrador")).toBeTruthy();
    expect(within(table).getByText("Cobrada")).toBeTruthy();
    expect(within(table).getAllByText("Gs. 1.450.000")).toHaveLength(2);
    expect(/cogs|costo|margen/i.test(document.body.textContent ?? "")).toBe(false);
  });

  it("WP-E08c · muestra el nombre del cliente, y «Mostrador» si no tiene", async () => {
    vi.mocked(api.listSaleOrders).mockResolvedValue({
      items: [
        {
          ...ORDER("VTA-0001", "draft"),
          customerId: "55555555-5555-4555-a555-555555555555",
          customerName: "Ana Benítez",
        },
        { ...ORDER("VTA-0002", "paid"), customerName: null },
      ],
      nextCursor: null,
    });
    renderScreen(["sales.order:read"]);

    const table = await screen.findByRole("table", { name: "Pedidos de venta" });
    expect(within(table).getByText("Ana Benítez")).toBeTruthy();
    expect(within(table).getByText("Mostrador")).toBeTruthy();
  });

  it("filtra por estado pidiéndolo a la API", async () => {
    const user = userEvent.setup();
    renderScreen(["sales.order:read"]);

    await screen.findByRole("table", { name: "Pedidos de venta" });
    await user.selectOptions(screen.getByLabelText("Estado"), "paid");

    await waitFor(() =>
      expect(api.listSaleOrders).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "paid" }),
      ),
    );
  });

  it("ofrece «Nuevo pedido» solo a quien puede escribir ventas", async () => {
    renderScreen(["sales.order:read"]);
    await screen.findByRole("table", { name: "Pedidos de venta" });
    expect(screen.queryByRole("link", { name: "Nuevo pedido" })).toBeNull();

    cleanup();
    renderScreen(["sales.order:read", "sales.order:write"]);
    expect(await screen.findByRole("link", { name: "Nuevo pedido" })).toBeTruthy();
  });

  it("pagina con «Cargar más pedidos»", async () => {
    vi.mocked(api.listSaleOrders)
      .mockResolvedValueOnce({ items: [ORDER("VTA-0001", "draft")], nextCursor: "c1" })
      .mockResolvedValueOnce({ items: [ORDER("VTA-0002", "paid")], nextCursor: null });
    const user = userEvent.setup();
    renderScreen(["sales.order:read"]);

    await user.click(await screen.findByRole("button", { name: "Cargar más pedidos" }));

    expect(await screen.findByRole("link", { name: "VTA-0002" })).toBeTruthy();
    expect(vi.mocked(api.listSaleOrders).mock.calls[1]![0]).toMatchObject({ cursor: "c1" });
  });

  it("un error de lectura se dice y deja reintentar", async () => {
    vi.mocked(api.listSaleOrders).mockRejectedValueOnce(new Error("Network"));
    renderScreen(["sales.order:read"]);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "No se pudo consultar los pedidos",
    );
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeTruthy();
  });
});

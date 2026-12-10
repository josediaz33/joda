// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PermissionCode } from "@joda/contracts";
import Home from "./Home";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    dashboardSales: vi.fn(),
    dashboardMargin: vi.fn(),
    dashboardInventory: vi.fn(),
    listDecantQueue: vi.fn(),
    listUndeliveredSales: vi.fn(),
  },
}));

const days = ["04", "05", "06", "07", "08", "09", "10"].map((day) => ({
  date: `2026-12-${day}`,
  count: day === "10" ? 1 : 0,
  totalPyg: day === "10" ? "1450000" : "0",
}));

function renderHome(permissions: PermissionCode[]) {
  vi.mocked(api.current).mockResolvedValue({
    profile: {
      id: "22222222-2222-4222-a222-222222222222",
      email: "persona@jodaparfums.com",
      fullName: "Persona",
      mfaStatus: "satisfied",
    },
    permissions,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const SELLER: PermissionCode[] = ["sales.order:read", "sales.order:write", "inventory.decant:plan"];
const OWNER: PermissionCode[] = [...SELLER, "sales.cogs:read", "inventory.stock:read"];
const DEPOSITO: PermissionCode[] = ["inventory.stock:read", "inventory.decant:plan"];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.dashboardSales).mockResolvedValue({
    date: "2026-12-10",
    today: { count: 1, totalPyg: "1450000" },
    awaitingPayment: { count: 2, totalPyg: "500000" },
    days,
    recent: [
      {
        id: "33333333-3333-4333-a333-333333333333",
        code: "VTA-2026-0007",
        customerName: null,
        totalPyg: "1450000",
        confirmedAt: "2026-12-10T13:30:00.000Z",
      },
    ],
  });
  vi.mocked(api.dashboardMargin).mockResolvedValue({
    date: "2026-12-10",
    today: { netSalesPyg: "0", cogsPyg: "0", grossMarginPyg: "0", pendingCostSales: 0 },
    month: {
      netSalesPyg: "2727273",
      cogsPyg: "1800000",
      grossMarginPyg: "927273",
      pendingCostSales: 1,
    },
    monthSales: { count: 3, totalPyg: "3000000" },
    days: days.map((day) => ({
      date: day.date,
      grossMarginPyg: day.count ? "243182" : "0",
      pendingCostSales: 0,
    })),
  });
  vi.mocked(api.dashboardInventory).mockResolvedValue({
    activeProducts: 4,
    sealedUnits: "13",
    lowStock: {
      monitored: 2,
      total: 1,
      items: [
        {
          variantId: "44444444-4444-4444-a444-444444444444",
          sku: "BR540-70",
          productName: "Baccarat Rouge 540",
          uom: "unit",
          available: "2",
          minStockAlert: "4",
        },
      ],
    },
  });
  vi.mocked(api.listDecantQueue).mockResolvedValue({ groups: [] });
  vi.mocked(api.listUndeliveredSales).mockResolvedValue({ lines: [] });
});
afterEach(cleanup);

describe("docs/security-spec.md §3 · cada bloque del inicio es de un permiso (WP-E15, RN-VTA-13)", () => {
  it("el vendedor ve sus ventas y no pide ni ve margen, costos ni stock", async () => {
    renderHome(SELLER);

    const recent = await screen.findByRole("region", { name: "Últimas ventas" });
    expect(
      (await within(recent).findByRole("link", { name: /VTA-2026-0007/ })).textContent,
    ).toContain("Mostrador");
    expect(screen.getByRole("link", { name: /Pedidos esperando el pago/ }).textContent).toContain(
      "Gs. 500.000",
    );
    expect(screen.getByRole("link", { name: /Cobradas sin entrega/ })).toBeTruthy();
    expect(screen.queryByText(/Margen|costo|del mes/i)).toBeNull();
    expect(screen.queryByRole("link", { name: /Stock bajo|Decants por preparar/ })).toBeNull();
    expect(api.dashboardMargin).not.toHaveBeenCalled();
    expect(api.dashboardInventory).not.toHaveBeenCalled();
    expect(api.listDecantQueue).not.toHaveBeenCalled();
  });

  it("el dueño ve además el margen, avisando lo que queda afuera, y el stock bajo", async () => {
    renderHome(OWNER);

    expect(await screen.findByText("Gs. 927.273")).toBeTruthy();
    expect(screen.getByText("Ventas del mes")).toBeTruthy();
    expect(screen.getByText("Gs. 3.000.000")).toBeTruthy();
    expect(screen.getByText(/1 venta queda afuera: falta fraccionar/)).toBeTruthy();
    expect(await screen.findByText(/Margen Gs. 243.182/)).toBeTruthy();
    const low = await screen.findByRole("list", { name: "Variantes con stock bajo" });
    expect(low.textContent).toContain("Baccarat Rouge 540");
    expect(low.textContent).toContain("Quedan 2 unidades · mínimo 4 unidades");
  });

  it("depósito ve lo de inventario y no pide ventas", async () => {
    renderHome(DEPOSITO);

    expect(await screen.findByRole("link", { name: /Decants por preparar/ })).toBeTruthy();
    expect(screen.queryByRole("region", { name: /Ventas|Últimas ventas/ })).toBeNull();
    expect(api.dashboardSales).not.toHaveBeenCalled();
    expect(api.dashboardMargin).not.toHaveBeenCalled();
  });

  it("el permiso de costo sin el de pedidos no muestra margen", async () => {
    renderHome(["sales.cogs:read", "inventory.stock:read"]);

    await screen.findByRole("link", { name: /Stock bajo/ });
    expect(api.dashboardMargin).not.toHaveBeenCalled();
  });

  it("si fallan las ventas, «Para atender» lo avisa, el resto se ve y Reintentar las vuelve a pedir", async () => {
    vi.mocked(api.dashboardSales).mockRejectedValueOnce(new Error("sin red"));
    renderHome(OWNER);

    const pending = await screen.findByRole("region", { name: "Para atender" });
    expect((await within(pending).findByRole("alert")).textContent).toContain(
      "No se pudo consultar los pedidos pendientes",
    );
    expect(await within(pending).findByRole("link", { name: /Stock bajo/ })).toBeTruthy();
    expect(within(pending).queryByRole("link", { name: /esperando el pago/ })).toBeNull();

    fireEvent.click(within(pending).getByRole("button", { name: "Reintentar" }));

    const awaiting = await within(pending).findByRole("link", { name: /esperando el pago/ });
    expect(awaiting.getAttribute("href")).toBe("/ventas?estado=awaiting_payment");
    expect(within(pending).queryByRole("alert")).toBeNull();
    expect(api.dashboardSales).toHaveBeenCalledTimes(2);
  });

  it("sin ningún indicador lo dice, sin pedir nada", async () => {
    renderHome(["catalog.product:read"]);

    expect(await screen.findByText(/Tu rol no tiene indicadores/)).toBeTruthy();
    expect(api.dashboardSales).not.toHaveBeenCalled();
    expect(api.listUndeliveredSales).not.toHaveBeenCalled();
  });
});

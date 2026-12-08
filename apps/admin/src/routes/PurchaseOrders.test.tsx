// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { PurchaseOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import PurchaseOrderDetail from "./PurchaseOrderDetail";
import PurchaseOrders from "./PurchaseOrders";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listPurchaseOrders: vi.fn(),
    listSuppliers: vi.fn(),
    purchaseOrderById: vi.fn(),
    listGoodsReceipts: vi.fn(),
    transitionPurchaseOrder: vi.fn(),
    approvePurchaseOrder: vi.fn(),
    variantById: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

const ORDER_ID = "44444444-4444-4444-a444-444444444444";
const SUPPLIER_ID = "55555555-5555-4555-a555-555555555555";
const VARIANT_ID = "66666666-6666-4666-a666-666666666666";

function order(overrides: Partial<PurchaseOrderDto> = {}): PurchaseOrderDto {
  return {
    id: ORDER_ID,
    supplierId: SUPPLIER_ID,
    code: "OC-0001",
    status: "draft",
    currency: "USD",
    fxRateToPyg: "7300",
    freightMinor: "35000",
    customsMinor: "0",
    otherCostsMinor: "0",
    freightMethod: "by_value",
    expectedAt: null,
    notes: null,
    createdBy: SUPPLIER_ID,
    approvedBy: null,
    approvedAt: null,
    createdAt: "2026-12-01T12:00:00.000Z",
    updatedAt: "2026-12-01T12:00:00.000Z",
    lines: [
      {
        id: "77777777-7777-4777-a777-777777777777",
        variantId: VARIANT_ID,
        qtyOrdered: "6",
        qtyReceived: "0",
        uom: "unit",
        unitPriceMinor: "14000",
        destination: null,
        position: 0,
      },
    ],
    transitions: [
      {
        id: "1",
        fromStatus: null,
        toStatus: "draft",
        actorId: null,
        reason: null,
        occurredAt: "2026-12-01T12:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

function apiError(appCode: string, message: string) {
  return Object.assign(new Error(message), { data: { appCode } });
}

function renderAt(path: string, permissions: readonly string[]) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Gerencia", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/compras" element={<PurchaseOrders />} />
          <Route path="/compras/:id" element={<PurchaseOrderDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.listPurchaseOrders).mockResolvedValue({ items: [order()], nextCursor: null });
  vi.mocked(api.listSuppliers).mockResolvedValue({
    items: [
      {
        id: SUPPLIER_ID,
        code: "SUP-1",
        name: "Distribuidora Oriente",
        country: "AE",
        defaultCurrency: "USD",
        paymentTermsDays: 30,
        leadTimeDays: 21,
        isActive: true,
        notes: null,
        createdAt: "2026-12-01T12:00:00.000Z",
        updatedAt: "2026-12-01T12:00:00.000Z",
      },
    ],
    nextCursor: null,
  });
  vi.mocked(api.purchaseOrderById).mockResolvedValue(order());
  vi.mocked(api.listGoodsReceipts).mockResolvedValue({ items: [], nextCursor: null });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RF-MKT-01…03 · la lista de órdenes de compra (WP-E09)", () => {
  it("muestra código, estado y proveedor; filtra por estado pidiéndolo a la API", async () => {
    const user = userEvent.setup();
    renderAt("/compras", ["market.purchase_order:read", "market.supplier:read"]);

    const table = await screen.findByRole("table", { name: "Órdenes de compra" });
    expect(within(table).getByRole("link", { name: "OC-0001" })).toBeTruthy();
    expect(within(table).getByText("Borrador")).toBeTruthy();
    expect(await within(table).findByText("Distribuidora Oriente")).toBeTruthy();

    await user.selectOptions(screen.getByLabelText("Estado"), "sent");
    await waitFor(() =>
      expect(api.listPurchaseOrders).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "sent" }),
      ),
    );
  });

  it("sin market.supplier:read no pide proveedores", async () => {
    renderAt("/compras", ["market.purchase_order:read"]);

    await screen.findByRole("table", { name: "Órdenes de compra" });
    expect(api.listSuppliers).not.toHaveBeenCalled();
  });
});

describe("RN-EST-01 · el detalle ofrece las transiciones de la máquina según los permisos (WP-E09)", () => {
  it("muestra líneas con precio de proveedor y el historial", async () => {
    vi.mocked(api.purchaseOrderById).mockResolvedValue(order({ expectedAt: "2026-12-20" }));
    renderAt(`/compras/${ORDER_ID}`, ["market.purchase_order:read"]);

    expect(await screen.findByRole("heading", { name: "Orden OC-0001" })).toBeTruthy();
    // Tipo de cambio y fecha con packages/ui/format, no crudos.
    expect(screen.getByText("7.300")).toBeTruthy();
    expect(screen.getByText("20/12/2026")).toBeTruthy();
    const lines = screen.getByRole("table", { name: "Líneas de la orden" });
    expect(within(lines).getByText("USD 140,00")).toBeTruthy();
    expect(within(lines).getByText("6 unidades")).toBeTruthy();
    // Solo lectura: ninguna transición.
    expect(screen.queryByRole("button", { name: "Enviar a aprobación" })).toBeNull();
  });

  it("con :write envía a aprobación", async () => {
    const user = userEvent.setup();
    vi.mocked(api.transitionPurchaseOrder).mockResolvedValue(order({ status: "pending_approval" }));
    renderAt(`/compras/${ORDER_ID}`, ["market.purchase_order:read", "market.purchase_order:write"]);

    await user.click(await screen.findByRole("button", { name: "Enviar a aprobación" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Enviar a aprobación" }));

    await waitFor(() =>
      expect(api.transitionPurchaseOrder).toHaveBeenCalledWith({
        id: ORDER_ID,
        toStatus: "pending_approval",
      }),
    );
  });

  it("aprobar usa market.purchaseOrder.approve y solo aparece con :approve", async () => {
    const user = userEvent.setup();
    vi.mocked(api.purchaseOrderById).mockResolvedValue(order({ status: "pending_approval" }));
    vi.mocked(api.approvePurchaseOrder).mockResolvedValue(order({ status: "approved" }));
    renderAt(`/compras/${ORDER_ID}`, [
      "market.purchase_order:read",
      "market.purchase_order:approve",
    ]);

    await user.click(await screen.findByRole("button", { name: "Aprobar" }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Aprobar" }),
    );

    await waitFor(() => expect(api.approvePurchaseOrder).toHaveBeenCalledWith({ id: ORDER_ID }));
    expect(screen.queryByRole("button", { name: "Cancelar orden" })).toBeNull();
  });

  it("cancelar exige un motivo y lo manda", async () => {
    const user = userEvent.setup();
    vi.mocked(api.transitionPurchaseOrder).mockResolvedValue(order({ status: "cancelled" }));
    renderAt(`/compras/${ORDER_ID}`, ["market.purchase_order:read", "market.purchase_order:write"]);

    await user.click(await screen.findByRole("button", { name: "Cancelar orden" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar orden" }));
    expect(within(dialog).getByRole("alert").textContent).toMatch(/Escribí el motivo/);
    expect(api.transitionPurchaseOrder).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText("Motivo"), "El proveedor no tiene stock");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar orden" }));
    await waitFor(() =>
      expect(api.transitionPurchaseOrder).toHaveBeenCalledWith({
        id: ORDER_ID,
        toStatus: "cancelled",
        reason: "El proveedor no tiene stock",
      }),
    );
  });

  it("un 409 de transición se explica en español y relee la orden", async () => {
    const user = userEvent.setup();
    vi.mocked(api.transitionPurchaseOrder).mockRejectedValue(
      apiError(
        "CONFLICT_INVALID_TRANSITION",
        "La orden no puede pasar de draft a pending_approval.",
      ),
    );
    renderAt(`/compras/${ORDER_ID}`, ["market.purchase_order:read", "market.purchase_order:write"]);

    await user.click(await screen.findByRole("button", { name: "Enviar a aprobación" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Enviar a aprobación" }));

    expect((await within(dialog).findByRole("alert")).textContent).toMatch(
      /ya no está en el estado esperado/,
    );
    await waitFor(() => expect(api.purchaseOrderById).toHaveBeenCalledTimes(2));
  });

  it("un 404 al leer dice que no existe o que el rol no puede verla", async () => {
    vi.mocked(api.purchaseOrderById).mockRejectedValue(apiError("NOT_FOUND", "No encontrado."));
    renderAt(`/compras/${ORDER_ID}`, ["market.purchase_order:read"]);

    expect((await screen.findByRole("alert")).textContent).toMatch(/tu rol no pueda verlo/);
  });
});

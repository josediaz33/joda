// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { AdminUndeliveredDecantSale, SaleOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import SalesUndelivered from "./SalesUndelivered";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listUndeliveredSales: vi.fn(),
    listSaleOrders: vi.fn(),
    planDecantOrder: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

// WP-E08, WP-C13i · RN-EST-03 y RN-FRA-03: una venta cobrada cuyo decant quedó sin orden activa se
// replanifica o se reembolsa. La API no trae cliente ni importes; se unen desde los pedidos solo con
// `sales.order:read` (el depósito no la tiene), en una sola consulta por ids (WP-E08c).
// docs/security-spec.md §2.1.

const SALE = "33333333-3333-4333-a333-333333333333";
const LINE = "77777777-7777-4777-a777-777777777777";
const VARIANT = "22222222-2222-4222-a222-222222222222";

const DEPOSITO = ["inventory.decant:plan"] as const;
const OWNER = [
  "inventory.decant:plan",
  "sales.order:read",
  "sales.order:refund",
  "inventory.stock:read",
  "accounting.journal:read",
  "accounting.deposit:read",
];
const SELLER = ["inventory.decant:plan", "sales.order:read"];

const ROW: AdminUndeliveredDecantSale = {
  saleOrderId: SALE,
  saleCode: "VTA-0007",
  saleOrderLineId: LINE,
  variantId: VARIANT,
  sku: "LAYTON-DECANT-5",
  productName: "Layton — Parfums de Marly",
  qty: "2",
  uom: "unit",
  cancelledOrders: 1,
  lastCancelledWorkOrderId: null,
};

function renderScreen(permissions: readonly string[]) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Operador", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <SalesUndelivered />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.listUndeliveredSales).mockResolvedValue({ lines: [ROW] });
  vi.mocked(api.listSaleOrders).mockResolvedValue({
    items: [
      {
        id: SALE,
        customerId: "55555555-5555-4555-a555-555555555555",
        customerName: "Ana Benítez",
        totalPyg: "190000",
        confirmedAt: "2026-12-01T15:00:00.000Z",
      } as SaleOrderDto,
    ],
    nextCursor: null,
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RN-FRA-03 · el depósito ve la venta cobrada sin entrega pero no el cliente ni los importes (WP-E08)", () => {
  it("muestra el código, el decant, la cantidad y las órdenes canceladas, sin pedir el pedido", async () => {
    renderScreen(DEPOSITO);

    const table = await screen.findByRole("table", { name: "Ventas cobradas sin entrega" });
    expect(within(table).getByText("VTA-0007")).toBeTruthy();
    expect(within(table).getByText(/LAYTON-DECANT-5/)).toBeTruthy();
    expect(within(table).getByText("2 unidades")).toBeTruthy();
    expect(within(table).queryByRole("columnheader", { name: "Cliente" })).toBeNull();
    expect(within(table).queryByRole("columnheader", { name: "Total" })).toBeNull();
    expect(api.listSaleOrders).not.toHaveBeenCalled();
    expect(within(table).queryByRole("link", { name: "VTA-0007" })).toBeNull();
  });

  it("avisa que no puede reembolsar y deja el botón deshabilitado", async () => {
    renderScreen(DEPOSITO);

    const button = (await screen.findByRole("button", {
      name: "Reembolsar VTA-0007",
    })) as HTMLButtonElement;

    expect(button.disabled).toBe(true);
    expect(screen.getByText(/Tu rol puede replanificar pero no reembolsar/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Ir a reembolsar/ })).toBeNull();
  });
});

describe("RN-FRA-03 · quien lee pedidos ve el cliente, el cobro y el total (WP-E08)", () => {
  it("une el cliente, la fecha de cobro y el total desde el pedido", async () => {
    renderScreen(OWNER);

    const table = await screen.findByRole("table", { name: "Ventas cobradas sin entrega" });
    expect(await within(table).findByText("Gs. 190.000")).toBeTruthy();
    expect(within(table).getByText("Ana Benítez")).toBeTruthy();
    expect(within(table).getByText("01/12/2026")).toBeTruthy();
    expect(within(table).getByRole("link", { name: "VTA-0007" })).toBeTruthy();
  });

  it("WP-E08c · trae los pedidos de todas las filas en UNA consulta por ids, no uno por venta", async () => {
    const otherSale = "33333333-3333-4333-a333-333333333334";
    vi.mocked(api.listUndeliveredSales).mockResolvedValue({
      lines: [
        ROW,
        { ...ROW, saleOrderLineId: "77777777-7777-4777-a777-777777777778" },
        {
          ...ROW,
          saleOrderId: otherSale,
          saleCode: "VTA-0008",
          saleOrderLineId: "77777777-7777-4777-a777-777777777779",
        },
      ],
    });
    renderScreen(OWNER);

    expect(await screen.findAllByText("Ana Benítez")).toHaveLength(2);
    expect(api.listSaleOrders).toHaveBeenCalledTimes(1);
    expect(api.listSaleOrders).toHaveBeenCalledWith({ ids: [SALE, otherSale], limit: 2 });
  });

  it("WP-E08c · con más de 200 ventas pide las primeras 200 y avisa del tope", async () => {
    const many = Array.from({ length: 201 }, (_, index) => ({
      ...ROW,
      saleOrderId: `33333333-3333-4333-a333-${String(index).padStart(12, "0")}`,
      saleCode: `VTA-${index}`,
      saleOrderLineId: `77777777-7777-4777-a777-${String(index).padStart(12, "0")}`,
    }));
    vi.mocked(api.listUndeliveredSales).mockResolvedValue({ lines: many });
    renderScreen(OWNER);

    expect(await screen.findByText(/Hay más de 200 ventas sin entrega/)).toBeTruthy();
    await waitFor(() => expect(api.listSaleOrders).toHaveBeenCalledTimes(1));
    const call = vi.mocked(api.listSaleOrders).mock.calls[0]![0];
    expect(call.ids).toHaveLength(200);
    expect(call.limit).toBe(200);
  });

  it("el dueño va a reembolsar desde el pedido", async () => {
    renderScreen(OWNER);

    const link = await screen.findByRole("link", { name: "Ir a reembolsar VTA-0007" });

    expect(link.getAttribute("href")).toBe(`/ventas/${SALE}`);
  });

  it("un vendedor, que lee pedidos pero no reembolsa, ve el botón deshabilitado", async () => {
    renderScreen(SELLER);

    const button = (await screen.findByRole("button", {
      name: "Reembolsar VTA-0007",
    })) as HTMLButtonElement;

    expect(button.disabled).toBe(true);
  });
});

describe("RN-EST-03 · replanificar crea una orden nueva para la misma línea (WP-E08)", () => {
  it("envía la línea, la variante y la cantidad de la venta, y relee la lista", async () => {
    vi.mocked(api.planDecantOrder).mockResolvedValue(
      {} as Awaited<ReturnType<typeof api.planDecantOrder>>,
    );
    const user = userEvent.setup();
    renderScreen(DEPOSITO);

    await user.click(await screen.findByRole("button", { name: "Replanificar VTA-0007" }));
    const dialog = await screen.findByRole("dialog", { name: "Replanificar VTA-0007" });
    expect((within(dialog).getByLabelText("Cantidad de decants") as HTMLInputElement).value).toBe(
      "2",
    );
    await user.click(within(dialog).getByRole("button", { name: "Replanificar" }));

    await waitFor(() =>
      expect(api.planDecantOrder).toHaveBeenCalledWith({
        saleOrderLineId: LINE,
        targetVariantId: VARIANT,
        qtyUnits: 2,
      }),
    );
    await waitFor(() => expect(api.listUndeliveredSales).toHaveBeenCalledTimes(2));
  });

  it("una cantidad inválida no se envía y un conflicto de la API se muestra en español", async () => {
    vi.mocked(api.planDecantOrder).mockRejectedValue(
      Object.assign(new Error("No hay un frasco abierto con granel suficiente."), {
        data: { appCode: "CONFLICT_NO_BULK_AVAILABLE" },
      }),
    );
    const user = userEvent.setup();
    renderScreen(DEPOSITO);

    await user.click(await screen.findByRole("button", { name: "Replanificar VTA-0007" }));
    const dialog = await screen.findByRole("dialog", { name: "Replanificar VTA-0007" });
    const qty = within(dialog).getByLabelText("Cantidad de decants");
    await user.clear(qty);
    await user.type(qty, "0");
    await user.click(within(dialog).getByRole("button", { name: "Replanificar" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("entero mayor a cero");
    expect(api.planDecantOrder).not.toHaveBeenCalled();

    await user.clear(qty);
    await user.type(qty, "1");
    await user.click(within(dialog).getByRole("button", { name: "Replanificar" }));
    expect((await within(dialog).findByText(/No hay un frasco abierto/)).textContent).toContain(
      "granel suficiente",
    );
  });

  it("sin ventas pendientes lo dice", async () => {
    vi.mocked(api.listUndeliveredSales).mockResolvedValue({ lines: [] });
    renderScreen(DEPOSITO);

    expect(await screen.findByText("No hay ventas cobradas sin entrega.")).toBeTruthy();
  });
});

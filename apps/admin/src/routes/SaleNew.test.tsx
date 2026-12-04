// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { AdminProduct, SaleOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import SaleNew from "./SaleNew";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listSalesChannels: vi.fn(),
    listProducts: vi.fn(),
    listSerials: vi.fn(),
    createSaleOrder: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

// WP-E08 · RN-VTA-01 (el servidor calcula el total: el pedido no manda precios), RN-VTA-04 (un reloj
// serializado se vende eligiendo la unidad) y RF-VTA-01 (el pedido nace en borrador).

const CHANNEL = "44444444-4444-4444-a444-444444444444";
const PRODUCT = "11111111-1111-4111-a111-111111111111";
const VARIANT = "22222222-2222-4222-a222-222222222222";
const WATCH_PRODUCT = "11111111-1111-4111-a111-111111111112";
const WATCH_VARIANT = "22222222-2222-4222-a222-222222222223";
const UNIT = "99999999-9999-4999-a999-999999999999";
const ORDER_ID = "33333333-3333-4333-a333-333333333333";

const SELLER = ["sales.order:read", "sales.order:write", "catalog.product:read"];

function product(id: string, name: string, variantId: string, sku: string, isSerialized: boolean) {
  return {
    id,
    name,
    kind: "perfume",
    variants: [{ id: variantId, sku, pricePyg: "1450000", isSerialized, variantType: "sealed" }],
  } as unknown as AdminProduct;
}

function renderScreen(permissions: readonly string[]) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Operador", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={["/ventas/nueva"]}>
        <Routes>
          <Route path="/ventas/nueva" element={<SaleNew />} />
          <Route path="/ventas/:id" element={<p>Detalle del pedido</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.listSalesChannels).mockResolvedValue({
    items: [
      {
        id: CHANNEL,
        code: "presencial",
        name: "Presencial",
        stockPolicy: "shared",
        isActive: true,
      },
    ],
  });
  vi.mocked(api.listProducts).mockResolvedValue({
    items: [
      product(PRODUCT, "Aventus — Creed", VARIANT, "AVENTUS-100", false),
      product(WATCH_PRODUCT, "Casio F-91W", WATCH_VARIANT, "CASIO-F91W", true),
    ],
    nextCursor: null,
  });
  vi.mocked(api.createSaleOrder).mockResolvedValue({ id: ORDER_ID } as SaleOrderDto);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RN-VTA-01 · el pedido no manda precios: el servidor calcula el total (WP-E08)", () => {
  it("crea el borrador con el canal, la variante y la cantidad, y abre el pedido", async () => {
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), VARIANT);
    const qty = screen.getByLabelText("Cantidad de la línea 1");
    await user.clear(qty);
    await user.type(qty, "2");
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    await waitFor(() => expect(api.createSaleOrder).toHaveBeenCalledTimes(1));
    expect(api.createSaleOrder).toHaveBeenCalledWith({
      channelId: CHANNEL,
      customerId: null,
      notes: null,
      lines: [{ variantId: VARIANT, qty: "2" }],
    });
    expect(await screen.findByText("Detalle del pedido")).toBeTruthy();
  });

  it("con el descuento en guaraníes lo envía como dígitos", async () => {
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), VARIANT);
    await user.type(screen.getByLabelText("Descuento (Gs., opcional)"), "50.000");
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    await waitFor(() => expect(api.createSaleOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.createSaleOrder).mock.calls[0]![0].discountPyg).toBe("50000");
  });

  it("sin variante elegida no envía nada y marca el error en la línea", async () => {
    const user = userEvent.setup();
    renderScreen(SELLER);

    await screen.findByLabelText("Producto de la línea 1");
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    expect((await screen.findByText("Elegí el producto y la variante.")).getAttribute("role")).toBe(
      "alert",
    );
    expect(api.createSaleOrder).not.toHaveBeenCalled();
  });

  it("un cliente que no es un identificador válido se rechaza antes de enviar", async () => {
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), VARIANT);
    await user.type(screen.getByLabelText("Cliente (opcional)"), "juan");
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    expect(await screen.findByText(/identificador válido \(UUID\)/)).toBeTruthy();
    expect(api.createSaleOrder).not.toHaveBeenCalled();
  });

  it("muestra el mensaje de la API cuando rechaza el pedido y deja crear de nuevo", async () => {
    vi.mocked(api.createSaleOrder).mockRejectedValue(
      Object.assign(new Error("El descuento no puede ser mayor al subtotal del pedido."), {
        data: { appCode: "VALIDATION_DISCOUNT_EXCEEDS_TOTAL" },
      }),
    );
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), VARIANT);
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    expect((await screen.findByText(/descuento no puede ser mayor/)).textContent).toContain(
      "subtotal",
    );
    expect(
      (screen.getByRole("button", { name: "Crear pedido" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});

describe("RN-VTA-04 · un reloj serializado se vende eligiendo la unidad (WP-E08)", () => {
  it("quien puede leer el inventario elige la unidad de una lista de las disponibles", async () => {
    vi.mocked(api.listSerials).mockResolvedValue({
      items: [{ id: UNIT, serialNumber: "F91W-001" }],
      nextCursor: null,
    } as Awaited<ReturnType<typeof api.listSerials>>);
    const user = userEvent.setup();
    renderScreen([...SELLER, "inventory.stock:read"]);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), WATCH_PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), WATCH_VARIANT);
    await user.selectOptions(
      await screen.findByLabelText("Unidad serializada de la línea 1"),
      UNIT,
    );
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    await waitFor(() => expect(api.createSaleOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.createSaleOrder).mock.calls[0]![0].lines).toEqual([
      { variantId: WATCH_VARIANT, qty: "1", serialUnitId: UNIT },
    ]);
    expect(api.listSerials).toHaveBeenCalledWith({
      variantId: WATCH_VARIANT,
      status: "available",
      limit: 100,
    });
  });

  it("el vendedor, que no lista unidades, pega el identificador y no se consulta el inventario", async () => {
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), WATCH_PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), WATCH_VARIANT);
    const field = await screen.findByLabelText("Unidad serializada de la línea 1");
    expect(field.tagName).toBe("INPUT");
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    expect((await screen.findByText(/Pegá el identificador de la unidad/)).textContent).toContain(
      "tu rol no puede listar las unidades",
    );
    expect(api.listSerials).not.toHaveBeenCalled();
    expect(api.createSaleOrder).not.toHaveBeenCalled();
  });
});

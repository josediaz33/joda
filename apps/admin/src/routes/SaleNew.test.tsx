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
    listAvailableSerialUnits: vi.fn(),
    searchSaleCustomers: vi.fn(),
    createSaleOrder: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

// WP-E08 · RN-VTA-01 (el servidor calcula el total: el pedido no manda precios), RN-VTA-04 (un reloj
// serializado se vende eligiendo la unidad) y RF-VTA-01 (el pedido nace en borrador). WP-E08c: el
// cliente se busca por nombre o documento y el reloj se elige de una lista sin lote ni costo, también
// para el vendedor (nada se pega a mano).

const CHANNEL = "44444444-4444-4444-a444-444444444444";
const PRODUCT = "11111111-1111-4111-a111-111111111111";
const VARIANT = "22222222-2222-4222-a222-222222222222";
const WATCH_PRODUCT = "11111111-1111-4111-a111-111111111112";
const WATCH_VARIANT = "22222222-2222-4222-a222-222222222223";
const UNIT = "99999999-9999-4999-a999-999999999999";
const ORDER_ID = "33333333-3333-4333-a333-333333333333";
const CUSTOMER = "55555555-5555-4555-a555-555555555555";

const SELLER = ["sales.order:read", "sales.order:write", "catalog.product:read"];

function product(
  id: string,
  name: string,
  variantId: string,
  sku: string,
  isSerialized: boolean,
  pricePyg = "1450000",
) {
  return {
    id,
    name,
    kind: "perfume",
    variants: [
      { id: variantId, sku, pricePyg, vatRate: "iva_10", isSerialized, variantType: "sealed" },
    ],
  } as unknown as AdminProduct;
}

/** El importe que muestra el total estimado del pedido (el `dd` de «Total»). */
function estimatedTotal(): string {
  return screen.getByLabelText("Total", { selector: "dd" }).textContent ?? "";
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
      totalPyg: "2900000",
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

  it("WP-E08c · el cliente se busca por nombre y se elige de la lista: el pedido lleva su id", async () => {
    vi.mocked(api.searchSaleCustomers).mockResolvedValue({
      items: [{ id: CUSTOMER, fullName: "Ana Benítez", docType: "CI", docNumber: "1234567" }],
    });
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), VARIANT);
    await user.type(screen.getByLabelText("Buscar cliente (opcional)"), "ana");
    await user.click(
      await screen.findByRole("button", { name: "Elegir a Ana Benítez · CI 1234567" }),
    );
    expect(screen.getByText("Ana Benítez · CI 1234567")).toBeTruthy();
    expect(screen.queryByLabelText("Buscar cliente (opcional)")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    await waitFor(() => expect(api.createSaleOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.createSaleOrder).mock.calls[0]![0].customerId).toBe(CUSTOMER);
    expect(api.searchSaleCustomers).toHaveBeenLastCalledWith({ query: "ana" });
  });

  it("WP-E08c · con menos de dos letras no busca, y «Cambiar el cliente» vuelve al buscador", async () => {
    vi.mocked(api.searchSaleCustomers).mockResolvedValue({
      items: [{ id: CUSTOMER, fullName: "Ana Benítez", docType: null, docNumber: null }],
    });
    const user = userEvent.setup();
    renderScreen(SELLER);

    const search = await screen.findByLabelText("Buscar cliente (opcional)");
    await user.type(search, "a");
    expect(await screen.findByText("Escribí al menos 2 caracteres.")).toBeTruthy();
    expect(api.searchSaleCustomers).not.toHaveBeenCalled();

    await user.type(search, "n");
    await user.click(await screen.findByRole("button", { name: "Elegir a Ana Benítez" }));
    await user.click(screen.getByRole("button", { name: "Cambiar el cliente" }));
    expect((screen.getByLabelText("Buscar cliente (opcional)") as HTMLInputElement).value).toBe("");
  });

  it("WP-E08c · si ningún cliente coincide, lo dice", async () => {
    vi.mocked(api.searchSaleCustomers).mockResolvedValue({ items: [] });
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.type(await screen.findByLabelText("Buscar cliente (opcional)"), "zzz");
    expect(await screen.findByText("Ningún cliente coincide.")).toBeTruthy();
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

describe("RN-VTA-01 · el total estimado se ve antes de crear y se manda el que se vio (WP-E08d)", () => {
  it("sin variante no hay total; al elegirla aparecen subtotal, IVA incluido y total, y siguen a la cantidad y al descuento", async () => {
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), PRODUCT);
    expect(
      screen.getByText("Elegí la variante y la cantidad de cada línea para ver el total."),
    ).toBeTruthy();

    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), VARIANT);
    expect(estimatedTotal()).toBe("Gs. 1.450.000");

    const qty = screen.getByLabelText("Cantidad de la línea 1");
    await user.clear(qty);
    await user.type(qty, "2");
    await user.type(screen.getByLabelText("Descuento (Gs., opcional)"), "50.000");
    expect(estimatedTotal()).toBe("Gs. 2.850.000");
    const summary = screen.getByRole("region", { name: "Total estimado" });
    expect(summary.textContent).toContain("SubtotalGs. 2.900.000");
    expect(summary.textContent).toContain("DescuentoGs. 50.000");
    expect(summary.textContent).toContain("IVA 10% incluidoGs. 259.091");
    expect(summary.textContent).toContain("IVA 5% incluidoGs. 0");

    await user.click(screen.getByRole("button", { name: "Crear pedido" }));
    await waitFor(() => expect(api.createSaleOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.createSaleOrder).mock.calls[0]![0]).toMatchObject({
      discountPyg: "50000",
      totalPyg: "2850000",
    });
  });

  it("con dos líneas suma las dos; si una queda incompleta, el total desaparece", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listAvailableSerialUnits).mockResolvedValue({ items: [], nextCursor: null });
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), VARIANT);
    await user.click(screen.getByRole("button", { name: "Agregar línea" }));
    expect(screen.queryByLabelText("Total", { selector: "dd" })).toBeNull();

    await user.selectOptions(screen.getByLabelText("Producto de la línea 2"), WATCH_PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 2"), WATCH_VARIANT);
    expect(estimatedTotal()).toBe("Gs. 2.900.000");
  });

  it("un descuento mayor al subtotal se avisa en el total y en el campo, y no se envía", async () => {
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), VARIANT);
    await user.type(screen.getByLabelText("Descuento (Gs., opcional)"), "1.450.001");
    expect(
      screen.getByText("El descuento supera el subtotal: el total quedaría negativo."),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    expect(
      (
        await screen.findByText("El descuento no puede ser mayor al subtotal del pedido.")
      ).getAttribute("role"),
    ).toBe("alert");
    expect(api.createSaleOrder).not.toHaveBeenCalled();
  });

  it("si el servidor rechaza el total porque un precio cambió, lo explica, relee el catálogo y muestra el total nuevo", async () => {
    vi.mocked(api.createSaleOrder).mockRejectedValueOnce(
      Object.assign(new Error("El total no coincide con el que calcula el sistema."), {
        data: { appCode: "VALIDATION_TOTAL_MISMATCH" },
      }),
    );
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), VARIANT);
    expect(estimatedTotal()).toBe("Gs. 1.450.000");
    vi.mocked(api.listProducts).mockResolvedValue({
      items: [product(PRODUCT, "Aventus — Creed", VARIANT, "AVENTUS-100", false, "1500000")],
      nextCursor: null,
    });
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    expect(await screen.findByText(/Un precio cambió mientras armabas el pedido/)).toBeTruthy();
    await waitFor(() => expect(estimatedTotal()).toBe("Gs. 1.500.000"));
    expect(api.listProducts).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.createSaleOrder).mock.calls[0]![0].totalPyg).toBe("1450000");

    await user.click(screen.getByRole("button", { name: "Crear pedido" }));
    await waitFor(() => expect(api.createSaleOrder).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.createSaleOrder).mock.calls[1]![0].totalPyg).toBe("1500000");
    expect(await screen.findByText("Detalle del pedido")).toBeTruthy();
  });
});

describe("RN-VTA-04 · un reloj serializado se vende eligiendo la unidad (WP-E08, WP-E08c)", () => {
  it("el vendedor, sin permiso de inventario, elige la unidad de la lista de las vendibles", async () => {
    vi.mocked(api.listAvailableSerialUnits).mockResolvedValue({
      items: [{ id: UNIT, serialNumber: "F91W-001", warrantyUntil: "2027-12-31" }],
      nextCursor: null,
    });
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), WATCH_PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), WATCH_VARIANT);
    const field = await screen.findByLabelText("Unidad serializada de la línea 1");
    expect(field.tagName).toBe("SELECT");
    expect(
      await screen.findByRole("option", { name: /^F91W-001 · garantía hasta el/ }),
    ).toBeTruthy();
    await user.selectOptions(field, UNIT);
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    await waitFor(() => expect(api.createSaleOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.createSaleOrder).mock.calls[0]![0].lines).toEqual([
      { variantId: WATCH_VARIANT, qty: "1", serialUnitId: UNIT },
    ]);
    expect(api.listAvailableSerialUnits).toHaveBeenCalledWith({
      variantId: WATCH_VARIANT,
      limit: 200,
    });
  });

  it("con más unidades que una página, «Cargar más unidades» trae la siguiente con el cursor", async () => {
    const SECOND = "99999999-9999-4999-a999-999999999998";
    vi.mocked(api.listAvailableSerialUnits)
      .mockResolvedValueOnce({
        items: [{ id: UNIT, serialNumber: "F91W-001", warrantyUntil: null }],
        nextCursor: "c1",
      })
      .mockResolvedValueOnce({
        items: [{ id: SECOND, serialNumber: "F91W-002", warrantyUntil: null }],
        nextCursor: null,
      });
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), WATCH_PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), WATCH_VARIANT);
    await user.click(
      await screen.findByRole("button", { name: "Cargar más unidades de la línea 1" }),
    );

    expect(await screen.findByRole("option", { name: "F91W-002" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "F91W-001" })).toBeTruthy();
    expect(vi.mocked(api.listAvailableSerialUnits).mock.calls[1]![0]).toEqual({
      variantId: WATCH_VARIANT,
      limit: 200,
      cursor: "c1",
    });
    expect(screen.queryByRole("button", { name: /Cargar más unidades/ })).toBeNull();
  });

  it("sin unidad elegida no envía y lo marca en la línea; sin unidades disponibles, lo dice", async () => {
    vi.mocked(api.listAvailableSerialUnits).mockResolvedValue({ items: [], nextCursor: null });
    const user = userEvent.setup();
    renderScreen(SELLER);

    await user.selectOptions(await screen.findByLabelText("Producto de la línea 1"), WATCH_PRODUCT);
    await user.selectOptions(screen.getByLabelText("Variante de la línea 1"), WATCH_VARIANT);
    expect(await screen.findByRole("option", { name: "No hay unidades disponibles" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Crear pedido" }));

    expect((await screen.findByText("Elegí la unidad que se vende.")).getAttribute("role")).toBe(
      "alert",
    );
    expect(api.createSaleOrder).not.toHaveBeenCalled();
  });
});

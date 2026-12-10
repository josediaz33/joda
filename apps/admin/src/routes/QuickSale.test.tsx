// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { AdminProduct, SaleOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { beginQuickSale, runQuickSale } from "../components/sales/quickSale";
import QuickSale from "./QuickSale";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listSalesChannels: vi.fn(),
    listProducts: vi.fn(),
    listAvailableSerialUnits: vi.fn(),
    searchSaleCustomers: vi.fn(),
    createSaleOrder: vi.fn(),
    listSaleOrders: vi.fn(),
    saleOrderById: vi.fn(),
    transitionSaleOrder: vi.fn(),
    confirmSaleOrder: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

const CHANNEL = "44444444-4444-4444-a444-444444444444";
const VARIANT = "22222222-2222-4222-a222-222222222222";
const DECANT = "22222222-2222-4222-a222-222222222224";
const WATCH_VARIANT = "22222222-2222-4222-a222-222222222223";
const UNIT_A = "99999999-9999-4999-a999-999999999991";
const UNIT_B = "99999999-9999-4999-a999-999999999992";
const ORDER_ID = "33333333-3333-4333-a333-333333333333";

const SELLER = [
  "sales.order:read",
  "sales.order:write",
  "catalog.product:read",
  "inventory.decant:plan",
];

function variant(id: string, sku: string, patch: Record<string, unknown> = {}) {
  return {
    id,
    sku,
    pricePyg: "100000",
    vatRate: "iva_10",
    variantType: "sealed",
    sizeMl: 100,
    isSerialized: false,
    productionMode: "stocked",
    allocationPolicy: "fifo",
    ...patch,
  };
}

function catalog(price = "100000") {
  return {
    items: [
      {
        id: "p1",
        name: "Aventus — Creed",
        status: "active",
        variants: [
          variant(VARIANT, "AVENTUS-100", { pricePyg: price }),
          variant(DECANT, "AVENTUS-DECANT-5", {
            variantType: "decant",
            sizeMl: 5,
            productionMode: "made_to_order",
          }),
          variant("v-stock", "AVENTUS-STOCKED", { variantType: "decant" }),
          variant("v-bulk", "AVENTUS-GRANEL", { variantType: "bulk" }),
          variant("v-manual", "AVENTUS-MANUAL", { allocationPolicy: "manual" }),
        ],
      },
      {
        id: "p2",
        name: "Casio F-91W",
        status: "active",
        variants: [
          variant(WATCH_VARIANT, "CASIO-F91W", {
            variantType: "unit",
            sizeMl: null,
            isSerialized: true,
            allocationPolicy: "serial",
          }),
        ],
      },
      {
        id: "p3",
        name: "Aventus archivado",
        status: "archived",
        variants: [variant("v-old", "AVENTUS-VIEJO")],
      },
    ] as unknown as AdminProduct[],
    nextCursor: null,
  };
}

function order(status: SaleOrderDto["status"], patch: Partial<SaleOrderDto> = {}): SaleOrderDto {
  return {
    id: ORDER_ID,
    code: "VTA-2026-0007",
    status,
    totalPyg: "100000",
    notes: null,
    createdAt: new Date().toISOString(),
    transitions: [],
    ...patch,
  } as SaleOrderDto;
}

function apiError(appCode: string, message: string) {
  return Object.assign(new Error(message), { data: { appCode } });
}

const networkError = () => new TypeError("Failed to fetch");

let userId = 0;

function renderScreen(permissions: readonly string[] = SELLER, user = `user-${userId}`) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { id: user, fullName: "Operador", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={["/ventas/rapida"]}>
        <QuickSale />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function addProduct(user: UserEvent, search: string, sku: string) {
  await user.type(await screen.findByLabelText("Buscar producto"), search);
  await user.click(await screen.findByRole("button", { name: new RegExp(`^Agregar .*${sku}$`) }));
}

async function openConfirmation(user: UserEvent, method = "Efectivo") {
  await user.click(screen.getByRole("radio", { name: method }));
  const charge = await screen.findByRole("button", { name: /^Cobrar/ });
  await waitFor(() => expect(charge).toHaveProperty("disabled", false));
  await user.click(charge);
  return screen.findByRole("dialog", { name: "Confirmar la venta" });
}

async function sell(user: UserEvent, method = "Efectivo") {
  await addProduct(user, "avent", "AVENTUS-100");
  const dialog = await openConfirmation(user, method);
  await user.click(within(dialog).getByRole("button", { name: "Confirmar el cobro" }));
}

const heading = (name: string) => screen.findByRole("heading", { name });
const confirmCalls = () => vi.mocked(api.confirmSaleOrder).mock.calls;
const createCalls = () => vi.mocked(api.createSaleOrder).mock.calls;

beforeEach(() => {
  userId += 1;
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
  vi.mocked(api.listProducts).mockResolvedValue(catalog());
  vi.mocked(api.createSaleOrder).mockImplementation(async (input) =>
    order("draft", { totalPyg: input.totalPyg!, notes: input.notes! }),
  );
  vi.mocked(api.transitionSaleOrder).mockImplementation(async (input) => order(input.toStatus));
  vi.mocked(api.confirmSaleOrder).mockImplementation(async (input) =>
    order("paid", {
      transitions: [{ toStatus: "paid", reason: input.reason }] as SaleOrderDto["transitions"],
    }),
  );
  vi.mocked(api.saleOrderById).mockResolvedValue(order("awaiting_payment"));
  vi.mocked(api.listSaleOrders).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(api.listAvailableSerialUnits).mockResolvedValue({
    items: [
      { id: UNIT_A, serialNumber: "F91W-0001", warrantyUntil: null },
      { id: UNIT_B, serialNumber: "F91W-0002", warrantyUntil: null },
    ],
    nextCursor: null,
  });
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  vi.resetAllMocks();
});

describe("RN-VTA-01 · RN-VTA-02 — una sola pantalla: crear, reservar y confirmar (WP-E16)", () => {
  it("manda el total que se vio y ningún precio, y deja la venta cobrada con el medio anotado", async () => {
    const user = userEvent.setup();
    renderScreen();

    await addProduct(user, "avent", "AVENTUS-100");
    await user.click(screen.getByRole("button", { name: /^Sumar una unidad/ }));
    const dialog = await openConfirmation(user);
    expect(dialog.textContent).toContain("Gs. 200.000");
    await user.click(within(dialog).getByRole("button", { name: "Confirmar el cobro" }));

    await heading("Venta cobrada");
    expect(createCalls()).toEqual([
      [
        {
          channelId: CHANNEL,
          customerId: null,
          totalPyg: "200000",
          notes: expect.stringMatching(/^Venta rápida · ref [0-9a-f]{12}$/),
          lines: [{ variantId: VARIANT, qty: "2" }],
        },
      ],
    ]);
    expect(api.transitionSaleOrder).toHaveBeenCalledWith({
      id: ORDER_ID,
      toStatus: "awaiting_payment",
    });
    expect(confirmCalls()).toEqual([
      [{ id: ORDER_ID, reason: "Venta rápida · medio de pago: Efectivo" }, expect.any(String)],
    ]);
    expect(screen.getByRole("link", { name: /^Abrir el pedido/ }).getAttribute("href")).toBe(
      `/ventas/${ORDER_ID}`,
    );
  });

  it("si un precio cambió no se crea ni se cobra: avisa, relee el catálogo y muestra el total nuevo", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createSaleOrder).mockRejectedValueOnce(
      apiError("VALIDATION_TOTAL_MISMATCH", "El total no coincide."),
    );
    renderScreen();
    vi.mocked(api.listProducts)
      .mockResolvedValueOnce(catalog())
      .mockResolvedValue(catalog("120000"));

    await sell(user);

    expect((await screen.findByRole("alert")).textContent).toContain("Un precio cambió");
    expect(await screen.findByRole("button", { name: "Cobrar Gs. 120.000" })).toBeTruthy();
    expect(api.transitionSaleOrder).not.toHaveBeenCalled();
    expect(api.confirmSaleOrder).not.toHaveBeenCalled();
  });

  it("sin medio de pago no se confirma", async () => {
    const user = userEvent.setup();
    renderScreen();

    await addProduct(user, "avent", "AVENTUS-100");
    const charge = await screen.findByRole("button", { name: /^Cobrar/ });
    await waitFor(() => expect(charge).toHaveProperty("disabled", false));
    await user.click(charge);

    expect((await screen.findByRole("alert")).textContent).toContain("Elegí el medio de pago");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("docs/api-conventions.md §5 · RN-VTA-07 — nunca dos ventas ni dos cobros (WP-E16)", () => {
  it("dos toques en «Confirmar el cobro» crean y cobran una sola vez", async () => {
    const user = userEvent.setup();
    renderScreen();

    await addProduct(user, "avent", "AVENTUS-100");
    const dialog = await openConfirmation(user);
    const confirm = within(dialog).getByRole("button", { name: "Confirmar el cobro" });
    act(() => {
      confirm.click();
      confirm.click();
    });

    await heading("Venta cobrada");
    expect(createCalls()).toHaveLength(1);
    expect(confirmCalls()).toHaveLength(1);
  });

  it("un segundo intento no reemplaza al primero, y dos corridas a la vez comparten una", async () => {
    const sale = {
      channelId: CHANNEL,
      totalPyg: "100000",
      lines: [{ variantId: VARIANT, qty: "1" }],
    };

    expect(beginQuickSale("caja", sale, "cash")).toBe(true);
    expect(beginQuickSale("caja", sale, "card")).toBe(false);
    await Promise.all([runQuickSale("caja"), runQuickSale("caja")]);

    expect(createCalls()).toHaveLength(1);
    expect(confirmCalls()).toHaveLength(1);
    expect(confirmCalls()[0]![0].reason).toContain("Efectivo");
  });

  it("si falla la confirmación, el reintento no crea otro pedido y reutiliza la misma clave", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValueOnce(networkError());
    renderScreen();

    await sell(user);
    await heading("La venta quedó sin terminar");
    expect(screen.getByRole("link", { name: /^Abrir el pedido/ })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Pasos de la venta" }).textContent).toContain(
      "Confirmar el cobro: sin terminar",
    );
    // Resultado incierto: el medio queda fijo, para repetir el mismo cuerpo con la misma clave.
    expect(screen.queryByLabelText("Medio de pago")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    await heading("Venta cobrada");
    expect(createCalls()).toHaveLength(1);
    expect(api.transitionSaleOrder).toHaveBeenCalledTimes(1);
    expect(confirmCalls()).toHaveLength(2);
    expect(confirmCalls()[1]).toEqual(confirmCalls()[0]);
  });

  it("si el cobro llegó pero la respuesta se perdió, el reintento lo reconoce y no vuelve a cobrar", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValueOnce(networkError());
    vi.mocked(api.saleOrderById).mockResolvedValue(order("paid"));
    renderScreen();

    await sell(user);
    await user.click(await screen.findByRole("button", { name: "Reintentar" }));

    await heading("Venta cobrada");
    expect(confirmCalls()).toHaveLength(1);
  });

  it("si no se sabe si el pedido se creó, lo busca por su referencia antes de crear otro", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createSaleOrder).mockRejectedValueOnce(networkError());
    vi.mocked(api.listSaleOrders).mockImplementation(async () => ({
      items: [order("draft", { notes: createCalls()[0]![0].notes! })],
      nextCursor: null,
    }));
    vi.mocked(api.saleOrderById).mockResolvedValue(order("draft"));
    renderScreen();

    await sell(user);
    await user.click(await screen.findByRole("button", { name: "Reintentar" }));

    await heading("Venta cobrada");
    expect(createCalls()).toHaveLength(1);
    expect(confirmCalls()).toHaveLength(1);
  });

  it("si lo buscó y no está, recién ahí lo crea, con el mismo contenido", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createSaleOrder).mockRejectedValueOnce(networkError());
    renderScreen();

    await sell(user);
    await user.click(await screen.findByRole("button", { name: "Reintentar" }));

    await heading("Venta cobrada");
    expect(api.listSaleOrders).toHaveBeenCalled();
    expect(createCalls()).toHaveLength(2);
    expect(createCalls()[1]).toEqual(createCalls()[0]);
  });

  it("salir y volver con la creación en curso no la repite", async () => {
    const user = userEvent.setup();
    let finish: (value: SaleOrderDto) => void = () => {};
    vi.mocked(api.createSaleOrder).mockImplementation(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const first = renderScreen();

    await sell(user);
    await heading("Registrando la venta…");
    first.unmount();
    renderScreen();
    await heading("Registrando la venta…");
    expect(screen.getByRole("button", { name: "Registrando…" })).toHaveProperty("disabled", true);
    await act(async () => finish(order("draft")));

    await heading("Venta cobrada");
    expect(createCalls()).toHaveLength(1);
    expect(confirmCalls()).toHaveLength(1);
  });

  it("tras recargar a mitad de la venta, reintentar retoma desde el estado del pedido", async () => {
    window.sessionStorage.setItem(
      `joda.admin.venta-rapida:user-${userId}`,
      JSON.stringify({
        input: {
          channelId: CHANNEL,
          totalPyg: "100000",
          notes: "Venta rápida · ref abcabcabcabc",
          lines: [{ variantId: VARIANT, qty: "1" }],
        },
        method: "cash",
        confirmKey: "clave-guardada",
        startedAt: new Date().toISOString(),
        orderId: ORDER_ID,
        orderCode: "VTA-2026-0007",
        createSent: true,
        phase: "running",
        step: "confirm",
        failure: null,
        paidNote: null,
      }),
    );
    const user = userEvent.setup();
    renderScreen();

    await heading("La venta quedó sin terminar");
    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    await heading("Venta cobrada");
    expect(createCalls()).toHaveLength(0);
    expect(api.transitionSaleOrder).not.toHaveBeenCalled();
    expect(confirmCalls()[0]![1]).toBe("clave-guardada");
  });

  it("un rechazo claro permite cambiar el medio, y con él cambia la clave", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValueOnce(
      apiError("CONFLICT_INSUFFICIENT_STOCK", "No hay stock suficiente."),
    );
    renderScreen();

    await sell(user);
    expect((await screen.findByRole("alert")).textContent).toContain("No hay stock suficiente.");
    await user.selectOptions(screen.getByLabelText("Medio de pago"), "card");
    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    await heading("Venta cobrada");
    expect(confirmCalls()[1]![0].reason).toBe("Venta rápida · medio de pago: Tarjeta");
    expect(confirmCalls()[1]![1]).not.toBe(confirmCalls()[0]![1]);
  });

  it("no cobra un pedido cuyo total no es el confirmado", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createSaleOrder).mockResolvedValue(order("draft", { totalPyg: "999000" }));
    renderScreen();

    await sell(user);

    expect((await screen.findByRole("alert")).textContent).toContain("no es el que confirmaste");
    expect(api.confirmSaleOrder).not.toHaveBeenCalled();
  });
});

describe("RN-EST-02 — salir de una venta a medias (WP-E16)", () => {
  it("cancela el pedido sin cobrar y vuelve a la pantalla vacía", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValue(
      apiError("CONFLICT_INSUFFICIENT_STOCK", "No hay stock suficiente."),
    );
    renderScreen();

    await sell(user);
    await user.click(
      await screen.findByRole("button", { name: "Cancelar el pedido y empezar de nuevo" }),
    );

    expect(await screen.findByText("Todavía no agregaste productos.")).toBeTruthy();
    expect(api.transitionSaleOrder).toHaveBeenLastCalledWith({
      id: ORDER_ID,
      toStatus: "cancelled",
      reason: "Venta rápida descartada",
    });
  });

  it("si resulta que ya está cobrado, no lo cancela y lo muestra como venta hecha", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValueOnce(networkError());
    vi.mocked(api.saleOrderById).mockResolvedValue(order("paid"));
    renderScreen();

    await sell(user);
    await user.click(
      await screen.findByRole("button", { name: "Cancelar el pedido y empezar de nuevo" }),
    );

    await heading("Venta cobrada");
    expect(api.transitionSaleOrder).toHaveBeenCalledTimes(1);
  });
});

describe("RN-VTA-04 · RN-VTA-09 · RN-VTA-10 — qué se vende en el mostrador (WP-E16)", () => {
  it("no ofrece granel, decant para stock, lote a elegir ni productos archivados", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.type(await screen.findByLabelText("Buscar producto"), "avent");
    const results = await screen.findByRole("list", { name: "Productos encontrados" });

    expect(within(results).getAllByRole("button")).toHaveLength(2);
    expect(results.textContent).toContain("AVENTUS-100");
    expect(results.textContent).toContain("AVENTUS-DECANT-5");
  });

  it("un reloj exige elegir la unidad, y la misma unidad no se ofrece dos veces", async () => {
    const user = userEvent.setup();
    renderScreen();

    await addProduct(user, "casio", "CASIO-F91W");
    await openConfirmation(user).catch(() => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Elegí la unidad que se vende.")).toBeTruthy();

    const first = screen.getByLabelText("Unidad (número de serie)");
    await waitFor(() => expect(first.querySelectorAll("option")).toHaveLength(3));
    await user.selectOptions(first, UNIT_A);
    await addProduct(user, "casio", "CASIO-F91W");
    const second = screen.getAllByLabelText("Unidad (número de serie)")[1]!;
    await waitFor(() => expect(second.querySelectorAll("option")).toHaveLength(2));
    expect(second.textContent).not.toContain("F91W-0001");
  });
});

describe("docs/security-spec.md §2.1 — la pantalla respeta los permisos (WP-E16)", () => {
  it("sin ver pedidos o catálogo no hay cobro", async () => {
    renderScreen(["sales.order:write", "catalog.product:read"]);

    expect(await screen.findByText(/Tu rol no puede cobrar/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Cobrar/ })).toBeNull();
  });

  it("sin planificar fraccionamientos no se vende un decant", async () => {
    const user = userEvent.setup();
    renderScreen(SELLER.filter((code) => code !== "inventory.decant:plan"));

    await addProduct(user, "decant", "AVENTUS-DECANT-5");
    await openConfirmation(user).catch(() => {});

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("no puede vender decants");
    expect(api.createSaleOrder).not.toHaveBeenCalled();
  });

  it("solo quien ve la caja recibe el enlace a ella", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole("radio", { name: "Efectivo" }));

    expect(screen.getByText(/avisale al encargado/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Caja" })).toBeNull();
  });
});

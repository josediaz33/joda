// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { AdminProduct, SaleOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { startQuickSale } from "../components/sales/quickSale";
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
    listAccountOptions: vi.fn(),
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
  await user.click(await screen.findByRole("button", { name: new RegExp(`^Agregar .*${sku}`) }));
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
  // Sin cuentas donde cobrar la venta sigue como antes (solo la nota); WP-T04 las pide si hay.
  vi.mocked(api.listAccountOptions).mockRejectedValue(new Error("sin cuentas"));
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
  vi.mocked(api.searchSaleCustomers).mockResolvedValue({
    items: [{ id: CUSTOMER, fullName: "Ana Benítez", docType: "CI", docNumber: "4567890" }],
  });
  vi.mocked(api.listAvailableSerialUnits).mockResolvedValue({
    items: [
      { id: UNIT_A, serialNumber: "F91W-0001", warrantyUntil: null },
      { id: UNIT_B, serialNumber: "F91W-0002", warrantyUntil: null },
    ],
    nextCursor: null,
  });
});

const CUSTOMER = "55555555-5555-4555-a555-555555555555";
const storageKey = (user = `user-${userId}`) => `joda.admin.venta-rapida:${user}`;

/** Una venta guardada, como la deja otra pestaña o una sesión anterior. */
function saved(patch: Record<string, unknown> = {}) {
  return JSON.stringify({
    input: {
      channelId: CHANNEL,
      customerId: CUSTOMER,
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
    paidWithMethod: false,
    ...patch,
  });
}

const turnKey = () => `joda.admin.venta-rapida.turno:user-${userId}`;

/** Lo que deja otra pestaña al guardar (`raw`) o quitar (`null`) una venta. */
function otherTab(raw: string | null) {
  act(() => {
    if (raw === null) window.localStorage.removeItem(storageKey());
    else window.localStorage.setItem(storageKey(), raw);
    window.localStorage.setItem(turnKey(), crypto.randomUUID());
    window.dispatchEvent(new StorageEvent("storage"));
  });
}

async function expectEmptyCart() {
  expect(await screen.findByText("Todavía no agregaste productos.")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Cobrar" })).toBeTruthy();
  for (const radio of screen.getAllByRole("radio")) {
    expect(radio).toHaveProperty("checked", false);
  }
  expect(screen.queryByRole("button", { name: "Cambiar el cliente" })).toBeNull();
}

/** Web Locks de mentira: lo que esté en `held` lo tiene «otra pestaña». */
function fakeLocks() {
  const held = new Set<string>();
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: async (name: string, _options: unknown, work: (lock: unknown) => unknown) => {
        if (held.has(name)) return work(null);
        held.add(name);
        try {
          return await work({ name });
        } finally {
          held.delete(name);
        }
      },
    },
  });
  return held;
}

async function chooseCustomer(user: UserEvent) {
  await user.type(screen.getByLabelText("Buscar cliente (opcional)"), "ana");
  await user.click(await screen.findByRole("button", { name: /^Elegir a Ana/ }));
}

function closingAsksFirst(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  Reflect.deleteProperty(navigator, "locks");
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

  it("un segundo intento no reemplaza al primero, ni mientras corre ni después", async () => {
    const sale = {
      channelId: CHANNEL,
      totalPyg: "100000",
      lines: [{ variantId: VARIANT, qty: "1" }],
    };

    const both = await Promise.all([
      startQuickSale("caja", sale, "cash"),
      startQuickSale("caja", sale, "card"),
    ]);

    expect(both).toEqual(["ran", "busy-here"]);
    await expect(startQuickSale("caja", sale, "card")).resolves.toBe("exists");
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
    window.localStorage.setItem(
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
        paidWithMethod: false,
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
    expect(screen.getByLabelText("Medio de pago")).toBeTruthy();
  });

  it("no cobra un pedido que se canceló desde otra pantalla", async () => {
    window.localStorage.setItem(storageKey(), saved());
    vi.mocked(api.saleOrderById).mockResolvedValue(order("cancelled"));
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText(/cancelado o anulado desde otra pantalla/)).toBeTruthy();
    expect(api.confirmSaleOrder).not.toHaveBeenCalled();
    expect(api.transitionSaleOrder).not.toHaveBeenCalled();
    // Se sabe que no se cobró: es un rechazo claro.
    expect(screen.getByLabelText("Medio de pago")).toBeTruthy();
  });

  it("sin permiso para cobrar es un rechazo claro: el cobro no se hizo", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValueOnce(
      apiError("FORBIDDEN_INSUFFICIENT_PERMISSION", "Sin permiso."),
    );
    renderScreen();

    await sell(user);

    await heading("La venta quedó sin terminar");
    expect(await screen.findByLabelText("Medio de pago")).toBeTruthy();
  });

  it("con la sesión vencida al crear no queda nada pendiente: vuelve a la venta", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createSaleOrder).mockRejectedValueOnce(
      apiError("UNAUTHENTICATED_SESSION_EXPIRED", "Necesitás una sesión de personal."),
    );
    renderScreen();

    await sell(user);

    expect((await screen.findByRole("alert")).textContent).toContain("No se creó ningún pedido.");
    expect(screen.getByRole("button", { name: "Cobrar Gs. 100.000" })).toBeTruthy();
    await waitFor(() => expect(window.localStorage.getItem(storageKey())).toBeNull());
  });
});

describe("RN-VTA-07 · el carrito no vuelve después de lo que hace otra pestaña (WP-E16)", () => {
  it("cobrada la venta, quitarla desde otra pestaña deja la pantalla vacía", async () => {
    const user = userEvent.setup();
    renderScreen();
    await screen.findByLabelText("Buscar producto");
    await chooseCustomer(user);
    await sell(user);
    await heading("Venta cobrada");

    act(() => {
      window.localStorage.removeItem(storageKey());
      window.dispatchEvent(new StorageEvent("storage", { key: storageKey() }));
    });

    await expectEmptyCart();
    expect(createCalls()).toHaveLength(1);
    expect(confirmCalls()).toHaveLength(1);
  });

  it("si otra pestaña cobra mientras acá hay un carrito sin confirmar, se vacía y lo dice", async () => {
    const user = userEvent.setup();
    renderScreen();
    await addProduct(user, "avent", "AVENTUS-100");
    await chooseCustomer(user);
    await openConfirmation(user);

    otherTab(saved());
    await heading("La venta quedó sin terminar");
    otherTab(saved({ phase: "paid" }));
    await heading("Venta cobrada");
    otherTab(null);

    await expectEmptyCart();
    expect(screen.getByRole("alert").textContent).toContain("Vaciamos lo que tenías armado");
    expect(createCalls()).toHaveLength(0);
  });

  it("también si esta pestaña no llegó a ver la venta de la otra (dormida)", async () => {
    const user = userEvent.setup();
    renderScreen();
    await addProduct(user, "avent", "AVENTUS-100");

    otherTab(null);

    await expectEmptyCart();
  });

  it("con un carrito anterior a la venta de otra pestaña no se empieza a cobrar", async () => {
    window.localStorage.setItem(turnKey(), "turno-de-otra-pestaña");

    await expect(
      startQuickSale(
        `user-${userId}`,
        { channelId: CHANNEL, totalPyg: "100000", lines: [{ variantId: VARIANT, qty: "1" }] },
        "cash",
        { turn: null, customerName: "" },
      ),
    ).resolves.toBe("stale");
    expect(createCalls()).toHaveLength(0);
    expect(window.localStorage.getItem(storageKey())).toBeNull();
  });

  it("si otra pestaña descarta la venta a medias de esta, el carrito tampoco vuelve", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValueOnce(networkError());
    renderScreen();
    await sell(user);
    await heading("La venta quedó sin terminar");

    otherTab(null);

    await expectEmptyCart();
  });

  it("otra venta no hereda el cliente ni el error de la anterior", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValueOnce(
      apiError("CONFLICT_INSUFFICIENT_STOCK", "No hay stock suficiente."),
    );
    vi.mocked(api.saleOrderById).mockResolvedValue(
      order("awaiting_payment", { customerName: "Bruno Ríos" }),
    );
    renderScreen();
    await screen.findByLabelText("Buscar producto");
    await chooseCustomer(user);
    await sell(user);
    expect(await screen.findByText(/^Ana Benítez .* empezada el /)).toBeTruthy();
    expect(await screen.findByText("No hay stock suficiente.")).toBeTruthy();

    otherTab(saved({ phase: "failed", failure: { uncertain: true, priceChanged: false } }));

    expect(await screen.findByText(/^Bruno Ríos · empezada el /)).toBeTruthy();
    expect(screen.queryByText("No hay stock suficiente.")).toBeNull();
    expect(screen.queryByText(/Ana Benítez/)).toBeNull();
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

describe("RN-VTA-07 · la venta sin terminar sobrevive a la pestaña y se ve en las demás (WP-E16)", () => {
  it("queda guardada para el usuario con identificadores, sin nombres ni mensajes del servidor", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValue(
      apiError("CONFLICT_INSUFFICIENT_STOCK", "No hay stock para Ana Benítez."),
    );
    renderScreen();

    await addProduct(user, "avent", "AVENTUS-100");
    await chooseCustomer(user);
    const dialog = await openConfirmation(user);
    await user.click(within(dialog).getByRole("button", { name: "Confirmar el cobro" }));
    await heading("La venta quedó sin terminar");

    const raw = window.localStorage.getItem(storageKey())!;
    expect(raw).toContain(CUSTOMER);
    expect(raw).not.toMatch(/Ana|Benítez|4567890|No hay stock/);
    expect(window.sessionStorage.length).toBe(0);
    expect(createCalls()[0]![0].customerId).toBe(CUSTOMER);
    expect(closingAsksFirst()).toBe(true);
  });

  it("al reanudar muestra productos, cliente y hora; y al cobrarse deja de pedir confirmación al cerrar", async () => {
    window.localStorage.setItem(storageKey(), saved({ phase: "failed" }));
    vi.mocked(api.saleOrderById).mockResolvedValue(
      order("awaiting_payment", { customerName: "Ana Benítez" }),
    );
    const user = userEvent.setup();
    renderScreen();

    await heading("La venta quedó sin terminar");
    expect(
      (await screen.findByRole("list", { name: "Productos de la venta" })).textContent,
    ).toContain("1 × Aventus — Creed");
    expect(await screen.findByText(/^Ana Benítez · empezada el /)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    await heading("Venta cobrada");
    expect(closingAsksFirst()).toBe(false);
  });

  it("lo que empieza otra pestaña aparece en esta", async () => {
    renderScreen();
    await screen.findByLabelText("Buscar producto");

    act(() => {
      window.localStorage.setItem(storageKey(), saved());
      window.dispatchEvent(new StorageEvent("storage", { key: storageKey() }));
    });

    await heading("La venta quedó sin terminar");
    expect(screen.queryByRole("button", { name: /^Cobrar/ })).toBeNull();
  });

  it("mientras otra pestaña la opera, ni reintentar ni cancelar llaman a la API", async () => {
    const held = fakeLocks();
    held.add(storageKey());
    window.localStorage.setItem(storageKey(), saved());
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(/Hay una venta en curso en otra pestaña/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancelar el pedido y empezar de nuevo" }));

    expect(api.transitionSaleOrder).not.toHaveBeenCalled();
    expect(api.confirmSaleOrder).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(storageKey())).not.toBeNull();
  });

  it("con el candado en otra pestaña no se empieza una venta", async () => {
    fakeLocks().add("joda.admin.venta-rapida:caja-2");

    await expect(
      startQuickSale(
        "caja-2",
        { channelId: CHANNEL, totalPyg: "100000", lines: [{ variantId: VARIANT, qty: "1" }] },
        "cash",
      ),
    ).resolves.toBe("busy-elsewhere");
    expect(createCalls()).toHaveLength(0);
  });

  it("una clave ya usada con otro medio no es un rechazo claro: no deja cambiarlo y revisa el pedido", async () => {
    const user = userEvent.setup();
    vi.mocked(api.confirmSaleOrder).mockRejectedValueOnce(
      apiError("CONFLICT_IDEMPOTENCY_KEY_REUSE", "Ya se usó esta clave."),
    );
    vi.mocked(api.saleOrderById).mockResolvedValue(order("paid"));
    renderScreen();

    await sell(user);
    await heading("La venta quedó sin terminar");
    expect(screen.queryByLabelText("Medio de pago")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    await heading("Venta cobrada");
    expect(screen.getByText(/ya figuraba cobrado/)).toBeTruthy();
    expect(confirmCalls()).toHaveLength(1);
  });

  it("si el navegador no deja guardar, avisa y la venta se termina igual, una sola vez", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("lleno", "QuotaExceededError");
    });
    const user = userEvent.setup();
    renderScreen();

    await sell(user);

    await heading("Venta cobrada");
    expect(screen.getByText(/no dejó guardar la venta en curso/)).toBeTruthy();
    expect(createCalls()).toHaveLength(1);
  });
});

describe("docs/api-conventions.md §5 · los bordes de una venta a medias (WP-E16)", () => {
  it("al fallar la creación sin respuesta no promete que repetir no duplica", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createSaleOrder).mockRejectedValue(networkError());
    renderScreen();

    await sell(user);

    const alert = (await screen.findByRole("alert")).textContent;
    expect(alert).toContain("revisá Ventas");
    expect(alert).not.toContain("no se duplica");
    expect(screen.getByRole("link", { name: "Revisar en Ventas" })).toBeTruthy();
  });

  it("un rechazo al crear devuelve a la venta con lo cargado y sin nada guardado", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createSaleOrder).mockRejectedValue(
      apiError("VALIDATION_VARIANT_UNAVAILABLE", "Una variante no está disponible."),
    );
    renderScreen();

    await sell(user);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Una variante no está disponible. No se creó ningún pedido.",
    );
    expect(screen.getByRole("button", { name: "Cobrar Gs. 100.000" })).toBeTruthy();
    await waitFor(() => expect(window.localStorage.getItem(storageKey())).toBeNull());
  });

  it("si al volver no se había creado nada, «Volver a la venta» repone los productos", async () => {
    window.localStorage.setItem(
      storageKey(),
      saved({
        orderId: null,
        orderCode: null,
        createSent: false,
        phase: "failed",
        step: "create",
        failure: { uncertain: false, priceChanged: false },
      }),
    );
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Volver a la venta" }));

    expect(await screen.findByRole("button", { name: "Cobrar Gs. 100.000" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Volvé a elegir el cliente");
  });

  it("busca el pedido en las páginas siguientes antes de crear otro", async () => {
    window.localStorage.setItem(
      storageKey(),
      saved({ orderId: null, orderCode: null, phase: "failed", step: "create" }),
    );
    vi.mocked(api.listSaleOrders)
      .mockResolvedValueOnce({ items: [order("draft", { notes: "otra" })], nextCursor: "c1" })
      .mockResolvedValueOnce({
        items: [order("draft", { notes: "Venta rápida · ref abcabcabcabc" })],
        nextCursor: null,
      });
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Reintentar" }));

    await heading("Venta cobrada");
    expect(api.listSaleOrders).toHaveBeenLastCalledWith({
      limit: 100,
      customerId: CUSTOMER,
      cursor: "c1",
    });
    expect(createCalls()).toHaveLength(0);
  });

  it("si cancelar falla, deja el pedido a la vista y permite salir a propósito", async () => {
    window.localStorage.setItem(storageKey(), saved({ phase: "failed" }));
    vi.mocked(api.transitionSaleOrder).mockRejectedValue(
      apiError("CONFLICT_ORDER_HAS_DEPOSIT_APPLICATIONS", "Tiene señas aplicadas."),
    );
    const user = userEvent.setup();
    renderScreen();

    await user.click(
      await screen.findByRole("button", { name: "Cancelar el pedido y empezar de nuevo" }),
    );
    expect(await screen.findByText("Tiene señas aplicadas.")).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Dejarlo pendiente y empezar otra venta" }),
    );

    expect(await screen.findByText("Todavía no agregaste productos.")).toBeTruthy();
  });

  it("Enter en el buscador de cliente no abre el cobro", async () => {
    const user = userEvent.setup();
    renderScreen();

    await addProduct(user, "avent", "AVENTUS-100");
    await user.click(screen.getByRole("radio", { name: "Efectivo" }));
    await user.type(screen.getByLabelText("Buscar cliente (opcional)"), "ana{Enter}");

    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("RN-VTA-14 · el medio de pago es solo una nota, con cualquier medio (WP-E16)", () => {
  it.each(["Efectivo", "Tarjeta", "Transferencia", "Billetera", "Otro"])(
    "%s: lo dice en la pantalla y en la confirmación",
    async (method) => {
      const user = userEvent.setup();
      renderScreen();

      await addProduct(user, "avent", "AVENTUS-100");
      const dialog = await openConfirmation(user, method);

      expect(dialog.textContent).toContain("no registra dinero en caja ni en cuentas");
      expect(screen.getAllByText(/no registra dinero en caja ni en cuentas/)).toHaveLength(2);
    },
  );
});

const CASHBOX = "66666666-6666-4666-a666-666666666601";
const BANK = "66666666-6666-4666-a666-666666666602";
const WALLET = "66666666-6666-4666-a666-666666666603";
const USD_BANK = "66666666-6666-4666-a666-666666666604";

function withAccounts() {
  vi.mocked(api.listAccountOptions).mockResolvedValue({
    items: [
      { id: CASHBOX, name: "Caja guaraníes", type: "cash", currency: "PYG", isCashbox: true },
      { id: BANK, name: "Banco Itaú", type: "bank", currency: "PYG", isCashbox: false },
      { id: WALLET, name: "Billetera Tigo", type: "wallet", currency: "PYG", isCashbox: false },
      { id: USD_BANK, name: "Banco en dólares", type: "bank", currency: "USD", isCashbox: false },
    ],
  });
}

describe("RN-COB-01 · la venta rápida pide la cuenta donde entra el cobro (WP-T04)", () => {
  it("el efectivo entra a la caja, la tarjeta a una cuenta que no es la caja, y se manda la elegida", async () => {
    withAccounts();
    const user = userEvent.setup();
    renderScreen();
    await addProduct(user, "avent", "AVENTUS-100");

    await user.click(screen.getByRole("radio", { name: "Efectivo" }));
    const cashSelect = await screen.findByLabelText("Cuenta donde entra");
    expect(
      within(cashSelect)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Caja guaraníes"]);
    await user.click(screen.getByRole("radio", { name: "Tarjeta" }));
    const cardSelect = await screen.findByLabelText("Cuenta donde entra");
    expect(
      within(cardSelect)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Banco Itaú", "Billetera Tigo"]);
    await user.selectOptions(cardSelect, "Billetera Tigo");
    const charge = await screen.findByRole("button", { name: /^Cobrar/ });
    await waitFor(() => expect(charge).toHaveProperty("disabled", false));
    await user.click(charge);
    const dialog = await screen.findByRole("dialog", { name: "Confirmar la venta" });
    expect(dialog.textContent).toContain("Billetera Tigo");
    expect(dialog.textContent).not.toContain("no registra dinero en caja ni en cuentas");
    await user.click(within(dialog).getByRole("button", { name: "Confirmar el cobro" }));

    await heading("Venta cobrada");
    expect(confirmCalls()).toEqual([
      [
        {
          id: ORDER_ID,
          reason: "Venta rápida · medio de pago: Tarjeta",
          payment: { accountId: WALLET, method: "card" },
        },
        expect.any(String),
      ],
    ]);
  });

  it("sin cuenta donde cobrar la venta sigue como antes: sin payment y con la nota", async () => {
    const user = userEvent.setup();
    renderScreen();

    await sell(user, "Tarjeta");

    await heading("Venta cobrada");
    expect(confirmCalls()[0]![0]).toEqual({
      id: ORDER_ID,
      reason: "Venta rápida · medio de pago: Tarjeta",
    });
  });

  it("con la caja cerrada el servidor rechaza el efectivo y la pantalla ofrece cambiar de medio", async () => {
    withAccounts();
    vi.mocked(api.confirmSaleOrder).mockRejectedValueOnce(
      Object.assign(new Error("La caja está cerrada: abrila para cobrar o devolver en efectivo."), {
        data: { appCode: "CONFLICT_CASH_SESSION_CLOSED", httpStatus: 409 },
      }),
    );
    const user = userEvent.setup();
    renderScreen();

    await sell(user, "Efectivo");

    expect((await screen.findByRole("alert")).textContent).toContain("La caja está cerrada");
    expect(screen.getByLabelText("Medio de pago")).toBeTruthy();
  });
});

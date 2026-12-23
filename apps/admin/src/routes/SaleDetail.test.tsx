// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { CustomerDepositDto, SaleOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { REFUND_PERMISSIONS } from "../components/sales/salesView";
import SaleDetail from "./SaleDetail";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    saleOrderById: vi.fn(),
    variantById: vi.fn(),
    transitionSaleOrder: vi.fn(),
    confirmSaleOrder: vi.fn(),
    refundSaleOrder: vi.fn(),
    removeSaleOrder: vi.fn(),
    listDeposits: vi.fn(),
    createDeposit: vi.fn(),
    applyDeposit: vi.fn(),
    unlinkDeposit: vi.fn(),
    refundDeposit: vi.fn(),
    listAccountOptions: vi.fn(),
    collectionFeeRates: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

// WP-E08 · RN-VTA-02 (el inventario se consume al confirmar el pago), RN-VTA-03 (anular devuelve la
// mercadería, motivo obligatorio), RN-VTA-13 (el COGS no viaja), RN-SEN-01/03 (la seña es un pasivo
// que se aplica de a partes) y docs/security-spec.md §2.1 (cada acción pide su permiso).

const ORDER_ID = "33333333-3333-4333-a333-333333333333";
const CHANNEL = "44444444-4444-4444-a444-444444444444";
const VARIANT = "22222222-2222-4222-a222-222222222222";
const CUSTOMER = "55555555-5555-4555-a555-555555555555";
const DEPOSIT = "66666666-6666-4666-a666-666666666666";
const CASHBOX = "99999999-9999-4999-a999-999999999991";
const BANK = "99999999-9999-4999-a999-999999999992";
const OTHER_BANK = "99999999-9999-4999-a999-999999999993";
const ACCOUNT_OPTIONS = [
  { id: CASHBOX, name: "Caja efectivo", type: "cash", currency: "PYG", isCashbox: true },
  { id: BANK, name: "Banco Itaú", type: "bank", currency: "PYG", isCashbox: false },
  { id: OTHER_BANK, name: "Banco Continental", type: "bank", currency: "PYG", isCashbox: false },
] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const READER = ["sales.order:read", "catalog.product:read"] as const;
const SELLER = [
  ...READER,
  "sales.order:write",
  "accounting.deposit:read",
  "accounting.deposit:write",
];
const OWNER = [...SELLER, "sales.order:refund", "inventory.stock:read", "accounting.journal:read"];

function order(overrides: Partial<SaleOrderDto> = {}): SaleOrderDto {
  return {
    id: ORDER_ID,
    channelId: CHANNEL,
    customerId: null,
    customerName: null,
    code: "VTA-0001",
    status: "draft",
    subtotalPyg: "1450000",
    discountPyg: "0",
    shippingPyg: "0",
    totalPyg: "1450000",
    vat10Pyg: "131818",
    vat5Pyg: "0",
    exemptPyg: "0",
    notes: null,
    placedAt: null,
    confirmedAt: null,
    cancelledAt: null,
    createdBy: null,
    createdAt: "2026-12-01T12:00:00.000Z",
    updatedAt: "2026-12-01T12:00:00.000Z",
    lines: [
      {
        id: "77777777-7777-4777-a777-777777777777",
        variantId: VARIANT,
        serialUnitId: null,
        qty: "1",
        uom: "unit",
        unitPricePyg: "1450000",
        discountPyg: "0",
        lineTotalPyg: "1450000",
        vatRate: "iva_10",
        vatPyg: "131818",
        position: 1,
      },
    ],
    transitions: [],
    reservations: [],
    ...overrides,
  };
}

function deposit(overrides: Partial<CustomerDepositDto> = {}): CustomerDepositDto {
  return {
    id: DEPOSIT,
    customerId: CUSTOMER,
    saleOrderId: null,
    amountPyg: "500000",
    appliedPyg: "0",
    refundedPyg: "0",
    availablePyg: "500000",
    expiresAt: "2026-12-31",
    notes: null,
    createdAt: "2026-12-01T12:00:00.000Z",
    createdBy: null,
    applications: [],
    ...overrides,
  };
}

function renderOrder(permissions: readonly string[], current: SaleOrderDto) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Operador", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  vi.mocked(api.saleOrderById).mockResolvedValue(current);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/ventas/${ORDER_ID}`]}>
        <Routes>
          <Route path="/ventas/:id" element={<SaleDetail />} />
          <Route path="/ventas" element={<p>Lista de ventas</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Elige el medio de cobro cuando ya llegaron las cuentas. */
async function chooseMethod(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  label: string,
) {
  await user.selectOptions(within(dialog).getByLabelText("Medio de cobro"), label);
  await waitFor(() =>
    expect(
      (within(dialog).getByLabelText("Cuenta donde entra") as HTMLSelectElement).value,
    ).not.toBe(""),
  );
}

async function openConfirm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Confirmar el pago" }));
  return screen.findByRole("dialog", { name: "Confirmar el pago" });
}

const sendConfirm = (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) =>
  user.click(within(dialog).getByRole("button", { name: "Confirmar el pago" }));

function apiError(appCode: string, message: string) {
  return Object.assign(new Error(message), { data: { appCode } });
}

beforeEach(() => {
  vi.mocked(api.variantById).mockResolvedValue({
    id: VARIANT,
    sku: "AVENTUS-100",
  } as Awaited<ReturnType<typeof api.variantById>>);
  vi.mocked(api.listDeposits).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(api.listAccountOptions).mockResolvedValue({ items: [...ACCOUNT_OPTIONS] });
  vi.mocked(api.collectionFeeRates).mockResolvedValue({
    items: [{ method: "card", rateBp: 330, isDefault: true }],
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RN-VTA-02 · reservar, cobrar y cancelar según el estado del pedido (WP-E08)", () => {
  it("un borrador se reserva pasándolo a «esperando el pago» y no ofrece cobrar ni anular", async () => {
    vi.mocked(api.transitionSaleOrder).mockResolvedValue(order({ status: "awaiting_payment" }));
    const user = userEvent.setup();
    renderOrder(SELLER, order({ status: "draft" }));

    await user.click(await screen.findByRole("button", { name: "Reservar y esperar el pago" }));

    expect(api.transitionSaleOrder).toHaveBeenCalledWith({
      id: ORDER_ID,
      toStatus: "awaiting_payment",
    });
    expect(screen.queryByRole("button", { name: "Confirmar el pago" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Anular la venta" })).toBeNull();
  });

  it("muestra las líneas con el SKU, los totales con IVA incluido y las reservas vigentes", async () => {
    renderOrder(
      SELLER,
      order({
        status: "awaiting_payment",
        reservations: [
          {
            id: "88888888-8888-4888-a888-888888888888",
            variantId: VARIANT,
            serialUnitId: null,
            qty: "1",
            reason: "order_pending_payment",
            expiresAt: "2026-12-01T15:30:00.000Z",
            releasedAt: null,
          },
        ],
      }),
    );

    expect(await screen.findByRole("heading", { name: "Pedido VTA-0001" })).toBeTruthy();
    const lines = screen.getByRole("table", { name: "Líneas del pedido" });
    expect(await within(lines).findByText("AVENTUS-100")).toBeTruthy();
    expect(within(lines).getAllByText("Gs. 1.450.000").length).toBeGreaterThan(0);
    expect(screen.getByText("IVA 10% incluido")).toBeTruthy();
    expect(screen.getByText(/vigente hasta el 01\/12\/2026 12:30/)).toBeTruthy();
  });

  it("confirmar el pago pide confirmación y envía la operación con una Idempotency-Key", async () => {
    vi.mocked(api.confirmSaleOrder).mockResolvedValue(order({ status: "paid" }));
    const user = userEvent.setup();
    renderOrder(SELLER, order({ status: "awaiting_payment" }));

    await user.click(await screen.findByRole("button", { name: "Confirmar el pago" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirmar el pago" });
    expect(api.confirmSaleOrder).not.toHaveBeenCalled();
    await chooseMethod(user, dialog, "Transferencia");
    await user.click(within(dialog).getByRole("button", { name: "Confirmar el pago" }));

    await waitFor(() => expect(api.confirmSaleOrder).toHaveBeenCalledTimes(1));
    const [input, key] = vi.mocked(api.confirmSaleOrder).mock.calls[0]!;
    expect(input).toEqual({
      id: ORDER_ID,
      reason: null,
      payment: { accountId: BANK, method: "transfer_sipap" },
    });
    expect(key).toMatch(UUID);
  });

  it("si la confirmación falla por red, avisa y el reintento reutiliza la MISMA clave (api-conventions §5)", async () => {
    vi.mocked(api.confirmSaleOrder)
      .mockRejectedValueOnce(new Error("Network"))
      .mockResolvedValueOnce(order({ status: "paid" }));
    const user = userEvent.setup();
    renderOrder(SELLER, order({ status: "awaiting_payment" }));

    await user.click(await screen.findByRole("button", { name: "Confirmar el pago" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirmar el pago" });
    await chooseMethod(user, dialog, "Transferencia");
    await user.click(within(dialog).getByRole("button", { name: "Confirmar el pago" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "reintentá desde acá, que es seguro y no se duplica",
    );
    expect(within(dialog).getByRole("alert").textContent).toContain(
      "Si cerrás este diálogo, revisá antes el pedido",
    );
    await user.click(within(dialog).getByRole("button", { name: "Confirmar el pago" }));

    await waitFor(() => expect(api.confirmSaleOrder).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(api.confirmSaleOrder).mock.calls;
    expect(calls[1]![1]).toBe(calls[0]![1]);
  });

  it("un conflicto de stock al confirmar muestra el mensaje de la API y no cierra el diálogo", async () => {
    vi.mocked(api.confirmSaleOrder).mockRejectedValue(
      apiError(
        "CONFLICT_INSUFFICIENT_STOCK",
        "No hay stock suficiente para entregar todo el pedido.",
      ),
    );
    const user = userEvent.setup();
    renderOrder(SELLER, order({ status: "awaiting_payment" }));

    await user.click(await screen.findByRole("button", { name: "Confirmar el pago" }));
    const dialog = await screen.findByRole("dialog", { name: "Confirmar el pago" });
    await chooseMethod(user, dialog, "Transferencia");
    await user.click(within(dialog).getByRole("button", { name: "Confirmar el pago" }));

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "No hay stock suficiente para entregar todo el pedido.",
    );
  });

  it("cancelar un pedido esperando el pago envía la transición a «cancelled»", async () => {
    vi.mocked(api.transitionSaleOrder).mockResolvedValue(order({ status: "cancelled" }));
    const user = userEvent.setup();
    renderOrder(SELLER, order({ status: "awaiting_payment" }));

    await user.click(await screen.findByRole("button", { name: "Cancelar el pedido" }));
    const dialog = await screen.findByRole("dialog", { name: "Cancelar el pedido" });
    await user.type(within(dialog).getByLabelText("Motivo (opcional)"), "El cliente no vino");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar el pedido" }));

    await waitFor(() =>
      expect(api.transitionSaleOrder).toHaveBeenCalledWith({
        id: ORDER_ID,
        toStatus: "cancelled",
        reason: "El cliente no vino",
      }),
    );
  });

  it("un pedido cobrado no se cancela ni se borra: solo se anula", async () => {
    renderOrder(OWNER, order({ status: "paid" }));

    await screen.findByRole("heading", { name: "Pedido VTA-0001" });
    expect(screen.queryByRole("button", { name: "Cancelar el pedido" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Borrar el borrador" })).toBeNull();
    expect(screen.getByRole("button", { name: "Anular la venta" })).toBeTruthy();
  });

  it("borrar un borrador pide confirmación y vuelve a la lista", async () => {
    vi.mocked(api.removeSaleOrder).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderOrder(SELLER, order({ status: "draft" }));

    await user.click(await screen.findByRole("button", { name: "Borrar el borrador" }));
    const dialog = await screen.findByRole("dialog", { name: "Borrar el borrador" });
    await user.click(within(dialog).getByRole("button", { name: "Borrar el borrador" }));

    expect(await screen.findByText("Lista de ventas")).toBeTruthy();
    expect(api.removeSaleOrder).toHaveBeenCalledWith(ORDER_ID);
  });
});

describe("RN-VTA-03 · anular una venta cobrada exige el motivo y los cuatro permisos (WP-E08)", () => {
  it("sin motivo no envía nada y marca el error en el campo", async () => {
    const user = userEvent.setup();
    renderOrder(OWNER, order({ status: "paid" }));

    await user.click(await screen.findByRole("button", { name: "Anular la venta" }));
    const dialog = await screen.findByRole("dialog", { name: "Anular la venta" });
    await user.click(within(dialog).getByRole("button", { name: "Anular la venta" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Escribí el motivo de la anulación",
    );
    expect(
      within(dialog).getByLabelText("Motivo de la anulación").getAttribute("aria-invalid"),
    ).toBe("true");
    expect(api.refundSaleOrder).not.toHaveBeenCalled();
  });

  it("con motivo anula con una Idempotency-Key y el campo no viene precargado", async () => {
    vi.mocked(api.refundSaleOrder).mockResolvedValue(order({ status: "refunded" }));
    const user = userEvent.setup();
    renderOrder(OWNER, order({ status: "delivered" }));

    await user.click(await screen.findByRole("button", { name: "Anular la venta" }));
    const dialog = await screen.findByRole("dialog", { name: "Anular la venta" });
    const reason = within(dialog).getByLabelText("Motivo de la anulación") as HTMLInputElement;
    expect(reason.value).toBe("");
    await user.type(reason, "Reloj defectuoso");
    await user.click(within(dialog).getByRole("button", { name: "Anular la venta" }));

    await waitFor(() => expect(api.refundSaleOrder).toHaveBeenCalledTimes(1));
    const [input, key] = vi.mocked(api.refundSaleOrder).mock.calls[0]!;
    expect(input).toEqual({ id: ORDER_ID, reason: "Reloj defectuoso" });
    expect(key).toMatch(UUID);
  });

  it.each(REFUND_PERMISSIONS)(
    "si falta %s, el botón queda deshabilitado con la explicación",
    async (missing) => {
      const permissions = [
        "sales.order:read",
        ...REFUND_PERMISSIONS.filter((code) => code !== missing),
      ];
      renderOrder(permissions, order({ status: "paid" }));

      const button = (await screen.findByRole("button", {
        name: "Anular la venta",
      })) as HTMLButtonElement;

      expect(button.disabled).toBe(true);
      expect(button.getAttribute("aria-describedby")).toContain("sale-refund-denied");
      expect(screen.getByText(/Tu rol no puede anular ventas/)).toBeTruthy();
    },
  );

  it("quien no reúne los cuatro permisos ve el botón deshabilitado y la explicación", async () => {
    const withoutAccounting = ["sales.order:read", "sales.order:refund", "inventory.stock:read"];
    renderOrder(withoutAccounting, order({ status: "paid" }));

    const button = (await screen.findByRole("button", {
      name: "Anular la venta",
    })) as HTMLButtonElement;

    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-describedby")).toContain("sale-refund-denied");
    expect(screen.getByText(/Tu rol no puede anular ventas/)).toBeTruthy();
  });

  it("un vendedor (sin reembolso) tampoco puede anular, pero sigue pudiendo ver el pedido", async () => {
    renderOrder(SELLER, order({ status: "paid" }));

    const button = (await screen.findByRole("button", {
      name: "Anular la venta",
    })) as HTMLButtonElement;

    expect(button.disabled).toBe(true);
  });
});

describe("RN-VTA-13 · el costo de lo vendido no se muestra (WP-B11g pendiente)", () => {
  it("el pedido no muestra costo, COGS ni margen aunque quien mira sea el dueño", async () => {
    renderOrder(OWNER, order({ status: "paid" }));

    await screen.findByRole("heading", { name: "Pedido VTA-0001" });
    const text = document.body.textContent ?? "";
    expect(/cogs|costo|margen/i.test(text)).toBe(false);
  });
});

describe("RN-SEN-01, RN-SEN-03 · las señas del cliente del pedido (WP-E08)", () => {
  it("un pedido sin cliente explica que una seña necesita saber de quién es", async () => {
    renderOrder(SELLER, order({ customerId: null }));

    expect(
      await screen.findByText(/no tiene cliente: una seña necesita saber de quién es/),
    ).toBeTruthy();
    expect(api.listDeposits).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Registrar seña" })).toBeNull();
  });

  it("lista las señas con lo aplicado, devuelto y disponible, y quien no lee señas no las ve", async () => {
    vi.mocked(api.listDeposits).mockResolvedValue({
      items: [deposit({ appliedPyg: "100000", availablePyg: "400000" })],
      nextCursor: null,
    });
    renderOrder(SELLER, order({ customerId: CUSTOMER, status: "awaiting_payment" }));

    const item = (await screen.findByText(/Seña #66666666/)).closest("li")!;
    expect(item.textContent).toContain("Aplicado Gs. 100.000");
    expect(item.textContent).toContain("disponible Gs. 400.000");
    expect(item.textContent).toContain("vence el 31/12/2026");

    cleanup();
    vi.mocked(api.listDeposits).mockClear();
    renderOrder(READER, order({ customerId: CUSTOMER, status: "awaiting_payment" }));
    await screen.findByRole("heading", { name: "Pedido VTA-0001" });
    expect(screen.queryByRole("heading", { name: "Señas del cliente" })).toBeNull();
    expect(api.listDeposits).not.toHaveBeenCalled();
  });

  it("aplica parte de la seña al pedido esperando el pago, con su Idempotency-Key", async () => {
    vi.mocked(api.listDeposits).mockResolvedValue({ items: [deposit()], nextCursor: null });
    vi.mocked(api.applyDeposit).mockResolvedValue(deposit({ appliedPyg: "300000" }));
    const user = userEvent.setup();
    renderOrder(SELLER, order({ customerId: CUSTOMER, status: "awaiting_payment" }));

    await user.click(
      await screen.findByRole("button", { name: "Aplicar al pedido la seña #66666666" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Aplicar la seña al pedido" });
    await user.type(within(dialog).getByLabelText("Importe (Gs.)"), "300.000");
    await user.click(within(dialog).getByRole("button", { name: "Aplicar seña" }));

    await waitFor(() => expect(api.applyDeposit).toHaveBeenCalledTimes(1));
    const [input, key] = vi.mocked(api.applyDeposit).mock.calls[0]!;
    expect(input).toEqual({ depositId: DEPOSIT, saleOrderId: ORDER_ID, amountPyg: "300000" });
    expect(key).toMatch(UUID);
  });

  it("no deja aplicar más de lo que la seña tiene disponible (RN-SEN-02)", async () => {
    vi.mocked(api.listDeposits).mockResolvedValue({ items: [deposit()], nextCursor: null });
    const user = userEvent.setup();
    renderOrder(SELLER, order({ customerId: CUSTOMER, status: "awaiting_payment" }));

    await user.click(
      await screen.findByRole("button", { name: "Aplicar al pedido la seña #66666666" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Aplicar la seña al pedido" });
    await user.type(within(dialog).getByLabelText("Importe (Gs.)"), "600000");
    await user.click(within(dialog).getByRole("button", { name: "Aplicar seña" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "solo tiene Gs. 500.000 disponibles",
    );
    expect(api.applyDeposit).not.toHaveBeenCalled();
  });

  it("registra una seña del cliente del pedido, enganchada al pedido si se pide", async () => {
    vi.mocked(api.createDeposit).mockResolvedValue(deposit({ saleOrderId: ORDER_ID }));
    const user = userEvent.setup();
    renderOrder(SELLER, order({ customerId: CUSTOMER, status: "draft" }));

    await user.click(await screen.findByRole("button", { name: "Registrar seña" }));
    const dialog = await screen.findByRole("dialog", { name: "Registrar una seña" });
    await user.type(within(dialog).getByLabelText("Importe (Gs.)"), "500000");
    await user.click(within(dialog).getByLabelText("Engancharla a este pedido"));
    await chooseMethod(user, dialog, "Efectivo");
    await user.click(within(dialog).getByRole("button", { name: "Registrar seña" }));

    await waitFor(() => expect(api.createDeposit).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.createDeposit).mock.calls[0]![0]).toEqual({
      customerId: CUSTOMER,
      amountPyg: "500000",
      saleOrderId: ORDER_ID,
      expiresAt: null,
      notes: null,
      payment: { accountId: CASHBOX, method: "cash" },
    });
  });

  it("devolver una seña pide motivo y solo lo ofrece a quien puede reembolsar", async () => {
    vi.mocked(api.listDeposits).mockResolvedValue({ items: [deposit()], nextCursor: null });
    const user = userEvent.setup();
    renderOrder(OWNER, order({ customerId: CUSTOMER, status: "awaiting_payment" }));

    await user.click(
      await screen.findByRole("button", { name: "Devolver parte de la seña #66666666" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Devolver parte de la seña" });
    await user.type(within(dialog).getByLabelText("Importe (Gs.)"), "100000");
    await user.click(within(dialog).getByRole("button", { name: "Devolver" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Escribí el motivo de la devolución",
    );
    expect(api.refundDeposit).not.toHaveBeenCalled();

    cleanup();
    renderOrder(SELLER, order({ customerId: CUSTOMER, status: "awaiting_payment" }));
    await screen.findByText(/Seña #66666666/);
    expect(screen.queryByRole("button", { name: /Devolver parte de la seña/ })).toBeNull();
  });
});

describe("RN-COB-01…05 · el cobro elige la cuenta y muestra el neto (WP-T06b)", () => {
  const awaiting = () => order({ status: "awaiting_payment" });

  it("el dueño ve el neto de la comisión y el QR viaja como tarjeta con proveedor", async () => {
    vi.mocked(api.confirmSaleOrder).mockResolvedValue(order({ status: "paid" }));
    const user = userEvent.setup();
    renderOrder([...OWNER, "accounting.account:read"], awaiting());
    const dialog = await openConfirm(user);
    await chooseMethod(user, dialog, "QR");

    expect(await within(dialog).findByText("Gs. 1.402.150")).toBeTruthy();
    expect(dialog.textContent).toContain("Comisión 3,3%: Gs. 47.850");
    await sendConfirm(user, dialog);

    await waitFor(() => expect(api.confirmSaleOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.confirmSaleOrder).mock.calls[0]![0].payment).toEqual({
      accountId: BANK,
      method: "card",
      provider: "qr",
    });
  });

  it("el vendedor elige la cuenta sin ver saldos ni la tasa configurada (RN-COB-05)", async () => {
    const user = userEvent.setup();
    renderOrder(SELLER, awaiting());
    const dialog = await openConfirm(user);
    await chooseMethod(user, dialog, "Tarjeta");

    expect(dialog.textContent).toContain("el sistema la descuenta de la cuenta");
    expect(api.collectionFeeRates).not.toHaveBeenCalled();
    const accounts = within(dialog).getByLabelText("Cuenta donde entra");
    expect(
      within(accounts)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Banco Itaú", "Banco Continental"]);
  });

  it.each(["Efectivo", "Transferencia", "Billetera", "Otro"])(
    "sin la tasa a la vista, %s también avisa que la comisión se descuenta (RN-COB-04)",
    async (method) => {
      const user = userEvent.setup();
      renderOrder(SELLER, awaiting());
      const dialog = await openConfirm(user);
      await chooseMethod(user, dialog, method);

      expect(dialog.textContent).toContain("Si este medio tiene comisión, el sistema la descuenta");
    },
  );

  it("el efectivo solo va a la caja, sin fecha, y con la caja cerrada manda a abrirla (RN-COB-02)", async () => {
    vi.mocked(api.confirmSaleOrder).mockRejectedValue(
      apiError(
        "CONFLICT_CASH_SESSION_CLOSED",
        "La caja está cerrada: abrila para cobrar o devolver en efectivo.",
      ),
    );
    const user = userEvent.setup();
    renderOrder([...SELLER, "accounting.cashbox:read"], awaiting());
    const dialog = await openConfirm(user);
    await chooseMethod(user, dialog, "Efectivo");

    const accounts = within(dialog).getByLabelText("Cuenta donde entra");
    expect(
      within(accounts)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Caja efectivo"]);
    expect(within(dialog).queryByLabelText("Fecha del cobro")).toBeNull();
    await sendConfirm(user, dialog);

    expect(
      (await within(dialog).findByRole("link", { name: "Ir a Caja para abrirla" })).getAttribute(
        "href",
      ),
    ).toBe("/caja");
    expect(dialog.textContent).toContain("La caja está cerrada");
  });

  it("sin medio elegido no se cobra, y con uno sin cuentas se explica", async () => {
    vi.mocked(api.listAccountOptions).mockResolvedValue({ items: [ACCOUNT_OPTIONS[0]] });
    const user = userEvent.setup();
    renderOrder(SELLER, awaiting());
    const dialog = await openConfirm(user);
    await sendConfirm(user, dialog);
    expect(await within(dialog).findByText("Elegí el medio de cobro.")).toBeTruthy();
    await user.selectOptions(within(dialog).getByLabelText("Medio de cobro"), "Tarjeta");
    await sendConfirm(user, dialog);

    expect(await within(dialog).findByText(/No hay una cuenta para este medio/)).toBeTruthy();
    expect(api.confirmSaleOrder).not.toHaveBeenCalled();
  });

  const applied = (amountPyg: string) =>
    deposit({
      amountPyg,
      appliedPyg: amountPyg,
      availablePyg: "0",
      applications: [
        {
          id: "12121212-1212-4212-a212-121212121212",
          saleOrderId: ORDER_ID,
          amountPyg,
          appliedAt: "2026-12-01T12:00:00.000Z",
          appliedBy: null,
        },
      ],
    });

  it("con las señas aplicadas se cobra lo que falta", async () => {
    vi.mocked(api.listDeposits).mockResolvedValue({ items: [applied("450000")], nextCursor: null });
    const user = userEvent.setup();
    renderOrder(SELLER, order({ status: "awaiting_payment", customerId: CUSTOMER }));
    const dialog = await openConfirm(user);

    expect(dialog.textContent).toContain("A cobrar: Gs. 1.000.000");
  });

  it("si las señas cubren todo el pedido no se manda `payment` (RN-SEN-03)", async () => {
    vi.mocked(api.listDeposits).mockResolvedValue({
      items: [applied("1450000")],
      nextCursor: null,
    });
    vi.mocked(api.confirmSaleOrder).mockResolvedValue(order({ status: "paid" }));
    const user = userEvent.setup();
    renderOrder(SELLER, order({ status: "awaiting_payment", customerId: CUSTOMER }));
    await screen.findByText(/Seña #66666666/);
    const dialog = await openConfirm(user);
    expect(within(dialog).queryByLabelText("Medio de cobro")).toBeNull();
    await sendConfirm(user, dialog);

    await waitFor(() => expect(api.confirmSaleOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.confirmSaleOrder).mock.calls[0]![0]).toEqual({
      id: ORDER_ID,
      reason: null,
    });
  });

  it("anular la venta y devolver una seña pueden salir de otra cuenta (RN-COB-07)", async () => {
    vi.mocked(api.refundSaleOrder).mockResolvedValue(order({ status: "refunded" }));
    vi.mocked(api.listDeposits).mockResolvedValue({ items: [deposit()], nextCursor: null });
    vi.mocked(api.refundDeposit).mockResolvedValue(deposit({ refundedPyg: "100000" }));
    const user = userEvent.setup();
    renderOrder(OWNER, order({ status: "paid", customerId: CUSTOMER }));

    await user.click(await screen.findByRole("button", { name: "Anular la venta" }));
    let dialog = await screen.findByRole("dialog", { name: "Anular la venta" });
    await within(dialog).findByRole("option", { name: "Banco Continental" });
    await user.type(within(dialog).getByLabelText("Motivo de la anulación"), "Devuelto");
    await user.selectOptions(within(dialog).getByLabelText("Devolver desde"), OTHER_BANK);
    await user.click(within(dialog).getByRole("button", { name: "Anular la venta" }));
    await waitFor(() => expect(api.refundSaleOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.refundSaleOrder).mock.calls[0]![0]).toEqual({
      id: ORDER_ID,
      reason: "Devuelto",
      accountId: OTHER_BANK,
    });

    await user.click(
      await screen.findByRole("button", { name: "Devolver parte de la seña #66666666" }),
    );
    dialog = await screen.findByRole("dialog", { name: "Devolver parte de la seña" });
    await within(dialog).findByRole("option", { name: "Banco Itaú" });
    await user.type(within(dialog).getByLabelText("Importe (Gs.)"), "100000");
    await user.type(within(dialog).getByLabelText("Motivo"), "Cambio de idea");
    await user.selectOptions(within(dialog).getByLabelText("Devolver desde"), BANK);
    await user.click(within(dialog).getByRole("button", { name: "Devolver" }));
    await waitFor(() => expect(api.refundDeposit).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.refundDeposit).mock.calls[0]![0]).toEqual({
      depositId: DEPOSIT,
      amountPyg: "100000",
      reason: "Cambio de idea",
      accountId: BANK,
    });
  });

  it("del cobro y de la seña se llega al extracto, solo para quien lee las cuentas", async () => {
    vi.mocked(api.listDeposits).mockResolvedValue({ items: [deposit()], nextCursor: null });
    renderOrder(
      [...OWNER, "accounting.account:read"],
      order({ status: "paid", customerId: CUSTOMER }),
    );

    expect(
      (await screen.findByRole("link", { name: "Ver el cobro en Tesorería" })).getAttribute("href"),
    ).toBe(`/cuentas/movimientos?pedido=${ORDER_ID}`);
    expect(
      (
        await screen.findByRole("link", { name: "Ver el dinero de la seña #66666666" })
      ).getAttribute("href"),
    ).toBe(`/cuentas/movimientos?sena=${DEPOSIT}`);

    cleanup();
    renderOrder(SELLER, order({ status: "paid", customerId: CUSTOMER }));
    await screen.findByText(/Seña #66666666/);
    expect(screen.queryByRole("link", { name: /Tesorería|dinero de la seña/ })).toBeNull();
  });
});

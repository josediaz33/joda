// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { AccountDto, OrderPaymentsDto, PurchaseOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import PurchaseOrderDetail from "./PurchaseOrderDetail";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    purchaseOrderById: vi.fn(),
    listGoodsReceipts: vi.fn(),
    variantById: vi.fn(),
    approvePurchaseOrder: vi.fn(),
    transitionPurchaseOrder: vi.fn(),
    orderPayments: vi.fn(),
    listAccounts: vi.fn(),
    createSupplierPayment: vi.fn(),
    reverseSupplierPayment: vi.fn(),
  },
}));

// WP-T06b · RN-TES-11: la orden muestra lo debido y lo pagado, se paga solo aprobada («Aprobar y
// pagar»), cada operación lleva `Idempotency-Key` y anular es del dueño.

const ORDER = "33333333-3333-4333-a333-333333333333";
const BANK = "11111111-1111-4111-a111-111111111111";
const DOLLARS = "22222222-2222-4222-a222-222222222222";
const CASH = "44444444-4444-4444-a444-444444444444";
const PAYMENT = "55555555-5555-4555-a555-555555555555";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const READER = ["market.purchase_order:read"];
const MANAGER = [
  ...READER,
  "market.purchase_order:write",
  "market.purchase_order:approve",
  "accounting.account:read",
  "accounting.entry:write",
];
const OWNER = [...MANAGER, "accounting.account:write", "accounting.cashbox:write"];

const order = (over: Partial<PurchaseOrderDto> = {}): PurchaseOrderDto =>
  ({
    id: ORDER,
    code: "OC-0001",
    status: "approved",
    currency: "PYG",
    fxRateToPyg: null,
    expectedAt: null,
    freightMinor: "0",
    customsMinor: "0",
    otherCostsMinor: "0",
    freightMethod: "by_value",
    notes: null,
    lines: [],
    transitions: [],
    ...over,
  }) as PurchaseOrderDto;

const account = (id: string, name: string, over: Partial<AccountDto> = {}): AccountDto => ({
  id,
  name,
  type: "bank",
  currency: "PYG",
  isCashbox: false,
  chartAccountId: "66666666-6666-4666-a666-666666666666",
  chartAccountCode: null,
  chartAccountName: null,
  balanceMinor: "900000",
  archivedAt: null,
  createdAt: "2026-12-01T12:00:00.000Z",
  ...over,
});

const ACCOUNTS = [
  account(BANK, "Banco Itaú"),
  account(DOLLARS, "Banco USD", { currency: "USD" }),
  account(CASH, "Caja efectivo", { type: "cash", isCashbox: true }),
];

const payments = (over: Partial<OrderPaymentsDto> = {}): OrderPaymentsDto => ({
  purchaseOrderId: ORDER,
  currency: "PYG",
  orderStatus: "approved",
  dueMinor: "150000",
  paidMinor: "0",
  remainingMinor: "150000",
  status: "unpaid",
  payable: true,
  payments: [],
  ...over,
});

const payment = (
  over: Partial<OrderPaymentsDto["payments"][number]> = {},
): OrderPaymentsDto["payments"][number] => ({
  id: PAYMENT,
  purchaseOrderId: ORDER,
  kind: "payment",
  reversesPaymentId: null,
  reversedByPaymentId: null,
  accountId: BANK,
  currency: "PYG",
  amountMinor: "50000",
  fxRateToPyg: "1",
  amountPyg: "50000",
  reference: "https://facturas.example/1",
  reason: null,
  occurredAt: "2026-12-10T15:00:00.000Z",
  createdAt: "2026-12-10T15:00:00.000Z",
  createdBy: "77777777-7777-4777-a777-777777777777",
  cashSessionId: null,
  ...over,
});

function apiError(appCode: string, message: string) {
  return Object.assign(new Error(message), { data: { appCode } });
}

function renderOrder(permissions: readonly string[], current = order(), view = payments()) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Prueba", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  vi.mocked(api.purchaseOrderById).mockResolvedValue(current);
  vi.mocked(api.listGoodsReceipts).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(api.orderPayments).mockResolvedValue(view);
  vi.mocked(api.listAccounts).mockResolvedValue({ items: ACCOUNTS });
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/compras/${ORDER}`]}>
        <Routes>
          <Route path="/compras/:id" element={<PurchaseOrderDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openPay(user: ReturnType<typeof userEvent.setup>, name = "Pagar") {
  await user.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog", { name });
}

const submit = (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, name = "Pagar") =>
  user.click(within(dialog).getByRole("button", { name }));

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("RN-TES-11 · pagos a proveedor en la orden de compra (WP-T06b)", () => {
  it("muestra debido, pagado y lo que falta, con el comprobante y el enlace a su movimiento", async () => {
    renderOrder(
      MANAGER,
      order(),
      payments({
        paidMinor: "50000",
        remainingMinor: "100000",
        status: "partial",
        payments: [payment(), payment({ id: CASH, reference: "javascript:alert(1)" })],
      }),
    );

    const summary = await screen.findByLabelText("Resumen de pagos");
    expect(summary.textContent).toContain("Gs. 150.000");
    expect(summary.textContent).toContain("Gs. 100.000");
    expect(summary.textContent).toContain("Pago parcial");
    const link = screen.getByRole("link", { name: "https://facturas.example/1" });
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.queryByRole("link", { name: "javascript:alert(1)" })).toBeNull();
    expect(screen.getByText("javascript:alert(1)")).toBeTruthy();
    expect(
      screen.getAllByRole("link", { name: /^Ver el movimiento/ })[0]!.getAttribute("href"),
    ).toBe(`/cuentas/movimientos?orden=${ORDER}&cuenta=${BANK}`);
    // Anular es solo del dueño.
    expect(screen.queryByRole("button", { name: /^Anular/ })).toBeNull();
  });

  it("sin leer cuentas no se muestra ni se consulta nada de los pagos", async () => {
    renderOrder(READER);

    await screen.findByRole("heading", { name: "Orden OC-0001" });
    expect(screen.queryByRole("heading", { name: "Pagos al proveedor" })).toBeNull();
    expect(api.orderPayments).not.toHaveBeenCalled();
    expect(api.listAccounts).not.toHaveBeenCalled();
  });

  it("paga lo que falta con Idempotency-Key y reintentar usa la misma clave", async () => {
    vi.mocked(api.createSupplierPayment)
      .mockRejectedValueOnce(new Error("Network"))
      .mockResolvedValueOnce(payments({ status: "paid", remainingMinor: "0" }));
    const user = userEvent.setup();
    renderOrder(MANAGER);

    const dialog = await openPay(user);
    const accounts = within(dialog).getByLabelText("Desde la cuenta");
    // Una orden en guaraníes no se paga desde una cuenta en dólares.
    expect(within(accounts).queryByRole("option", { name: /Banco USD/ })).toBeNull();
    await user.selectOptions(accounts, BANK);
    await submit(user, dialog);
    expect((await within(dialog).findByRole("alert")).textContent).toContain("reintentá desde acá");
    await submit(user, dialog);

    await waitFor(() => expect(api.createSupplierPayment).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(api.createSupplierPayment).mock.calls;
    expect(calls[0]![0]).toEqual({
      purchaseOrderId: ORDER,
      accountId: BANK,
      amountMinor: "150000",
    });
    expect(calls[0]![1]).toMatch(UUID);
    expect(calls[1]![1]).toBe(calls[0]![1]);
    expect(api.approvePurchaseOrder).not.toHaveBeenCalled();
  });

  it("en dólares exige el cambio, también desde una cuenta en guaraníes", async () => {
    vi.mocked(api.createSupplierPayment).mockResolvedValue(payments());
    const user = userEvent.setup();
    renderOrder(
      MANAGER,
      order({ currency: "USD" }),
      payments({ currency: "USD", dueMinor: "19050", remainingMinor: "19050" }),
    );

    const dialog = await openPay(user);
    expect((within(dialog).getByLabelText("Importe (USD)") as HTMLInputElement).value).toBe(
      "190,50",
    );
    await user.selectOptions(within(dialog).getByLabelText("Desde la cuenta"), BANK);
    await submit(user, dialog);
    expect(await within(dialog).findByText(/Escribí el tipo de cambio/)).toBeTruthy();
    expect(api.createSupplierPayment).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText("Tipo de cambio (Gs. por dólar)"), "7.300");
    await submit(user, dialog);

    await waitFor(() => expect(api.createSupplierPayment).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.createSupplierPayment).mock.calls[0]![0]).toEqual({
      purchaseOrderId: ORDER,
      accountId: BANK,
      amountMinor: "19050",
      fxRateToPyg: "7300",
    });
  });

  it("desde la caja avisa que pide sesión abierta y no ofrece fecha", async () => {
    const user = userEvent.setup();
    renderOrder(MANAGER);

    const dialog = await openPay(user);
    await user.selectOptions(within(dialog).getByLabelText("Desde la cuenta"), CASH);

    expect(within(dialog).queryByLabelText("Fecha")).toBeNull();
    expect(dialog.textContent).toContain("pide la caja abierta");
  });

  it("«Aprobar y pagar»: aprueba y paga; si el pago falla la orden queda aprobada y lo dice", async () => {
    vi.mocked(api.approvePurchaseOrder).mockResolvedValue(order());
    vi.mocked(api.createSupplierPayment)
      .mockRejectedValueOnce(
        apiError("CONFLICT_CASH_SESSION_CLOSED", "La caja está cerrada: abrila para pagar."),
      )
      .mockResolvedValueOnce(payments({ status: "paid" }));
    const user = userEvent.setup();
    renderOrder(
      [...MANAGER, "accounting.cashbox:read"],
      order({ status: "pending_approval" }),
      payments({ payable: false, orderStatus: "pending_approval" }),
    );

    const dialog = await openPay(user, "Aprobar y pagar");
    await user.selectOptions(within(dialog).getByLabelText("Desde la cuenta"), CASH);
    await submit(user, dialog, "Aprobar y pagar");

    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain("La orden quedó aprobada, pero el pago no se registró.");
    expect(within(dialog).getByRole("link", { name: "Ir a Caja para abrirla" })).toBeTruthy();
    await submit(user, dialog, "Aprobar y pagar");

    await waitFor(() => expect(api.createSupplierPayment).toHaveBeenCalledTimes(2));
    // La orden ya estaba aprobada: el reintento solo paga, con la misma clave.
    expect(api.approvePurchaseOrder).toHaveBeenCalledTimes(1);
    const calls = vi.mocked(api.createSupplierPayment).mock.calls;
    expect(calls[1]![1]).toBe(calls[0]![1]);
  });

  it.each([
    ["Aprobar", "pending_approval", "approved", true],
    ["Cancelar orden", "approved", "cancelled", false],
  ] as const)(
    "tras «%s» la sección de pagos se relee sin recargar",
    async (action, before, after, payable) => {
      vi.mocked(api.approvePurchaseOrder).mockResolvedValue(order());
      vi.mocked(api.transitionPurchaseOrder).mockResolvedValue(order({ status: after }));
      const user = userEvent.setup();
      renderOrder(
        MANAGER,
        order({ status: before }),
        payments({ payable: !payable, orderStatus: before }),
      );
      await screen.findByLabelText("Resumen de pagos");
      expect(screen.queryByRole("button", { name: "Pagar" }) === null).toBe(payable);
      vi.mocked(api.purchaseOrderById).mockResolvedValue(order({ status: after }));
      vi.mocked(api.orderPayments).mockResolvedValue(payments({ payable, orderStatus: after }));

      await user.click(screen.getByRole("button", { name: action }));
      const dialog = await screen.findByRole("dialog");
      if (action === "Cancelar orden") {
        await user.type(within(dialog).getByLabelText("Motivo"), "Ya no se compra");
      }
      await user.click(within(dialog).getByRole("button", { name: action }));

      await waitFor(() =>
        expect(screen.queryByRole("button", { name: "Pagar" }) !== null).toBe(payable),
      );
    },
  );

  it("si no se puede aprobar, no se paga", async () => {
    vi.mocked(api.approvePurchaseOrder).mockRejectedValue(
      apiError("CONFLICT_INVALID_TRANSITION", "La orden cambió de estado."),
    );
    const user = userEvent.setup();
    renderOrder(
      MANAGER,
      order({ status: "pending_approval" }),
      payments({ payable: false, orderStatus: "pending_approval" }),
    );

    const dialog = await openPay(user, "Aprobar y pagar");
    await user.selectOptions(within(dialog).getByLabelText("Desde la cuenta"), BANK);
    await submit(user, dialog, "Aprobar y pagar");

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "La orden cambió de estado.",
    );
    expect(api.createSupplierPayment).not.toHaveBeenCalled();
  });

  it("el dueño anula un pago con motivo y la cuenta archivada se explica", async () => {
    vi.mocked(api.reverseSupplierPayment).mockRejectedValue(
      apiError("CONFLICT_ACCOUNT_ARCHIVED", "La cuenta está archivada: reactivala antes."),
    );
    const user = userEvent.setup();
    renderOrder(OWNER, order(), payments({ payments: [payment()] }));

    await user.click(await screen.findByRole("button", { name: /^Anular el pago/ }));
    const dialog = await screen.findByRole("dialog", { name: "Anular pago" });
    await user.type(within(dialog).getByLabelText("Motivo"), "Era de otra orden");
    await user.click(within(dialog).getByRole("button", { name: "Anular pago" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Reactivala en «Cuentas».",
    );
    const [input, key] = vi.mocked(api.reverseSupplierPayment).mock.calls[0]!;
    expect(input).toEqual({ paymentId: PAYMENT, reason: "Era de otra orden" });
    expect(key).toMatch(UUID);
  });
});

// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { AccountDto, AccountMovementDto, MovementCategoryDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import AccountMovements from "./AccountMovements";
import Accounts from "./Accounts";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listAccounts: vi.fn(),
    listAccountMovements: vi.fn(),
    listMovementCategories: vi.fn(),
    createAccount: vi.fn(),
    createTransfer: vi.fn(),
    createEntry: vi.fn(),
    adjustAccount: vi.fn(),
    reverseTransfer: vi.fn(),
    reverseAccountMovement: vi.fn(),
    collectionFeeRates: vi.fn(async () => ({ items: [] })),
    setCollectionFeeRate: vi.fn(),
  },
}));

// WP-T06 · RN-TES-01, 02, 09 y 10: las cuentas con su saldo, las operaciones según el permiso y el
// extracto. Toda operación lleva `Idempotency-Key` (docs/api-conventions.md §5).

const BANK = "11111111-1111-4111-a111-111111111111";
const WALLET = "22222222-2222-4222-a222-222222222222";
const CATEGORY = "55555555-5555-4555-a555-555555555555";

const MANAGER = ["accounting.account:read", "accounting.transfer:write", "accounting.entry:write"];
const OWNER = [...MANAGER, "accounting.account:write"];

const account = (id: string, name: string, balanceMinor: string): AccountDto => ({
  id,
  name,
  type: "bank",
  currency: "PYG",
  isCashbox: false,
  chartAccountId: "33333333-3333-4333-a333-333333333333",
  chartAccountCode: null,
  chartAccountName: null,
  balanceMinor,
  archivedAt: null,
  createdAt: "2026-12-01T12:00:00.000Z",
});

const movement = (over: Partial<AccountMovementDto>): AccountMovementDto => ({
  id: "44444444-4444-4444-a444-444444444444",
  accountId: BANK,
  kind: "regular",
  direction: "out",
  currency: "PYG",
  amountMinor: "30000",
  balanceChangeMinor: "-30000",
  fxRateToPyg: "1",
  amountPyg: "30000",
  concept: "Luz del local",
  category: { id: CATEGORY, name: "Servicios", code: "services" },
  transferId: null,
  supplierPaymentId: null,
  paymentId: null,
  saleOrderId: null,
  purchaseOrderId: null,
  reference: null,
  cashSessionId: null,
  reversesMovementId: null,
  reversedByMovementId: null,
  occurredAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  createdBy: "66666666-6666-4666-a666-666666666666",
  ...over,
});

const CATEGORIES: MovementCategoryDto[] = [
  {
    id: CATEGORY,
    name: "Servicios",
    direction: "out",
    code: "services",
    isProtected: false,
    isActive: true,
  },
];

function renderScreen(
  screenElement: React.ReactElement,
  permissions: readonly string[],
  movements: AccountMovementDto[] = [],
  accounts: AccountDto[] = [
    account(BANK, "Banco Itaú", "1000000"),
    account(WALLET, "Billetera", "200000"),
  ],
  url = "/",
) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Prueba", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  vi.mocked(api.listAccounts).mockResolvedValue({ items: accounts });
  vi.mocked(api.listMovementCategories).mockResolvedValue({ items: CATEGORIES });
  vi.mocked(api.listAccountMovements).mockImplementation(async ({ accountId }) => ({
    items: movements.filter((m) => m.accountId === accountId),
    nextCursor: null,
  }));
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[url]}>{screenElement}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
});

describe("RN-TES-01 · las cuentas con su saldo (WP-T06)", () => {
  it("muestra el capital y cada saldo; el encargado no administra cuentas", async () => {
    renderScreen(<Accounts />, MANAGER);

    const list = await screen.findByRole("list", { name: "Cuentas" });
    expect(within(list).getByText("Gs. 1.000.000")).toBeTruthy();
    expect(screen.getByText("Gs. 1.200.000")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Transferir" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Nueva cuenta" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Ajustar/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Administrar categorías" })).toBeNull();
  });

  it("el dueño crea una cuenta con saldo inicial y su Idempotency-Key", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createAccount).mockResolvedValue(account(BANK, "Nueva", "50000"));
    renderScreen(<Accounts />, OWNER);

    await user.click(await screen.findByRole("button", { name: "Nueva cuenta" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Nombre"), "Caja chica");
    await user.type(within(dialog).getByLabelText(/Saldo inicial/), "50.000");
    await user.click(within(dialog).getByRole("button", { name: "Crear cuenta" }));

    await waitFor(() =>
      expect(api.createAccount).toHaveBeenCalledWith(
        {
          name: "Caja chica",
          type: "bank",
          currency: "PYG",
          openingBalance: { amountMinor: "50000" },
        },
        expect.any(String),
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("RN-TES-02 · el ajuste pide el motivo antes de mandar", async () => {
    const user = userEvent.setup();
    renderScreen(<Accounts />, OWNER);

    await user.click(await screen.findByRole("button", { name: "Ajustar Banco Itaú" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Diferencia (Gs.)"), "10.000");
    expect(dialog.textContent).toContain("Quedará en Gs. 1.010.000");
    await user.click(within(dialog).getByRole("button", { name: "Registrar el ajuste" }));

    expect(await within(dialog).findByText(/Escribí el motivo/)).toBeTruthy();
    expect(api.adjustAccount).not.toHaveBeenCalled();
  });

  it("RN-TES-09 · transfiere de una cuenta a otra", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createTransfer).mockRejectedValue(
      Object.assign(new Error("La cuenta no alcanza."), {
        data: { appCode: "CONFLICT_INSUFFICIENT_FUNDS" },
      }),
    );
    renderScreen(<Accounts />, MANAGER);

    await user.click(await screen.findByRole("button", { name: "Transferir" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Desde"), BANK);
    await user.selectOptions(within(dialog).getByLabelText("Hacia"), WALLET);
    await user.type(within(dialog).getByLabelText("Importe (Gs.)"), "150.000");
    await user.click(within(dialog).getByRole("button", { name: "Transferir" }));

    await waitFor(() =>
      expect(api.createTransfer).toHaveBeenCalledWith(
        { fromAccountId: BANK, toAccountId: WALLET, amountMinor: "150000" },
        expect.any(String),
      ),
    );
    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "La cuenta no alcanza.",
    );
  });

  it("api-conventions §5 · reintentar tras un corte usa la MISMA clave; cambiar el importe, otra", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createTransfer).mockRejectedValue(new TypeError("Failed to fetch"));
    renderScreen(<Accounts />, MANAGER);

    await user.click(await screen.findByRole("button", { name: "Transferir" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Desde"), BANK);
    await user.selectOptions(within(dialog).getByLabelText("Hacia"), WALLET);
    await user.type(within(dialog).getByLabelText("Importe (Gs.)"), "150.000");
    const submit = within(dialog).getByRole("button", { name: "Transferir" });
    await user.click(submit);
    await within(dialog).findByRole("alert");
    await user.click(submit);
    await waitFor(() => expect(api.createTransfer).toHaveBeenCalledTimes(2));
    await user.clear(within(dialog).getByLabelText("Importe (Gs.)"));
    await user.type(within(dialog).getByLabelText("Importe (Gs.)"), "160.000");
    await user.click(submit);
    await waitFor(() => expect(api.createTransfer).toHaveBeenCalledTimes(3));

    const [first, retry, changed] = vi.mocked(api.createTransfer).mock.calls.map((call) => call[1]);
    expect(retry).toBe(first);
    expect(changed).not.toBe(first);
  });

  it("RN-TES-10 · en una cuenta en dólares manda el importe en centavos y el tipo de cambio", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createEntry).mockResolvedValue(movement({}));
    renderScreen(
      <Accounts />,
      MANAGER,
      [],
      [{ ...account(BANK, "Ahorro", "150000"), currency: "USD" }],
    );

    await user.click(await screen.findByRole("button", { name: "Registrar egreso o ingreso" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Cuenta"), BANK);
    await within(dialog).findByRole("option", { name: "Servicios" });
    await user.selectOptions(within(dialog).getByLabelText("Categoría"), CATEGORY);
    await user.type(within(dialog).getByLabelText("Importe (USD)"), "150,50");
    await user.type(within(dialog).getByLabelText("Tipo de cambio (Gs. por dólar)"), "7.310,5");
    await user.type(within(dialog).getByLabelText("Descripción"), "Hosting");
    await user.click(within(dialog).getByRole("button", { name: "Registrar" }));

    await waitFor(() =>
      expect(api.createEntry).toHaveBeenCalledWith(
        {
          accountId: BANK,
          direction: "out",
          categoryId: CATEGORY,
          amountMinor: "15050",
          fxRateToPyg: "7310.5",
          concept: "Hosting",
        },
        expect.any(String),
      ),
    );
  });

  it("RN-TES-10 · registra un gasto con su categoría y comprobante", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createEntry).mockResolvedValue(movement({}));
    renderScreen(<Accounts />, MANAGER);

    await user.click(await screen.findByRole("button", { name: "Registrar egreso o ingreso" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Cuenta"), BANK);
    await within(dialog).findByRole("option", { name: "Servicios" });
    await user.selectOptions(within(dialog).getByLabelText("Categoría"), CATEGORY);
    await user.type(within(dialog).getByLabelText("Importe (Gs.)"), "30.000");
    await user.type(within(dialog).getByLabelText("Descripción"), "Luz");
    await user.type(within(dialog).getByLabelText("Comprobante (opcional)"), "FAC 1");
    await user.click(within(dialog).getByRole("button", { name: "Registrar" }));

    await waitFor(() =>
      expect(api.createEntry).toHaveBeenCalledWith(
        {
          accountId: BANK,
          direction: "out",
          categoryId: CATEGORY,
          amountMinor: "30000",
          concept: "Luz",
          reference: "FAC 1",
        },
        expect.any(String),
      ),
    );
  });
});

describe("RN-TES-09 · el extracto y el diario (WP-T06)", () => {
  const TRANSFER = "77777777-7777-4777-a777-777777777777";
  const MOVEMENTS = [
    movement({ reference: "javascript:alert(1)" }),
    movement({
      id: "88888888-8888-4888-a888-888888888888",
      kind: "transfer",
      transferId: TRANSFER,
      category: null,
      concept: "Depósito",
      amountMinor: "70000",
      amountPyg: "70000",
    }),
    movement({
      id: "99999999-9999-4999-a999-999999999999",
      accountId: WALLET,
      kind: "transfer",
      transferId: TRANSFER,
      direction: "in",
      category: null,
      concept: "Depósito",
      amountMinor: "70000",
      amountPyg: "70000",
    }),
  ];

  it("el diario muestra categoría y cuentas, los totales sin transferencias y ningún enlace raro", async () => {
    renderScreen(<AccountMovements />, MANAGER, MOVEMENTS);

    const table = await screen.findByRole("table", { name: "Movimientos" });
    expect(table.textContent).toContain("Servicios");
    expect(table.textContent).toContain("Transferencia a Billetera");
    expect(within(table).queryByRole("link")).toBeNull();
    const totals = screen.getByText("Egresos", { selector: "dt" }).closest("dl")!;
    expect(totals.textContent).toContain("EgresosGs. 30.000");
  });

  it("RN-TES-02 · el dueño anula un movimiento con su motivo", async () => {
    const user = userEvent.setup();
    vi.mocked(api.reverseAccountMovement).mockResolvedValue({} as never);
    renderScreen(<AccountMovements />, OWNER, MOVEMENTS);

    const table = await screen.findByRole("table", { name: "Movimientos" });
    await user.click(await within(table).findByRole("button", { name: "Anular Luz del local" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Motivo"), "Cargado dos veces");
    await user.click(within(dialog).getByRole("button", { name: "Anular movimiento" }));

    await waitFor(() =>
      expect(api.reverseAccountMovement).toHaveBeenCalledWith(
        { movementId: "44444444-4444-4444-a444-444444444444", reason: "Cargado dos veces" },
        expect.any(String),
      ),
    );
  });

  it("anular una transferencia pide el motivo y manda el vínculo; el encargado no anula un gasto", async () => {
    const user = userEvent.setup();
    vi.mocked(api.reverseTransfer).mockResolvedValue({} as never);
    renderScreen(<AccountMovements />, MANAGER, MOVEMENTS);

    const table = await screen.findByRole("table", { name: "Movimientos" });
    expect(within(table).queryByRole("button", { name: "Anular Luz del local" })).toBeNull();
    await user.click(within(table).getAllByRole("button", { name: /^Anular transferencia/ })[0]!);
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Motivo"), "Cuenta equivocada");
    await user.click(within(dialog).getByRole("button", { name: "Anular transferencia" }));

    await waitFor(() =>
      expect(api.reverseTransfer).toHaveBeenCalledWith(
        { transferId: TRANSFER, reason: "Cuenta equivocada" },
        expect.any(String),
      ),
    );
  });
});

describe("WP-T06b · del movimiento a su origen y las comisiones por medio (RN-COB-04)", () => {
  const ORDER = "77777777-7777-4777-a777-777777777777";
  const PURCHASE = "88888888-8888-4888-a888-888888888888";

  it("cada renglón lleva al pedido o a la orden de compra, según el permiso", async () => {
    renderScreen(
      <AccountMovements />,
      [...OWNER, "sales.order:read"],
      [
        movement({ saleOrderId: ORDER, concept: "Cobro VTA-1" }),
        movement({
          id: "99999999-9999-4999-a999-999999999999",
          purchaseOrderId: PURCHASE,
          concept: "Pago OC-1",
        }),
      ],
    );

    expect(
      (await screen.findByRole("link", { name: /^Ver el pedido.*Cobro VTA-1$/ })).getAttribute(
        "href",
      ),
    ).toBe(`/ventas/${ORDER}`);
    expect(screen.queryByRole("link", { name: /orden de compra/ })).toBeNull();
  });

  it("al llegar desde un pedido pide solo su dinero, sin acotar fechas, y se puede ver todo", async () => {
    const user = userEvent.setup();
    renderScreen(
      <AccountMovements />,
      OWNER,
      [],
      undefined,
      `/cuentas/movimientos?pedido=${ORDER}`,
    );

    expect(await screen.findByText("Solo el dinero de un pedido.")).toBeTruthy();
    await waitFor(() => expect(api.listAccountMovements).toHaveBeenCalled());
    const first = vi.mocked(api.listAccountMovements).mock.calls[0]![0];
    expect(first.saleOrderId).toBe(ORDER);
    expect(first.from).toBeUndefined();
    expect(first.to).toBeUndefined();

    await user.click(screen.getByRole("button", { name: "Ver todos los movimientos" }));
    await waitFor(() => {
      const last = vi.mocked(api.listAccountMovements).mock.calls.at(-1)![0];
      expect(last.saleOrderId).toBeUndefined();
      expect(last.from).toBeDefined();
    });
  });

  it("el dueño cambia la comisión escrita en porcentaje; el encargado solo la lee", async () => {
    const user = userEvent.setup();
    vi.mocked(api.collectionFeeRates).mockResolvedValue({
      items: [{ method: "card", rateBp: 330, isDefault: true }],
    });
    vi.mocked(api.setCollectionFeeRate).mockResolvedValue({ items: [] });
    renderScreen(<Accounts />, OWNER);

    await user.click(
      await screen.findByRole("button", { name: "Cambiar la comisión de Tarjeta y QR" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Comisión de Tarjeta y QR" });
    const field = within(dialog).getByLabelText("Comisión (%)");
    await user.clear(field);
    await user.type(field, "11");
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
    expect(await within(dialog).findByText(/entre 0 y 10/)).toBeTruthy();
    await user.clear(field);
    await user.type(field, "2,5");
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(api.setCollectionFeeRate).toHaveBeenCalledTimes(1));
    const [input, key] = vi.mocked(api.setCollectionFeeRate).mock.calls[0]!;
    expect(input).toEqual({ method: "card", rateBp: 250 });
    expect(key).toBeTruthy();

    cleanup();
    renderScreen(<Accounts />, MANAGER);
    await screen.findByText(/por defecto/);
    expect(screen.queryByRole("button", { name: /Cambiar la comisión/ })).toBeNull();
  });
});

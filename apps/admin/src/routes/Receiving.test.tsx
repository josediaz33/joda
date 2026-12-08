// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { ReceiptDraftDto, ReceivableOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import Receiving from "./Receiving";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    receivableOrder: vi.fn(),
    createReceiptDraft: vi.fn(),
    listReceiptDrafts: vi.fn(),
    cancelReceiptDraft: vi.fn(),
    variantById: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

const DEPOSITO = ["market.purchase_order:receive", "catalog.product:read", "inventory.stock:read"];
const LINE_A = "99999999-9999-4999-a999-99999999999a";
const LINE_W = "99999999-9999-4999-a999-99999999999b";
const VARIANT_A = "66666666-6666-4666-a666-66666666666a";
const VARIANT_W = "66666666-6666-4666-a666-66666666666b";

const ORDER: ReceivableOrderDto = {
  orderId: "44444444-4444-4444-a444-444444444444",
  code: "OC-DEV-0001",
  status: "sent",
  lines: [
    {
      id: LINE_A,
      variantId: VARIANT_A,
      uom: "unit",
      qtyOrdered: "6",
      qtyReceived: "0",
      qtyPending: "6",
      position: 0,
    },
    {
      id: LINE_W,
      variantId: VARIANT_W,
      uom: "unit",
      qtyOrdered: "2",
      qtyReceived: "0",
      qtyPending: "2",
      position: 1,
    },
  ],
};

function draft(overrides: Partial<ReceiptDraftDto> = {}): ReceiptDraftDto {
  return {
    id: "88888888-8888-4888-a888-888888888888",
    purchaseOrderId: ORDER.orderId,
    code: "REM-1",
    status: "draft",
    receivedAt: "2026-12-01T12:00:00.000Z",
    receivedBy: "22222222-2222-4222-a222-222222222222",
    notes: null,
    lines: [],
    ...overrides,
  };
}

function variant(id: string, sku: string, isSerialized: boolean) {
  return {
    id,
    sku,
    isSerialized,
    pricePyg: "2900000",
    vatRate: "iva_10",
  } as unknown as Awaited<ReturnType<typeof api.variantById>>;
}

function apiError(appCode: string, message: string) {
  return Object.assign(new Error(message), { data: { appCode } });
}

function renderScreen(permissions: readonly string[] = DEPOSITO) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Depósito", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <Receiving />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function searchOrder(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Código de la orden"), "OC-DEV-0001");
  await user.click(screen.getByRole("button", { name: "Buscar orden" }));
  return screen.findByRole("table", { name: "Líneas a recibir" });
}

beforeEach(() => {
  vi.mocked(api.receivableOrder).mockResolvedValue(ORDER);
  vi.mocked(api.listReceiptDrafts).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(api.variantById).mockImplementation(async (id) =>
    id === VARIANT_A
      ? variant(VARIANT_A, "LAYTON-125", false)
      : variant(VARIANT_W, "CASIO-F91W", true),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RF-MKT-04/05 · el depósito carga el borrador sin ver precios (WP-E09)", () => {
  it("busca la orden por código y muestra lo pendiente, sin ningún precio ni guaraní", async () => {
    const user = userEvent.setup();
    renderScreen();

    const table = await searchOrder(user);
    expect(api.receivableOrder).toHaveBeenCalledWith("OC-DEV-0001");
    expect(await within(table).findByRole("rowheader", { name: "LAYTON-125" })).toBeTruthy();
    expect(within(table).getByText("6 unidades")).toBeTruthy();
    // Ni un importe ni una moneda: el texto de ayuda nombra «los costos», pero ninguno se muestra.
    expect(
      (document.body.textContent ?? "").match(/Gs\.|USD|BRL|ARS|precio|costo puesto/i),
    ).toBeNull();
  });

  it("solo la variante serializada pide números de serie", async () => {
    const user = userEvent.setup();
    renderScreen();

    await searchOrder(user);
    await screen.findByRole("rowheader", { name: "CASIO-F91W" });
    expect(screen.getByLabelText("Números de serie de CASIO-F91W, uno por renglón")).toBeTruthy();
    expect(screen.queryByLabelText("Números de serie de LAYTON-125, uno por renglón")).toBeNull();
  });

  it("guarda el borrador con las líneas cargadas, lote, vencimiento y seriales", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createReceiptDraft).mockResolvedValue(draft());
    renderScreen();

    await searchOrder(user);
    await screen.findByRole("rowheader", { name: "CASIO-F91W" });
    await user.type(screen.getByLabelText("Cantidad recibida de LAYTON-125 (unidades)"), "6");
    await user.type(screen.getByLabelText("Lote del fabricante de LAYTON-125"), "L-2026");
    await user.type(screen.getByLabelText("Cantidad recibida de CASIO-F91W (unidades)"), "2");
    await user.type(
      screen.getByLabelText("Números de serie de CASIO-F91W, uno por renglón"),
      "SN-1{enter}SN-2",
    );
    await user.type(screen.getByLabelText("Código de la recepción"), "REM-1");
    await user.click(screen.getByRole("button", { name: "Guardar borrador" }));

    await waitFor(() =>
      expect(api.createReceiptDraft).toHaveBeenCalledWith({
        orderCode: "OC-DEV-0001",
        code: "REM-1",
        lines: [
          { purchaseOrderLineId: LINE_A, qtyReceived: "6", batchCode: "L-2026" },
          { purchaseOrderLineId: LINE_W, qtyReceived: "2", serialNumbers: ["SN-1", "SN-2"] },
        ],
      }),
    );
    expect((await screen.findByRole("status")).textContent).toMatch(/Borrador REM-1 guardado/);
  });

  it("sin código de recepción ni cantidades no envía nada y dice qué falta", async () => {
    const user = userEvent.setup();
    renderScreen();

    await searchOrder(user);
    await user.click(screen.getByRole("button", { name: "Guardar borrador" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/código de la recepción/);
    expect(alert.textContent).toMatch(/al menos una línea/);
    expect(api.createReceiptDraft).not.toHaveBeenCalled();
  });

  it("un código repetido se explica en español", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createReceiptDraft).mockRejectedValue(
      apiError("CONFLICT_RECEIPT_CODE_EXISTS", "Ya existe."),
    );
    renderScreen();

    await searchOrder(user);
    await user.type(
      await screen.findByLabelText("Cantidad recibida de LAYTON-125 (unidades)"),
      "1",
    );
    await user.type(screen.getByLabelText("Código de la recepción"), "REM-1");
    await user.click(screen.getByRole("button", { name: "Guardar borrador" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/usá otro/);
  });

  it("una orden que no existe o no se puede recibir da 404 en español", async () => {
    const user = userEvent.setup();
    vi.mocked(api.receivableOrder).mockRejectedValue(apiError("NOT_FOUND", "No encontrado."));
    renderScreen();

    await user.type(screen.getByLabelText("Código de la orden"), "OC-X");
    await user.click(screen.getByRole("button", { name: "Buscar orden" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/No se encontró la orden OC-X/);
  });

  it("una orden todavía no enviada no deja cargar nada", async () => {
    const user = userEvent.setup();
    vi.mocked(api.receivableOrder).mockResolvedValue({ ...ORDER, status: "approved" });
    renderScreen();

    await searchOrder(user);
    expect(screen.getByText(/no se puede recibir todavía/)).toBeTruthy();
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Guardar borrador" }).disabled,
    ).toBe(true);
  });

  it("cancela un borrador con motivo", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listReceiptDrafts).mockResolvedValue({ items: [draft()], nextCursor: null });
    vi.mocked(api.cancelReceiptDraft).mockResolvedValue(draft({ status: "cancelled" }));
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Cancelar borrador" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Motivo"), "Remito equivocado");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar borrador" }));

    await waitFor(() =>
      expect(api.cancelReceiptDraft).toHaveBeenCalledWith({
        id: "88888888-8888-4888-a888-888888888888",
        reason: "Remito equivocado",
      }),
    );
  });
});

describe("RN-DIN-01 y docs/api-conventions.md §5 · cantidades y resultados inciertos del borrador (WP-E09)", () => {
  it("«1.000» son mil (como se muestra) y «1.5» se rechaza sin enviar nada", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createReceiptDraft).mockResolvedValue(draft());
    renderScreen();

    await searchOrder(user);
    const qty = await screen.findByLabelText("Cantidad recibida de LAYTON-125 (unidades)");
    await user.type(screen.getByLabelText("Código de la recepción"), "REM-1");
    await user.type(qty, "1.5");
    await user.click(screen.getByRole("button", { name: "Guardar borrador" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/coma para los decimales/);
    expect(api.createReceiptDraft).not.toHaveBeenCalled();

    await user.clear(qty);
    await user.type(qty, "1.000");
    await user.click(screen.getByRole("button", { name: "Guardar borrador" }));
    await waitFor(() =>
      expect(vi.mocked(api.createReceiptDraft).mock.calls[0]![0].lines).toEqual([
        { purchaseOrderLineId: LINE_A, qtyReceived: "1000" },
      ]),
    );
  });

  it("si guardar falla sin saber si llegó, relee los borradores y avisa que puede estar guardado", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createReceiptDraft).mockRejectedValue(new TypeError("Failed to fetch"));
    renderScreen();

    await searchOrder(user);
    await user.type(
      await screen.findByLabelText("Cantidad recibida de LAYTON-125 (unidades)"),
      "1",
    );
    await user.type(screen.getByLabelText("Código de la recepción"), "REM-1");
    const before = vi.mocked(api.listReceiptDrafts).mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Guardar borrador" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/puede que sí/);
    await waitFor(() =>
      expect(vi.mocked(api.listReceiptDrafts).mock.calls.length).toBeGreaterThan(before),
    );
  });
});

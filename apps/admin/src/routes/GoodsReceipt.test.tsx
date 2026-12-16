// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { GoodsReceiptDto, PurchaseOrderDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import GoodsReceipt from "./GoodsReceipt";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    goodsReceiptById: vi.fn(),
    purchaseOrderById: vi.fn(),
    postReceipt: vi.fn(),
    variantById: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

const RECEIPT_ID = "88888888-8888-4888-a888-888888888888";
const LINE_A = "99999999-9999-4999-a999-99999999999a";
const LINE_B = "99999999-9999-4999-a999-99999999999b";
const VARIANT_A = "66666666-6666-4666-a666-66666666666a";
const VARIANT_B = "66666666-6666-4666-a666-66666666666b";
const POSTER = [
  "market.purchase_order:read",
  "market.purchase_order:receive",
  "catalog.product:read",
];

function receipt(overrides: Partial<GoodsReceiptDto> = {}): GoodsReceiptDto {
  const line = (id: string, variantId: string, qty: string, price: string) => ({
    id,
    purchaseOrderLineId: id,
    variantId,
    qtyReceived: qty,
    uom: "unit" as const,
    batchCode: null,
    expiryAt: null,
    serialNumbers: [],
    unitPriceMinor: price,
    allocatedFreightPyg: "0",
    lotId: null,
  });
  return {
    id: RECEIPT_ID,
    purchaseOrderId: "44444444-4444-4444-a444-444444444444",
    code: "REC-0001",
    status: "draft",
    currency: "USD",
    fxRateToPyg: null,
    freightMinor: "0",
    customsMinor: "0",
    otherCostsMinor: "0",
    freightMethod: "by_value",
    receivedAt: "2026-12-01T12:00:00.000Z",
    receivedBy: "22222222-2222-4222-a222-222222222222",
    postedAt: null,
    notes: null,
    // Un borrador no trae precio: el depósito lo cargó sin conocerlo (`unit_price_minor` = 0).
    lines: [line(LINE_A, VARIANT_A, "6", "0"), line(LINE_B, VARIANT_B, "4", "0")],
    ...overrides,
  };
}

/** La orden del borrador: de sus líneas sale el precio que copia la contabilización. */
function order(): PurchaseOrderDto {
  const line = (id: string, variantId: string, qty: string, price: string, position: number) => ({
    id,
    variantId,
    qtyOrdered: qty,
    qtyReceived: "0",
    uom: "unit" as const,
    unitPriceMinor: price,
    destination: null,
    position,
  });
  return {
    id: "44444444-4444-4444-a444-444444444444",
    supplierId: "55555555-5555-4555-a555-555555555555",
    code: "OC-0001",
    status: "sent",
    currency: "USD",
    fxRateToPyg: "7300",
    freightMinor: "0",
    customsMinor: "0",
    otherCostsMinor: "0",
    freightMethod: "by_value",
    expectedAt: null,
    notes: null,
    createdBy: "22222222-2222-4222-a222-222222222222",
    approvedBy: null,
    approvedAt: null,
    createdAt: "2026-12-01T12:00:00.000Z",
    updatedAt: "2026-12-01T12:00:00.000Z",
    lines: [line(LINE_A, VARIANT_A, "6", "14000", 0), line(LINE_B, VARIANT_B, "4", "21500", 1)],
    transitions: [],
  };
}

function variant(id: string, sku: string, pricePyg: string) {
  return {
    id,
    productId: "11111111-1111-4111-a111-111111111111",
    sku,
    variantType: "sealed",
    uom: "unit",
    sizeMl: 100,
    pricePyg,
    compareAtPyg: null,
    vatRate: "iva_10",
    allocationPolicy: "fefo",
    productionMode: "stock",
    sourceVariantId: null,
    isSerialized: false,
    onlineVisible: true,
    minStockAlert: null,
    weightG: null,
    position: 0,
    createdAt: "2026-12-01T12:00:00.000Z",
    updatedAt: "2026-12-01T12:00:00.000Z",
  } as unknown as Awaited<ReturnType<typeof api.variantById>>;
}

function apiError(appCode: string | null, message: string) {
  return Object.assign(new Error(message), { data: appCode ? { appCode } : {} });
}

function renderScreen(permissions: readonly string[]) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Gerencia", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/compras/recepciones/${RECEIPT_ID}`]}>
        <Routes>
          <Route path="/compras/recepciones/:id" element={<GoodsReceipt />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.goodsReceiptById).mockResolvedValue(receipt());
  vi.mocked(api.purchaseOrderById).mockResolvedValue(order());
  vi.mocked(api.variantById).mockImplementation(async (id) =>
    id === VARIANT_A
      ? variant(VARIANT_A, "LAYTON-125", "2900000")
      : variant(VARIANT_B, "AVENTUS-100", "3900000"),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function projectedCell(sku: string, column: number) {
  const table = screen.getByRole("table", { name: "Costo puesto proyectado por línea" });
  const row = within(table).getByRole("rowheader", { name: sku }).closest("tr")!;
  return row.querySelectorAll("td")[column]!.textContent;
}

describe("RN-REC-02 · frontend-spec.md §8.7: costo puesto y margen en vivo al cargar flete (WP-E09)", () => {
  it("sin tipo de cambio no proyecta; con fx y flete recalcula costo puesto y margen", async () => {
    const user = userEvent.setup();
    renderScreen(POSTER);

    await screen.findByRole("heading", { name: "Recepción REC-0001" });
    await screen.findByRole("rowheader", { name: "LAYTON-125" });
    expect(screen.getByText("Cargá el tipo de cambio real de la recepción.")).toBeTruthy();

    await user.type(screen.getByLabelText(/Tipo de cambio real/), "7300");
    // Sin flete: USD 140 × 7.300 = Gs. 1.022.000 por unidad.
    expect(projectedCell("LAYTON-125", 3)).toBe("Gs. 1.022.000");
    expect(projectedCell("LAYTON-125", 4)).toMatch(/^Gs\. 1\.614\.364 \(61,23\d?%\)$/);

    await user.type(screen.getByLabelText("Flete (USD)"), "350");
    // Por valor, la línea A carga su parte del flete: el costo puesto sube (lo calcula costReceipt).
    expect(projectedCell("LAYTON-125", 2)).not.toBe("Gs. 0");
    expect(projectedCell("LAYTON-125", 3)).not.toBe("Gs. 1.022.000");
    expect(screen.getByText(/Costo puesto total:/)).toBeTruthy();
  });

  it("contabiliza con Idempotency-Key y la reutiliza al reintentar tras un error incierto", async () => {
    const user = userEvent.setup();
    vi.mocked(api.postReceipt)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(receipt({ status: "posted", fxRateToPyg: "7300" }));
    renderScreen(POSTER);

    await user.type(await screen.findByLabelText(/Tipo de cambio real/), "7300");
    await user.type(screen.getByLabelText("Flete (USD)"), "350");
    await user.click(screen.getByRole("button", { name: "Revisar y contabilizar" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Contabilizar" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/reintentá desde acá/);

    await user.click(within(dialog).getByRole("button", { name: "Contabilizar" }));
    await waitFor(() => expect(api.postReceipt).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(api.postReceipt).mock.calls;
    expect(first![0]).toEqual({
      id: RECEIPT_ID,
      fxRateToPyg: "7300",
      freightMinor: "35000",
      customsMinor: "0",
      otherCostsMinor: "0",
      freightMethod: "by_value",
    });
    expect(second![1]).toBe(first![1]);
  });

  it("manual: manda el gasto de cada línea", async () => {
    const user = userEvent.setup();
    vi.mocked(api.postReceipt).mockResolvedValue(receipt({ status: "posted" }));
    renderScreen(POSTER);

    await user.type(await screen.findByLabelText(/Tipo de cambio real/), "7300");
    await user.type(screen.getByLabelText("Flete (USD)"), "10");
    await user.selectOptions(screen.getByLabelText("Prorrateo"), "manual");
    await user.type(await screen.findByLabelText("Gastos de la línea (USD) LAYTON-125"), "4");
    await user.type(screen.getByLabelText("Gastos de la línea (USD) AVENTUS-100"), "6");
    await user.click(screen.getByRole("button", { name: "Revisar y contabilizar" }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Contabilizar" }),
    );

    await waitFor(() =>
      expect(vi.mocked(api.postReceipt).mock.calls[0]![0]).toMatchObject({
        freightMethod: "manual",
        manualExpenses: [
          { lineId: LINE_A, amountMinor: "400" },
          { lineId: LINE_B, amountMinor: "600" },
        ],
      }),
    );
  });

  it.each([
    ["CONFLICT_RECEIPT_NOT_DRAFT", /ya fue contabilizada o cancelada/],
    ["CONFLICT_RECEIPT_LINE_VARIANT", /no corresponde al producto de la orden/],
  ])("un %s se explica en español", async (code, expected) => {
    const user = userEvent.setup();
    vi.mocked(api.postReceipt).mockRejectedValue(apiError(code, "Mensaje técnico."));
    renderScreen(POSTER);

    await user.type(await screen.findByLabelText(/Tipo de cambio real/), "7300");
    await user.click(screen.getByRole("button", { name: "Revisar y contabilizar" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Contabilizar" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(expected);
  });

  it("el precio de un borrador sale de la línea de la orden, no del borrador (que lo trae en 0)", async () => {
    renderScreen(POSTER);

    const table = await screen.findByRole("table", { name: "Costo puesto proyectado por línea" });
    expect(api.purchaseOrderById).toHaveBeenCalledWith("44444444-4444-4444-a444-444444444444");
    expect(within(table).getByText("USD 140,00")).toBeTruthy();
    expect(within(table).queryByText("USD 0,00")).toBeNull();
  });

  it("sin :receive solo se ven las líneas: no hay formulario para contabilizar", async () => {
    renderScreen(["market.purchase_order:read"]);

    await screen.findByRole("table", { name: "Líneas de la recepción" });
    expect(screen.queryByRole("button", { name: "Revisar y contabilizar" })).toBeNull();
    expect(screen.queryByLabelText(/Tipo de cambio real/)).toBeNull();
  });

  it("una recepción contabilizada muestra los gastos prorrateados y no se vuelve a contabilizar", async () => {
    vi.mocked(api.goodsReceiptById).mockResolvedValue(
      receipt({
        status: "posted",
        fxRateToPyg: "7300",
        postedAt: "2026-12-02T12:00:00.000Z",
      }),
    );
    renderScreen(POSTER);

    expect((await screen.findAllByText("Contabilizada")).length).toBeGreaterThan(0);
    expect(screen.getByText("7.300")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Revisar y contabilizar" })).toBeNull();
  });
});

describe("RN-DIN-01 · los importes se leen como se muestran, y lo interpretado se ve al lado (WP-E09)", () => {
  it("«140,50» es USD 140,50; «140.50» es ambiguo: se marca y no se proyecta ni se envía", async () => {
    const user = userEvent.setup();
    renderScreen(POSTER);

    await user.type(await screen.findByLabelText(/Tipo de cambio real/), "7.300,5");
    expect(screen.getByText("= Gs. 7.300,5 por USD")).toBeTruthy();
    const freight = screen.getByLabelText("Flete (USD)");
    await user.type(freight, "140,50");
    expect(screen.getByText("= USD 140,50")).toBeTruthy();

    await user.clear(freight);
    await user.type(freight, "140.50");
    expect(freight.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getAllByText(/coma para los decimales/).length).toBeGreaterThan(0);
    expect(projectedCell("LAYTON-125", 3)).toBe("—");
    await user.click(screen.getByRole("button", { name: "Revisar y contabilizar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.postReceipt).not.toHaveBeenCalled();
  });

  it("el aviso de que la recepción ya no es borrador queda en pantalla después de releerla", async () => {
    const user = userEvent.setup();
    vi.mocked(api.postReceipt).mockRejectedValue(
      apiError("CONFLICT_RECEIPT_NOT_DRAFT", "Mensaje técnico."),
    );
    renderScreen(POSTER);

    await user.type(await screen.findByLabelText(/Tipo de cambio real/), "7300");
    await user.click(screen.getByRole("button", { name: "Revisar y contabilizar" }));
    vi.mocked(api.goodsReceiptById).mockResolvedValue(
      receipt({ status: "posted", fxRateToPyg: "7300", postedAt: "2026-12-02T12:00:00.000Z" }),
    );
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Contabilizar" }),
    );

    await screen.findByRole("table", { name: "Líneas de la recepción" });
    expect(
      screen
        .getAllByRole("alert")
        .some((node) => /ya fue contabilizada/.test(node.textContent ?? "")),
    ).toBe(true);
  });
});

describe("RN-DIN-01 · lo interpretado también en los gastos manuales y nada que interpretar en guaraníes (WP-E09)", () => {
  it("el gasto manual de una línea muestra el importe interpretado o el aviso", async () => {
    const user = userEvent.setup();
    renderScreen(POSTER);

    await user.type(await screen.findByLabelText(/Tipo de cambio real/), "7300");
    await user.selectOptions(screen.getByLabelText("Prorrateo"), "manual");
    const manual = await screen.findByLabelText("Gastos de la línea (USD) LAYTON-125");
    await user.type(manual, "4");
    expect(screen.getByText("= USD 4,00")).toBeTruthy();
    await user.clear(manual);
    await user.type(manual, "4.5");
    expect(manual.getAttribute("aria-invalid")).toBe("true");
  });

  it("una recepción en guaraníes no muestra «= Gs. 1 por PYG»", async () => {
    vi.mocked(api.goodsReceiptById).mockResolvedValue(receipt({ currency: "PYG" }));
    renderScreen(POSTER);

    await screen.findByLabelText(/Tipo de cambio real/);
    expect(screen.queryByText(/por PYG$/)).toBeNull();
  });
});

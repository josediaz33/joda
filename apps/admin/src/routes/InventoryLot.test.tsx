// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AdminLot, AdminMovement, AdminVariant, OpenLotOutput } from "@joda/contracts";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import InventoryLot from "./InventoryLot";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    lotHistory: vi.fn(),
    variantById: vi.fn(),
    createAdjustment: vi.fn(),
    openLot: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

// WP-E06 · docs/domain-rules.md RN-LOT-01…03, RF-INV-04, RF-INV-05 y RF-INV-08 (historial del lote,
// ajuste y apertura de frasco); docs/security-spec.md §2.1 (inventory.stock:read ve lotes y costos,
// inventory.stock:adjust ajusta, inventory.decant:execute abre frascos).

const LOT_ID = "11111111-1111-4111-a111-111111111111";
const BULK_ID = "11111111-1111-4111-a111-111111111112";
const VARIANT_ID = "22222222-2222-4222-a222-222222222222";

function lot(overrides: Partial<AdminLot> = {}): AdminLot {
  return {
    id: LOT_ID,
    variantId: VARIANT_ID,
    lotCode: "DEV-LAYTON-01",
    batchCode: null,
    parentLotId: null,
    status: "available",
    uom: "unit",
    qtyInitial: 3,
    onHand: 3,
    unitCost: { minor: "14000", currency: "USD" },
    fxRateToPyg: 7500,
    landedCostPyg: "3225000",
    unitLandedCostPyg: "1075000",
    manufacturedAt: null,
    expiryAt: null,
    openedAt: null,
    receivedAt: "2026-09-20T12:00:00.000Z",
    ...overrides,
  };
}

function movement(overrides: Partial<AdminMovement> = {}): AdminMovement {
  return {
    id: "1",
    lotId: LOT_ID,
    variantId: VARIANT_ID,
    serialUnitId: null,
    qty: 3,
    uom: "unit",
    movementType: "purchase_receipt",
    totalCostPyg: "3225000",
    referenceType: null,
    referenceId: null,
    occurredAt: "2026-09-20T12:00:00.000Z",
    createdBy: null,
    note: null,
    ...overrides,
  };
}

function variant(overrides: Partial<AdminVariant> = {}): AdminVariant {
  return {
    id: VARIANT_ID,
    productId: "33333333-3333-4333-a333-333333333333",
    sku: "LAYTON-125",
    variantType: "sealed",
    uom: "unit",
    sizeMl: 125,
    pricePyg: "1900000",
    compareAtPyg: null,
    vatRate: 10,
    allocationPolicy: "fifo",
    productionMode: "stocked",
    sourceVariantId: null,
    isSerialized: false,
    onlineVisible: true,
    minStockAlert: null,
    weightG: null,
    position: 0,
    createdAt: "2026-09-01T12:00:00.000Z",
    updatedAt: "2026-09-01T12:00:00.000Z",
    ...overrides,
  } as AdminVariant;
}

const ADMIN = [
  "inventory.stock:read",
  "inventory.stock:adjust",
  "inventory.decant:execute",
] as const;

function renderLot(permissions: readonly string[], lotPath: string = LOT_ID) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Operador", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[`/inventario/lotes/${lotPath}`]}>
        <Routes>
          <Route path="/inventario" element={<p>Pantalla de inventario</p>} />
          <Route path="/inventario/lotes/:lotId" element={<InventoryLot />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function apiError(appCode: string, message: string, details?: Record<string, unknown>) {
  return Object.assign(new Error(message), { data: { appCode, details } });
}

function openResult(overrides: Partial<OpenLotOutput> = {}): OpenLotOutput {
  return {
    sourceLot: null,
    openedSealedLot: lot({ status: "open_for_decant", qtyInitial: 1, onHand: 0 }),
    bulkLot: lot({
      id: BULK_ID,
      lotCode: null,
      parentLotId: LOT_ID,
      status: "open_for_decant",
      uom: "ml",
      qtyInitial: 125,
      onHand: 125,
      unitLandedCostPyg: "8600",
    }),
    movements: [movement({ id: "10" }), movement({ id: "11", uom: "ml", qty: 125 })],
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(api.lotHistory).mockResolvedValue({
    lot: lot(),
    movements: [movement()],
  });
  vi.mocked(api.variantById).mockResolvedValue(variant());
  vi.mocked(api.createAdjustment).mockResolvedValue(movement({ id: "2", qty: -1 }));
  vi.mocked(api.openLot).mockResolvedValue(openResult());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RF-INV-05 · el lote muestra su estado, su saldo y su historial con costo (WP-E06)", () => {
  it("muestra el estado, la unidad de medida y el saldo del lote sellado", async () => {
    renderLot(ADMIN);

    expect(await screen.findByRole("heading", { name: "Lote DEV-LAYTON-01" })).toBeTruthy();
    expect(screen.getByText("Disponible")).toBeTruthy();
    expect(screen.getByText("Por unidades")).toBeTruthy();
    expect(screen.getByText("3 unidades", { selector: "dd.font-semibold" })).toBeTruthy();
    expect(await screen.findByText("LAYTON-125")).toBeTruthy();
  });

  it("un lote de granel se mide en mililitros y muestra el decimal con coma", async () => {
    vi.mocked(api.lotHistory).mockResolvedValue({
      lot: lot({ uom: "ml", qtyInitial: 125, onHand: 124.85, lotCode: null, id: BULK_ID }),
      movements: [movement({ uom: "ml", qty: -0.15, movementType: "waste" })],
    });
    renderLot(ADMIN);

    expect(await screen.findByRole("heading", { name: "Lote #11111111" })).toBeTruthy();
    expect(screen.getByText("Granel (ml)")).toBeTruthy();
    expect(screen.getByText("124,85 ml")).toBeTruthy();
    expect(screen.getByText("-0,15 ml")).toBeTruthy();
  });

  it("lista los movimientos del más reciente al más antiguo, con su tipo en español y el signo", async () => {
    vi.mocked(api.lotHistory).mockResolvedValue({
      lot: lot({ onHand: 2 }),
      movements: [
        movement({ id: "1", qty: 3, movementType: "purchase_receipt" }),
        movement({
          id: "2",
          qty: -1,
          movementType: "adjustment",
          totalCostPyg: "1075000",
          note: "Frasco roto",
        }),
      ],
    });
    renderLot(ADMIN);

    const rows = await screen.findAllByRole("row");
    // rows[0] es el encabezado.
    expect(within(rows[1]!).getByText("Ajuste")).toBeTruthy();
    expect(within(rows[1]!).getByText("-1 unidad")).toBeTruthy();
    expect(within(rows[1]!).getByText("Frasco roto")).toBeTruthy();
    expect(within(rows[2]!).getByText("Recepción de compra")).toBeTruthy();
    expect(within(rows[2]!).getByText("+3 unidades")).toBeTruthy();
  });

  it("con inventory.stock:read muestra el costo del lote y el de cada movimiento", async () => {
    renderLot(["inventory.stock:read"]);

    expect(await screen.findByText("Gs. 1.075.000")).toBeTruthy();
    expect(screen.getByText("Gs. 3.225.000", { selector: "dd" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Costo" })).toBeTruthy();
  });

  it("sin inventory.stock:read no se dibuja ningún costo (docs/security-spec.md §2.1)", async () => {
    renderLot([]);

    await screen.findByRole("heading", { name: "Lote DEV-LAYTON-01" });
    expect(screen.queryByText(/Gs\./)).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Costo" })).toBeNull();
  });

  it("un lote que no existe o sin permiso (404) lo dice con role=alert y deja reintentar", async () => {
    vi.mocked(api.lotHistory).mockRejectedValueOnce(apiError("NOT_FOUND", "No encontrado."));
    renderLot(ADMIN);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "No se encontró el lote: puede que no exista o que ya no tengas permiso para verlo.",
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("heading", { name: "Lote DEV-LAYTON-01" })).toBeTruthy();
  });
});

describe("docs/security-spec.md §2.1 · lo que cada permiso deja hacer sobre el lote (WP-E06)", () => {
  it("con solo inventory.stock:read se ve el lote y no hay cómo ajustar ni abrir", async () => {
    renderLot(["inventory.stock:read"]);

    await screen.findByRole("heading", { name: "Lote DEV-LAYTON-01" });
    await screen.findByText("LAYTON-125");
    expect(screen.queryByRole("button", { name: "Registrar ajuste" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Abrir frasco" })).toBeNull();
  });

  it("inventory.stock:adjust ofrece el ajuste pero no la apertura", async () => {
    renderLot(["inventory.stock:read", "inventory.stock:adjust"]);

    expect(await screen.findByRole("button", { name: "Registrar ajuste" })).toBeTruthy();
    await screen.findByText("LAYTON-125");
    expect(screen.queryByRole("button", { name: "Abrir frasco" })).toBeNull();
  });

  it("inventory.decant:execute ofrece la apertura pero no el ajuste", async () => {
    renderLot(["inventory.stock:read", "inventory.decant:execute"]);

    expect(await screen.findByRole("button", { name: "Abrir frasco" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Registrar ajuste" })).toBeNull();
  });
});

describe("RF-INV-04, ADR-007 · el ajuste pide un motivo y se confirma antes de registrarse (WP-E06)", () => {
  async function openAdjustment() {
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const dialog = await screen.findByRole("dialog", { name: "Ajustar el lote DEV-LAYTON-01" });
    return { user, dialog };
  }

  it("la cantidad y el motivo arrancan vacíos: no hay valor por defecto que aceptar", async () => {
    const { dialog } = await openAdjustment();

    expect((within(dialog).getByLabelText("Cantidad (unidades)") as HTMLInputElement).value).toBe(
      "",
    );
    expect((within(dialog).getByLabelText("Motivo") as HTMLInputElement).value).toBe("");
  });

  it("sin motivo no se pasa a la revisión ni se llama a la API, aunque la cantidad esté bien", async () => {
    const { user, dialog } = await openAdjustment();

    await user.type(within(dialog).getByLabelText("Cantidad (unidades)"), "-1");
    await user.click(within(dialog).getByRole("button", { name: "Revisar ajuste" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Escribí el motivo del ajuste",
    );
    expect(within(dialog).queryByRole("button", { name: "Confirmar ajuste" })).toBeNull();
    expect(api.createAdjustment).not.toHaveBeenCalled();
  });

  it("un motivo de solo espacios no vale", async () => {
    const { user, dialog } = await openAdjustment();

    await user.type(within(dialog).getByLabelText("Cantidad (unidades)"), "1");
    await user.type(within(dialog).getByLabelText("Motivo"), "   ");
    await user.click(within(dialog).getByRole("button", { name: "Revisar ajuste" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Escribí el motivo del ajuste",
    );
    expect(api.createAdjustment).not.toHaveBeenCalled();
  });

  it("Enter con todo vacío tampoco registra nada", async () => {
    const { user, dialog } = await openAdjustment();

    await user.type(within(dialog).getByLabelText("Cantidad (unidades)"), "{Enter}");

    expect(await within(dialog).findByText(/Indicá la cantidad del ajuste/)).toBeTruthy();
    expect(within(dialog).getAllByRole("alert")).toHaveLength(2);
    expect(api.createAdjustment).not.toHaveBeenCalled();
  });

  it("rechaza cero, un texto que no es número y decimales en un lote de unidades", async () => {
    const { user, dialog } = await openAdjustment();
    const qty = within(dialog).getByLabelText("Cantidad (unidades)");
    const review = within(dialog).getByRole("button", { name: "Revisar ajuste" });
    await user.type(within(dialog).getByLabelText("Motivo"), "Conteo");

    await user.type(qty, "0");
    await user.click(review);
    expect((await within(dialog).findByRole("alert")).textContent).toContain("no puede ser cero");

    await user.clear(qty);
    await user.type(qty, "abc");
    await user.click(review);
    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Escribí un número entero",
    );

    await user.clear(qty);
    await user.type(qty, "1,5");
    await user.click(review);
    expect((await within(dialog).findByRole("alert")).textContent).toContain("unidades enteras");
    expect(api.createAdjustment).not.toHaveBeenCalled();
  });

  it("un ajuste que dejaría el saldo en negativo se frena antes de revisar", async () => {
    const { user, dialog } = await openAdjustment();

    await user.type(within(dialog).getByLabelText("Cantidad (unidades)"), "-4");
    await user.type(within(dialog).getByLabelText("Motivo"), "Conteo");
    await user.click(within(dialog).getByRole("button", { name: "Revisar ajuste" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "dejaría el saldo en negativo: el lote tiene 3 unidades",
    );
    expect(api.createAdjustment).not.toHaveBeenCalled();
  });

  it("la revisión muestra el saldo antes y después y no registra hasta confirmar", async () => {
    const { user, dialog } = await openAdjustment();

    await user.type(within(dialog).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(dialog).getByLabelText("Motivo"), " Frasco roto en vitrina ");
    await user.click(within(dialog).getByRole("button", { name: "Revisar ajuste" }));

    const review = await screen.findByRole("dialog");
    expect(within(review).getByText("Confirmar ajuste", { selector: "h2" })).toBeTruthy();
    expect(within(review).getByText("-1 unidad")).toBeTruthy();
    expect(within(review).getByText("3 unidades")).toBeTruthy();
    expect(within(review).getByText("2 unidades")).toBeTruthy();
    expect(within(review).getByText("Frasco roto en vitrina")).toBeTruthy();
    expect(api.createAdjustment).not.toHaveBeenCalled();
  });

  it("confirmar registra el ajuste con el signo y el motivo escritos, y relee el historial", async () => {
    const { user, dialog } = await openAdjustment();

    await user.type(within(dialog).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(dialog).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(dialog).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));

    expect(await screen.findByRole("dialog", { name: "Ajuste registrado" })).toBeTruthy();
    expect(api.createAdjustment).toHaveBeenCalledTimes(1);
    expect(api.createAdjustment).toHaveBeenCalledWith(
      { lotId: LOT_ID, qty: -1, reason: "Frasco roto" },
      expect.stringMatching(UUID),
    );
    await waitFor(() => expect(api.lotHistory).toHaveBeenCalledTimes(2));
  });

  it("un ajuste positivo se manda con signo positivo (se encontró más de lo proyectado)", async () => {
    const { user, dialog } = await openAdjustment();

    await user.type(within(dialog).getByLabelText("Cantidad (unidades)"), "+2");
    await user.type(within(dialog).getByLabelText("Motivo"), "Conteo");
    await user.click(within(dialog).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));

    await screen.findByRole("dialog", { name: "Ajuste registrado" });
    expect(api.createAdjustment).toHaveBeenCalledWith(
      { lotId: LOT_ID, qty: 2, reason: "Conteo" },
      expect.stringMatching(UUID),
    );
  });

  it("en un lote de granel la coma decimal vale y la cantidad se manda con punto", async () => {
    vi.mocked(api.lotHistory).mockResolvedValue({
      lot: lot({ uom: "ml", qtyInitial: 125, onHand: 100, id: BULK_ID, lotCode: null }),
      movements: [],
    });
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const dialog = await screen.findByRole("dialog");

    await user.type(within(dialog).getByLabelText("Cantidad (ml)"), "-2,5");
    await user.type(within(dialog).getByLabelText("Motivo"), "Evaporación");
    await user.click(within(dialog).getByRole("button", { name: "Revisar ajuste" }));

    const review = await screen.findByRole("dialog");
    expect(within(review).getByText("97,5 ml")).toBeTruthy();
    await user.click(within(review).getByRole("button", { name: "Confirmar ajuste" }));
    await screen.findByRole("dialog", { name: "Ajuste registrado" });
    expect(api.createAdjustment).toHaveBeenCalledWith(
      { lotId: BULK_ID, qty: -2.5, reason: "Evaporación" },
      expect.stringMatching(UUID),
    );
  });

  it("«Volver» regresa al formulario con lo escrito", async () => {
    const { user, dialog } = await openAdjustment();

    await user.type(within(dialog).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(dialog).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(dialog).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Volver" }));

    expect((screen.getByLabelText("Cantidad (unidades)") as HTMLInputElement).value).toBe("-1");
    expect((screen.getByLabelText("Motivo") as HTMLInputElement).value).toBe("Frasco roto");
  });

  it("al cerrar el diálogo el foco vuelve al botón «Registrar ajuste»", async () => {
    const { user, dialog } = await openAdjustment();

    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Registrar ajuste" })),
    );
  });

  it("un lote de frasco abierto (sellado terminal) no ofrece ajustar y explica por qué (RN-LOT-03)", async () => {
    vi.mocked(api.lotHistory).mockResolvedValue({
      lot: lot({ status: "open_for_decant", qtyInitial: 1, onHand: 0 }),
      movements: [],
    });
    renderLot(ADMIN);

    expect(await screen.findByText(/Este frasco ya se abrió/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Registrar ajuste" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Abrir frasco" })).toBeNull();
  });
});

describe("RF-INV-04 · un envío en vuelo no se puede cerrar ni repetir (WP-E06)", () => {
  async function confirmInFlight() {
    const user = userEvent.setup();
    renderLot(ADMIN);
    let finish: (value: AdminMovement) => void = () => {};
    vi.mocked(api.createAdjustment).mockReturnValue(
      new Promise<AdminMovement>((resolve) => {
        finish = resolve;
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(form).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(form).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("button", { name: "Registrando…" });
    return { user, dialog, finish: () => finish(movement({ id: "2", qty: -1 })) };
  }

  it("el botón queda deshabilitado: un segundo clic no vuelve a llamar", async () => {
    const { user, dialog } = await confirmInFlight();

    await user.dblClick(within(dialog).getByRole("button", { name: "Registrando…" }));

    expect(api.createAdjustment).toHaveBeenCalledTimes(1);
    expect(
      (within(dialog).getByRole("button", { name: "Registrando…" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("Volver queda deshabilitado y Escape no cierra: el resultado no se pierde", async () => {
    const { user, dialog, finish } = await confirmInFlight();

    expect(
      (within(dialog).getByRole("button", { name: "Volver" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBe(dialog);

    finish();

    expect(await screen.findByRole("dialog", { name: "Ajuste registrado" })).toBeTruthy();
  });
});

describe("docs/api-conventions.md §4 · los errores del ajuste se dicen en español y relee el lote (WP-E06)", () => {
  async function confirmFailing(failure: Error) {
    vi.mocked(api.createAdjustment).mockRejectedValue(failure);
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(form).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(form).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    return { user, dialog: await screen.findByRole("dialog") };
  }

  it("saldo insuficiente (otra persona lo bajó): dice cuánto hay y cuánto se pedía, y relee el lote", async () => {
    const { dialog } = await confirmFailing(
      apiError("CONFLICT_INSUFFICIENT_STOCK", "El ajuste dejaría el saldo del lote en negativo.", {
        lotId: LOT_ID,
        currentOnHand: 0,
        qty: -1,
      }),
    );

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "El ajuste dejaría el saldo del lote en negativo (el lote tiene 0 unidades y pedís restar 1 unidad)",
    );
    await waitFor(() => expect(api.lotHistory).toHaveBeenCalledTimes(2));
  });

  it("un lote que desapareció (404) lo dice y relee", async () => {
    const { dialog } = await confirmFailing(apiError("NOT_FOUND", "No encontrado."));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "El lote no existe o ya no está disponible",
    );
    await waitFor(() => expect(api.lotHistory).toHaveBeenCalledTimes(2));
  });

  it("un error que no dice que el lote quedó viejo muestra el texto propio y no relee", async () => {
    const { dialog } = await confirmFailing(
      Object.assign(new Error('[{"code":"invalid_type"}]'), { data: { appCode: "BAD_REQUEST" } }),
    );

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "No se pudo registrar el ajuste. Intentá de nuevo.",
    );
    expect(api.lotHistory).toHaveBeenCalledTimes(1);
  });

  it("tras un error se puede volver, corregir y reintentar sin perder lo escrito", async () => {
    const { user, dialog } = await confirmFailing(new Error("Network"));

    await within(dialog).findByRole("alert");
    await user.click(within(dialog).getByRole("button", { name: "Volver" }));

    expect((screen.getByLabelText("Motivo") as HTMLInputElement).value).toBe("Frasco roto");
  });
});

describe("RN-LOT-02, ADR-009 · abrir un frasco es una conversión irreversible que se confirma (WP-E06)", () => {
  async function openDialog() {
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Abrir frasco" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Abrir el frasco del lote DEV-LAYTON-01",
    });
    return { user, dialog };
  }

  it("la apertura se ofrece solo en un lote sellado, disponible y con al menos un frasco", async () => {
    vi.mocked(api.variantById).mockResolvedValue(variant({ variantType: "unit" }));
    renderLot(ADMIN);

    await screen.findByText("LAYTON-125");
    expect(screen.queryByRole("button", { name: "Abrir frasco" })).toBeNull();
  });

  it("no se ofrece en un lote en cuarentena", async () => {
    vi.mocked(api.lotHistory).mockResolvedValue({
      lot: lot({ status: "quarantine" }),
      movements: [],
    });
    renderLot(ADMIN);

    await screen.findByText("En cuarentena");
    await screen.findByText("LAYTON-125");
    expect(screen.queryByRole("button", { name: "Abrir frasco" })).toBeNull();
  });

  it("no se ofrece en un lote de granel", async () => {
    vi.mocked(api.lotHistory).mockResolvedValue({
      lot: lot({ uom: "ml", status: "open_for_decant", qtyInitial: 125, onHand: 125 }),
      movements: [],
    });
    renderLot(ADMIN);

    await screen.findByText("Granel (ml)");
    await screen.findByText("LAYTON-125");
    expect(screen.queryByRole("button", { name: "Abrir frasco" })).toBeNull();
  });

  it("si la variante no se puede leer, no se ofrece abrir (se prefiere no ofrecer de más)", async () => {
    vi.mocked(api.variantById).mockRejectedValue(apiError("NOT_FOUND", "No encontrado."));
    renderLot(ADMIN);

    await screen.findByRole("heading", { name: "Lote DEV-LAYTON-01" });
    await waitFor(() => expect(api.variantById).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Abrir frasco" })).toBeNull();
  });

  it("explica qué se descuenta, qué se crea y que no se puede deshacer, sin llamar a la API", async () => {
    const { dialog } = await openDialog();

    expect(within(dialog).getByText("Se descuenta")).toBeTruthy();
    expect(within(dialog).getByText(/1 unidad sellada del lote DEV-LAYTON-01/)).toBeTruthy();
    expect(within(dialog).getByText("Se crea")).toBeTruthy();
    expect(within(dialog).getByText(/Un lote de granel en mililitros/)).toBeTruthy();
    expect(within(dialog).getByText("No se puede deshacer.")).toBeTruthy();
    expect(api.openLot).not.toHaveBeenCalled();
  });

  it("no se abre sin marcar que se entiende que es irreversible", async () => {
    const { user, dialog } = await openDialog();
    const confirm = within(dialog).getByRole("button", { name: "Abrir frasco" });

    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await user.click(confirm);
    expect(api.openLot).not.toHaveBeenCalled();

    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
  });

  it("un lote de varios frascos avisa que se separa una unidad y los demás siguen sellados", async () => {
    const { dialog } = await openDialog();

    expect(
      within(dialog).getByText(
        /El lote nació con 3 unidades: se separa primero esa unidad en su propio lote/,
      ),
    ).toBeTruthy();
  });

  it("la condición de la separación es qty_initial, no el saldo: un lote de 3 con 1 en saldo también separa (caso borde 21)", async () => {
    vi.mocked(api.lotHistory).mockResolvedValue({
      lot: lot({ qtyInitial: 3, onHand: 1 }),
      movements: [],
    });
    const { dialog } = await openDialog();

    expect(
      within(dialog).getByText(/El lote nació con 3 unidades: se separa primero esa unidad/),
    ).toBeTruthy();
  });

  it("no promete una reversión que no existe: el alta de un sellado por ajuste es WP-C11b", async () => {
    const { dialog } = await openDialog();

    expect(within(dialog).getByText(/Tratá la apertura como definitiva/)).toBeTruthy();
    expect(within(dialog).getByText(/todavía no existe \(WP-C11b\)/)).toBeTruthy();
  });

  it("un lote de un solo frasco no menciona la separación", async () => {
    vi.mocked(api.lotHistory).mockResolvedValue({
      lot: lot({ qtyInitial: 1, onHand: 1 }),
      movements: [],
    });
    const { dialog } = await openDialog();

    expect(within(dialog).queryByText(/se separa primero/)).toBeNull();
  });

  it("confirmar abre UN frasco, muestra el granel nuevo con su costo y relee el lote", async () => {
    const { user, dialog } = await openDialog();

    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));

    const result = await screen.findByRole("dialog", { name: "Frasco abierto" });
    expect(api.openLot).toHaveBeenCalledTimes(1);
    expect(api.openLot).toHaveBeenCalledWith({ lotId: LOT_ID }, expect.stringMatching(UUID));
    expect(within(result).getByText(/nació un lote de granel de 125 ml/)).toBeTruthy();
    expect(within(result).getByRole("link", { name: "#11111111" }).getAttribute("href")).toBe(
      `/inventario/lotes/${BULK_ID}`,
    );
    expect(within(result).getByText("Gs. 8.600")).toBeTruthy();
    expect(within(result).getByText("Se registraron 2 movimientos en el historial.")).toBeTruthy();
    await waitFor(() => expect(api.lotHistory).toHaveBeenCalledTimes(2));
  });

  it("si el lote tenía varios frascos, el resultado dice cuántos sellados quedan en el original", async () => {
    vi.mocked(api.openLot).mockResolvedValue(
      openResult({ sourceLot: lot({ onHand: 2, qtyInitial: 3 }) }),
    );
    const { user, dialog } = await openDialog();

    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));

    const result = await screen.findByRole("dialog", { name: "Frasco abierto" });
    expect(within(result).getByText(/sellados que quedan: 2 unidades/)).toBeTruthy();
  });

  it("sin permiso de costos el resultado no muestra el costo del granel", async () => {
    // La apertura exige inventory.decant:execute; el costo, inventory.stock:read.
    const user = userEvent.setup();
    renderLot(["inventory.decant:execute"]);
    await user.click(await screen.findByRole("button", { name: "Abrir frasco" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));

    const result = await screen.findByRole("dialog", { name: "Frasco abierto" });
    expect(within(result).queryByText("Costo por ml")).toBeNull();
    expect(within(result).queryByText(/Gs./)).toBeNull();
  });

  it("el lote ya abierto por otra persona (409): lo dice en español, relee y no deja el diálogo mudo", async () => {
    vi.mocked(api.openLot).mockRejectedValue(
      apiError("CONFLICT_LOT_NOT_OPENABLE", "Este lote no se puede abrir: ya fue abierto.", {
        status: "open_for_decant",
      }),
    );
    const { user, dialog } = await openDialog();

    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Este lote no se puede abrir: ya fue abierto o no está disponible. La pantalla se actualizó.",
    );
    await waitFor(() => expect(api.lotHistory).toHaveBeenCalledTimes(2));
  });

  it("un lote con reserva vigente dice por qué no se abre", async () => {
    vi.mocked(api.openLot).mockRejectedValue(
      apiError("CONFLICT_LOT_RESERVED", "Este lote tiene una reserva vigente."),
    );
    const { user, dialog } = await openDialog();

    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "tiene una reserva vigente",
    );
  });

  it("un producto sin variante de granel dice que hay que crearla en el catálogo y no relee", async () => {
    vi.mocked(api.openLot).mockRejectedValue(
      apiError("CONFLICT_BULK_VARIANT_MISSING", "El producto no tiene una variante de granel."),
    );
    const { user, dialog } = await openDialog();

    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Creala en el catálogo",
    );
    expect(api.lotHistory).toHaveBeenCalledTimes(1);
  });

  it("Cancelar cierra sin llamar a la API y el foco vuelve a «Abrir frasco»", async () => {
    const { user, dialog } = await openDialog();

    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Abrir frasco" })),
    );
    expect(api.openLot).not.toHaveBeenCalled();
  });
});

describe("RN-LOT-02 · una apertura en vuelo no se puede cerrar ni repetir (WP-E06)", () => {
  async function submitInFlight() {
    const user = userEvent.setup();
    renderLot(ADMIN);
    let finish: (value: OpenLotOutput) => void = () => {};
    vi.mocked(api.openLot).mockReturnValue(
      new Promise<OpenLotOutput>((resolve) => {
        finish = resolve;
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Abrir frasco" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));
    await within(dialog).findByRole("button", { name: "Abriendo…" });
    return { user, dialog, finish: () => finish(openResult()) };
  }

  it("el botón queda deshabilitado: un segundo clic no abre otro frasco", async () => {
    const { user, dialog } = await submitInFlight();

    await user.dblClick(within(dialog).getByRole("button", { name: "Abriendo…" }));

    expect(api.openLot).toHaveBeenCalledTimes(1);
    expect(
      (within(dialog).getByRole("button", { name: "Abriendo…" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("Cancelar queda deshabilitado y Escape no cierra: el resultado no se pierde", async () => {
    const { user, dialog, finish } = await submitInFlight();

    expect(
      (within(dialog).getByRole("button", { name: "Cancelar" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBe(dialog);

    finish();

    expect(await screen.findByRole("dialog", { name: "Frasco abierto" })).toBeTruthy();
  });
});

describe("docs/api-conventions.md §5 · una respuesta perdida no repite el efecto: se reintenta con la MISMA Idempotency-Key (WP-E06)", () => {
  it("ajuste: el envío falla por red, se relee el lote, avisa que revise el historial y el reintento reutiliza la clave", async () => {
    vi.mocked(api.createAdjustment)
      .mockRejectedValueOnce(new Error("Network"))
      .mockResolvedValueOnce(movement({ id: "2", qty: -1 }));
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(form).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(form).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Reintentá desde acá: es seguro, no se duplica",
    );
    await waitFor(() => expect(api.lotHistory).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Confirmar ajuste" }));

    await screen.findByRole("dialog", { name: "Ajuste registrado" });
    const calls = vi.mocked(api.createAdjustment).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]![1]).toMatch(UUID);
    expect(calls[1]![1]).toBe(calls[0]![1]);
  });

  it("ajuste: volver y revisar lo mismo conserva la clave; cambiar el motivo genera otra", async () => {
    vi.mocked(api.createAdjustment).mockRejectedValue(new Error("Network"));
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(form).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(form).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Volver" }));
    await user.click(screen.getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    await waitFor(() => expect(api.createAdjustment).toHaveBeenCalledTimes(2));

    await user.click(await screen.findByRole("button", { name: "Volver" }));
    await user.type(screen.getByLabelText("Motivo"), " en vitrina");
    await user.click(screen.getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    await waitFor(() => expect(api.createAdjustment).toHaveBeenCalledTimes(3));

    const calls = vi.mocked(api.createAdjustment).mock.calls;
    expect(calls[1]![1]).toBe(calls[0]![1]);
    expect(calls[2]![1]).not.toBe(calls[0]![1]);
  });

  it("apertura: el envío falla por red, se relee el lote y el reintento reutiliza la clave (no abre otro frasco)", async () => {
    vi.mocked(api.openLot)
      .mockRejectedValueOnce(new Error("Network"))
      .mockResolvedValueOnce(openResult());
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Abrir frasco" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));

    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "Reintentá desde acá: es seguro, no se duplica",
    );
    await waitFor(() => expect(api.lotHistory).toHaveBeenCalledTimes(2));
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));

    await screen.findByRole("dialog", { name: "Frasco abierto" });
    const calls = vi.mocked(api.openLot).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]![1]).toBe(calls[0]![1]);
  });

  it("un conflicto conocido no pide revisar el historial", async () => {
    vi.mocked(api.openLot).mockRejectedValue(
      apiError("CONFLICT_LOT_RESERVED", "Este lote tiene una reserva vigente."),
    );
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Abrir frasco" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));

    expect((await within(dialog).findByRole("alert")).textContent).not.toContain(
      "Reintentá desde acá",
    );
  });
});

describe("RF-INV-04 · tras registrar, el saldo que se muestra es el releído, no una proyección (WP-E06)", () => {
  it("el paso final muestra el saldo del lote releído de la API", async () => {
    vi.mocked(api.lotHistory)
      .mockResolvedValueOnce({ lot: lot({ onHand: 3 }), movements: [movement()] })
      .mockResolvedValue({ lot: lot({ onHand: 1 }), movements: [movement()] });
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(form).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(form).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));

    const done = await screen.findByRole("dialog", { name: "Ajuste registrado" });
    expect(await within(done).findByText("Saldo del lote: 1 unidad.")).toBeTruthy();
  });
});

describe("RF-INV-05 · un identificador de lote mal escrito en la URL (WP-E06)", () => {
  it("lo dice con su propio mensaje y no consulta la API", async () => {
    renderLot(ADMIN, "no-es-un-uuid");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "El identificador del lote de la dirección no es válido",
    );
    expect(api.lotHistory).not.toHaveBeenCalled();
  });
});

describe("docs/frontend-spec.md · accesibilidad: el foco no se pierde al volver de la revisión (WP-E06)", () => {
  it("«Volver» lleva el foco al campo de la cantidad", async () => {
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(form).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(form).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Volver" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText("Cantidad (unidades)")),
    );
  });
});

describe("docs/api-conventions.md §5 · cada operación nueva lleva su propia clave: una clave repetida perdería un ajuste en silencio (WP-E06)", () => {
  async function adjust(user: ReturnType<typeof userEvent.setup>, qty: string, reason: string) {
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Cantidad (unidades)"), qty);
    await user.type(within(form).getByLabelText("Motivo"), reason);
    await user.click(within(form).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    return screen.findByRole("dialog", { name: "Ajuste registrado" });
  }

  it("dos ajustes seguidos con la misma cantidad y el mismo motivo mandan claves distintas", async () => {
    const user = userEvent.setup();
    renderLot(ADMIN);

    const first = await adjust(user, "-1", "Frasco roto");
    await user.click(within(first).getAllByRole("button", { name: "Cerrar" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await adjust(user, "-1", "Frasco roto");

    const calls = vi.mocked(api.createAdjustment).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]![1]).not.toBe(calls[0]![1]);
  });

  it("un ajuste y después una apertura mandan claves distintas", async () => {
    const user = userEvent.setup();
    renderLot(ADMIN);

    const done = await adjust(user, "-1", "Frasco roto");
    await user.click(within(done).getAllByRole("button", { name: "Cerrar" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(await screen.findByRole("button", { name: "Abrir frasco" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByLabelText("Entiendo que la apertura no se puede deshacer."),
    );
    await user.click(within(dialog).getByRole("button", { name: "Abrir frasco" }));
    await screen.findByRole("dialog", { name: "Frasco abierto" });

    expect(vi.mocked(api.openLot).mock.calls[0]![1]).not.toBe(
      vi.mocked(api.createAdjustment).mock.calls[0]![1],
    );
  });

  it("cambiar SOLO la cantidad genera una clave nueva", async () => {
    vi.mocked(api.createAdjustment).mockRejectedValue(new Error("Network"));
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(form).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(form).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Volver" }));
    await user.clear(screen.getByLabelText("Cantidad (unidades)"));
    await user.type(screen.getByLabelText("Cantidad (unidades)"), "-2");
    await user.click(screen.getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    await waitFor(() => expect(api.createAdjustment).toHaveBeenCalledTimes(2));

    const calls = vi.mocked(api.createAdjustment).mock.calls;
    expect(calls[1]![0]).toEqual({ lotId: LOT_ID, qty: -2, reason: "Frasco roto" });
    expect(calls[1]![1]).not.toBe(calls[0]![1]);
  });

  it("cambiar SOLO el motivo genera una clave nueva", async () => {
    vi.mocked(api.createAdjustment).mockRejectedValue(new Error("Network"));
    const user = userEvent.setup();
    renderLot(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Registrar ajuste" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Cantidad (unidades)"), "-1");
    await user.type(within(form).getByLabelText("Motivo"), "Frasco roto");
    await user.click(within(form).getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Volver" }));
    await user.clear(screen.getByLabelText("Motivo"));
    await user.type(screen.getByLabelText("Motivo"), "Roto en vitrina");
    await user.click(screen.getByRole("button", { name: "Revisar ajuste" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar ajuste" }));
    await waitFor(() => expect(api.createAdjustment).toHaveBeenCalledTimes(2));

    const calls = vi.mocked(api.createAdjustment).mock.calls;
    expect(calls[1]![0]).toEqual({ lotId: LOT_ID, qty: -1, reason: "Roto en vitrina" });
    expect(calls[1]![1]).not.toBe(calls[0]![1]);
  });
});

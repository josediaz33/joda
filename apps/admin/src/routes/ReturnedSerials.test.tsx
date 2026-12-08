// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { AdminReturnedSerializedUnit, AdminSerializedUnit } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import ReturnedSerials from "./ReturnedSerials";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listReturnedSerials: vi.fn(),
    releaseSerial: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

// WP-E08b · caso borde 14, RN-SER-05: anular una venta deja el reloj `returned`; quien inspecciona lo
// libera a su destino con el motivo obligatorio, con `Idempotency-Key`, y cada 409 se explica en
// español. Sin costos: la API no los trae. docs/api-conventions.md §5 (idempotencia).

const UNIT = "11111111-1111-4111-a111-111111111111";
const LOT = "22222222-2222-4222-a222-222222222222";
const ORDER = "33333333-3333-4333-a333-333333333333";
const VARIANT = "44444444-4444-4444-a444-444444444444";

const DEPOSITO = ["inventory.stock:read", "inventory.stock:adjust"];
const OWNER = [...DEPOSITO, "sales.order:read"];

const ROW: AdminReturnedSerializedUnit = {
  id: UNIT,
  serialNumber: "F91W-0003",
  variantId: VARIANT,
  sku: "CASIO-F91W",
  productName: "F-91W — Casio",
  lotId: LOT,
  lotCode: "LOTE-CASIO-01",
  returnedOrderId: ORDER,
  returnedOrderCode: "VTA-0042",
  returnedAt: "2026-12-01T15:00:00.000Z",
};

function released(status: AdminSerializedUnit["status"]): AdminSerializedUnit {
  return {
    id: UNIT,
    variantId: VARIANT,
    lotId: LOT,
    serialNumber: ROW.serialNumber,
    status,
    warrantyUntil: null,
    soldOrderLineId: null,
    notes: null,
    createdAt: "2026-11-01T12:00:00.000Z",
  };
}

function conflict(appCode: string, message: string, details: Record<string, unknown>) {
  return Object.assign(new Error(message), { data: { appCode, details } });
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
      <MemoryRouter>
        <ReturnedSerials />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openInspection() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Inspeccionar F91W-0003" }));
  const dialog = await screen.findByRole("dialog", { name: "Inspeccionar F91W-0003" });
  return { user, dialog };
}

beforeEach(() => {
  vi.mocked(api.listReturnedSerials).mockResolvedValue({ items: [ROW], nextCursor: null });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RN-SER-05 · la cola de relojes devueltos muestra la serie, el lote y el pedido anulado (WP-E08b)", () => {
  it("lista la unidad sin costos; el depósito ve el código del pedido sin enlace", async () => {
    renderScreen(DEPOSITO);

    const table = await screen.findByRole("table", { name: "Relojes pendientes de inspección" });
    const row = within(table).getByRole("row", { name: /F91W-0003/ });
    expect(within(row).getByText("F-91W — Casio · CASIO-F91W")).toBeTruthy();
    expect(within(row).getByRole("link", { name: "LOTE-CASIO-01" }).getAttribute("href")).toBe(
      `/inventario/lotes/${LOT}`,
    );
    expect(within(row).getByText("VTA-0042")).toBeTruthy();
    expect(within(row).queryByRole("link", { name: "VTA-0042" })).toBeNull();
    expect(within(row).getByText("01/12/2026")).toBeTruthy();
    expect(table.textContent).not.toMatch(/Gs\.|costo/i);
  });

  it("quien lee pedidos va al pedido anulado desde la fila", async () => {
    renderScreen(OWNER);

    const link = await screen.findByRole("link", { name: "VTA-0042" });
    expect(link.getAttribute("href")).toBe(`/ventas/${ORDER}`);
  });

  it("una unidad sin pedido de origen muestra una raya y sin unidades lo dice", async () => {
    vi.mocked(api.listReturnedSerials).mockResolvedValueOnce({
      items: [{ ...ROW, returnedOrderId: null, returnedOrderCode: null, returnedAt: null }],
      nextCursor: null,
    });
    renderScreen(DEPOSITO);
    const row = await screen.findByRole("row", { name: /F91W-0003/ });
    expect(within(row).getAllByText("—")).toHaveLength(2);

    cleanup();
    vi.mocked(api.listReturnedSerials).mockResolvedValueOnce({ items: [], nextCursor: null });
    renderScreen(DEPOSITO);
    expect(
      await screen.findByText("No hay relojes devueltos pendientes de inspección."),
    ).toBeTruthy();
  });
});

describe("RN-SER-05 · liberar exige destino y motivo, con Idempotency-Key (WP-E08b)", () => {
  it("sin destino ni motivo no se envía: ninguno viene elegido ni escrito", async () => {
    renderScreen(DEPOSITO);
    const { user, dialog } = await openInspection();

    for (const radio of within(dialog).getAllByRole("radio")) {
      expect((radio as HTMLInputElement).checked).toBe(false);
    }
    expect(
      (within(dialog).getByLabelText("Motivo de la inspección") as HTMLTextAreaElement).value,
    ).toBe("");
    await user.click(within(dialog).getByRole("button", { name: "Registrar la inspección" }));
    const alerts = (await within(dialog).findAllByRole("alert")).map((alert) => alert.textContent);
    expect(alerts).toEqual([
      expect.stringContaining("Elegí el destino"),
      expect.stringContaining("Escribí el motivo"),
    ]);

    await user.click(within(dialog).getByRole("radio", { name: /En cuarentena/ }));
    await user.type(within(dialog).getByLabelText("Motivo de la inspección"), "   ");
    await user.click(within(dialog).getByRole("button", { name: "Registrar la inspección" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("Escribí el motivo");
    expect(api.releaseSerial).not.toHaveBeenCalled();
  });

  it("libera con el destino y el motivo, con una clave, y relee la cola", async () => {
    vi.mocked(api.releaseSerial).mockResolvedValue(released("available"));
    renderScreen(DEPOSITO);
    const { user, dialog } = await openInspection();

    await user.click(within(dialog).getByRole("radio", { name: /Disponible/ }));
    await user.type(
      within(dialog).getByLabelText("Motivo de la inspección"),
      "Sin marcas, funciona",
    );
    await user.click(within(dialog).getByRole("button", { name: "Registrar la inspección" }));

    await waitFor(() =>
      expect(api.releaseSerial).toHaveBeenCalledWith(
        { serialUnitId: UNIT, destination: "available", reason: "Sin marcas, funciona" },
        expect.stringMatching(/^[0-9a-f-]{36}$/),
      ),
    );
    expect(await screen.findByText("Inspección registrada")).toBeTruthy();
    expect(screen.getByText(/Vuelve a contar como disponible/)).toBeTruthy();
    await waitFor(() => expect(api.listReturnedSerials).toHaveBeenCalledTimes(2));
  });

  it("si no se sabe si llegó, reintentar usa la MISMA clave; cambiar el motivo, otra", async () => {
    vi.mocked(api.releaseSerial)
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockResolvedValueOnce(released("damaged"));
    renderScreen(DEPOSITO);
    const { user, dialog } = await openInspection();

    await user.click(within(dialog).getByRole("radio", { name: /Dañada/ }));
    const reason = within(dialog).getByLabelText("Motivo de la inspección");
    await user.type(reason, "Cristal roto");
    const submit = within(dialog).getByRole("button", { name: "Registrar la inspección" });
    await user.click(submit);
    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "es seguro, no se registra dos veces",
    );
    await user.click(submit);
    await waitFor(() => expect(api.releaseSerial).toHaveBeenCalledTimes(2));
    await user.type(reason, " y malla");
    await user.click(submit);
    await waitFor(() => expect(api.releaseSerial).toHaveBeenCalledTimes(3));

    const keys = vi.mocked(api.releaseSerial).mock.calls.map((call) => call[1]);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(await screen.findByText(/Sigue fuera de la venta/)).toBeTruthy();
  });
});

describe("RN-SER-05 · cada 409 se explica en español (WP-E08b)", () => {
  it("la unidad ya no está devuelta: dice que otra persona la inspeccionó y relee la cola", async () => {
    vi.mocked(api.releaseSerial).mockRejectedValue(
      conflict("CONFLICT_SERIAL_UNIT_NOT_RETURNED", "La unidad no está devuelta", {
        status: "quarantine",
      }),
    );
    renderScreen(DEPOSITO);
    const { user, dialog } = await openInspection();

    await user.click(within(dialog).getByRole("radio", { name: /Disponible/ }));
    await user.type(within(dialog).getByLabelText("Motivo de la inspección"), "Revisado");
    await user.click(within(dialog).getByRole("button", { name: "Registrar la inspección" }));

    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain("ya no está devuelto");
    expect(alert.textContent).toContain("«En cuarentena»");
    await waitFor(() => expect(api.listReturnedSerials).toHaveBeenCalledTimes(2));
  });

  it("el lote no está disponible: no vuelve a la venta y sugiere otro destino", async () => {
    vi.mocked(api.releaseSerial).mockRejectedValue(
      conflict("CONFLICT_SERIAL_LOT_NOT_AVAILABLE", "El lote no está disponible", {
        lotStatus: "quarantine",
      }),
    );
    renderScreen(DEPOSITO);
    const { user, dialog } = await openInspection();

    await user.click(within(dialog).getByRole("radio", { name: /Disponible/ }));
    await user.type(within(dialog).getByLabelText("Motivo de la inspección"), "Revisado");
    await user.click(within(dialog).getByRole("button", { name: "Registrar la inspección" }));

    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain("no puede volver a la venta");
    expect(alert.textContent).toContain("el lote está «En cuarentena»");
    expect(alert.textContent).toContain("Elegí cuarentena, dañada o reacondicionada");
  });
});

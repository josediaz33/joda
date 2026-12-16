// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AdminProduct, AdminSerializedUnit, AdminVariant } from "@joda/contracts";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import Inventory from "./Inventory";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listProducts: vi.fn(),
    stockAvailable: vi.fn(),
    listSerials: vi.fn(),
  },
}));

// WP-E06 · RF-INV-03 (saldo por variante, descontando reservas), RF-INV-10 (unidades serializadas)
// y docs/security-spec.md §2.1 (inventory.stock:read).

const LAYTON_ID = "33333333-3333-4333-a333-333333333331";
const CASIO_ID = "33333333-3333-4333-a333-333333333332";
const SEALED_ID = "22222222-2222-4222-a222-222222222221";
const BULK_ID = "22222222-2222-4222-a222-222222222222";
const WATCH_ID = "22222222-2222-4222-a222-222222222223";
const LOT_ID = "99999999-9999-4999-a999-999999999999";

function variant(
  overrides: Partial<AdminVariant> & Pick<AdminVariant, "id" | "sku">,
): AdminVariant {
  return {
    productId: LAYTON_ID,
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

function product(id: string, name: string, kind: "perfume" | "watch", variants: AdminVariant[]) {
  return { id, name, kind, variants } as unknown as AdminProduct;
}

const LAYTON = product(LAYTON_ID, "Layton — Parfums de Marly", "perfume", [
  variant({ id: SEALED_ID, sku: "LAYTON-125" }),
  variant({
    id: BULK_ID,
    sku: "LAYTON-BULK",
    variantType: "bulk",
    uom: "ml",
    sizeMl: null,
  }),
]);
const CASIO = product(CASIO_ID, "Casio F-91W", "watch", [
  variant({
    id: WATCH_ID,
    sku: "CASIO-F91W",
    productId: CASIO_ID,
    variantType: "unit",
    sizeMl: null,
    isSerialized: true,
  }),
]);

function unit(overrides: Partial<AdminSerializedUnit> = {}): AdminSerializedUnit {
  return {
    id: "44444444-4444-4444-a444-444444444441",
    variantId: WATCH_ID,
    lotId: LOT_ID,
    serialNumber: "F91W-0001",
    status: "available",
    warrantyUntil: "2027-10-01",
    soldOrderLineId: null,
    notes: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    ...overrides,
  };
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderScreen() {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Operador", mfaStatus: "satisfied" },
    permissions: ["inventory.stock:read"],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={["/inventario"]}>
        <Where />
        <Routes>
          <Route path="/inventario" element={<Inventory />} />
          <Route path="/inventario/lotes/:lotId" element={<p>Pantalla del lote</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function choose(user: ReturnType<typeof userEvent.setup>, product: string, variant: string) {
  await user.selectOptions(await screen.findByLabelText("Producto"), product);
  await user.selectOptions(screen.getByLabelText("Variante"), variant);
}

beforeEach(() => {
  vi.mocked(api.listProducts).mockResolvedValue({ items: [LAYTON, CASIO], nextCursor: null });
  vi.mocked(api.stockAvailable).mockResolvedValue({
    variantId: SEALED_ID,
    onHand: 3,
    reserved: 1,
    held: 0,
    available: 2,
  });
  vi.mocked(api.listSerials).mockResolvedValue({ items: [unit()], nextCursor: null });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RF-INV-03 · el saldo de una variante descuenta lo reservado (WP-E06)", () => {
  it("no consulta ningún saldo hasta que se elige una variante", async () => {
    renderScreen();

    await screen.findByLabelText("Producto");
    expect(api.stockAvailable).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Variante") as HTMLSelectElement).disabled).toBe(true);
  });

  it("muestra en existencia, reservado y disponible de un frasco sellado en unidades", async () => {
    const user = userEvent.setup();
    renderScreen();

    await choose(user, "Layton — Parfums de Marly", "LAYTON-125 · Sellado");

    const list = await screen.findByLabelText("Saldo de LAYTON-125");
    expect(within(list).getByText("3 unidades")).toBeTruthy();
    expect(within(list).getByText("1 unidad")).toBeTruthy();
    expect(within(list).getByText("2 unidades")).toBeTruthy();
    expect(api.stockAvailable).toHaveBeenCalledWith(SEALED_ID);
  });

  it("el granel se mide en mililitros, con coma decimal y hasta tres decimales", async () => {
    vi.mocked(api.stockAvailable).mockResolvedValue({
      variantId: BULK_ID,
      onHand: 124.85,
      reserved: 10.2,
      held: 0,
      available: 114.65,
    });
    const user = userEvent.setup();
    renderScreen();

    await choose(user, "Layton — Parfums de Marly", "LAYTON-BULK · Granel");

    const list = await screen.findByLabelText("Saldo de LAYTON-BULK");
    expect(within(list).getByText("124,85 ml")).toBeTruthy();
    expect(within(list).getByText("10,2 ml")).toBeTruthy();
    expect(within(list).getByText("114,65 ml")).toBeTruthy();
  });

  it("al cambiar de producto se vacía la variante elegida y se deja de mostrar su saldo", async () => {
    const user = userEvent.setup();
    renderScreen();
    await choose(user, "Layton — Parfums de Marly", "LAYTON-125 · Sellado");
    await screen.findByLabelText("Saldo de LAYTON-125");

    await user.selectOptions(screen.getByLabelText("Producto"), "Casio F-91W");

    expect(screen.queryByLabelText("Saldo de LAYTON-125")).toBeNull();
    expect((screen.getByLabelText("Variante") as HTMLSelectElement).value).toBe("");
  });

  it("un saldo que no se puede leer se dice con role=alert y deja reintentar", async () => {
    vi.mocked(api.stockAvailable).mockRejectedValueOnce(new Error("Network"));
    const user = userEvent.setup();
    renderScreen();

    await choose(user, "Layton — Parfums de Marly", "LAYTON-125 · Sellado");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "No se pudo consultar el saldo de LAYTON-125",
    );
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByLabelText("Saldo de LAYTON-125")).toBeTruthy();
  });

  it("un catálogo que no se puede leer se dice con role=alert", async () => {
    vi.mocked(api.listProducts).mockRejectedValueOnce(new Error("Network"));
    renderScreen();

    expect((await screen.findByRole("alert")).textContent).toContain(
      "No se pudo consultar el catálogo",
    );
  });

  it("con más de una página de productos ofrece «Cargar más productos»", async () => {
    vi.mocked(api.listProducts)
      .mockResolvedValueOnce({ items: [LAYTON], nextCursor: "page-2" })
      .mockResolvedValueOnce({ items: [CASIO], nextCursor: null });
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Cargar más productos" }));

    expect(await screen.findByRole("option", { name: "Casio F-91W" })).toBeTruthy();
    expect(api.listProducts).toHaveBeenLastCalledWith({ limit: 100, cursor: "page-2" });
  });
});

describe("RF-INV-10, RN-SER-02 · las unidades serializadas se ven por variante y llevan a su lote (WP-E06)", () => {
  it("una variante serializada lista sus unidades con su estado y garantía en español", async () => {
    vi.mocked(api.stockAvailable).mockResolvedValue({
      variantId: WATCH_ID,
      onHand: 3,
      reserved: 0,
      held: 0,
      available: 3,
    });
    const user = userEvent.setup();
    renderScreen();

    await choose(user, "Casio F-91W", "CASIO-F91W · Unidad");

    const table = await screen.findByRole("table");
    expect(within(table).getByText("F91W-0001")).toBeTruthy();
    expect(within(table).getByText("Disponible")).toBeTruthy();
    expect(within(table).getByText("01/10/2027")).toBeTruthy();
    expect(api.listSerials).toHaveBeenCalledWith({
      variantId: WATCH_ID,
      limit: 50,
      cursor: undefined,
    });
  });

  it("el lote de cada unidad es un enlace a su historial", async () => {
    const user = userEvent.setup();
    renderScreen();
    await choose(user, "Casio F-91W", "CASIO-F91W · Unidad");

    const link = await screen.findByRole("link", {
      name: "Ver el lote #99999999 de la unidad F91W-0001",
    });
    expect(link.getAttribute("href")).toBe(`/inventario/lotes/${LOT_ID}`);
  });

  it("una variante que no es serializada no consulta ni muestra unidades", async () => {
    const user = userEvent.setup();
    renderScreen();

    await choose(user, "Layton — Parfums de Marly", "LAYTON-125 · Sellado");
    await screen.findByLabelText("Saldo de LAYTON-125");

    expect(api.listSerials).not.toHaveBeenCalled();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("sin unidades registradas lo dice", async () => {
    vi.mocked(api.listSerials).mockResolvedValue({ items: [], nextCursor: null });
    const user = userEvent.setup();
    renderScreen();

    await choose(user, "Casio F-91W", "CASIO-F91W · Unidad");

    expect(await screen.findByText("Esta variante no tiene unidades registradas.")).toBeTruthy();
  });

  it("las unidades se paginan con «Ver más unidades»", async () => {
    vi.mocked(api.listSerials)
      .mockResolvedValueOnce({ items: [unit()], nextCursor: "next" })
      .mockResolvedValueOnce({
        items: [unit({ id: "44444444-4444-4444-a444-444444444442", serialNumber: "F91W-0002" })],
        nextCursor: null,
      });
    const user = userEvent.setup();
    renderScreen();
    await choose(user, "Casio F-91W", "CASIO-F91W · Unidad");

    await user.click(await screen.findByRole("button", { name: "Ver más unidades" }));

    expect(await screen.findByText("F91W-0002")).toBeTruthy();
    expect(screen.getByText("F91W-0001")).toBeTruthy();
  });
});

describe("RF-INV-05 · se llega a un lote por su identificador (WP-E06)", () => {
  it("un identificador válido abre el lote", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.type(await screen.findByLabelText("Identificador del lote"), ` ${LOT_ID} `);
    await user.click(screen.getByRole("button", { name: "Ver lote" }));

    await waitFor(() =>
      expect(screen.getByTestId("where").textContent).toBe(`/inventario/lotes/${LOT_ID}`),
    );
  });

  it("un texto que no es un identificador se rechaza con role=alert y no navega", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.type(await screen.findByLabelText("Identificador del lote"), "DEV-LAYTON-01");
    await user.click(screen.getByRole("button", { name: "Ver lote" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Escribí el identificador completo del lote",
    );
    expect(screen.getByTestId("where").textContent).toBe("/inventario");
  });
});

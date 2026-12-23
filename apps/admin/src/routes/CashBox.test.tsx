// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { CashSessionDto, CashSessionSummaryDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import CashBox from "./CashBox";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    currentCashSession: vi.fn(),
    listCashSessions: vi.fn(),
    openCashSession: vi.fn(),
    recordCashMovement: vi.fn(),
    closeCashSession: vi.fn(),
    listMovementCategories: vi.fn(),
  },
}));

// WP-E10 (parte de caja) · RN-CAJ-01…04: abrir con el fondo, registrar entradas y salidas en
// guaraníes y dólares y cerrar con el arqueo. Cada acción lleva `Idempotency-Key`; la diferencia
// sin nota no se manda; quien solo lee no ve los formularios. docs/api-conventions.md §5.

const SESSION = "11111111-1111-4111-a111-111111111111";
const USER = "22222222-2222-4222-a222-222222222222";
const READ = ["accounting.cashbox:read"];
const WRITE = [...READ, "accounting.cashbox:write"];

const OPEN: CashSessionDto = {
  id: SESSION,
  status: "open",
  openingPyg: "100000",
  openingUsdMinor: "0",
  openedAt: "2026-12-08T12:00:00.000Z",
  openedBy: USER,
  expectedPyg: "150000",
  expectedUsdMinor: "19000",
  countedPyg: null,
  countedUsdMinor: null,
  differencePyg: null,
  differenceUsdMinor: null,
  closedAt: null,
  closedBy: null,
  closingNote: null,
  openingNote: null,
  openingFxRateToPyg: null,
  closingFxRateToPyg: null,
  movements: [
    {
      id: "33333333-3333-4333-a333-333333333333",
      direction: "in",
      currency: "USD",
      amountMinor: "19000",
      fxRateToPyg: "7300",
      amountPyg: "1387000",
      concept: "Venta en dólares",
      category: {
        id: "55555555-5555-4555-a555-555555555555",
        name: "Otro ingreso",
        code: "other_income",
      },
      createdAt: "2026-12-08T13:00:00.000Z",
      createdBy: USER,
    },
  ],
};

const CLOSED: CashSessionSummaryDto = {
  ...OPEN,
  id: "44444444-4444-4444-a444-444444444444",
  status: "closed",
  expectedPyg: "80000",
  expectedUsdMinor: "0",
  countedPyg: "75000",
  countedUsdMinor: "0",
  differencePyg: "-5000",
  differenceUsdMinor: "0",
  closedAt: "2026-12-07T22:00:00.000Z",
  closedBy: USER,
  closingNote: "Vuelto mal dado",
  movementCount: 2,
};

const EMPTY_BOOKS = { pyg: "0", usdMinor: "0" };

function renderScreen(
  permissions: readonly string[],
  session: CashSessionDto | null,
  bookCash = EMPTY_BOOKS,
) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Encargado", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  vi.mocked(api.currentCashSession).mockResolvedValue({ session, bookCash });
  vi.mocked(api.listCashSessions).mockResolvedValue({ items: [CLOSED], nextCursor: null });
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <CashBox />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
});

describe("RN-CAJ-01 · abrir la caja", () => {
  it("con la caja cerrada, abre con el fondo en las dos monedas y manda Idempotency-Key", async () => {
    const user = userEvent.setup();
    vi.mocked(api.openCashSession).mockResolvedValue(OPEN);
    renderScreen(WRITE, null, { pyg: "100000", usdMinor: "5025" });

    const form = await screen.findByRole("form", { name: "Abrir la caja" });
    await user.type(within(form).getByLabelText("Fondo inicial en guaraníes"), "100.000");
    await user.clear(within(form).getByLabelText("Fondo inicial en dólares"));
    await user.type(within(form).getByLabelText("Fondo inicial en dólares"), "50,25");
    await user.click(within(form).getByRole("button", { name: "Abrir la caja" }));

    await waitFor(() =>
      expect(api.openCashSession).toHaveBeenCalledWith(
        { openingPyg: "100000", openingUsdMinor: "5025" },
        expect.any(String),
      ),
    );
  });

  it("un fondo distinto del que dejó la caja exige nota y, en dólares, tipo de cambio", async () => {
    const user = userEvent.setup();
    vi.mocked(api.openCashSession).mockResolvedValue(OPEN);
    renderScreen(WRITE, null, { pyg: "100000", usdMinor: "0" });

    const form = await screen.findByRole("form", { name: "Abrir la caja" });
    await user.type(within(form).getByLabelText("Fondo inicial en guaraníes"), "90.000");
    await user.clear(within(form).getByLabelText("Fondo inicial en dólares"));
    await user.type(within(form).getByLabelText("Fondo inicial en dólares"), "10");
    await user.click(within(form).getByRole("button", { name: "Abrir la caja" }));
    expect(api.openCashSession).not.toHaveBeenCalled();

    await user.type(
      within(form).getByLabelText("Nota de apertura (obligatoria si no coincide)"),
      "Cambio chico",
    );
    await user.type(
      within(form).getByLabelText("Tipo de cambio de la diferencia (Gs. por dólar)"),
      "7.300",
    );
    await user.click(within(form).getByRole("button", { name: "Abrir la caja" }));

    await waitFor(() =>
      expect(api.openCashSession).toHaveBeenCalledWith(
        {
          openingPyg: "90000",
          openingUsdMinor: "1000",
          note: "Cambio chico",
          fxRateToPyg: "7300",
        },
        expect.any(String),
      ),
    );
  });

  it("no anuncia faltante ni pide nota o cambio hasta que se escriben los dos importes", async () => {
    const user = userEvent.setup();
    renderScreen(WRITE, null, { pyg: "100000", usdMinor: "1000" });

    const form = await screen.findByRole("form", { name: "Abrir la caja" });
    const usd = within(form).getByLabelText<HTMLInputElement>("Fondo inicial en dólares");
    expect(usd.value).toBe("");
    await user.type(within(form).getByLabelText("Fondo inicial en guaraníes"), "90.000");
    expect(form.textContent).not.toContain("Diferencia:");
    expect(within(form).queryByLabelText(/Nota de apertura/)).toBeNull();
    expect(within(form).queryByLabelText(/Tipo de cambio/)).toBeNull();

    await user.type(usd, "5");
    expect(form.textContent).toContain("de faltante");
    expect(within(form).queryByLabelText(/Nota de apertura/)).not.toBeNull();
    expect(within(form).queryByLabelText(/Tipo de cambio/)).not.toBeNull();
  });

  it("un fondo que no es un importe no se manda", async () => {
    const user = userEvent.setup();
    renderScreen(WRITE, null);

    const form = await screen.findByRole("form", { name: "Abrir la caja" });
    await user.type(within(form).getByLabelText("Fondo inicial en guaraníes"), "cien");
    await user.click(within(form).getByRole("button", { name: "Abrir la caja" }));

    expect((await within(form).findByRole("alert")).textContent).toContain(
      "Escribí el fondo en guaraníes",
    );
    expect(api.openCashSession).not.toHaveBeenCalled();
  });

  it("quien solo lee ve la caja cerrada y el historial, sin formulario para abrirla", async () => {
    renderScreen(READ, null);

    expect(await screen.findByText(/Tu rol puede verla, no abrirla/)).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Abrir la caja" })).toBeNull();
    const history = await screen.findByRole("table", { name: "Arqueos anteriores" });
    expect(history.textContent).toContain("Gs. 5.000 de faltante");
    expect(history.textContent).toContain("Vuelto mal dado");
  });
});

describe("RN-CAJ-02 · RN-CAJ-03 · la caja abierta y sus movimientos", () => {
  it("muestra el fondo, el esperado por moneda y los movimientos con su tipo de cambio", async () => {
    renderScreen(WRITE, OPEN);

    expect(await screen.findByRole("heading", { name: "Caja abierta" })).toBeTruthy();
    expect(screen.getAllByText("Gs. 150.000").length).toBeGreaterThan(0);
    expect(screen.getAllByText("USD 190,00").length).toBeGreaterThan(0);
    const table = screen.getByRole("table", { name: "Movimientos de la caja abierta" });
    expect(table.textContent).toContain("Entrada");
    expect(table.textContent).toContain("7.300");
    expect(table.textContent).toContain("Gs. 1.387.000");
  });

  it("registra una salida en dólares con el tipo de cambio y el concepto", async () => {
    const user = userEvent.setup();
    vi.mocked(api.recordCashMovement).mockResolvedValue(OPEN);
    renderScreen(WRITE, OPEN);

    const form = await screen.findByRole("form", { name: "Registrar un movimiento" });
    await user.click(within(form).getByRole("radio", { name: "Salida" }));
    await user.click(within(form).getByRole("radio", { name: "Dólares" }));
    await user.type(within(form).getByLabelText("Importe (USD)"), "20");
    await user.type(within(form).getByLabelText("Tipo de cambio (Gs. por dólar)"), "7.310,5");
    await user.type(within(form).getByLabelText("Concepto"), "Pago de flete");
    await user.click(within(form).getByRole("button", { name: "Registrar el movimiento" }));

    await waitFor(() =>
      expect(api.recordCashMovement).toHaveBeenCalledWith(
        {
          sessionId: SESSION,
          direction: "out",
          currency: "USD",
          amountMinor: "2000",
          fxRateToPyg: "7310.5",
          concept: "Pago de flete",
        },
        expect.any(String),
      ),
    );
  });

  it("RN-TES-08 · manda la categoría elegida y la olvida al cambiar el sentido", async () => {
    const user = userEvent.setup();
    const services = {
      id: "66666666-6666-4666-a666-666666666666",
      name: "Servicios",
      direction: "out" as const,
      code: "services" as const,
      isProtected: false,
      isActive: true,
    };
    vi.mocked(api.listMovementCategories).mockResolvedValue({ items: [services] });
    vi.mocked(api.recordCashMovement).mockResolvedValue(OPEN);
    renderScreen([...WRITE, "accounting.account:read"], OPEN);

    const form = await screen.findByRole("form", { name: "Registrar un movimiento" });
    await user.click(within(form).getByRole("radio", { name: "Salida" }));
    await within(form).findByRole("option", { name: "Servicios" });
    await user.selectOptions(within(form).getByLabelText("Categoría"), services.id);
    await user.click(within(form).getByRole("radio", { name: "Entrada" }));
    await user.click(within(form).getByRole("radio", { name: "Salida" }));
    expect(within(form).getByLabelText<HTMLSelectElement>("Categoría").value).toBe("");

    await user.selectOptions(within(form).getByLabelText("Categoría"), services.id);
    await user.type(within(form).getByLabelText("Importe (Gs.)"), "20.000");
    await user.type(within(form).getByLabelText("Concepto"), "Luz");
    await user.click(within(form).getByRole("button", { name: "Registrar el movimiento" }));

    await waitFor(() =>
      expect(api.recordCashMovement).toHaveBeenCalledWith(
        expect.objectContaining({ direction: "out", categoryId: services.id }),
        expect.any(String),
      ),
    );
  });

  it("en dólares sin tipo de cambio, o sin concepto, no se manda", async () => {
    const user = userEvent.setup();
    renderScreen(WRITE, OPEN);

    const form = await screen.findByRole("form", { name: "Registrar un movimiento" });
    await user.click(within(form).getByRole("radio", { name: "Dólares" }));
    await user.type(within(form).getByLabelText("Importe (USD)"), "20");
    await user.click(within(form).getByRole("button", { name: "Registrar el movimiento" }));

    expect(await within(form).findByText(/Escribí el tipo de cambio/)).toBeTruthy();
    expect(within(form).getByText(/Escribí el concepto/)).toBeTruthy();
    expect(api.recordCashMovement).not.toHaveBeenCalled();
  });

  it("un tipo de cambio de siete cifras dice por qué no se manda: el botón no queda mudo", async () => {
    const user = userEvent.setup();
    renderScreen(WRITE, OPEN);

    const form = await screen.findByRole("form", { name: "Registrar un movimiento" });
    await user.click(within(form).getByRole("radio", { name: "Dólares" }));
    await user.type(within(form).getByLabelText("Importe (USD)"), "20");
    await user.type(within(form).getByLabelText("Tipo de cambio (Gs. por dólar)"), "7.300.000");
    await user.type(within(form).getByLabelText("Concepto"), "Cambio mal tipeado");
    await user.click(within(form).getByRole("button", { name: "Registrar el movimiento" }));

    expect(await within(form).findByText(/menor que Gs\. 1\.000\.000 por dólar/)).toBeTruthy();
    expect(api.recordCashMovement).not.toHaveBeenCalled();
  });

  it("un importe de quince cifras dice que es demasiado grande, no que falta uno mayor a cero", async () => {
    const user = userEvent.setup();
    renderScreen(WRITE, OPEN);

    const form = await screen.findByRole("form", { name: "Registrar un movimiento" });
    await user.type(within(form).getByLabelText("Importe (Gs.)"), "100000000000000");
    await user.type(within(form).getByLabelText("Concepto"), "Dedazo");
    await user.click(within(form).getByRole("button", { name: "Registrar el movimiento" }));

    expect(await within(form).findByText(/demasiado grande/)).toBeTruthy();
    expect(within(form).queryByText(/mayor a cero/)).toBeNull();
    expect(api.recordCashMovement).not.toHaveBeenCalled();
  });

  it("una salida mayor que el efectivo muestra el mensaje de la API y relee la caja", async () => {
    const user = userEvent.setup();
    vi.mocked(api.recordCashMovement).mockRejectedValue(
      Object.assign(new Error("La salida es mayor que el efectivo que hay en la caja."), {
        data: { appCode: "CONFLICT_INSUFFICIENT_CASH" },
      }),
    );
    renderScreen(WRITE, OPEN);

    const form = await screen.findByRole("form", { name: "Registrar un movimiento" });
    await user.click(within(form).getByRole("radio", { name: "Salida" }));
    await user.type(within(form).getByLabelText("Importe (Gs.)"), "999.999");
    await user.type(within(form).getByLabelText("Concepto"), "Retiro");
    await user.click(within(form).getByRole("button", { name: "Registrar el movimiento" }));

    expect((await within(form).findByRole("alert")).textContent).toContain("mayor que el efectivo");
    await waitFor(() => expect(api.currentCashSession).toHaveBeenCalledTimes(2));
  });

  it("quien solo lee ve la caja abierta, sin formularios", async () => {
    renderScreen(READ, OPEN);

    expect(await screen.findByRole("heading", { name: "Caja abierta" })).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Registrar un movimiento" })).toBeNull();
    expect(screen.queryByRole("form", { name: "Cerrar la caja con el arqueo" })).toBeNull();
  });
});

describe("RN-CAJ-04 · el arqueo", () => {
  it("si no cuadra, muestra la diferencia y exige la nota antes de mandar", async () => {
    const user = userEvent.setup();
    vi.mocked(api.closeCashSession).mockResolvedValue({ ...OPEN, status: "closed" });
    renderScreen(WRITE, OPEN);

    const form = await screen.findByRole("form", { name: "Cerrar la caja con el arqueo" });
    await user.type(within(form).getByLabelText("Contado en guaraníes"), "145.000");
    await user.type(within(form).getByLabelText("Contado en dólares"), "190");
    expect(within(form).getByText(/Gs\. 5\.000 de faltante en guaraníes/)).toBeTruthy();
    await user.click(within(form).getByRole("button", { name: "Cerrar la caja" }));

    expect(await within(form).findByText(/explicá la diferencia/)).toBeTruthy();
    expect(api.closeCashSession).not.toHaveBeenCalled();

    await user.type(within(form).getByLabelText(/Nota del arqueo/), "Vuelto mal dado");
    await user.click(within(form).getByRole("button", { name: "Cerrar la caja" }));

    await waitFor(() =>
      expect(api.closeCashSession).toHaveBeenCalledWith(
        {
          sessionId: SESSION,
          countedPyg: "145000",
          countedUsdMinor: "19000",
          note: "Vuelto mal dado",
        },
        expect.any(String),
      ),
    );
  });

  it("una diferencia en dólares pide además el tipo de cambio", async () => {
    const user = userEvent.setup();
    vi.mocked(api.closeCashSession).mockResolvedValue({ ...OPEN, status: "closed" });
    renderScreen(WRITE, OPEN);

    const form = await screen.findByRole("form", { name: "Cerrar la caja con el arqueo" });
    await user.type(within(form).getByLabelText("Contado en guaraníes"), "150.000");
    await user.type(within(form).getByLabelText("Contado en dólares"), "180");
    await user.type(within(form).getByLabelText(/Nota del arqueo/), "Faltan dólares");
    await user.click(within(form).getByRole("button", { name: "Cerrar la caja" }));
    expect(await within(form).findByText(/Escribí el tipo de cambio/)).toBeTruthy();
    expect(api.closeCashSession).not.toHaveBeenCalled();

    await user.type(
      within(form).getByLabelText("Tipo de cambio de la diferencia (Gs. por dólar)"),
      "7.300",
    );
    await user.click(within(form).getByRole("button", { name: "Cerrar la caja" }));

    await waitFor(() =>
      expect(api.closeCashSession).toHaveBeenCalledWith(
        {
          sessionId: SESSION,
          countedPyg: "150000",
          countedUsdMinor: "18000",
          note: "Faltan dólares",
          fxRateToPyg: "7300",
        },
        expect.any(String),
      ),
    );
  });

  it("si cuadra, cierra sin nota; reintentar tras un error usa la MISMA clave", async () => {
    const user = userEvent.setup();
    vi.mocked(api.closeCashSession)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ ...OPEN, status: "closed" });
    renderScreen(WRITE, OPEN);

    const form = await screen.findByRole("form", { name: "Cerrar la caja con el arqueo" });
    await user.type(within(form).getByLabelText("Contado en guaraníes"), "150.000");
    await user.type(within(form).getByLabelText("Contado en dólares"), "190,00");
    expect(
      within(form).getByText(/sin diferencia en guaraníes; sin diferencia en dólares/),
    ).toBeTruthy();
    await user.click(within(form).getByRole("button", { name: "Cerrar la caja" }));
    expect((await within(form).findByRole("alert")).textContent).toContain(
      "No se pudo cerrar la caja",
    );
    await user.click(within(form).getByRole("button", { name: "Cerrar la caja" }));

    await waitFor(() => expect(api.closeCashSession).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(api.closeCashSession).mock.calls;
    expect(first![0]).toEqual({
      sessionId: SESSION,
      countedPyg: "150000",
      countedUsdMinor: "19000",
      note: null,
    });
    expect(second![1]).toBe(first![1]);
  });
});

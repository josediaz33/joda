// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, configure, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { SourcingScenarioDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Sourcing from "./Sourcing";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listSourcingScenarios: vi.fn(),
    createSourcingScenario: vi.fn(),
    convertSourcingScenario: vi.fn(),
    listSuppliers: vi.fn(),
  },
}));

configure({ asyncUtilTimeout: 8_000 });

Element.prototype.scrollIntoView = () => {};

function renderSourcing(
  permissions: readonly string[] = ["market.sourcing:read", "market.sourcing:write"],
) {
  vi.mocked(api.current).mockResolvedValue({
    profile: {
      id: "22222222-2222-4222-a222-222222222222",
      email: "gerencia@jodaparfums.com",
      fullName: "Gerencia",
      mfaStatus: "satisfied",
    },
    permissions: [...permissions],
  } as unknown as Awaited<ReturnType<typeof api.current>>);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Sourcing />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.listSourcingScenarios).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(api.current).mockResolvedValue({
    profile: {
      id: "22222222-2222-4222-a222-222222222222",
      email: "deposito@jodaparfums.com",
      fullName: "Depósito",
      mfaStatus: "satisfied",
    },
    permissions: ["market.sourcing:read", "market.sourcing:write"],
  } as unknown as Awaited<ReturnType<typeof api.current>>);
});
afterEach(cleanup);

const VARIANT_ID = "11111111-1111-4111-a111-111111111111";

/** Llena la única línea con el ejemplo verificado de docs/domain-rules.md RN-SRC-01/02. */
async function fillWorkedExample(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByLabelText("Id de variante"));
  await user.paste(VARIANT_ID);
  await user.clear(screen.getByLabelText("Flete total"));
  await user.type(screen.getByLabelText("Flete total"), "2000");
  await user.clear(screen.getByLabelText("Arancel (%, ad valorem)"));
  await user.type(screen.getByLabelText("Arancel (%, ad valorem)"), "10");
  await user.clear(screen.getByLabelText("Precio proveedor (centavos)"));
  await user.type(screen.getByLabelText("Precio proveedor (centavos)"), "30000");
  await user.clear(screen.getByLabelText("FX asumido (tipo de cambio)"));
  await user.type(screen.getByLabelText("FX asumido (tipo de cambio)"), "7300");
  await user.clear(screen.getByLabelText("Precio de venta (Gs.) proyectado"));
  await user.type(screen.getByLabelText("Precio de venta (Gs.) proyectado"), "3500000");
}

describe("RN-SRC-01/02 · WP-C16, vista previa de sourcing calculada en el cliente", () => {
  it("reloj importado: USD 300 + flete USD 20 + arancel 10%, fx 7.300 → costo puesto Gs. 2.555.000, ganancia Gs. 626.818 (19,7% auxiliar)", async () => {
    const user = userEvent.setup();
    renderSourcing();

    await fillWorkedExample(user);

    expect(await screen.findByText("Gs. 2.555.000")).toBeTruthy();
    expect(await screen.findByText("Gs. 626.818")).toBeTruthy();
    expect(await screen.findByText("19,7%")).toBeTruthy();
  });

  // Los cuatro campos de texto numérico (segunda revisión cruzada): si
  // alguno vuelve a arrancar en "0", un click y un type dan "03500000".
  // Sin user.clear(): el campo tiene que arrancar vacío, porque a diferencia
  // de un <input type="number"> un type="text" no sanitiza ceros a la
  // izquierda solo. Cada campo se probó revirtiendo su valor inicial a "0".
  it.each([
    ["Precio proveedor (centavos)", undefined],
    ["Precio de venta (Gs.) proyectado", undefined],
    ["Flete total", undefined],
    ["Flete manual (centavos)", "manual"],
  ] as const)(
    "escribir sobre «%s» sin borrar primero no antepone un cero: un click y un type de '3500000' da '3500000', no '03500000'",
    async (label, freightMethod) => {
      const user = userEvent.setup();
      renderSourcing();

      if (freightMethod) {
        // El campo de flete manual solo se dibuja con ese método de prorrateo.
        await user.selectOptions(screen.getByLabelText("Método de prorrateo"), freightMethod);
      }
      await user.click(screen.getByLabelText("Id de variante"));
      await user.paste(VARIANT_ID);
      await user.click(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), "3500000");

      expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe("3500000");
    },
  );

  it("RF-SRC-05 · sin los permisos de compras no se ofrece convertir; con ellos, solo tras guardar", async () => {
    renderSourcing();
    await screen.findByRole("button", { name: "Guardar escenario" });
    expect(screen.queryByRole("button", { name: "Convertir en orden de compra" })).toBeNull();
    cleanup();

    renderSourcing(CONVERTER);
    const convert = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Convertir en orden de compra",
    });
    expect(convert.disabled).toBe(true);
    expect(document.body.textContent).not.toMatch(/WP-C16b/);
  });
});

describe("RN-SRC-03 · alerta de margen bajo umbral configurable", () => {
  it("con el umbral por defecto (25%) un margen de 19,7% se marca con la alerta", async () => {
    const user = userEvent.setup();
    renderSourcing();

    await fillWorkedExample(user);

    expect(await screen.findByText("19,7%")).toBeTruthy();
    expect(screen.getByText((text) => text.includes("⚠"))).toBeTruthy();
  });

  it("subir el umbral por debajo del margen (15%) retira la alerta — es un parámetro, no una constante", async () => {
    const user = userEvent.setup();
    renderSourcing();

    await fillWorkedExample(user);
    await user.clear(screen.getByLabelText("Umbral de margen (%)"));
    await user.type(screen.getByLabelText("Umbral de margen (%)"), "15");

    expect(await screen.findByText("19,7%")).toBeTruthy();
    expect(screen.queryByText((text) => text.includes("⚠"))).toBeNull();
  });
});

// RN-SRC-01 (moneda extranjera, cantidad entera para 'unit' — ADR-009) y
// RN-SRC-02 (precio proyectado positivo): la UI valida estas reglas ANTES
// de llamar al dominio, para que una entrada legítima por acción del
// usuario (el valor por defecto de una línea nueva, un fat-finger de
// moneda o decimales) dé un mensaje de validación, no la excepción técnica
// del dominio (.claude/rules/domain.md: "si el usuario puede provocarlo
// con una acción legítima, es Result"). Hallazgo de la revisión cruzada de
// WP-C16, §1/§2.
describe("RN-SRC-01/02 · validaciones de negocio que el contrato no expresa, hechas antes de llegar al dominio", () => {
  it("al abrir, sin ningún dato ingresado, no muestra ningún error", async () => {
    renderSourcing();

    expect(await screen.findByRole("button", { name: "Agregar línea" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("un precio de venta en 0 (el valor por defecto de una línea nueva) da un mensaje de validación, no la excepción técnica del dominio", async () => {
    const user = userEvent.setup();
    renderSourcing();

    await user.click(screen.getByLabelText("Id de variante"));
    await user.paste(VARIANT_ID);

    expect(
      await screen.findByText("Línea 1: el precio de venta proyectado tiene que ser mayor a cero."),
    ).toBeTruthy();
    expect(
      screen.queryByText(/InvalidSourcingInputError|requiere un projectedPricePyg/),
    ).toBeNull();
  });

  it("el selector de moneda no ofrece PYG — procurement/landedCost.ts no convierte un componente que ya está en PYG", async () => {
    renderSourcing();

    const [currencySelect] = screen.getAllByLabelText("Moneda");
    const options = Array.from(currencySelect!.querySelectorAll("option")).map(
      (option) => option.textContent,
    );
    expect(options).toEqual(["USD", "BRL", "ARS"]);
  });

  it("el flete en una moneda distinta a la de la línea da un mensaje de validación, no CurrencyMismatchError", async () => {
    const user = userEvent.setup();
    renderSourcing();

    await fillWorkedExample(user);
    await user.selectOptions(screen.getByLabelText("Moneda del flete"), "BRL");

    expect(
      await screen.findByText(
        "El flete y todas las líneas tienen que estar en la misma moneda — procurement/landedCost.ts no convierte entre monedas extranjeras.",
      ),
    ).toBeTruthy();
  });

  it("una cantidad fraccionaria en 'unidad' da un mensaje de validación, no la excepción de Quantity.units", async () => {
    const user = userEvent.setup();
    renderSourcing();

    await fillWorkedExample(user);
    await user.clear(screen.getByLabelText("Cantidad"));
    await user.type(screen.getByLabelText("Cantidad"), "1.5");

    expect(
      await screen.findByText("Línea 1: una cantidad en unidades tiene que ser un entero."),
    ).toBeTruthy();
  });
});

describe("RF-SRC-02 · comparación línea por línea de la misma variante", () => {
  it("dos líneas con la misma variante: la de mayor ganancia absoluta se marca como mejor opción (RN-SRC-04)", async () => {
    const user = userEvent.setup();
    renderSourcing();

    await fillWorkedExample(user);

    await user.click(screen.getByRole("button", { name: "Agregar línea" }));
    const variantIds = screen.getAllByLabelText("Id de variante");
    await user.click(variantIds[1]!);
    await user.paste(VARIANT_ID);
    const providerPrices = screen.getAllByLabelText("Precio proveedor (centavos)");
    await user.clear(providerPrices[1]!);
    await user.type(providerPrices[1]!, "20000"); // proveedor más barato: USD 200
    const salePrices = screen.getAllByLabelText("Precio de venta (Gs.) proyectado");
    await user.clear(salePrices[1]!);
    await user.type(salePrices[1]!, "3500000");
    const fxInputs = screen.getAllByLabelText("FX asumido (tipo de cambio)");
    await user.clear(fxInputs[1]!);
    await user.type(fxInputs[1]!, "7300");

    // La marca cae en la fila de la segunda línea (proveedor más barato, mismo
    // precio de venta, por lo tanto mayor ganancia), no en la primera.
    const badges = await screen.findAllByText("Mejor opción");
    expect(badges).toHaveLength(1);
    const row = badges[0]!.closest("tr")!;
    expect(
      (within(row).getByLabelText("Precio proveedor (centavos)") as HTMLInputElement).value,
    ).toBe("20000");
  });
});

const SCENARIO_ID = "33333333-3333-4333-a333-333333333333";
const SUPPLIER_ID = "55555555-5555-4555-a555-555555555555";
const CONVERTER = [
  "market.sourcing:read",
  "market.sourcing:write",
  "market.purchase_order:read",
  "market.purchase_order:write",
  "market.supplier:read",
];

function savedScenario(overrides: Partial<SourcingScenarioDto> = {}): SourcingScenarioDto {
  return {
    id: SCENARIO_ID,
    name: "Reloj importado",
    assumptions: {
      freightTotalMinor: "2000",
      freightCurrency: "USD",
      freightMethod: "by_value",
      tariffRate: 0.1,
    },
    convertedToPurchaseOrderId: null,
    createdBy: "22222222-2222-4222-a222-222222222222",
    createdAt: "2026-12-01T12:00:00.000Z",
    lines: [
      {
        id: "77777777-7777-4777-a777-777777777777",
        scenarioId: SCENARIO_ID,
        supplierId: null,
        variantId: VARIANT_ID,
        variantLabel: null,
        qty: "1",
        unitPriceMinor: "30000",
        currency: "USD",
        fxAssumed: "7300",
        leadTimeDays: null,
        projectedLandedPyg: "2555000",
        projectedPricePyg: "3500000",
        projectedMarginPct: "19.700",
      },
    ],
    ...overrides,
  };
}

function apiError(appCode: string, message: string) {
  return Object.assign(new Error(message), { data: { appCode } });
}

describe("RF-SRC-01/05 · WP-C16d: guardar y convertir contra la API (WP-E09)", () => {
  beforeEach(() => {
    vi.mocked(api.listSourcingScenarios).mockResolvedValue({ items: [], nextCursor: null });
    vi.mocked(api.createSourcingScenario).mockResolvedValue(savedScenario());
    vi.mocked(api.listSuppliers).mockResolvedValue({
      items: [
        {
          id: SUPPLIER_ID,
          code: "SUP-1",
          name: "Distribuidora Oriente",
          country: "AE",
          defaultCurrency: "USD",
          paymentTermsDays: 30,
          leadTimeDays: 21,
          isActive: true,
          notes: null,
          createdAt: "2026-12-01T12:00:00.000Z",
          updatedAt: "2026-12-01T12:00:00.000Z",
        },
      ],
      nextCursor: null,
    });
  });

  it("«Guardar» manda el escenario validado con createSourcingScenarioInput", async () => {
    const user = userEvent.setup();
    renderSourcing();

    await fillWorkedExample(user);
    await user.type(screen.getByLabelText("Nombre del escenario"), "Reloj importado");
    await user.click(screen.getByRole("button", { name: "Guardar escenario" }));

    await waitFor(() =>
      expect(api.createSourcingScenario).toHaveBeenCalledWith({
        name: "Reloj importado",
        assumptions: {
          freightTotalMinor: "2000",
          freightCurrency: "USD",
          freightMethod: "by_value",
          tariffRate: 0.1,
        },
        lines: [
          {
            variantId: VARIANT_ID,
            qty: "1",
            unitPriceMinor: "30000",
            currency: "USD",
            fxAssumed: "7300",
            vatRate: "iva_10",
            projectedPricePyg: "3500000",
          },
        ],
      }),
    );
    expect((await screen.findByRole("status")).textContent).toMatch(/Escenario guardado/);
  });

  it("sin nombre no guarda y lo pide", async () => {
    const user = userEvent.setup();
    renderSourcing();

    await fillWorkedExample(user);
    await user.click(screen.getByRole("button", { name: "Guardar escenario" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/Poné un nombre/);
    expect(api.createSourcingScenario).not.toHaveBeenCalled();
  });

  it("guardado, «Convertir» crea la orden con Idempotency-Key y la reutiliza al reintentar", async () => {
    const user = userEvent.setup();
    vi.mocked(api.convertSourcingScenario)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ purchaseOrderId: "44444444-4444-4444-a444-444444444444" });
    renderSourcing(CONVERTER);

    await fillWorkedExample(user);
    await user.type(screen.getByLabelText("Nombre del escenario"), "Reloj importado");
    await user.click(screen.getByRole("button", { name: "Guardar escenario" }));
    const convert = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Convertir en orden de compra",
    });
    await waitFor(() => expect(convert.disabled).toBe(false));
    await user.click(convert);

    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: "Distribuidora Oriente (SUP-1)" });
    await user.selectOptions(within(dialog).getByLabelText("Proveedor"), SUPPLIER_ID);
    await user.type(within(dialog).getByLabelText("Código de la orden"), "OC-0100");
    await user.click(within(dialog).getByRole("button", { name: "Crear orden de compra" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/reintentá desde acá/);
    await user.click(within(dialog).getByRole("button", { name: "Crear orden de compra" }));

    await waitFor(() => expect(api.convertSourcingScenario).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(api.convertSourcingScenario).mock.calls;
    expect(first![0]).toEqual({
      scenarioId: SCENARIO_ID,
      supplierId: SUPPLIER_ID,
      code: "OC-0100",
    });
    expect(second![1]).toBe(first![1]);
    expect(await screen.findByText(/Orden de compra creada en borrador/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver la orden" })).toBeTruthy();
  });

  it.each([
    ["CONFLICT_SCENARIO_SUPPLIER_MISMATCH", /otro proveedor/],
    ["CONFLICT_SCENARIO_ALREADY_CONVERTED", /ya se convirtió/],
  ])("un %s al convertir se explica en español", async (code, expected) => {
    const user = userEvent.setup();
    vi.mocked(api.listSourcingScenarios).mockResolvedValue({
      items: [savedScenario()],
      nextCursor: null,
    });
    vi.mocked(api.convertSourcingScenario).mockRejectedValue(apiError(code, "Mensaje técnico."));
    renderSourcing(CONVERTER);

    await user.click(await screen.findByRole("button", { name: "Convertir en orden" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: "Distribuidora Oriente (SUP-1)" });
    await user.selectOptions(within(dialog).getByLabelText("Proveedor"), SUPPLIER_ID);
    await user.type(within(dialog).getByLabelText("Código de la orden"), "OC-0101");
    await user.click(within(dialog).getByRole("button", { name: "Crear orden de compra" }));

    expect((await within(dialog).findByRole("alert")).textContent).toMatch(expected);
  });

  it("un escenario con alternativas A y B pide elegir cuál convertir", async () => {
    const user = userEvent.setup();
    const base = savedScenario();
    vi.mocked(api.listSourcingScenarios).mockResolvedValue({
      items: [
        savedScenario({
          lines: [
            { ...base.lines[0]!, variantLabel: "A" },
            { ...base.lines[0]!, id: "77777777-7777-4777-a777-777777777778", variantLabel: "B" },
          ],
        }),
      ],
      nextCursor: null,
    });
    renderSourcing(CONVERTER);

    await user.click(await screen.findByRole("button", { name: "Convertir en orden" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Crear orden de compra" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/Elegí qué alternativa/);
    expect(api.convertSourcingScenario).not.toHaveBeenCalled();
  });

  it("la lista muestra la proyección guardada por el servidor y el escenario convertido no ofrece convertir", async () => {
    const user = userEvent.setup();
    vi.mocked(api.listSourcingScenarios).mockResolvedValue({
      items: [
        savedScenario({ convertedToPurchaseOrderId: "44444444-4444-4444-a444-444444444444" }),
      ],
      nextCursor: null,
    });
    renderSourcing(CONVERTER);

    await user.click(await screen.findByRole("button", { name: "Reloj importado" }));
    const table = await screen.findByRole("table", { name: /proyección guardada/ });
    expect(within(table).getByText("Gs. 2.555.000")).toBeTruthy();
    expect(within(table).getByText("19,7%")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Convertir en orden" })).toBeNull();
    expect(screen.getByRole("link", { name: "en orden" })).toBeTruthy();
  });
});

describe("docs/api-conventions.md §5 · claves de idempotencia y resultados inciertos en sourcing (WP-E09)", () => {
  beforeEach(() => {
    vi.mocked(api.listSourcingScenarios).mockResolvedValue({
      items: [savedScenario()],
      nextCursor: null,
    });
    vi.mocked(api.listSuppliers).mockResolvedValue({
      items: [
        {
          id: SUPPLIER_ID,
          code: "SUP-1",
          name: "Distribuidora Oriente",
          country: "AE",
          defaultCurrency: "USD",
          paymentTermsDays: 30,
          leadTimeDays: 21,
          isActive: true,
          notes: null,
          createdAt: "2026-12-01T12:00:00.000Z",
          updatedAt: "2026-12-01T12:00:00.000Z",
        },
      ],
      nextCursor: null,
    });
  });

  it("cambiar el cuerpo después de un error incierto genera una clave nueva: es otra operación", async () => {
    const user = userEvent.setup();
    vi.mocked(api.convertSourcingScenario)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ purchaseOrderId: "44444444-4444-4444-a444-444444444444" });
    renderSourcing(CONVERTER);

    await user.click(await screen.findByRole("button", { name: "Convertir en orden" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: "Distribuidora Oriente (SUP-1)" });
    await user.selectOptions(within(dialog).getByLabelText("Proveedor"), SUPPLIER_ID);
    await user.type(within(dialog).getByLabelText("Código de la orden"), "OC-0200");
    await user.click(within(dialog).getByRole("button", { name: "Crear orden de compra" }));
    await within(dialog).findByRole("alert");
    await user.type(within(dialog).getByLabelText("Código de la orden"), "B");
    await user.click(within(dialog).getByRole("button", { name: "Crear orden de compra" }));

    await waitFor(() => expect(api.convertSourcingScenario).toHaveBeenCalledTimes(2));
    const [first, second] = vi.mocked(api.convertSourcingScenario).mock.calls;
    expect(second![0]).toMatchObject({ code: "OC-0200B" });
    expect(second![1]).not.toBe(first![1]);
  });

  it("si guardar falla sin saber si llegó, relee los guardados y avisa que puede estar guardado", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createSourcingScenario).mockRejectedValue(new TypeError("Failed to fetch"));
    renderSourcing();

    await fillWorkedExample(user);
    await user.type(screen.getByLabelText("Nombre del escenario"), "Reloj importado");
    const before = vi.mocked(api.listSourcingScenarios).mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Guardar escenario" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/puede que sí/);
    await waitFor(() =>
      expect(vi.mocked(api.listSourcingScenarios).mock.calls.length).toBeGreaterThan(before),
    );
  });
});

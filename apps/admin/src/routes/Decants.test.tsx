// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AdminDecantWorkOrder, DecantQueueGroup, ExecuteDecantOutput } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import Decants from "./Decants";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listDecantQueue: vi.fn(),
    startDecantOrder: vi.fn(),
    executeDecantOrder: vi.fn(),
  },
}));

Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

// WP-E07 · docs/domain-rules.md RN-FRA-01…05 y RN-EST-03; docs/frontend-spec.md §8.6 (la
// cola agrupada por frasco; merma real obligatoria y sin precarga); docs/security-spec.md
// §2.1 (inventory.stock:read ve la cola, inventory.decant:execute la opera).

const LAYTON_LOT = "11111111-1111-4111-a111-111111111111";
const AVENTUS_LOT = "11111111-1111-4111-a111-111111111112";
const VARIANT = "22222222-2222-4222-a222-222222222222";
const SALE = "33333333-3333-4333-a333-333333333333";

const ORDER_A = "aaaaaaaa-0000-4000-a000-000000000001";
const ORDER_B = "bbbbbbbb-0000-4000-a000-000000000002";
const ORDER_C = "cccccccc-0000-4000-a000-000000000003";
const ORDER_D = "dddddddd-0000-4000-a000-000000000004";

function order(overrides: Partial<AdminDecantWorkOrder> & { id: string }): AdminDecantWorkOrder {
  return {
    saleOrderId: SALE,
    sourceLotId: LAYTON_LOT,
    targetVariantId: VARIANT,
    qtyUnits: 1,
    mlPerUnit: 10,
    mlExpected: 10,
    wasteExpected: 0.2,
    wasteActual: null,
    status: "pending",
    executedBy: null,
    executedAt: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    createdBy: null,
    ...overrides,
    // El cast evita que una clave nueva y obligatoria del contrato (p. ej. `saleOrderLineId`, WP-C19)
    // rompa el tipo de un dato de prueba que esta pantalla no lee.
  } as AdminDecantWorkOrder;
}

function group(
  overrides: Partial<DecantQueueGroup> & Pick<DecantQueueGroup, "orders">,
): DecantQueueGroup {
  return {
    sourceLotId: LAYTON_LOT,
    sourceLotCode: "LAYTON-FRASCO-1",
    openedAt: "2026-09-20T12:00:00.000Z",
    onHandMl: 125,
    committedMl: 30.6,
    ...overrides,
  };
}

const pendingA = order({ id: ORDER_A, qtyUnits: 2, mlPerUnit: 5, mlExpected: 10 });
const pendingB = order({ id: ORDER_B });
const pendingC = order({ id: ORDER_C, mlPerUnit: 30, mlExpected: 30, wasteExpected: 0.6 });
const running = order({ id: ORDER_D, status: "in_progress" });

const OPERATOR = ["inventory.stock:read", "inventory.decant:execute"] as const;

function renderQueue(permissions: readonly string[], groups: DecantQueueGroup[], failure?: Error) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { fullName: "Operador", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  if (failure) vi.mocked(api.listDecantQueue).mockRejectedValueOnce(failure);
  else vi.mocked(api.listDecantQueue).mockResolvedValue({ groups });
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Decants />
    </QueryClientProvider>,
  );
}

function executeResult(): ExecuteDecantOutput {
  return {
    order: { ...running, status: "done", wasteActual: 0.35 },
    movements: [{}, {}] as ExecuteDecantOutput["movements"],
    cogs: "131210",
    costBreakdown: { liquid: "119720", waste: "4190", supplies: "7300" },
    skippedOptionalComponentIds: [],
  };
}

function apiError(appCode: string, message: string, details?: Record<string, unknown>) {
  return Object.assign(new Error(message), { data: { appCode, details } });
}

beforeEach(() => {
  vi.mocked(api.startDecantOrder).mockResolvedValue({} as AdminDecantWorkOrder);
  vi.mocked(api.executeDecantOrder).mockResolvedValue(executeResult());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RF-FRA-06 · la cola se agrupa por frasco de origen (WP-E07)", () => {
  it("dibuja una sección por frasco con sus órdenes adentro", async () => {
    renderQueue(OPERATOR, [
      group({ orders: [pendingA, pendingB] }),
      group({
        sourceLotId: AVENTUS_LOT,
        sourceLotCode: "AVENTUS-FRASCO-1",
        orders: [pendingC],
      }),
    ]);

    const layton = await screen.findByRole("list", { name: "Órdenes del frasco LAYTON-FRASCO-1" });
    const aventus = screen.getByRole("list", { name: "Órdenes del frasco AVENTUS-FRASCO-1" });

    expect(within(layton).getAllByRole("listitem")).toHaveLength(2);
    expect(within(aventus).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Frasco LAYTON-FRASCO-1",
      "Frasco AVENTUS-FRASCO-1",
    ]);
  });

  it("resume los pedidos por tamaño de decant, del más chico al más grande", async () => {
    renderQueue(OPERATOR, [group({ orders: [pendingC, pendingB, pendingA] })]);

    expect(await screen.findByText(/Pedidos: 2 × 5 ml · 1 × 10 ml · 1 × 30 ml/)).toBeTruthy();
  });

  it("muestra lo que hay en el frasco, lo comprometido y lo disponible", async () => {
    renderQueue(OPERATOR, [group({ orders: [pendingA], onHandMl: 125, committedMl: 30.6 })]);

    const stats = (await screen.findByText("En el frasco")).closest("dl")!;

    expect(stats.textContent).toBe(
      "En el frasco125 mlComprometido por la cola30,6 mlDisponible94,4 ml",
    );
  });

  it("resta los mililitros sin arrastrar error de coma flotante (10,274 − 10 = 0,274)", async () => {
    renderQueue(OPERATOR, [group({ orders: [pendingA], onHandMl: 10.274, committedMl: 10 })]);

    expect(await screen.findByText("0,274 ml")).toBeTruthy();
  });

  it("avisa cuánto falta cuando la cola pide más de lo que hay en el frasco", async () => {
    renderQueue(OPERATOR, [group({ orders: [pendingA], onHandMl: 20, committedMl: 30.6 })]);

    expect(await screen.findByText("Faltan 10,6 ml")).toBeTruthy();
  });

  it("dice cuánto compromete cada orden y qué parte es merma esperada", async () => {
    renderQueue(OPERATOR, [group({ orders: [pendingB] })]);

    expect(
      await screen.findByText(/Compromete 10,2 ml \(incluye 0,2 ml de merma esperada\)/),
    ).toBeTruthy();
  });

  it("muestra el estado vacío cuando no hay órdenes", async () => {
    renderQueue(OPERATOR, []);

    expect(await screen.findByText("No hay órdenes de fraccionamiento pendientes.")).toBeTruthy();
  });

  it("avisa con role=alert y deja reintentar cuando la cola no se puede leer", async () => {
    const user = userEvent.setup();
    renderQueue(OPERATOR, [], new Error("sin red"));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "No se pudo consultar la cola de fraccionamiento.",
    );
    vi.mocked(api.listDecantQueue).mockResolvedValue({ groups: [] });
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("No hay órdenes de fraccionamiento pendientes.")).toBeTruthy();
  });
});

describe("RN-EST-03 · iniciar una orden o todas las del frasco (WP-E07)", () => {
  it("«Iniciar» llama a start con la orden elegida y el foco pasa a «Ejecutar»", async () => {
    const user = userEvent.setup();
    renderQueue(OPERATOR, [group({ orders: [pendingB] })]);
    await screen.findByRole("button", { name: "Iniciar orden #bbbbbbbb" });
    vi.mocked(api.listDecantQueue).mockResolvedValue({
      groups: [group({ orders: [{ ...pendingB, status: "in_progress" }] })],
    });

    await user.click(screen.getByRole("button", { name: "Iniciar orden #bbbbbbbb" }));

    expect(api.startDecantOrder).toHaveBeenCalledTimes(1);
    expect(api.startDecantOrder).toHaveBeenCalledWith({ workOrderId: ORDER_B });
    const execute = await screen.findByRole("button", { name: "Ejecutar orden #bbbbbbbb" });
    await waitFor(() => expect(document.activeElement).toBe(execute));
  });

  it("«Iniciar todas» inicia, una por una y en el orden de la cola, solo las pendientes del frasco", async () => {
    const user = userEvent.setup();
    renderQueue(OPERATOR, [group({ orders: [pendingA, running, pendingB, pendingC] })]);

    await user.click(
      await screen.findByRole("button", {
        name: "Iniciar todas las órdenes pendientes del frasco LAYTON-FRASCO-1",
      }),
    );

    await waitFor(() => expect(api.startDecantOrder).toHaveBeenCalledTimes(3));
    expect(vi.mocked(api.startDecantOrder).mock.calls).toEqual([
      [{ workOrderId: ORDER_A }],
      [{ workOrderId: ORDER_B }],
      [{ workOrderId: ORDER_C }],
    ]);
    expect(
      await screen.findByText("Se iniciaron las 3 órdenes del frasco LAYTON-FRASCO-1."),
    ).toBeTruthy();
  });

  it("«Iniciar todas» no se puede apretar si el frasco no tiene órdenes pendientes", async () => {
    renderQueue(OPERATOR, [group({ orders: [running] })]);

    const button = await screen.findByRole("button", {
      name: "Iniciar todas las órdenes pendientes del frasco LAYTON-FRASCO-1",
    });

    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("si una falla, las demás se inician, se dice cuál faltó y el reintento solo toca esa", async () => {
    const user = userEvent.setup();
    renderQueue(OPERATOR, [group({ orders: [pendingA, pendingB, pendingC] })]);
    vi.mocked(api.startDecantOrder)
      .mockResolvedValueOnce({} as AdminDecantWorkOrder)
      .mockRejectedValueOnce(
        apiError("CONFLICT_INVALID_TRANSITION", "La orden está en curso y no admite esta acción."),
      )
      .mockResolvedValueOnce({} as AdminDecantWorkOrder);
    const startAll = await screen.findByRole("button", {
      name: "Iniciar todas las órdenes pendientes del frasco LAYTON-FRASCO-1",
    });
    vi.mocked(api.listDecantQueue).mockResolvedValue({
      groups: [
        group({
          orders: [
            { ...pendingA, status: "in_progress" },
            pendingB,
            { ...pendingC, status: "in_progress" },
          ],
        }),
      ],
    });

    await user.click(startAll);

    const alerts = await screen.findAllByRole("alert");
    expect(alerts.map((alert) => alert.textContent)).toEqual([
      "Se iniciaron 2 de 3 órdenes del frasco LAYTON-FRASCO-1. Las ya iniciadas siguen iniciadas. No se pudieron iniciar: #bbbbbbbb. «Iniciar todas» reintenta solo las que faltan.",
      "#bbbbbbbb: La orden ya no está en el estado esperado: otra persona pudo iniciarla, ejecutarla o cancelarla. Actualizá la lista.",
    ]);
    expect(api.startDecantOrder).toHaveBeenCalledTimes(3);

    await user.click(
      await screen.findByRole("button", {
        name: "Iniciar todas las órdenes pendientes del frasco LAYTON-FRASCO-1",
      }),
    );

    await waitFor(() => expect(api.startDecantOrder).toHaveBeenCalledTimes(4));
    expect(vi.mocked(api.startDecantOrder).mock.calls[3]).toEqual([{ workOrderId: ORDER_B }]);
  });

  it("una orden que no se pudo iniciar muestra su error junto a ella y deja reintentar", async () => {
    const user = userEvent.setup();
    renderQueue(OPERATOR, [group({ orders: [pendingB] })]);
    vi.mocked(api.startDecantOrder).mockRejectedValueOnce(new Error("Failed to fetch"));

    await user.click(await screen.findByRole("button", { name: "Iniciar orden #bbbbbbbb" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "#bbbbbbbb: No se pudo iniciar la orden. Intentá de nuevo.",
    );
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Iniciar orden #bbbbbbbb" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
  });
});

describe("RN-FRA-03 · la merma real es obligatoria y no se precarga (WP-E07, frontend-spec §8.6)", () => {
  async function openDialog() {
    const user = userEvent.setup();
    renderQueue(OPERATOR, [group({ orders: [running] })]);
    await user.click(await screen.findByRole("button", { name: "Ejecutar orden #dddddddd" }));
    const dialog = await screen.findByRole("dialog");
    return { user, dialog };
  }

  it("el campo de la merma real arranca vacío y la esperada es solo una pista", async () => {
    const { dialog } = await openDialog();

    const field = within(dialog).getByLabelText("Merma real (ml)") as HTMLInputElement;

    expect(field.value).toBe("");
    expect(field.required).toBe(true);
    expect(within(dialog).getByText(/Merma esperada: 0,2 ml \(solo una referencia/)).toBeTruthy();
  });

  it("apretar «Ejecutar orden» con el campo vacío no ejecuta nada y pide la merma", async () => {
    const { user, dialog } = await openDialog();

    await user.click(within(dialog).getByRole("button", { name: "Ejecutar orden" }));

    expect(api.executeDecantOrder).not.toHaveBeenCalled();
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Indicá la merma real en mililitros. Si no hubo merma, escribí 0.",
    );
    expect(within(dialog).getByLabelText("Merma real (ml)").getAttribute("aria-invalid")).toBe(
      "true",
    );
  });

  it("Enter con el campo vacío tampoco ejecuta (no hay valor por defecto que aceptar)", async () => {
    const { user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText("Merma real (ml)"), "{Enter}");

    expect(api.executeDecantOrder).not.toHaveBeenCalled();
  });

  it("rechaza un texto que no es número, una merma negativa y más de tres decimales", async () => {
    const { user, dialog } = await openDialog();
    const field = within(dialog).getByLabelText("Merma real (ml)");
    const submit = within(dialog).getByRole("button", { name: "Ejecutar orden" });

    await user.type(field, "abc");
    await user.click(submit);
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Escribí un número en mililitros, por ejemplo 0,35.",
    );

    await user.clear(field);
    await user.type(field, "-1");
    await user.click(submit);
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "La merma real no puede ser negativa.",
    );

    await user.clear(field);
    await user.type(field, "0,3456");
    await user.click(submit);
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "La merma real admite hasta 3 decimales.",
    );
    expect(api.executeDecantOrder).not.toHaveBeenCalled();
  });

  it("ejecuta con la merma que escribió quien llena el vial (coma decimal incluida)", async () => {
    const { user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText("Merma real (ml)"), "0,35");
    await user.click(within(dialog).getByRole("button", { name: "Ejecutar orden" }));

    await waitFor(() => expect(api.executeDecantOrder).toHaveBeenCalledTimes(1));
    expect(api.executeDecantOrder).toHaveBeenCalledWith({
      workOrderId: ORDER_D,
      wasteActual: 0.35,
    });
  });

  it("cero es una declaración válida: no hubo merma", async () => {
    const { user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText("Merma real (ml)"), "0");
    await user.click(within(dialog).getByRole("button", { name: "Ejecutar orden" }));

    await waitFor(() => expect(api.executeDecantOrder).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.executeDecantOrder).mock.calls[0]).toEqual([
      { workOrderId: ORDER_D, wasteActual: 0 },
    ]);
  });

  it("confirma el resultado con el costo del decant a quien puede ver costos y relee la cola", async () => {
    const { user, dialog } = await openDialog();
    vi.mocked(api.listDecantQueue).mockResolvedValue({ groups: [] });

    await user.type(within(dialog).getByLabelText("Merma real (ml)"), "0,35");
    await user.click(within(dialog).getByRole("button", { name: "Ejecutar orden" }));

    const result = await screen.findByRole("dialog", { name: "Orden #dddddddd ejecutada" });
    expect(within(result).getByText("Se registraron 2 movimientos en el kardex.")).toBeTruthy();
    expect(within(result).getByText("Gs. 131.210")).toBeTruthy();
    expect(within(result).getByText("Gs. 4.190")).toBeTruthy();
    await waitFor(() => expect(api.listDecantQueue).toHaveBeenCalledTimes(2));
  });

  it("sin inventory.stock:read el resultado no muestra ningún costo", async () => {
    const user = userEvent.setup();
    renderQueue(["inventory.decant:execute"], [group({ orders: [running] })]);
    await user.click(await screen.findByRole("button", { name: "Ejecutar orden #dddddddd" }));
    const dialog = await screen.findByRole("dialog");

    await user.type(within(dialog).getByLabelText("Merma real (ml)"), "0,35");
    await user.click(within(dialog).getByRole("button", { name: "Ejecutar orden" }));

    const result = await screen.findByRole("dialog", { name: "Orden #dddddddd ejecutada" });
    expect(within(result).queryByText(/Gs\./)).toBeNull();
    expect(within(result).queryByText("Costo del decant")).toBeNull();
  });

  it("al cerrar el resultado, el foco vuelve al título porque la orden salió de la cola", async () => {
    const { user, dialog } = await openDialog();
    vi.mocked(api.listDecantQueue).mockResolvedValue({ groups: [] });
    await user.type(within(dialog).getByLabelText("Merma real (ml)"), "0,35");
    await user.click(within(dialog).getByRole("button", { name: "Ejecutar orden" }));
    const result = await screen.findByRole("dialog", { name: "Orden #dddddddd ejecutada" });
    await waitFor(() => expect(api.listDecantQueue).toHaveBeenCalledTimes(2));

    await user.click(within(result).getByText("Cerrar", { selector: "button" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Fraccionamiento" })),
    );
  });
});

describe("docs/api-conventions.md §4 · los errores de la API se dicen en español (WP-E07)", () => {
  async function submitWith(rejection: unknown) {
    const user = userEvent.setup();
    renderQueue(OPERATOR, [group({ orders: [running] })]);
    vi.mocked(api.executeDecantOrder).mockRejectedValueOnce(rejection);
    await user.click(await screen.findByRole("button", { name: "Ejecutar orden #dddddddd" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Merma real (ml)"), "2,5");
    await user.click(within(dialog).getByRole("button", { name: "Ejecutar orden" }));
    return dialog;
  }

  it("merma que no cabe en el granel: dice cuánto hace falta y cuánto queda, y conserva lo escrito", async () => {
    const dialog = await submitWith(
      apiError("CONFLICT_INSUFFICIENT_BULK_FOR_ACTUAL", "texto de la API", {
        required: 12.5,
        available: 10,
      }),
    );

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "La merma real que declaraste no cabe en el granel del frasco (hacen falta 12,5 ml y quedan 10 ml). No se ejecutó nada y la orden sigue en curso: revisá la merma o resolvé el faltante antes de ejecutarla.",
    );
    expect((within(dialog).getByLabelText("Merma real (ml)") as HTMLInputElement).value).toBe(
      "2,5",
    );
  });

  it("falta un insumo obligatorio: la orden sigue en curso", async () => {
    const dialog = await submitWith(apiError("CONFLICT_MISSING_BOM_COMPONENT", "texto de la API"));

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Falta un insumo obligatorio de la receta (vial, atomizador, etiqueta). No se ejecutó nada y la orden sigue en curso hasta que haya stock.",
    );
  });

  it("orden sin iniciar: pide iniciarla antes", async () => {
    const dialog = await submitWith(apiError("CONFLICT_ORDER_NOT_STARTED", "texto de la API"));

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "La orden todavía no fue iniciada. Iniciala antes de ejecutarla.",
    );
  });

  it("un conflicto sin texto propio muestra el mensaje en español de la API", async () => {
    const dialog = await submitWith(
      apiError("CONFLICT_SOMETHING_NEW", "Mensaje de negocio que manda la API."),
    );

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Mensaje de negocio que manda la API.",
    );
  });

  it("un error de validación de tRPC (JSON de Zod en inglés) no se muestra: va el texto propio", async () => {
    const dialog = await submitWith(
      apiError("BAD_REQUEST", '[{"code":"too_small","message":"Too small"}]'),
    );

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "No se pudo ejecutar la orden. Intentá de nuevo.",
    );
  });
});

describe("docs/security-spec.md §2.1 · lo que cada permiso deja ver y hacer (WP-E07)", () => {
  it("con solo inventory.stock:read se ve la cola pero no hay cómo iniciar ni ejecutar", async () => {
    renderQueue(["inventory.stock:read"], [group({ orders: [pendingB, running] })]);

    await screen.findByRole("list", { name: "Órdenes del frasco LAYTON-FRASCO-1" });

    expect(screen.queryByRole("button", { name: /Iniciar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Ejecutar/ })).toBeNull();
  });

  it("con inventory.decant:execute aparecen «Iniciar» para la pendiente y «Ejecutar» para la en curso", async () => {
    renderQueue(OPERATOR, [group({ orders: [pendingB, running] })]);

    expect(await screen.findByRole("button", { name: "Iniciar orden #bbbbbbbb" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ejecutar orden #dddddddd" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ejecutar orden #bbbbbbbb" })).toBeNull();
  });
});

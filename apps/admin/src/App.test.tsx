// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, configure, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TRPCClientError } from "@trpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { api } from "./api";

vi.mock("./api", () => ({
  api: {
    current: vi.fn(),
    // El inicio (WP-E15) queda cargando: acá no se prueba (routes/Home.test.tsx).
    dashboardSales: vi.fn(() => new Promise(() => {})),
    dashboardMargin: vi.fn(() => new Promise(() => {})),
    dashboardInventory: vi.fn(() => new Promise(() => {})),
    listUndeliveredSales: vi.fn(() => new Promise(() => {})),
    login: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn(),
    enroll: vi.fn(),
    confirmEnroll: vi.fn(),
    verify: vi.fn(),
    listProducts: vi.fn(),
    listDecantQueue: vi.fn(),
    stockAvailable: vi.fn(),
    lotHistory: vi.fn(),
    variantById: vi.fn(),
    listReceiptDrafts: vi.fn(),
    listPurchaseOrders: vi.fn(),
    purchaseOrderById: vi.fn(),
    goodsReceiptById: vi.fn(),
  },
}));

// CI carga los módulos lazy mientras corren las demás suites del monorepo.
// El segundo por defecto de Testing Library no alcanza bajo esa contención.
configure({ asyncUtilTimeout: 8_000 });

function renderApp(path: string) {
  window.history.pushState({}, "", path);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    ),
    queryClient,
  };
}

const profile = {
  id: "22222222-2222-4222-a222-222222222222",
  email: "vendedor@jodaparfums.com",
  fullName: "Vendedor",
} as const;

// jsdom no implementa la captura de puntero que Radix usa en Select.
Element.prototype.hasPointerCapture = () => false;
Element.prototype.setPointerCapture = () => {};
Element.prototype.releasePointerCapture = () => {};
Element.prototype.scrollIntoView = () => {};

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("docs/security-spec.md §4.3 · guardas MFA del admin (WP-E04)", () => {
  it("sin cookie muestra ingreso, sin navegación del admin", async () => {
    vi.mocked(api.current).mockRejectedValue(
      Object.assign(new TRPCClientError("Sin sesión"), { data: { httpStatus: 401 } }),
    );
    renderApp("/contabilidad");

    expect(await screen.findByRole("heading", { name: "Ingresar" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Principal" })).toBeNull();
  });

  it("sin MFA inscripto, aun con URL de contabilidad solo muestra inscripción", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "pending_enrollment" },
      permissions: [],
    });
    renderApp("/contabilidad");

    expect(await screen.findByRole("heading", { name: "Inscribir segundo factor" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Principal" })).toBeNull();
    expect(window.location.pathname).toBe("/inscribir-mfa");
  });

  it("una sesión inscrita pendiente de desafío solo muestra verificación", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "pending_verification" },
      permissions: [],
    });
    renderApp("/");

    expect(await screen.findByRole("heading", { name: "Verificar segundo factor" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Principal" })).toBeNull();
  });
});

describe("docs/security-spec.md §3.4 · permisos de presentación (WP-E04)", () => {
  it("un vendedor no ve el enlace contable y una URL directa vuelve al inicio", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["catalog.product:read"],
    });
    renderApp("/contabilidad");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Contabilidad" })).toBeNull();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
  });

  it("sin market.sourcing:read no ve el enlace de sourcing y una URL directa vuelve al inicio (WP-C16)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["catalog.product:read"],
    });
    renderApp("/sourcing");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sourcing" })).toBeNull();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
  });

  it("sin inventory.stock:read no ve el enlace de fraccionamiento y una URL directa vuelve al inicio (WP-E07)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["catalog.product:read"],
    });
    renderApp("/fraccionamiento");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Fraccionamiento" })).toBeNull();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(api.listDecantQueue).not.toHaveBeenCalled();
  });

  it("RN-SER-05 · con solo inventory.stock:read no ve «Devueltos» y la URL directa vuelve al inicio (WP-E08b)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["inventory.stock:read"],
    });
    renderApp("/inventario/devueltos");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Devueltos" })).toBeNull();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
  });

  it("RN-SER-05 · con inventory.stock:adjust ve el enlace «Devueltos» (WP-E08b)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["inventory.stock:read", "inventory.stock:adjust"],
    });
    renderApp("/");

    expect(await screen.findByRole("link", { name: "Devueltos" })).toBeTruthy();
  });

  it("con inventory.stock:read ve el enlace de fraccionamiento (WP-E07)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["inventory.stock:read"],
    });
    renderApp("/");

    expect(await screen.findByRole("link", { name: "Fraccionamiento" })).toBeTruthy();
  });

  it("con solo inventory.stock:read abre /fraccionamiento, ve la cola y no ve cómo iniciar ni ejecutar (WP-E07)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["inventory.stock:read"],
    });
    vi.mocked(api.listDecantQueue).mockResolvedValue({
      groups: [
        {
          sourceLotId: "11111111-1111-4111-a111-111111111111",
          sourceLotCode: "LAYTON-FRASCO-1",
          openedAt: null,
          onHandMl: 125,
          committedMl: 10.2,
          orders: [
            {
              id: "aaaaaaaa-0000-4000-a000-000000000001",
              saleOrderLineId: null,
              saleOrderId: null,
              sourceLotId: "11111111-1111-4111-a111-111111111111",
              targetVariantId: "22222222-2222-4222-a222-222222222222",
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
            },
          ],
        },
      ],
    });
    renderApp("/fraccionamiento");

    expect(await screen.findByRole("heading", { name: "Frasco LAYTON-FRASCO-1" })).toBeTruthy();
    expect(window.location.pathname).toBe("/fraccionamiento");
    expect(screen.queryByRole("button", { name: /Iniciar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Ejecutar/ })).toBeNull();
  });

  it("sin inventory.stock:read no ve el enlace de inventario y una URL directa vuelve al inicio, sin pedir nada a la API (WP-E06)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["catalog.product:read"],
    });
    renderApp("/inventario");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Inventario" })).toBeNull();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(api.listProducts).not.toHaveBeenCalled();
  });

  it("sin inventory.stock:read la ruta de un lote vuelve al inicio y no lo consulta (WP-E06)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["catalog.product:read", "inventory.decant:execute"],
    });
    renderApp("/inventario/lotes/11111111-1111-4111-a111-111111111111");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(api.lotHistory).not.toHaveBeenCalled();
  });

  it("con inventory.stock:read ve el enlace de inventario (WP-E06)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["inventory.stock:read"],
    });
    renderApp("/");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
  });

  it("con solo inventory.stock:read abre un lote real, ve su historial y no ve cómo ajustar ni abrir (WP-E06)", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["inventory.stock:read"],
    });
    vi.mocked(api.lotHistory).mockResolvedValue({
      lot: {
        id: "11111111-1111-4111-a111-111111111111",
        variantId: "22222222-2222-4222-a222-222222222222",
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
      },
      movements: [],
    });
    vi.mocked(api.variantById).mockRejectedValue(new Error("sin variante"));
    renderApp("/inventario/lotes/11111111-1111-4111-a111-111111111111");

    expect(await screen.findByRole("heading", { name: "Lote DEV-LAYTON-01" })).toBeTruthy();
    expect(window.location.pathname).toBe("/inventario/lotes/11111111-1111-4111-a111-111111111111");
    expect(screen.queryByRole("button", { name: "Registrar ajuste" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Abrir frasco" })).toBeNull();
  });

  it("con permiso de lectura del catálogo ve el enlace de categorías", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["catalog.product:read"],
    });
    renderApp("/");

    expect(await screen.findByRole("link", { name: "Categorías" })).toBeTruthy();
  });

  it("sin permiso de catálogo no ve el enlace de categorías y una URL directa vuelve al inicio", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: [],
    });
    renderApp("/categorias");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Categorías" })).toBeNull();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
  });

  it("al cerrar sesión limpia el estado y vuelve al ingreso", async () => {
    vi.mocked(api.current)
      .mockResolvedValueOnce({
        profile: { ...profile, mfaStatus: "satisfied" },
        permissions: ["catalog.product:read"],
      })
      .mockRejectedValue(
        Object.assign(new TRPCClientError("Sin sesión"), { data: { httpStatus: 401 } }),
      );
    vi.mocked(api.logout).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderApp("/");

    await user.click(await screen.findByRole("button", { name: "Salir" }));
    expect(await screen.findByRole("heading", { name: "Ingresar" })).toBeTruthy();
  });
});

describe("docs/security-spec.md §4.1 · «Salir» cierra la sesión y el admin vuelve al ingreso sin recargar (WP-E04b, WP-M24)", () => {
  // «Salir» también está en «Verificar segundo factor» y en «Inscribir segundo factor», pantallas
  // que NO son `SessionBoundary`. Vaciar la caché dejaba sin consulta a la sesión que ese
  // componente observa, y como nada lo volvía a dibujar, la pantalla seguía igual hasta recargar
  // (la cookie sí estaba revocada).
  it.each([
    ["Verificar segundo factor", "pending_verification"],
    ["Inscribir segundo factor", "pending_enrollment"],
  ] as const)("al salir desde «%s» vuelve al ingreso sin recargar", async (heading, mfaStatus) => {
    vi.mocked(api.current)
      .mockResolvedValueOnce({ profile: { ...profile, mfaStatus }, permissions: [] })
      .mockRejectedValue(
        Object.assign(new TRPCClientError("Sin sesión"), { data: { httpStatus: 401 } }),
      );
    vi.mocked(api.logout).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    renderApp("/");

    expect(await screen.findByRole("heading", { name: heading })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Salir" }));

    expect(await screen.findByRole("heading", { name: "Ingresar" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: heading })).toBeNull();
  });
});

describe("docs/security-spec.md §4.1 · al salir no queda en el caché nada del usuario que sale (WP-M24, MEDIA-1 de la revisión de #117)", () => {
  // `useMutation` guarda las `variables` de cada mutación (aquí, el código TOTP tipeado) hasta 5 min
  // después de desmontarse el componente. `queryClient.clear()` las borraba junto con las consultas.
  it("tras «Salir» desde «Verificar segundo factor» el caché de mutaciones queda vacío", async () => {
    vi.mocked(api.current)
      .mockResolvedValueOnce({
        profile: { ...profile, mfaStatus: "pending_verification" },
        permissions: [],
      })
      .mockRejectedValue(
        Object.assign(new TRPCClientError("Sin sesión"), { data: { httpStatus: 401 } }),
      );
    vi.mocked(api.verify).mockRejectedValue(new Error("El código ingresado no es válido."));
    vi.mocked(api.logout).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    const { queryClient } = renderApp("/");

    await user.type(await screen.findByLabelText("Código de 6 dígitos"), "123456");
    await user.click(screen.getByRole("button", { name: "Verificar" }));
    expect(await screen.findByText("El código ingresado no es válido.")).toBeTruthy();
    expect(queryClient.getMutationCache().getAll()).toHaveLength(1);
    expect(queryClient.getMutationCache().getAll()[0]?.state.variables).toBe("123456");
    await user.click(screen.getByRole("button", { name: "Salir" }));

    expect(await screen.findByRole("heading", { name: "Ingresar" })).toBeTruthy();
    expect(queryClient.getMutationCache().getAll()).toEqual([]);
  });

  // Las consultas de las pantallas (aquí, la lista del catálogo) eran del usuario que sale: solo
  // sobrevive la de la sesión, reiniciada.
  it("tras «Salir» desde el encabezado la única consulta que queda es la de la sesión", async () => {
    vi.mocked(api.current)
      .mockResolvedValueOnce({
        profile: { ...profile, mfaStatus: "satisfied" },
        permissions: ["catalog.product:read"],
      })
      .mockRejectedValue(
        Object.assign(new TRPCClientError("Sin sesión"), { data: { httpStatus: 401 } }),
      );
    vi.mocked(api.listProducts).mockResolvedValue({ items: [], nextCursor: null });
    vi.mocked(api.logout).mockResolvedValue({ ok: true });
    const user = userEvent.setup();
    const { queryClient } = renderApp("/vista-catalogo");

    expect(await screen.findByRole("heading", { name: "Productos" })).toBeTruthy();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Salir" }));

    expect(await screen.findByRole("heading", { name: "Ingresar" })).toBeTruthy();
    expect(
      queryClient
        .getQueryCache()
        .getAll()
        .map((query) => query.queryKey),
    ).toEqual([["staff-session"]]);
    expect(queryClient.getMutationCache().getAll()).toEqual([]);
  });
});

describe("docs/backlog.md WP-E04 · Dialog, Select y Popover en un flujo consumidor", () => {
  it("filtra el catálogo por tipo y estado y abre el detalle del producto", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["catalog.product:read"],
    });
    vi.mocked(api.listProducts).mockResolvedValue({
      items: [
        {
          id: profile.id,
          name: "Layton",
          brandName: "Parfums de Marly",
          kind: "perfume",
          status: "active",
          variants: [],
        },
      ],
      nextCursor: null,
    } as unknown as Awaited<ReturnType<typeof api.listProducts>>);
    const user = userEvent.setup();
    renderApp("/vista-catalogo");

    expect(await screen.findByText("Layton")).toBeTruthy();
    await user.click(screen.getByRole("combobox", { name: "Tipo de producto" }));
    await user.click(screen.getByRole("option", { name: "Perfumes" }));
    await user.click(screen.getByRole("button", { name: "Estado: Todos" }));
    await user.click(screen.getByRole("button", { name: "Activo" }));
    await waitFor(() =>
      expect(api.listProducts).toHaveBeenCalledWith({
        kind: "perfume",
        status: "active",
        limit: 20,
      }),
    );
    await user.click(screen.getByRole("button", { name: "Ver detalle" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Layton" })).toBeTruthy();
  });
});

describe("RF-MKT-04 · el depósito recibe sin ver órdenes ni precios (WP-E09)", () => {
  it("con solo market.purchase_order:receive ve «Recepción» y no «Compras»; /compras vuelve al inicio sin pedir órdenes", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["market.purchase_order:receive"],
    });
    renderApp("/compras");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(screen.getAllByRole("link", { name: "Recepción" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Compras" })).toBeNull();
    expect(api.listPurchaseOrders).not.toHaveBeenCalled();
  });

  it("sin market.purchase_order:receive, /recepcion vuelve al inicio y no lista borradores", async () => {
    vi.mocked(api.current).mockResolvedValue({
      profile: { ...profile, mfaStatus: "satisfied" },
      permissions: ["market.purchase_order:read"],
    });
    renderApp("/recepcion");

    expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe("/"));
    expect(screen.queryByRole("link", { name: "Recepción" })).toBeNull();
    expect(api.listReceiptDrafts).not.toHaveBeenCalled();
  });

  it.each([
    ["/compras/44444444-4444-4444-a444-444444444444", "purchaseOrderById"],
    ["/compras/recepciones/88888888-8888-4888-a888-888888888888", "goodsReceiptById"],
  ] as const)(
    "sin market.purchase_order:read, %s vuelve al inicio y no consulta la API (el depósito no ve precios)",
    async (path, method) => {
      vi.mocked(api.current).mockResolvedValue({
        profile: { ...profile, mfaStatus: "satisfied" },
        permissions: ["market.purchase_order:receive"],
      });
      renderApp(path);

      expect(await screen.findByRole("heading", { name: "Buen día, Vendedor" })).toBeTruthy();
      await waitFor(() => expect(window.location.pathname).toBe("/"));
      expect(api[method]).not.toHaveBeenCalled();
    },
  );
});

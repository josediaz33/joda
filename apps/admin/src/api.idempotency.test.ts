// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";

// La API ya dejó la cookie CSRF (WP-C26): sin ella, la primera escritura haría antes una lectura para
// pedirla. jsdom no acepta cookies `__Host-` desde http, así que se simula la lectura.
beforeEach(() => {
  vi.spyOn(document, "cookie", "get").mockReturnValue(`__Host-joda_csrf=${"t".repeat(43)}`);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// docs/api-conventions.md §5: una mutación irreversible acepta `Idempotency-Key`. La cabecera es de la
// petición entera, así que la mutación con clave sale SOLA (sin batch) y las demás siguen agrupadas.
const MOVEMENT = {
  id: "1",
  lotId: "11111111-1111-4111-a111-111111111111",
  variantId: "22222222-2222-4222-a222-222222222222",
  serialUnitId: null,
  qty: -1,
  uom: "unit",
  movementType: "adjustment",
  totalCostPyg: null,
  referenceType: null,
  referenceId: null,
  occurredAt: "2026-10-01T12:00:00.000Z",
  createdBy: null,
  note: "Frasco roto",
};

const LOT = {
  id: "11111111-1111-4111-a111-111111111111",
  variantId: "22222222-2222-4222-a222-222222222222",
  lotCode: "DEV-AVENTUS-01",
  batchCode: null,
  parentLotId: null,
  status: "open_for_decant",
  uom: "unit",
  qtyInitial: 1,
  onHand: 0,
  unitCost: { minor: "21500", currency: "USD" },
  fxRateToPyg: 7300,
  landedCostPyg: "1650000",
  unitLandedCostPyg: "1650000",
  manufacturedAt: null,
  expiryAt: null,
  openedAt: "2026-10-01T12:00:00.000Z",
  receivedAt: "2026-09-20T12:00:00.000Z",
};
const OPEN_RESULT = {
  sourceLot: null,
  openedSealedLot: LOT,
  bulkLot: {
    ...LOT,
    id: "11111111-1111-4111-a111-111111111112",
    lotCode: null,
    parentLotId: LOT.id,
    uom: "ml",
    qtyInitial: 100,
    onHand: 100,
    unitLandedCostPyg: "16500",
  },
  movements: [],
};

function okResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe("docs/api-conventions.md §5 · Idempotency-Key en las mutaciones irreversibles del inventario (WP-E06)", () => {
  it("el ajuste manda la clave en la cabecera, en una petición propia y con la cookie de sesión", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse({ result: { data: MOVEMENT } }));
    vi.stubGlobal("fetch", fetchMock);

    await api.createAdjustment(
      { lotId: MOVEMENT.lotId, qty: -1, reason: "Frasco roto" },
      "clave-de-prueba-1",
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/trpc/inventory.adjustment.create");
    expect(new Headers(init.headers).get("idempotency-key")).toBe("clave-de-prueba-1");
    expect(init.credentials).toBe("include");
  });

  it("la apertura de frasco manda la clave en la cabecera, en una petición propia y con la cookie de sesión", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse({ result: { data: OPEN_RESULT } }));
    vi.stubGlobal("fetch", fetchMock);

    await api.openLot({ lotId: LOT.id }, "clave-2");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/trpc/inventory.lot.open");
    expect(url).not.toContain("batch=1");
    expect(new Headers(init.headers).get("idempotency-key")).toBe("clave-2");
    expect(init.credentials).toBe("include");
  });

  it("una consulta común no lleva la cabecera y sigue yendo por el batch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      okResponse([
        {
          result: {
            data: {
              variantId: "22222222-2222-4222-a222-222222222222",
              onHand: 1,
              reserved: 0,
              held: 0,
              available: 1,
            },
          },
        },
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    await api.stockAvailable("22222222-2222-4222-a222-222222222222");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("batch=1");
    expect(new Headers(init.headers).get("idempotency-key")).toBeNull();
  });
});

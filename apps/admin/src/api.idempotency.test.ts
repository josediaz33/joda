// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";

afterEach(() => vi.unstubAllGlobals());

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

  it("una consulta común no lleva la cabecera y sigue yendo por el batch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      okResponse([
        {
          result: {
            data: {
              variantId: "22222222-2222-4222-a222-222222222222",
              onHand: 1,
              reserved: 0,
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

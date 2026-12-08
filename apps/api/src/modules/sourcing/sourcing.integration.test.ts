import { PrismaClient } from "@joda/db";
import type {
  ConvertSourcingScenarioInput,
  CreateSourcingScenarioInput,
  SourcingScenarioDto,
} from "@joda/contracts";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { withTenantTx } from "../../db/withTenantTx.js";
import { hashIdempotencyRequestBody } from "../../middleware/idempotency.js";
import { router } from "../../trpc/trpc.js";
import { createMarketRouter } from "../market/router.js";
import * as market from "../market/service.js";
import * as sourcing from "./service.js";

const TENANT = "c16b0000-0000-4000-a000-000000000001";
const OTHER_TENANT = "c16b0000-0000-4000-a000-000000000002";
const OWNER = "c16b0000-0000-4000-a001-000000000001";
const OWNER_SESSION = "c16b0000-0000-4000-a002-000000000001";
const SOURCER = "c16b0000-0000-4000-a001-000000000002"; // market.sourcing:read/write, ninguna de compras
const SOURCER_SESSION = "c16b0000-0000-4000-a002-000000000002";
const WRITE_ONLY = "c16b0000-0000-4000-a001-000000000003"; // market.sourcing:write sin :read
const WRITE_ONLY_SESSION = "c16b0000-0000-4000-a002-000000000003";
const SELLER = "c16b0000-0000-4000-a001-000000000004"; // vendedor: nada de market
const SELLER_SESSION = "c16b0000-0000-4000-a002-000000000004";
const PO_READER = "c16b0000-0000-4000-a001-000000000005"; // sourcing + purchase_order:read, sin :write
const PO_READER_SESSION = "c16b0000-0000-4000-a002-000000000005";
const PO_WRITER = "c16b0000-0000-4000-a001-000000000006"; // sourcing + purchase_order:write, sin :read
const PO_WRITER_SESSION = "c16b0000-0000-4000-a002-000000000006";
const NO_SUPPLIER = "c16b0000-0000-4000-a001-000000000007"; // sourcing y compras completos, sin market.supplier:read
const NO_SUPPLIER_SESSION = "c16b0000-0000-4000-a002-000000000007";
const OTHER_STAFF = "c16b0000-0000-4000-a001-000000000008"; // del otro tenant
const V_UNIT_A = "c16b0000-0000-4000-a003-000000000001";
const V_UNIT_B = "c16b0000-0000-4000-a003-000000000002";
const V_BULK = "c16b0000-0000-4000-a003-000000000003";
const V_OTHER_TENANT = "c16b0000-0000-4000-a003-000000000009";

const auditMeta = { ip: "127.0.0.1", userAgent: "sourcing-test", requestId: "req-sourcing" };
const ctxOf = (userId: string, sessionId: string): sourcing.SourcingContext => ({
  tenantId: TENANT,
  userId,
  audience: "staff",
  sessionId,
  auditMeta,
});
const owner = ctxOf(OWNER, OWNER_SESSION);
const sourcer = ctxOf(SOURCER, SOURCER_SESSION);
const writeOnly = ctxOf(WRITE_ONLY, WRITE_ONLY_SESSION);
const seller = ctxOf(SELLER, SELLER_SESSION);
const poReader = ctxOf(PO_READER, PO_READER_SESSION);
const poWriter = ctxOf(PO_WRITER, PO_WRITER_SESSION);
const noSupplier = ctxOf(NO_SUPPLIER, NO_SUPPLIER_SESSION);

function apiError(code: string) {
  return { cause: { code } };
}

/** El reloj de RN-SRC-01: USD 300 + flete USD 20 + arancel 10%, fx 7.300, precio de venta Gs. 3.500.000 con IVA 10%. */
const watchLine = {
  variantId: V_UNIT_A,
  qty: "1",
  unitPriceMinor: "30000",
  currency: "USD",
  fxAssumed: "7300",
  vatRate: "iva_10",
  projectedPricePyg: "3500000",
} as const;
const assumptions = {
  freightTotalMinor: "2000",
  freightCurrency: "USD",
  freightMethod: "by_value",
  tariffRate: 0.1,
} as const;

describe("RF-SRC-01…05 · escenarios de sourcing: persistencia y conversión en orden de compra", () => {
  let testDb: TestDb;
  let db: PrismaClient;
  let supplierId: string;
  let seq = 0;

  const q = <T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ) => testDb.superuserClient.query<T>(sql, params);

  function scenarioInput(
    overrides: Partial<CreateSourcingScenarioInput> = {},
  ): CreateSourcingScenarioInput {
    seq += 1;
    return { name: `Escenario ${seq}`, assumptions, lines: [watchLine], ...overrides };
  }
  const create = (overrides: Partial<CreateSourcingScenarioInput> = {}, as = owner) =>
    sourcing.createScenario(db, as, scenarioInput(overrides));
  /** Dos alternativas del mismo reloj: A (USD 300) y B (USD 200). */
  const twoAlternatives = (): Partial<CreateSourcingScenarioInput> => ({
    lines: [
      { ...watchLine, variantLabel: "A" },
      { ...watchLine, variantLabel: "B", unitPriceMinor: "20000" },
    ],
  });
  function convertInput(
    scenarioId: string,
    overrides: Partial<ConvertSourcingScenarioInput> = {},
  ): ConvertSourcingScenarioInput {
    seq += 1;
    return { scenarioId, supplierId, code: `OC-C16B-${seq}`, ...overrides };
  }
  const convert = (
    scenarioId: string,
    overrides: Partial<ConvertSourcingScenarioInput> = {},
    as = owner,
  ) => sourcing.convertScenario(db, as, convertInput(scenarioId, overrides), null);
  const orderCount = async (scenarioId: string) =>
    (
      await q<{ n: number }>(
        "SELECT count(*)::int AS n FROM app.purchase_orders po JOIN app.audit_log a ON a.entity_id = po.id WHERE a.after->>'sourcingScenarioId' = $1",
        [scenarioId],
      )
    ).rows[0]!.n;

  beforeAll(async () => {
    testDb = await startTestDb();
    for (const [id, slug] of [
      [TENANT, "c16b-a"],
      [OTHER_TENANT, "c16b-b"],
    ]) {
      await q(
        "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
        [id, slug],
      );
    }
    await q("SELECT app.seed_roles($1)", [TENANT]);
    const roles = await q<{ id: string; code: string }>(
      "SELECT id, code FROM app.roles WHERE tenant_id = $1",
      [TENANT],
    );
    const roleId = (code: string) => roles.rows.find((role) => role.code === code)!.id;
    const customRole = async (code: string, permissions: string[]) => {
      const role = await q<{ id: string }>(
        "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id",
        [TENANT, code],
      );
      for (const permission of permissions) {
        await q(
          "INSERT INTO app.role_permissions (tenant_id, role_id, permission_code) VALUES ($1, $2, $3)",
          [TENANT, role.rows[0]!.id, permission],
        );
      }
      return role.rows[0]!.id;
    };
    const sourcerRole = await customRole("sourcer-c16b", [
      "market.sourcing:read",
      "market.sourcing:write",
    ]);
    const writeOnlyRole = await customRole("sourcer-sin-lectura-c16b", ["market.sourcing:write"]);
    const poReaderRole = await customRole("comprador-lee-c16b", [
      "market.sourcing:read",
      "market.sourcing:write",
      "market.purchase_order:read",
    ]);
    const poWriterRole = await customRole("comprador-escribe-c16b", [
      "market.sourcing:read",
      "market.sourcing:write",
      "market.purchase_order:write",
    ]);
    const noSupplierRole = await customRole("comprador-sin-proveedores-c16b", [
      "market.sourcing:read",
      "market.sourcing:write",
      "market.purchase_order:read",
      "market.purchase_order:write",
    ]);
    for (const [user, session, role, name] of [
      [OWNER, OWNER_SESSION, roleId("owner"), "owner"],
      [NO_SUPPLIER, NO_SUPPLIER_SESSION, noSupplierRole, "no-supplier"],
      [PO_READER, PO_READER_SESSION, poReaderRole, "po-reader"],
      [PO_WRITER, PO_WRITER_SESSION, poWriterRole, "po-writer"],
      [SOURCER, SOURCER_SESSION, sourcerRole, "sourcer"],
      [WRITE_ONLY, WRITE_ONLY_SESSION, writeOnlyRole, "write-only"],
      [SELLER, SELLER_SESSION, roleId("vendedor"), "vendedor"],
    ] as const) {
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
        [user, TENANT, `c16b-${name}`, `c16b-${name}@test.local`],
      );
      await q(
        "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)",
        [TENANT, user, role],
      );
      await q(
        "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
        [session, TENANT, user],
      );
    }
    await q(
      "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, 'c16b-otro', 'c16b-otro@test.local', 'Otro')",
      [OTHER_STAFF, OTHER_TENANT],
    );
    for (const [tenant, slug, variants] of [
      [
        TENANT,
        "c16b-a",
        [
          [V_UNIT_A, "c16b-a", "unit", "unit"],
          [V_UNIT_B, "c16b-b", "unit", "unit"],
          [V_BULK, "c16b-m", "bulk", "ml"],
        ],
      ],
      [OTHER_TENANT, "c16b-x", [[V_OTHER_TENANT, "c16b-x", "unit", "unit"]]],
    ] as const) {
      const product = await q<{ id: string }>(
        "INSERT INTO app.products (tenant_id, kind, slug, name) VALUES ($1, 'accessory', $2, 'C16b') RETURNING id",
        [tenant, `p-${slug}`],
      );
      for (const [id, sku, type, uom] of variants) {
        await q(
          "INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg) VALUES ($1, $2, $3, $4, $5, $6, 1000)",
          [id, tenant, product.rows[0]!.id, sku, type, uom],
        );
      }
    }
    // Varias conexiones: las pruebas de concurrencia ponen DOS transacciones de joda_api a la vez.
    db = new PrismaClient({
      datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "8" }),
    });
    supplierId = (
      await market.createSupplier(db, owner, {
        code: "C16B-S1",
        name: "Proveedor C16b",
        defaultCurrency: "USD",
        paymentTermsDays: 0,
      })
    ).id;
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    await testDb?.stop();
  });

  describe("RF-SRC-01/02 · guardar un escenario", () => {
    it("RN-SRC-01/02 · el servidor recalcula la proyección: costo puesto Gs. 2.555.000 y margen 19,7% neto de IVA", async () => {
      const created = await create();

      expect(created.assumptions).toEqual(assumptions);
      expect(created.convertedToPurchaseOrderId).toBeNull();
      expect(created.createdBy).toBe(OWNER);
      expect(created.lines).toHaveLength(1);
      expect(created.lines[0]).toMatchObject({
        variantId: V_UNIT_A,
        qty: "1",
        unitPriceMinor: "30000",
        currency: "USD",
        fxAssumed: "7300",
        projectedLandedPyg: "2555000",
        projectedPricePyg: "3500000",
        projectedMarginPct: "19.7",
      });
      expect(await sourcing.getScenario(db, owner, created.id)).toEqual(created);
    });

    it("RN-SRC-04 · con dos alternativas guarda la etiqueta de cada una y su propia proyección", async () => {
      const created = await create(twoAlternatives());

      expect(created.lines.map((line) => line.variantLabel)).toEqual(["A", "B"]);
      // Flete USD 20 por valor: 30.000 de 50.000 a la A y 20.000 a la B.
      const [a, b] = created.lines;
      expect(a!.projectedLandedPyg).toBe("2496600"); // (300 + 12 + 30) × 7.300
      expect(b!.projectedLandedPyg).toBe("1664400"); // (200 + 8 + 20) × 7.300
    });

    it("lista paginada: el escenario recién creado aparece y el cursor continúa", async () => {
      const first = await sourcing.listScenarios(db, owner, { limit: 1 });
      expect(first.items).toHaveLength(1);
      expect(first.nextCursor).not.toBeNull();
      const second = await sourcing.listScenarios(db, owner, {
        limit: 1,
        cursor: first.nextCursor!,
      });
      expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
    });

    it("docs/api-conventions.md §4.3 · el escenario de otro tenant no existe: 404, no se confirma ni se lista", async () => {
      const mine = await create();
      const outsider = { ...owner, tenantId: OTHER_TENANT };

      await expect(sourcing.getScenario(db, outsider, mine.id)).rejects.toMatchObject(
        apiError("NOT_FOUND"),
      );
      expect((await sourcing.listScenarios(db, outsider, {})).items).toEqual([]);
    });

    it("WP-C16 · la regla que la pantalla hacía a mano: una cantidad fraccionaria en una variante `unit` se rechaza", async () => {
      await expect(create({ lines: [{ ...watchLine, qty: "1.5" }] })).rejects.toMatchObject(
        apiError("VALIDATION_LINE_UOM"),
      );
    });

    it("una variante `ml` sí admite la cantidad fraccionaria (hasta milésimas)", async () => {
      const created = await create({
        lines: [{ ...watchLine, variantId: V_BULK, qty: "12.5", unitPriceMinor: "800" }],
      });

      expect(created.lines[0]!.qty).toBe("12.5");
    });

    it("api.md · una variante o un proveedor de otro tenant no se aceptan, aunque el id exista", async () => {
      await expect(
        create({ lines: [{ ...watchLine, variantId: V_OTHER_TENANT }] }),
      ).rejects.toMatchObject(apiError("VALIDATION_VARIANT_UNAVAILABLE"));
      await expect(
        create({ lines: [{ ...watchLine, supplierId: randomUUID() }] }),
      ).rejects.toMatchObject(apiError("VALIDATION_SUPPLIER_UNAVAILABLE"));
    });

    it("RN-COS-02 · un flete por volumen o manual necesita datos por línea que el escenario no guarda: 400, no se inventan", async () => {
      await expect(
        create({ assumptions: { ...assumptions, freightMethod: "by_volume" } }),
      ).rejects.toMatchObject(apiError("VALIDATION_SCENARIO_FREIGHT"));
    });

    it("numeric(7,3) · un margen proyectado fuera de rango se rechaza antes de llegar a la base", async () => {
      await expect(
        create({
          lines: [{ ...watchLine, unitPriceMinor: "999999999999", projectedPricePyg: "1" }],
        }),
      ).rejects.toMatchObject(apiError("VALIDATION_SCENARIO_MARGIN"));
    });

    it("la creación queda en audit_log con quién y desde dónde", async () => {
      const created = await create();
      const row = await q(
        "SELECT actor_id, host(ip) AS ip, user_agent, after FROM app.audit_log WHERE entity_id = $1 AND action = 'market.sourcing.create'",
        [created.id],
      );

      expect(row.rows[0]).toMatchObject({
        actor_id: OWNER,
        ip: "127.0.0.1",
        user_agent: "sourcing-test",
      });
    });
  });

  describe("RF-SRC-05 · convertir en orden de compra", () => {
    it("una alternativa pasa a una orden en borrador con sus líneas, flete, arancel y fx; el escenario guarda el origen", async () => {
      const scenario = await create();

      const { purchaseOrderId } = await convert(scenario.id, {
        expectedAt: "2026-12-31",
        notes: "Del escenario",
      });

      const order = await market.getOrder(db, owner, purchaseOrderId);
      expect(order).toMatchObject({
        supplierId,
        status: "draft",
        currency: "USD",
        fxRateToPyg: "7300",
        freightMinor: "2000",
        customsMinor: "3000", // 10% de USD 300
        freightMethod: "by_value",
        expectedAt: "2026-12-31",
        notes: "Del escenario",
      });
      expect(order.lines).toHaveLength(1);
      expect(order.lines[0]).toMatchObject({
        variantId: V_UNIT_A,
        qtyOrdered: "1",
        uom: "unit",
        unitPriceMinor: "30000",
      });
      expect((await sourcing.getScenario(db, owner, scenario.id)).convertedToPurchaseOrderId).toBe(
        purchaseOrderId,
      );
    });

    it("RF-SRC-05 · «dejando registro del origen»: audit_log de la orden y del escenario nombra al otro", async () => {
      const scenario = await create(twoAlternatives());
      const { purchaseOrderId } = await convert(scenario.id, { variantLabel: "B" });

      const orderAudit = await q(
        "SELECT after FROM app.audit_log WHERE entity_id = $1 AND action = 'market.purchaseOrder.create'",
        [purchaseOrderId],
      );
      const scenarioAudit = await q(
        "SELECT before, after FROM app.audit_log WHERE entity_id = $1 AND action = 'market.sourcing.convert'",
        [scenario.id],
      );

      expect(orderAudit.rows[0]!.after).toMatchObject({
        sourcingScenarioId: scenario.id,
        sourcingVariantLabel: "B",
      });
      expect(scenarioAudit.rows[0]).toMatchObject({
        before: { convertedToPurchaseOrderId: null },
        after: { convertedToPurchaseOrderId: purchaseOrderId, variantLabel: "B", lineCount: 1 },
      });
    });

    it("con dos alternativas, la elegida lleva solo sus líneas y su parte del flete (por valor, 30.000 de 50.000)", async () => {
      const scenario = await create(twoAlternatives());

      const { purchaseOrderId } = await convert(scenario.id, { variantLabel: "A" });

      const order = await market.getOrder(db, owner, purchaseOrderId);
      expect(order.lines).toHaveLength(1);
      expect(order.lines[0]!.unitPriceMinor).toBe("30000");
      expect(order.freightMinor).toBe("1200");
      expect(order.customsMinor).toBe("3000");
    });

    it("dos alternativas sin decir cuál convertir: 400 con las etiquetas, y no se crea ninguna orden", async () => {
      const scenario = await create(twoAlternatives());

      await expect(convert(scenario.id)).rejects.toMatchObject(
        apiError("VALIDATION_SCENARIO_LABEL_REQUIRED"),
      );
      await expect(convert(scenario.id, { variantLabel: "C" })).rejects.toMatchObject(
        apiError("VALIDATION_SCENARIO_NO_LINES"),
      );
      expect(await orderCount(scenario.id)).toBe(0);
      expect(
        (await sourcing.getScenario(db, owner, scenario.id)).convertedToPurchaseOrderId,
      ).toBeNull();
    });

    it("líneas con fx asumido distinto no se promedian: 400 (la orden tiene un solo fx estimado)", async () => {
      const scenario = await create({
        lines: [watchLine, { ...watchLine, variantId: V_UNIT_B, fxAssumed: "7350" }],
      });

      await expect(convert(scenario.id)).rejects.toMatchObject(
        apiError("VALIDATION_SCENARIO_MIXED_FX"),
      );
    });

    it("convertir dos veces secuencialmente: el segundo es un 409 que nombra la orden ya creada", async () => {
      const scenario = await create();
      const { purchaseOrderId } = await convert(scenario.id);

      const second = convert(scenario.id);

      await expect(second).rejects.toMatchObject(apiError("CONFLICT_SCENARIO_ALREADY_CONVERTED"));
      await second.catch((error) => {
        expect(JSON.stringify(error)).toContain(purchaseOrderId);
      });
    });

    it("un código de orden repetido es un 409 y no deja la orden ni el origen a medias", async () => {
      const scenario = await create();
      const taken = await convert((await create()).id);
      const code = (await market.getOrder(db, owner, taken.purchaseOrderId)).code;

      await expect(convert(scenario.id, { code })).rejects.toMatchObject(
        apiError("CONFLICT_PURCHASE_ORDER_CODE"),
      );
      expect(
        (await sourcing.getScenario(db, owner, scenario.id)).convertedToPurchaseOrderId,
      ).toBeNull();
      expect(await orderCount(scenario.id)).toBe(0);
    });

    it("api.md · el proveedor tiene que ser del tenant y estar activo", async () => {
      const scenario = await create();

      await expect(convert(scenario.id, { supplierId: randomUUID() })).rejects.toMatchObject(
        apiError("VALIDATION_SUPPLIER_UNAVAILABLE"),
      );
    });

    it("un escenario que no existe es un 404", async () => {
      await expect(convert(randomUUID())).rejects.toMatchObject(apiError("NOT_FOUND"));
    });

    it("el id REAL de un escenario de otro tenant también es un 404 y no se convierte", async () => {
      const foreign = await q<{ id: string }>(
        "INSERT INTO app.sourcing_scenarios (tenant_id, name, created_by) VALUES ($1, 'Ajeno', $2) RETURNING id",
        [OTHER_TENANT, OTHER_STAFF],
      );

      await expect(convert(foreign.rows[0]!.id)).rejects.toMatchObject(apiError("NOT_FOUND"));
      await expect(sourcing.removeScenario(db, owner, foreign.rows[0]!.id)).rejects.toMatchObject(
        apiError("NOT_FOUND"),
      );
      expect(
        (
          await q(
            "SELECT 1 FROM app.sourcing_scenarios WHERE id = $1 AND converted_to_po_id IS NULL",
            [foreign.rows[0]!.id],
          )
        ).rowCount,
      ).toBe(1);
    });

    it("una orden es de UN proveedor: una línea elegida con precios de otro proveedor se rechaza (decisión provisional de C16b)", async () => {
      const other = await market.createSupplier(db, owner, {
        code: `C16B-S${++seq}`,
        name: "Otro proveedor",
        defaultCurrency: "USD",
        paymentTermsDays: 0,
      });
      const scenario = await create({
        lines: [
          { ...watchLine, supplierId: other.id, variantLabel: "A" },
          { ...watchLine, supplierId: supplierId, variantLabel: "B", variantId: V_UNIT_B },
        ],
      });

      await expect(convert(scenario.id, { variantLabel: "A" })).rejects.toMatchObject(
        apiError("CONFLICT_SCENARIO_SUPPLIER_MISMATCH"),
      );
      expect(await orderCount(scenario.id)).toBe(0);
      // La alternativa del proveedor elegido sí se convierte; una línea sin proveedor no lo impide.
      await expect(convert(scenario.id, { variantLabel: "B" })).resolves.toMatchObject({
        purchaseOrderId: expect.any(String),
      });
      const free = await create();
      await expect(convert(free.id)).resolves.toMatchObject({
        purchaseOrderId: expect.any(String),
      });
    });

    it("una orden que viene de un escenario no se borra: 409, se cancela", async () => {
      const scenario = await create();
      const { purchaseOrderId } = await convert(scenario.id);

      await expect(market.removeOrder(db, owner, purchaseOrderId)).rejects.toMatchObject(
        apiError("CONFLICT_PURCHASE_ORDER_HAS_ORIGIN"),
      );
      const cancelled = await market.transitionOrder(db, owner, {
        id: purchaseOrderId,
        toStatus: "cancelled",
      });
      expect(cancelled.status).toBe("cancelled");
    });

    it("0052 · el origen no se reescribe ni como joda_api: ni a otra orden ni de vuelta a NULL", async () => {
      const scenario = await create();
      const other = await convert(await create().then((created) => created.id));
      await convert(scenario.id);

      for (const target of [other.purchaseOrderId, null]) {
        await expect(
          withTenantTx(
            db,
            owner,
            (tx) =>
              tx.$executeRaw`UPDATE app.sourcing_scenarios SET converted_to_po_id = ${target}::uuid WHERE id = ${scenario.id}::uuid`,
          ),
          // El rechazo es el de la guarda (check_violation, 23514), no otro error cualquiera.
        ).rejects.toMatchObject({ code: "P2010", meta: { code: "23514" } });
      }
      expect(
        (await sourcing.getScenario(db, owner, scenario.id)).convertedToPurchaseOrderId,
      ).not.toBeNull();
    });

    it("la orden convertida sigue el circuito de C14/C15: precio y cantidad solo cambian en borrador (trg_po_line_terms_frozen)", async () => {
      const scenario = await create();
      const { purchaseOrderId } = await convert(scenario.id);
      for (const toStatus of ["pending_approval", "approved", "sent"] as const) {
        await market.transitionOrder(db, owner, { id: purchaseOrderId, toStatus });
      }

      await expect(
        q("UPDATE app.purchase_order_lines SET unit_price_minor = 1 WHERE purchase_order_id = $1", [
          purchaseOrderId,
        ]),
      ).rejects.toMatchObject({ message: expect.stringContaining("no cambian") });
    });
  });

  describe("RN-RES-07 · concurrencia y bloqueos", () => {
    it("dos conversiones simultáneas del mismo escenario: exactamente una orden y un 409 limpio", async () => {
      for (let round = 0; round < 4; round++) {
        const scenario = await create();

        const results = await Promise.allSettled([
          convert(scenario.id),
          convert(scenario.id),
          convert(scenario.id),
        ]);

        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        for (const rejected of results.filter((r) => r.status === "rejected")) {
          expect((rejected as PromiseRejectedResult).reason).toMatchObject(
            apiError("CONFLICT_SCENARIO_ALREADY_CONVERTED"),
          );
        }
        expect(await orderCount(scenario.id)).toBe(1);
      }
    });

    it("convertir y borrar el mismo escenario a la vez: o se convierte (y el borrado es 409) o se borra (y la conversión es 404), nunca una orden huérfana", async () => {
      for (let round = 0; round < 4; round++) {
        const scenario = await create();

        const [conversion, removal] = await Promise.allSettled([
          convert(scenario.id),
          sourcing.removeScenario(db, owner, scenario.id),
        ]);

        if (conversion.status === "fulfilled") {
          expect(removal).toMatchObject({ status: "rejected" });
          expect((removal as PromiseRejectedResult).reason).toMatchObject(
            apiError("CONFLICT_SCENARIO_CONVERTED"),
          );
        } else {
          expect(conversion.reason).toMatchObject(apiError("NOT_FOUND"));
          expect(removal.status).toBe("fulfilled");
          expect(await orderCount(scenario.id)).toBe(0);
        }
      }
    });

    it("RN-RES-07 · guardar un escenario con las variantes en orden descendente no se cruza con un FOR UPDATE ascendente de otro camino", async () => {
      const { Client } = (await import("pg")).default;
      const other = new Client({ connectionString: testDb.connectionUri });
      await other.connect();
      try {
        await other.query("BEGIN");
        await other.query("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [
          V_UNIT_A,
        ]);
        const pending = create({ lines: [{ ...watchLine, variantId: V_UNIT_B }, watchLine] });
        for (let attempt = 0; attempt < 150; attempt++) {
          await q("SELECT pg_stat_clear_snapshot()");
          const waiting = await q<{ n: number }>(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = 'joda_api' AND wait_event_type = 'Lock'",
          );
          if (waiting.rows[0]!.n > 0) break;
          await new Promise((resolve) => setTimeout(resolve, 40));
        }
        await other.query("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [
          V_UNIT_B,
        ]);
        await other.query("COMMIT");

        await expect(pending).resolves.toMatchObject({ id: expect.any(String) });
      } finally {
        await other.end();
      }
    });

    it("RN-RES-07 · las líneas con las variantes en orden descendente no se cruzan con un FOR UPDATE ascendente de otro camino (shareLockVariantsAscending)", async () => {
      // La línea de la variante B (id mayor) va primero. Sin tomar antes los KEY SHARE ascendentes, la
      // conversión toma B, espera la A que otro camino tiene con FOR UPDATE, y ese camino pide la B:
      // interbloqueo (40P01). Con ellos, la conversión espera en la A sin tener nada, y el otro termina.
      const scenario = await create({
        lines: [{ ...watchLine, variantId: V_UNIT_B }, watchLine],
      });
      const { Client } = (await import("pg")).default;
      const other = new Client({ connectionString: testDb.connectionUri });
      await other.connect();
      try {
        await other.query("BEGIN");
        await other.query("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [
          V_UNIT_A,
        ]);
        const pending = convert(scenario.id);
        for (let attempt = 0; attempt < 150; attempt++) {
          await q("SELECT pg_stat_clear_snapshot()");
          const waiting = await q<{ n: number }>(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = 'joda_api' AND wait_event_type = 'Lock'",
          );
          if (waiting.rows[0]!.n > 0) break;
          await new Promise((resolve) => setTimeout(resolve, 40));
        }
        // El otro camino sigue en orden ascendente: pide la B con la A ya tomada.
        await other.query("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [
          V_UNIT_B,
        ]);
        await other.query("COMMIT");

        await expect(pending).resolves.toMatchObject({ purchaseOrderId: expect.any(String) });
      } finally {
        await other.end();
      }
    });
  });

  describe("docs/api-conventions.md §5 · Idempotency-Key", () => {
    it("reintentar la conversión con la misma clave devuelve la misma orden y no crea otra", async () => {
      const scenario = await create();
      const input = convertInput(scenario.id);
      const key = {
        scope: "api",
        key: randomUUID(),
        requestHash: hashIdempotencyRequestBody(input),
      };

      const first = await sourcing.convertScenario(db, owner, input, key);
      const retry = await sourcing.convertScenario(db, owner, input, key);

      expect(retry).toEqual(first);
      expect(await orderCount(scenario.id)).toBe(1);
    });

    it("la misma clave con otro cuerpo es un 409 y no convierte nada", async () => {
      const scenario = await create();
      const input = convertInput(scenario.id);
      const key = {
        scope: "api",
        key: randomUUID(),
        requestHash: hashIdempotencyRequestBody(input),
      };
      await sourcing.convertScenario(db, owner, input, key);
      const other = { ...input, code: `${input.code}-otro` };

      await expect(
        sourcing.convertScenario(db, owner, other, {
          ...key,
          requestHash: hashIdempotencyRequestBody(other),
        }),
      ).rejects.toMatchObject(apiError("CONFLICT_IDEMPOTENCY_KEY_REUSE"));
    });
  });

  describe("docs/security-spec.md §2 · permisos: los costos de proveedor son de quien tiene `market.sourcing`", () => {
    it("sin permisos de sourcing la base no deja ver ni escribir: la lista sale vacía y crear falla", async () => {
      const scenario = await create();

      expect((await sourcing.listScenarios(db, seller, {})).items).toEqual([]);
      await expect(sourcing.getScenario(db, seller, scenario.id)).rejects.toMatchObject(
        apiError("NOT_FOUND"),
      );
      await expect(create({}, seller)).rejects.toMatchObject(
        apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"),
      );
    });

    it("§9.2 · convertir exige además `market.purchase_order:write`: con solo sourcing es un 403 y no se crea nada", async () => {
      const scenario = await create({}, sourcer);

      await expect(convert(scenario.id, {}, sourcer)).rejects.toMatchObject(
        apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"),
      );
      expect(await orderCount(scenario.id)).toBe(0);
      expect(
        (await sourcing.getScenario(db, sourcer, scenario.id)).convertedToPurchaseOrderId,
      ).toBeNull();
    });

    it("§9.2 · convertir pide `purchase_order:write` Y `:read` (el RETURNING de la orden): con solo uno, 403 limpio y nada a medias", async () => {
      const scenario = await create();

      await expect(convert(scenario.id, {}, poReader)).rejects.toMatchObject(
        apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"),
      );
      await expect(convert(scenario.id, {}, poWriter)).rejects.toMatchObject(
        apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"),
      );
      expect(await orderCount(scenario.id)).toBe(0);
    });

    it("sin `market.supplier:read` la base oculta al proveedor: crear con proveedor y convertir dan 403, no un 400 engañoso", async () => {
      const scenario = await create();

      await expect(
        create({ lines: [{ ...watchLine, supplierId }] }, noSupplier),
      ).rejects.toMatchObject(apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"));
      await expect(convert(scenario.id, {}, noSupplier)).rejects.toMatchObject(
        apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"),
      );
      expect(await orderCount(scenario.id)).toBe(0);
    });

    it("0032 · escribir sin `:read` no se confunde con un 404: crear, borrar y convertir dan 403 claro", async () => {
      const scenario = await create();

      await expect(create({}, writeOnly)).rejects.toMatchObject(
        apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"),
      );
      await expect(sourcing.removeScenario(db, writeOnly, scenario.id)).rejects.toMatchObject(
        apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"),
      );
      await expect(convert(scenario.id, {}, writeOnly)).rejects.toMatchObject(
        apiError("FORBIDDEN_INSUFFICIENT_PERMISSION"),
      );
    });

    it("§4.3 · por HTTP, sin ningún permiso de market.sourcing es 404 y con `:read` sin `:write` es 403", async () => {
      const scenario = await create();
      let granted = new Set<string>(["sales.order:read"]);
      const app = Fastify();
      app.register(fastifyTRPCPlugin, {
        prefix: "/trpc",
        trpcOptions: {
          router: router({ market: createMarketRouter(db) }),
          createContext: ({ req, res }: CreateFastifyContextOptions) => ({
            requestId: req.id,
            userId: OWNER,
            tenantId: TENANT,
            audience: "staff" as const,
            sessionId: OWNER_SESSION,
            mfaStatus: "satisfied" as const,
            grantedPermissions: granted,
            req,
            res,
          }),
        },
      });
      try {
        const none = await app.inject({
          method: "GET",
          url: `/trpc/market.sourcing.byId?input=${encodeURIComponent(JSON.stringify({ id: scenario.id }))}`,
        });
        expect(none.statusCode).toBe(404);
        // §9.2 (2026-12-02): convertir exige permisos de DOS módulos; con alguno de los dos es 403.
        granted = new Set(["market.purchase_order:write"]);
        const onlyOrders = await app.inject({
          method: "POST",
          url: "/trpc/market.sourcing.convert",
          payload: convertInput(scenario.id),
        });
        expect(onlyOrders.statusCode).toBe(403);
        // También pide `market.supplier:read` siempre: solo con permisos de proveedores es 403.
        granted = new Set(["market.supplier:read", "market.supplier:write"]);
        const onlySuppliers = await app.inject({
          method: "POST",
          url: "/trpc/market.sourcing.convert",
          payload: convertInput(scenario.id),
        });
        expect(onlySuppliers.statusCode).toBe(403);
        granted = new Set(["market.purchase_order:write"]);
        const orderOnlyCannotList = await app.inject({
          method: "GET",
          url: `/trpc/market.sourcing.byId?input=${encodeURIComponent(JSON.stringify({ id: scenario.id }))}`,
        });
        expect(orderOnlyCannotList.statusCode).toBe(404);
        granted = new Set(["market.sourcing:read"]);
        const readOnly = await app.inject({
          method: "POST",
          url: "/trpc/market.sourcing.convert",
          payload: convertInput(scenario.id),
        });
        expect(readOnly.statusCode).toBe(403);
        granted = new Set(["market.sourcing:read", "market.sourcing:write"]);
        const bad = await app.inject({
          method: "POST",
          url: "/trpc/market.sourcing.create",
          payload: { ...scenarioInput(), lines: [{ ...watchLine, currency: "PYG" }] },
        });
        expect(bad.statusCode).toBe(400);
      } finally {
        await app.close();
      }
    });

    it("§5 · por HTTP, la cabecera Idempotency-Key repite la respuesta de la conversión", async () => {
      const scenario = await create();
      const app = Fastify();
      app.register(fastifyTRPCPlugin, {
        prefix: "/trpc",
        trpcOptions: {
          router: router({ market: createMarketRouter(db) }),
          createContext: ({ req, res }: CreateFastifyContextOptions) => ({
            requestId: req.id,
            userId: OWNER,
            tenantId: TENANT,
            audience: "staff" as const,
            sessionId: OWNER_SESSION,
            mfaStatus: "satisfied" as const,
            grantedPermissions: new Set(["market.sourcing:write"]),
            req,
            res,
          }),
        },
      });
      const payload = convertInput(scenario.id);
      const headers = { "idempotency-key": randomUUID() };
      try {
        const first = await app.inject({
          method: "POST",
          url: "/trpc/market.sourcing.convert",
          headers,
          payload,
        });
        const retry = await app.inject({
          method: "POST",
          url: "/trpc/market.sourcing.convert",
          headers,
          payload,
        });

        expect(first.statusCode).toBe(200);
        expect(retry.json()).toEqual(first.json());
        expect(await orderCount(scenario.id)).toBe(1);
      } finally {
        await app.close();
      }
    });
  });

  describe("0032 · borrar un escenario", () => {
    it("un escenario sin convertir se borra con sus líneas y queda auditado", async () => {
      const scenario = await create();

      await sourcing.removeScenario(db, owner, scenario.id);

      await expect(sourcing.getScenario(db, owner, scenario.id)).rejects.toMatchObject(
        apiError("NOT_FOUND"),
      );
      expect(
        (await q("SELECT 1 FROM app.sourcing_scenario_lines WHERE scenario_id = $1", [scenario.id]))
          .rowCount,
      ).toBe(0);
      expect(
        (
          await q(
            "SELECT 1 FROM app.audit_log WHERE entity_id = $1 AND action = 'market.sourcing.remove'",
            [scenario.id],
          )
        ).rowCount,
      ).toBe(1);
    });

    it("un escenario convertido no se borra: es el registro del origen de la orden (decisión provisional de C16b)", async () => {
      const scenario = await create();
      await convert(scenario.id);

      await expect(sourcing.removeScenario(db, owner, scenario.id)).rejects.toMatchObject(
        apiError("CONFLICT_SCENARIO_CONVERTED"),
      );
    });
  });
});

export type { SourcingScenarioDto };

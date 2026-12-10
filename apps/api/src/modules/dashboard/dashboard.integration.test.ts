import { PrismaClient } from "@joda/db";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import type { TenantTxContext } from "../../db/withTenantTx.js";
import { router } from "../../trpc/trpc.js";
import { createDashboardRouter } from "./router.js";
import * as dashboard from "./service.js";

// WP-E15 · el inicio del admin: qué ve cada rol y cómo se suma. Postgres real, rol `joda_api`.
const TENANT = "e1500000-0000-4000-a000-000000000001";
const OTHER_TENANT = "e1500000-0000-4000-a000-000000000002";
const CHANNEL = "e1500000-0000-4000-a000-0000000000c1";
const OTHER_CHANNEL = "e1500000-0000-4000-a000-0000000000c2";
const CUSTOMER = "e1500000-0000-4000-a000-0000000000d1";

type RoleCode = "owner" | "manager" | "vendedor" | "deposito" | "solo_costos" | "otro";
const staff = (n: number, tenantId = TENANT): TenantTxContext => ({
  tenantId,
  userId: `e1500000-0000-4000-a000-0000000000a${n}`,
  sessionId: `e1500000-0000-4000-a000-0000000000b${n}`,
  audience: "staff",
});
const STAFF: Record<RoleCode, TenantTxContext> = {
  owner: staff(1),
  manager: staff(2),
  vendedor: staff(3),
  deposito: staff(4),
  solo_costos: staff(5),
  otro: staff(6, OTHER_TENANT),
};

// 09:00 del 10 de diciembre en Asunción (UTC-3).
const at = (iso: string) => ({ clock: { now: () => new Date(iso) } });
const NOW = at("2026-12-10T12:00:00.000Z");

describe(
  "WP-E15 · inicio del admin por rol (docs/security-spec.md §3, RN-VTA-06, RN-VTA-13, RF-INV-11)",
  { timeout: 30_000 },
  () => {
    let testDb: TestDb;
    let db: PrismaClient;
    let counter = 0;
    const granted = new Map<RoleCode, string[]>();

    const q = <Row extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values: unknown[] = [],
    ) => testDb.superuserClient.query<Row>(text, values);

    async function seedStaff(code: RoleCode, roleCode: string) {
      const who = STAFF[code];
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $5)",
        [who.userId, who.tenantId, `e15-${code}`, `e15-${code}@test.local`, code],
      );
      await q(
        "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = $3",
        [who.tenantId, who.userId, roleCode],
      );
      await q(
        "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
        [who.sessionId, who.tenantId, who.userId],
      );
      const permissions = await q<{ permission_code: string }>(
        "SELECT p.permission_code FROM app.role_permissions p JOIN app.roles r ON r.id = p.role_id WHERE r.tenant_id = $1 AND r.code = $2",
        [who.tenantId, roleCode],
      );
      granted.set(
        code,
        permissions.rows.map((row) => row.permission_code),
      );
    }

    interface VariantSeed {
      tenantId?: string;
      name?: string;
      productStatus?: "active" | "archived" | "draft";
      type?: "sealed" | "bulk" | "decant";
      min?: number | null;
      source?: string;
      onHand?: number;
    }

    async function seedVariant(options: VariantSeed = {}) {
      const n = ++counter;
      const tenantId = options.tenantId ?? TENANT;
      const type = options.type ?? "sealed";
      const uom = type === "sealed" ? "unit" : "ml";
      const product = await q<{ id: string }>(
        "INSERT INTO app.products (tenant_id, kind, slug, name, status) VALUES ($1, 'perfume', $2, $3, $4::app.product_status) RETURNING id",
        [tenantId, `e15-${n}`, options.name ?? `Producto ${n}`, options.productStatus ?? "active"],
      );
      await q(
        "INSERT INTO app.perfume_details (product_id, tenant_id, concentration, nominal_volume_ml, olfactory_family, waste_factor) VALUES ($1, $2, 'edp', 100, 'amaderado', 0.02)",
        [product.rows[0]!.id, tenantId],
      );
      const variant = await q<{ id: string }>(
        `INSERT INTO app.product_variants
           (tenant_id, product_id, sku, variant_type, uom, size_ml, price_pyg, min_stock_alert, production_mode, source_variant_id)
         VALUES ($1, $2, $3, $4::app.variant_type, $5::app.uom, $6, 110000, $7, $8::app.production_mode, $9)
         RETURNING id`,
        [
          tenantId,
          product.rows[0]!.id,
          `E15-${n}`,
          type,
          uom,
          type === "bulk" ? null : 10,
          options.min ?? null,
          options.source ? "made_to_order" : "stocked",
          options.source ?? null,
        ],
      );
      const variantId = variant.rows[0]!.id;
      let lotId: string | null = null;
      if (options.onHand !== undefined) {
        const lot = await q<{ id: string }>(
          `INSERT INTO app.inventory_lots (tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency, fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
           VALUES ($1, $2, $3, $4::app.uom, 0, 'PYG', 1, 0, 0) RETURNING id`,
          [tenantId, variantId, options.onHand, uom],
        );
        lotId = lot.rows[0]!.id;
        await q(
          "INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg) VALUES ($1, $2, $3, $4, $5::app.uom, 'purchase_receipt', 0)",
          [tenantId, lotId, variantId, options.onHand, uom],
        );
      }
      return { variantId, lotId };
    }

    interface SaleSeed {
      tenantId?: string;
      status?: string;
      confirmedAt: string | null;
      total: bigint | number;
      vat?: number;
      variantId: string;
      customerId?: string;
      /** Costo asentado de la venta, con el origen que le corresponde. */
      cogs?: { amount: number; source: "confirm" | "decant" | "refund" }[];
    }

    /** Un pedido de una línea, escrito directo: acá se prueba lo que se LEE. */
    async function seedSale(sale: SaleSeed) {
      const n = ++counter;
      const tenantId = sale.tenantId ?? TENANT;
      const order = await q<{ id: string }>(
        `INSERT INTO app.sale_orders (tenant_id, channel_id, customer_id, code, status, subtotal_pyg, total_pyg, confirmed_at)
         VALUES ($1, $2, $3, $4, $5::app.sale_order_status, $6, $6, $7) RETURNING id`,
        [
          tenantId,
          tenantId === TENANT ? CHANNEL : OTHER_CHANNEL,
          sale.customerId ?? null,
          `VTA-E15-${n}`,
          sale.status ?? "paid",
          sale.total.toString(),
          sale.confirmedAt,
        ],
      );
      const orderId = order.rows[0]!.id;
      const line = await q<{ id: string }>(
        `INSERT INTO app.sale_order_lines (tenant_id, sale_order_id, variant_id, qty, uom, unit_price_pyg, line_total_pyg, vat_pyg)
         SELECT $1, $2, id, 1, uom, $4, $4, $5 FROM app.product_variants WHERE id = $3 RETURNING id`,
        [tenantId, orderId, sale.variantId, sale.total.toString(), sale.vat ?? 0],
      );
      const lineId = line.rows[0]!.id;
      for (const entry of sale.cogs ?? []) {
        await q(
          "INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source) VALUES ($1, $2, $3, $4, $5)",
          [tenantId, orderId, lineId, entry.amount, entry.source],
        );
      }
      return { orderId, lineId, code: `VTA-E15-${n}` };
    }

    const codes: Record<string, string> = {};

    beforeAll(async () => {
      testDb = await startTestDb();
      for (const [tenantId, slug, channel] of [
        [TENANT, "e15-a", CHANNEL],
        [OTHER_TENANT, "e15-b", OTHER_CHANNEL],
      ]) {
        await q(
          "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
          [tenantId, slug],
        );
        await q("SELECT app.seed_roles($1)", [tenantId]);
        await q(
          "INSERT INTO app.sales_channels (id, tenant_id, code, name) VALUES ($1, $2, 'presencial', 'Mostrador')",
          [channel, tenantId],
        );
      }
      // Un rol armado a mano con el costo y sin los pedidos.
      await q(
        "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, 'solo_costos', 'Solo costos')",
        [TENANT],
      );
      await q(
        "INSERT INTO app.role_permissions (tenant_id, role_id, permission_code) SELECT $1, id, 'sales.cogs:read' FROM app.roles WHERE tenant_id = $1 AND code = 'solo_costos'",
        [TENANT],
      );
      await seedStaff("owner", "owner");
      await seedStaff("manager", "manager");
      await seedStaff("vendedor", "vendedor");
      await seedStaff("deposito", "deposito");
      await seedStaff("solo_costos", "solo_costos");
      await seedStaff("otro", "owner");
      await q(
        "INSERT INTO app.customers (id, tenant_id, full_name) VALUES ($1, $2, 'Ana Benítez')",
        [CUSTOMER, TENANT],
      );

      // --- Stock -----------------------------------------------------------
      // Bajo: disponible 0 de 3; 2 de 3; 4 de 5 (saldo 6 menos 2 reservadas).
      await seedVariant({ name: "A sin lotes", min: 3 });
      await seedVariant({ name: "B dos de tres", min: 3, onHand: 2 });
      const reserved = await seedVariant({ name: "C reservado", min: 5, onHand: 6 });
      await q(
        "INSERT INTO app.stock_reservations (tenant_id, variant_id, qty, reason, expires_at) VALUES ($1, $2, 2, 'manual_hold', now() + interval '1 hour')",
        [TENANT, reserved.variantId],
      );
      // No avisan: en el mínimo justo, sin mínimo, producto archivado, decant bajo pedido y otro tenant.
      const plain = await seedVariant({ name: "D en el mínimo", min: 2, onHand: 2 });
      await seedVariant({ name: "E sin mínimo" });
      await seedVariant({ name: "F archivado", min: 10, productStatus: "archived" });
      const bulk = await seedVariant({ name: "G granel", type: "bulk", onHand: 100 });
      const decant = await seedVariant({
        name: "H decant",
        type: "decant",
        min: 10,
        source: bulk.variantId,
      });
      const foreign = await seedVariant({ tenantId: OTHER_TENANT, min: 10 });

      // --- Ventas ------------------------------------------------------------
      const sale = (seed: Omit<SaleSeed, "variantId">) =>
        seedSale({ variantId: plain.variantId, ...seed });
      // Hoy (10/12) a las 00:00 en punto de Asunción: margen 40.000.
      codes.midnight = (
        await sale({
          confirmedAt: "2026-12-10T03:00:00Z",
          total: 110_000,
          vat: 10_000,
          customerId: CUSTOMER,
          cogs: [{ amount: 60_000, source: "confirm" }],
        })
      ).code;
      // Un segundo antes: es del 9. Decant ya fraccionado: su costo está completo (margen 30.000).
      const done = await seedSale({
        variantId: decant.variantId,
        confirmedAt: "2026-12-10T02:59:59Z",
        total: 55_000,
        vat: 5_000,
        cogs: [{ amount: 20_000, source: "decant" }],
      });
      await q(
        `INSERT INTO app.decant_work_orders (tenant_id, source_lot_id, target_variant_id, sale_order_id, sale_order_line_id,
           qty_units, ml_per_unit, ml_expected, waste_expected, waste_actual, status, executed_at, executed_by)
         VALUES ($1, $2, $3, $4, $5, 1, 10, 10, 0, 0, 'done', now(), $6)`,
        [TENANT, bulk.lotId, decant.variantId, done.orderId, done.lineId, STAFF.owner.userId],
      );
      // Hoy, decant sin fraccionar: todavía sin costo.
      await seedSale({
        variantId: decant.variantId,
        confirmedAt: "2026-12-10T11:00:00Z",
        total: 33_000,
        vat: 3_000,
      });
      // Primer día de la semana (4/12, 00:00), vendido bajo el costo; entregado.
      await sale({
        confirmedAt: "2026-12-04T03:00:00Z",
        status: "delivered",
        total: 11_000,
        vat: 1_000,
        cogs: [{ amount: 15_000, source: "confirm" }],
      });
      // 3/12 a las 23:59:59: del mes, fuera de la semana.
      await sale({ confirmedAt: "2026-12-04T02:59:59Z", total: 7_000 });
      // 30/11 a las 23:59:59: fuera del mes.
      await sale({ confirmedAt: "2026-12-01T02:59:59Z", total: 900_000 });
      // 2/12: cobradas con la orden de decant sin terminar o cancelada. Se vendieron, sin costo todavía.
      for (const status of ["pending", "in_progress", "cancelled"]) {
        const open = await seedSale({
          variantId: decant.variantId,
          confirmedAt: "2026-12-02T12:00:00Z",
          total: 22_000,
          vat: 2_000,
        });
        await q(
          `INSERT INTO app.decant_work_orders (tenant_id, source_lot_id, target_variant_id, sale_order_id, sale_order_line_id,
             qty_units, ml_per_unit, ml_expected, waste_expected, status)
           VALUES ($1, $2, $3, $4, $5, 1, 10, 10, 0, $6::app.decant_wo_status)`,
          [TENANT, bulk.lotId, decant.variantId, open.orderId, open.lineId, status],
        );
      }
      // No suman: anulada, mañana, sin cobrar y de otro tenant.
      await sale({
        confirmedAt: "2026-12-10T10:00:00Z",
        status: "refunded",
        total: 500_000,
        cogs: [
          { amount: 100_000, source: "confirm" },
          { amount: -100_000, source: "refund" },
        ],
      });
      await sale({ confirmedAt: "2026-12-11T03:00:00Z", total: 600_000 });
      await sale({ confirmedAt: null, status: "awaiting_payment", total: 44_000 });
      await sale({ confirmedAt: null, status: "awaiting_payment", total: 1_000 });
      await sale({ confirmedAt: null, status: "draft", total: 800_000 });
      // El otro tenant: dos importes que un `number` no suma bien.
      for (const total of [9_007_199_254_740_993n, 2n]) {
        await seedSale({
          tenantId: OTHER_TENANT,
          variantId: foreign.variantId,
          confirmedAt: "2026-12-10T12:00:00Z",
          total,
        });
      }

      db = new PrismaClient({ datasourceUrl: jodaApiConnectionUrl(testDb.container) });
    }, 180_000);

    afterAll(async () => {
      await db?.$disconnect();
      await testDb?.stop();
    });

    it("RN-VTA-03 · hoy y los 7 días suman solo lo cobrado, con el corte a la medianoche de Asunción", async () => {
      const result = await dashboard.getSales(db, STAFF.vendedor, NOW);

      expect(result.date).toBe("2026-12-10");
      // La de las 11:00 y la de las 00:00; la de las 12:00 de mañana no.
      expect(result.today).toEqual({ count: 2, totalPyg: "143000" });
      expect(result.days).toEqual([
        { date: "2026-12-04", count: 1, totalPyg: "11000" },
        { date: "2026-12-05", count: 0, totalPyg: "0" },
        { date: "2026-12-06", count: 0, totalPyg: "0" },
        { date: "2026-12-07", count: 0, totalPyg: "0" },
        { date: "2026-12-08", count: 0, totalPyg: "0" },
        { date: "2026-12-09", count: 1, totalPyg: "55000" },
        { date: "2026-12-10", count: 2, totalPyg: "143000" },
      ]);
      expect(result.awaitingPayment).toEqual({ count: 2, totalPyg: "45000" });
    });

    it("a las 23:30 de Asunción sigue siendo hoy aunque en UTC ya sea mañana", async () => {
      const result = await dashboard.getSales(db, STAFF.owner, at("2026-12-11T02:30:00.000Z"));

      expect(result.date).toBe("2026-12-10");
      expect(result.today).toEqual({ count: 2, totalPyg: "143000" });
    });

    it("al empezar el mes, los 7 días siguen trayendo los del mes anterior y el mes no los suma", async () => {
      const early = at("2026-12-03T12:00:00.000Z");

      const sales = await dashboard.getSales(db, STAFF.owner, early);
      const margin = await dashboard.getMargin(db, STAFF.owner, early);

      expect(sales.days.map((day) => day.date)[0]).toBe("2026-11-27");
      expect(sales.days.find((day) => day.date === "2026-11-30")?.totalPyg).toBe("900000");
      expect(margin.monthSales).toEqual({ count: 4, totalPyg: "73000" });
    });

    it("las últimas ventas son las cobradas, la más reciente primero, con el nombre del cliente", async () => {
      const { recent } = await dashboard.getSales(db, STAFF.vendedor, NOW);

      expect(recent.map((row) => row.totalPyg)).toEqual([
        "600000",
        "33000",
        "110000",
        "55000",
        "11000",
      ]);
      expect(recent[2]).toMatchObject({ code: codes.midnight, customerName: "Ana Benítez" });
    });

    it("RN-VTA-06, RN-VTA-12 · margen = venta sin IVA − costo; lo que no tiene costo todavía queda afuera", async () => {
      const result = await dashboard.getMargin(db, STAFF.manager, NOW);

      expect(result.today).toEqual({
        netSalesPyg: "100000",
        cogsPyg: "60000",
        grossMarginPyg: "40000",
        pendingCostSales: 1,
      });
      // 100.000 + 50.000 + 10.000 + 7.000 de venta; 60.000 + 20.000 + 15.000 de costo. Afuera: la de
      // hoy sin orden y las tres con la orden pendiente, en curso o cancelada.
      expect(result.month).toEqual({
        netSalesPyg: "167000",
        cogsPyg: "95000",
        grossMarginPyg: "72000",
        pendingCostSales: 4,
      });
      expect(result.monthSales).toEqual({ count: 8, totalPyg: "282000" });
      expect(result.days.map((day) => day.grossMarginPyg)).toEqual([
        "-5000",
        "0",
        "0",
        "0",
        "0",
        "30000",
        "40000",
      ]);
    });

    it("los importes se suman sin perder precisión y cada tenant ve solo lo suyo", async () => {
      const sales = await dashboard.getSales(db, STAFF.otro, NOW);
      const margin = await dashboard.getMargin(db, STAFF.otro, NOW);

      expect(sales.today).toEqual({ count: 2, totalPyg: "9007199254740995" });
      expect(margin.monthSales.totalPyg).toBe("9007199254740995");
    });

    it("RF-INV-11 · stock bajo: solo las variantes por debajo de su mínimo, las más faltantes primero", async () => {
      const result = await dashboard.getInventory(db, STAFF.deposito);

      expect(result.activeProducts).toBe(7);
      expect(result.sealedUnits).toBe("10");
      expect(result.lowStock.monitored).toBe(4);
      expect(result.lowStock.total).toBe(3);
      expect(
        result.lowStock.items.map((item) => [item.productName, item.available, item.minStockAlert]),
      ).toEqual([
        ["A sin lotes", "0", "3"],
        ["B dos de tres", "2", "3"],
        ["C reservado", "4", "5"],
      ]);
    });

    async function call(who: RoleCode, path: string, permissions = granted.get(who)!) {
      const app = Fastify();
      app.register(fastifyTRPCPlugin, {
        prefix: "/trpc",
        trpcOptions: {
          router: router({ dashboard: createDashboardRouter(db, NOW) }),
          createContext: ({ req, res }: CreateFastifyContextOptions) => ({
            requestId: req.id,
            ...STAFF[who],
            mfaStatus: "satisfied" as const,
            grantedPermissions: new Set(permissions),
            req,
            res,
          }),
        },
      });
      try {
        return await app.inject({
          method: "GET",
          url: `/trpc/${path}?input=${encodeURIComponent("{}")}`,
        });
      } finally {
        await app.close();
      }
    }

    const PROCEDURES = ["dashboard.sales", "dashboard.margin", "dashboard.inventory"];

    it.each([
      ["owner", [200, 200, 200]],
      ["manager", [200, 200, 200]],
      ["vendedor", [200, 403, 404]],
      ["deposito", [404, 404, 200]],
    ] as const)(
      "con los permisos sembrados de %s, la API responde o niega cada bloque",
      async (who, expected) => {
        const statuses = [];
        for (const path of PROCEDURES) statuses.push((await call(who, path)).statusCode);

        expect(statuses).toEqual(expected);
      },
    );

    it("al vendedor no le llega ningún costo, margen ni total del mes en lo que sí puede leer", async () => {
      const body = (await call("vendedor", "dashboard.sales")).body;

      expect(body).not.toMatch(/cost|cogs|margin|landed|supplier|month/i);
    });

    it("sin ventas legibles, el costo no alcanza para ver el margen (403)", async () => {
      expect((await call("solo_costos", "dashboard.margin")).statusCode).toBe(403);
    });

    // El caché de permisos dura 60 s: la transacción vuelve a preguntarle a la base.
    it.each([
      ["vendedor", 403],
      ["deposito", 404],
    ] as const)(
      "un permiso de costo que la base ya no le da a %s no devuelve la venta entera como margen (%i)",
      async (who, status) => {
        const response = await call(who, "dashboard.margin", [
          "sales.order:read",
          "sales.cogs:read",
        ]);

        expect(response.statusCode).toBe(status);
        expect(response.body).not.toContain("grossMarginPyg");
      },
    );
  },
);

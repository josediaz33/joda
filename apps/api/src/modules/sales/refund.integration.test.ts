import { PrismaClient } from "@joda/db";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { waitForBlockedBackends } from "../../db/testLocks.js";
import { API_IDEMPOTENCY_SCOPE, hashIdempotencyRequestBody } from "../../middleware/idempotency.js";
import type { RequestContext } from "../../trpc/context.js";
import { router } from "../../trpc/trpc.js";
import * as inventoryService from "../inventory/service.js";
import { createSalesRouter } from "./router.js";
import * as sales from "./service.js";

// RF-VTA-09 y RN-VTA-03 (WP-C21): anular una venta cobrada devuelve el inventario por REVERSIÓN.
// Los movimientos originales quedan intactos, cada salida `sale` recibe su `return_in` espejo con
// las mismas capas de costo, el COGS del pedido y de sus líneas baja a lo que costó lo que quedó
// vendido, y el ledger sigue sin deriva. Postgres real, el rol `joda_api` y los roles sembrados de
// verdad: confirma el vendedor (sin `inventory.stock:read`) y anula el dueño o el encargado.
//
// El reloj va en 2099: las reservas vencen según el `now()` de la base (el real).
const TENANT = "c2100000-0000-4000-a000-000000000001";
const OTHER_TENANT = "c2100000-0000-4000-a000-000000000002";
const OWNER = "c2100000-0000-4000-a000-0000000000a1";
const SELLER = "c2100000-0000-4000-a000-0000000000a2";
const MANAGER = "c2100000-0000-4000-a000-0000000000a3";
const OTHER_OWNER = "c2100000-0000-4000-a000-0000000000a4";
const LEDGER_ONLY = "c2100000-0000-4000-a000-0000000000a5";
const JOURNAL_ONLY = "c2100000-0000-4000-a000-0000000000a6";
const OWNER_SESSION = "c2100000-0000-4000-a000-0000000000b1";
const SELLER_SESSION = "c2100000-0000-4000-a000-0000000000b2";
const MANAGER_SESSION = "c2100000-0000-4000-a000-0000000000b3";
const OTHER_SESSION = "c2100000-0000-4000-a000-0000000000b4";
const LEDGER_ONLY_SESSION = "c2100000-0000-4000-a000-0000000000b5";
const JOURNAL_ONLY_SESSION = "c2100000-0000-4000-a000-0000000000b6";
const CHANNEL = "c2100000-0000-4000-a000-0000000000c1";
const OTHER_CHANNEL = "c2100000-0000-4000-a000-0000000000c2";

const CONFIRM_AT = new Date("2099-06-15T12:00:00.000Z");
const REFUND_AT = new Date("2099-06-16T09:30:00.000Z");
let currentNow = CONFIRM_AT;
const clock = { now: () => currentNow };
const deps: sales.SalesServiceDeps = { clock };
const auditMeta = { ip: "127.0.0.1", userAgent: "refund-test", requestId: "req-refund" };
const ctxOf = (userId: string, sessionId: string, tenantId = TENANT): sales.SalesContext => ({
  tenantId,
  userId,
  audience: "staff",
  sessionId,
  auditMeta,
});
const ownerCtx = ctxOf(OWNER, OWNER_SESSION);
const sellerCtx = ctxOf(SELLER, SELLER_SESSION);
const managerCtx = ctxOf(MANAGER, MANAGER_SESSION);
const otherCtx = ctxOf(OTHER_OWNER, OTHER_SESSION, OTHER_TENANT);
const ledgerOnlyCtx = ctxOf(LEDGER_ONLY, LEDGER_ONLY_SESSION);
const journalOnlyCtx = ctxOf(JOURNAL_ONLY, JOURNAL_ONLY_SESSION);

interface Rejection {
  readonly code: string;
  readonly httpStatus: number;
  readonly text: string;
}

describe(
  "RF-VTA-09 · RN-VTA-03 · anular una venta cobrada devuelve el inventario por reversión (WP-C21)",
  { timeout: 120_000 },
  () => {
    let testDb: TestDb;
    let db: PrismaClient;
    let probe: Client;
    let counter = 0;

    const q = <Row extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values: unknown[] = [],
    ) => testDb.superuserClient.query<Row>(text, values);

    // -------------------------------------------------------------------
    // Siembra
    // -------------------------------------------------------------------
    interface VariantOptions {
      id?: string;
      type?: "unit" | "sealed" | "bulk" | "decant" | "supply";
      kind?: "accessory" | "perfume" | "watch";
      uom?: "unit" | "ml";
      serialized?: boolean;
      policy?: "fifo" | "fefo" | "serial" | "manual";
      price?: number;
      sizeMl?: number;
      madeToOrder?: boolean;
      sourceVariantId?: string;
      productId?: string;
    }

    async function seedProduct(kind: "accessory" | "perfume" | "watch"): Promise<string> {
      const n = ++counter;
      const product = await q<{ id: string }>(
        "INSERT INTO app.products (tenant_id, kind, slug, name) VALUES ($1, $2::app.product_kind, $3, $4) RETURNING id",
        [TENANT, kind, `c21-${n}`, `Producto ${n}`],
      );
      const id = product.rows[0]!.id;
      if (kind === "perfume") {
        await q(
          "INSERT INTO app.perfume_details (product_id, tenant_id, concentration, nominal_volume_ml, olfactory_family, waste_factor) VALUES ($1, $2, 'edp', 100, 'amaderado', 0.02)",
          [id, TENANT],
        );
      }
      if (kind === "watch") {
        await q(
          "INSERT INTO app.watch_details (product_id, tenant_id, movement, case_material, requires_serial) VALUES ($1, $2, 'quartz', 'acero', true)",
          [id, TENANT],
        );
      }
      return id;
    }

    async function seedVariant(options: VariantOptions = {}): Promise<string> {
      const n = ++counter;
      const productId = options.productId ?? (await seedProduct(options.kind ?? "accessory"));
      const variant = await q<{ id: string }>(
        `INSERT INTO app.product_variants
           (id, tenant_id, product_id, sku, variant_type, uom, size_ml, price_pyg, is_serialized,
            allocation_policy, production_mode, source_variant_id)
         VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4, $5::app.variant_type, $6::app.uom, $7, $8, $9,
                 $10::app.allocation_policy, $11::app.production_mode, $12)
         RETURNING id`,
        [
          options.id ?? null,
          TENANT,
          productId,
          `C21-${n}`,
          options.type ?? "unit",
          options.uom ?? "unit",
          options.sizeMl ?? null,
          options.price ?? 100_000,
          options.serialized ?? false,
          options.policy ?? "fifo",
          options.madeToOrder ? "made_to_order" : "stocked",
          options.sourceVariantId ?? null,
        ],
      );
      return variant.rows[0]!.id;
    }

    interface LotOptions {
      receivedAt?: string;
      status?: "available" | "open_for_decant" | "quarantine";
      uom?: "unit" | "ml";
      openedAt?: string;
      id?: string;
    }

    /** Un lote con su recepción: el saldo lo proyecta el trigger a partir del movimiento. */
    async function seedLot(
      variantId: string,
      qty: number,
      unitCostPyg: number,
      options: LotOptions = {},
    ): Promise<string> {
      const uom = options.uom ?? "unit";
      const lot = await q<{ id: string }>(
        `INSERT INTO app.inventory_lots
           (id, tenant_id, variant_id, status, qty_initial, uom, unit_cost_minor, currency, fx_rate_to_pyg,
            landed_cost_pyg, unit_landed_cost_pyg, received_at, opened_at)
         VALUES (COALESCE($8::uuid, gen_random_uuid()), $1, $2, $3::app.lot_status, $4, $5::app.uom, $6, 'PYG', 1, $7, $11,
                 COALESCE($9::timestamptz, now()), $10::timestamptz)
         RETURNING id`,
        [
          TENANT,
          variantId,
          options.status ?? "available",
          qty,
          uom,
          unitCostPyg,
          Math.round(qty * unitCostPyg),
          options.id ?? null,
          options.receivedAt ?? null,
          options.openedAt ?? null,
          unitCostPyg,
        ],
      );
      const lotId = lot.rows[0]!.id;
      await q(
        "INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg) VALUES ($1, $2, $3, $4, $5::app.uom, 'purchase_receipt', $6)",
        [TENANT, lotId, variantId, qty, uom, Math.round(qty * unitCostPyg)],
      );
      return lotId;
    }

    async function seedUnit(variantId: string, lotId: string, serial: string): Promise<string> {
      const unit = await q<{ id: string }>(
        "INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number) VALUES ($1, $2, $3, $4) RETURNING id",
        [TENANT, variantId, lotId, serial],
      );
      return unit.rows[0]!.id;
    }

    /** Un pedido en `awaiting_payment`, confirmado por el vendedor en el reloj de la confirmación. */
    async function paid(
      lines: { variantId: string; qty: string; serialUnitId?: string }[],
    ): Promise<string> {
      currentNow = CONFIRM_AT;
      const order = await sales.createOrder(db, ownerCtx, { channelId: CHANNEL, lines }, deps);
      await sales.transitionOrder(
        db,
        ownerCtx,
        { id: order.id, toStatus: "awaiting_payment" },
        deps,
      );
      await sales.confirmOrder(db, sellerCtx, { id: order.id }, deps, null);
      return order.id;
    }

    const refund = (
      id: string,
      who: sales.SalesContext = ownerCtx,
      idempotency: IdempotencyRequest | null = null,
      reason = "Error de carga",
    ) => {
      currentNow = REFUND_AT;
      return sales.refundOrder(db, who, { id, reason }, deps, idempotency);
    };

    /** La inspección de WP-C21d por el servicio (el router solo agrega el permiso), con el `joda_api` de siempre. */
    const releaseUnit = (
      serialUnitId: string,
      who: sales.SalesContext = ownerCtx,
      destination: "available" | "quarantine" | "damaged" | "refurbished" = "available",
    ) =>
      inventoryService.releaseSerializedUnit(
        db,
        {} as inventoryService.InventoryServiceDeps,
        {
          audience: "staff",
          userId: who.userId,
          tenantId: who.tenantId,
          sessionId: who.sessionId,
          requestId: "req-release",
          req: { ip: "127.0.0.1", headers: {} },
        } as unknown as RequestContext,
        { serialUnitId, destination, reason: "Inspección tras la anulación" },
      );

    async function rejection(promise: Promise<unknown>): Promise<Rejection> {
      try {
        await promise;
      } catch (error) {
        const cause = (error as { cause?: { code?: string; httpStatus?: number } }).cause;
        return {
          code: cause?.code ?? "SIN_CODIGO",
          httpStatus: cause?.httpStatus ?? 0,
          text: JSON.stringify({ message: (error as Error).message, cause }),
        };
      }
      throw new Error("se esperaba un rechazo y la operación terminó");
    }

    // -------------------------------------------------------------------
    // Lecturas del ledger (superusuario)
    // -------------------------------------------------------------------
    async function orderRow(id: string) {
      const row = await q<{ status: string; cogs_pyg: string }>(
        `SELECT o.status::text AS status, (SELECT COALESCE(sum(e.cogs_pyg), 0) FROM app.sale_cogs_entries e WHERE e.sale_order_id = o.id)::text AS cogs_pyg FROM app.sale_orders o WHERE o.id = $1`,
        [id],
      );
      return row.rows[0]!;
    }

    async function lineCogs(orderId: string): Promise<string[]> {
      const rows = await q<{ cogs_pyg: string }>(
        `SELECT (SELECT COALESCE(sum(e.cogs_pyg), 0) FROM app.sale_cogs_entries e WHERE e.sale_order_line_id = l.id)::text AS cogs_pyg FROM app.sale_order_lines l WHERE l.sale_order_id = $1 ORDER BY l.position`,
        [orderId],
      );
      return rows.rows.map((row) => row.cogs_pyg);
    }

    type MovementRow = {
      id: string;
      lot_id: string;
      variant_id: string;
      serial_unit_id: string | null;
      qty: string;
      total_cost_pyg: string;
      movement_type: string;
      occurred_at: Date;
      created_by: string;
      note: string;
      sale_order_line_id: string | null;
      reverses_movement_id: string | null;
      reference_type: string | null;
      reference_id: string | null;
    };

    async function movementsOf(orderId: string, type?: "sale" | "return_in") {
      const rows = await q<MovementRow>(
        `SELECT id::text, lot_id, variant_id, serial_unit_id, qty::text, total_cost_pyg::text,
                movement_type::text, occurred_at, created_by, note, sale_order_line_id,
                reverses_movement_id::text, reference_type, reference_id
           FROM app.inventory_movements
          WHERE reference_id = $1 AND ($2::text IS NULL OR movement_type::text = $2)
          ORDER BY id`,
        [orderId, type ?? null],
      );
      return rows.rows;
    }

    type LayerRow = {
      movement_id: string;
      lot_id: string;
      qty: string;
      unit_cost_pyg: string;
      total_cost_pyg: string;
    };

    async function layersOfMovements(ids: string[]): Promise<LayerRow[]> {
      const rows = await q<LayerRow>(
        `SELECT movement_id::text, lot_id, qty::text, unit_cost_pyg::text, total_cost_pyg::text
           FROM app.movement_cost_allocations WHERE movement_id = ANY($1::bigint[]) ORDER BY id`,
        [ids],
      );
      return rows.rows;
    }

    async function onHand(lotId: string): Promise<string> {
      return (
        await q<{ on_hand: string }>(
          "SELECT on_hand::text AS on_hand FROM app.inventory_balances WHERE lot_id = $1",
          [lotId],
        )
      ).rows[0]!.on_hand;
    }

    /** El disponible por variante tal como lo ve `v_stock_available` (WP-C21d: descuenta lo retenido). */
    async function stockOf(variantId: string) {
      const row = await q<{ on_hand: string; reserved: string; held: string; available: string }>(
        "SELECT on_hand::text, reserved::text, held::text, available::text FROM app.v_stock_available WHERE variant_id = $1",
        [variantId],
      );
      const found = row.rows[0]!;
      return {
        onHand: Number(found.on_hand),
        reserved: Number(found.reserved),
        held: Number(found.held),
        available: Number(found.available),
      };
    }

    async function driftRows(): Promise<number> {
      return (
        await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.v_balance_drift WHERE tenant_id = $1",
          [TENANT],
        )
      ).rows[0]!.n;
    }

    async function totalMovements(): Promise<number> {
      return (await q<{ n: number }>("SELECT count(*)::int AS n FROM app.inventory_movements"))
        .rows[0]!.n;
    }

    /** Lo que tiene que cerrar tras anular: sin deriva y COGS = capas netas = líneas = 0. */
    async function expectBooksBalanceAfterRefund(orderId: string): Promise<void> {
      const order = await orderRow(orderId);
      const lines = await lineCogs(orderId);
      const sumOfLines = lines.reduce((sum, value) => sum + BigInt(value), 0n).toString();
      const net = await q<{ total: string }>(
        `SELECT COALESCE(sum(CASE WHEN m.movement_type = 'sale' THEN a.total_cost_pyg
                                  ELSE -a.total_cost_pyg END), 0)::text AS total
           FROM app.movement_cost_allocations a
           JOIN app.inventory_movements m ON m.id = a.movement_id
          WHERE m.reference_id = $1`,
        [orderId],
      );
      expect(await driftRows()).toBe(0);
      expect(net.rows[0]!.total).toBe("0");
      expect(order.cogs_pyg).toBe("0");
      expect(sumOfLines).toBe("0");
    }

    // -------------------------------------------------------------------
    // Compuertas deterministas
    // -------------------------------------------------------------------
    async function canLock(
      table: "product_variants" | "inventory_lots" | "sale_orders",
      id: string,
    ): Promise<boolean> {
      await probe.query("BEGIN");
      try {
        await probe.query(`SELECT id FROM app.${table} WHERE id = $1 FOR UPDATE NOWAIT`, [id]);
        return true;
      } catch (error) {
        if ((error as { code?: string }).code === "55P03") return false;
        throw error;
      } finally {
        await probe.query("ROLLBACK");
      }
    }

    /** Retiene la variante, arranca `path`, y cuando ya espera corre `whileWaiting` y suelta. */
    async function pathWaitingOnVariant(
      variantId: string,
      path: () => Promise<unknown>,
      whileWaiting: () => Promise<void>,
    ): Promise<PromiseSettledResult<unknown>> {
      await q("BEGIN");
      let gateOpen = true;
      try {
        await q("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [variantId]);
        const running = Promise.allSettled([path()]);
        await waitForBlockedBackends(testDb.superuserClient);
        await whileWaiting();
        await q("COMMIT");
        gateOpen = false;
        return (await running)[0]!;
      } finally {
        if (gateOpen) await q("ROLLBACK");
      }
    }

    function appFor(who: { userId: string; sessionId: string; granted: string[] }) {
      const app = Fastify();
      app.register(fastifyTRPCPlugin, {
        prefix: "/trpc",
        trpcOptions: {
          router: router({ sales: createSalesRouter(db, deps) }),
          createContext: ({ req, res }: CreateFastifyContextOptions) => ({
            requestId: req.id,
            userId: who.userId,
            tenantId: TENANT,
            audience: "staff" as const,
            sessionId: who.sessionId,
            mfaStatus: "satisfied" as const,
            grantedPermissions: new Set(who.granted),
            req,
            res,
          }),
        },
      });
      return app;
    }

    beforeAll(async () => {
      testDb = await startTestDb();
      for (const [tenant, slug] of [
        [TENANT, "c21"],
        [OTHER_TENANT, "c21-otro"],
      ] as const) {
        await q(
          "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
          [tenant, slug],
        );
        await q("SELECT app.seed_roles($1)", [tenant]);
      }
      const staff = [
        [OWNER, TENANT, "owner", OWNER_SESSION],
        [SELLER, TENANT, "vendedor", SELLER_SESSION],
        [MANAGER, TENANT, "manager", MANAGER_SESSION],
        [OTHER_OWNER, OTHER_TENANT, "owner", OTHER_SESSION],
      ] as const;
      for (const [id, tenant, role, session] of staff) {
        await q(
          "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $5)",
          [id, tenant, `c21-${id}`, `c21-${id}@test.local`, `Personal ${role}`],
        );
        await q(
          "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = $3",
          [tenant, id, role],
        );
        await q(
          "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
          [session, tenant, id],
        );
      }
      // Dos roles que reembolsan pero leen UNA sola de las dos cosas que la anulación necesita
      // leer: el ledger (`inventory.stock:read`) o los asientos (`accounting.journal:read`).
      for (const [userId, sessionId, code, permission] of [
        [LEDGER_ONLY, LEDGER_ONLY_SESSION, "c21_ledger_only", "inventory.stock:read"],
        [JOURNAL_ONLY, JOURNAL_ONLY_SESSION, "c21_journal_only", "accounting.journal:read"],
      ] as const) {
        const role = await q<{ id: string }>(
          "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id",
          [TENANT, code],
        );
        for (const granted of ["sales.order:read", "sales.order:refund", permission]) {
          await q(
            "INSERT INTO app.role_permissions (tenant_id, role_id, permission_code) VALUES ($1, $2, $3)",
            [TENANT, role.rows[0]!.id, granted],
          );
        }
        await q(
          "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
          [userId, TENANT, code, `${code}@test.local`],
        );
        await q(
          "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)",
          [TENANT, userId, role.rows[0]!.id],
        );
        await q(
          "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
          [sessionId, TENANT, userId],
        );
      }
      await q(
        "INSERT INTO app.sales_channels (id, tenant_id, code, name) VALUES ($1, $2, 'presencial', 'Mostrador'), ($3, $4, 'presencial', 'Mostrador')",
        [CHANNEL, TENANT, OTHER_CHANNEL, OTHER_TENANT],
      );

      db = new PrismaClient({
        datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "8" }),
      });
      probe = new Client({ connectionString: testDb.connectionUri });
      await probe.connect();
    }, 120_000);

    afterAll(async () => {
      await probe?.end();
      await db?.$disconnect();
      await testDb?.stop();
    });

    // -------------------------------------------------------------------
    describe("RN-VTA-03 · los movimientos originales quedan intactos y cada salida recibe su devolución espejo", () => {
      it("el dueño anula una venta de 3 unidades de dos lotes: las salidas no cambian, hay dos return_in espejo con las mismas capas, los lotes recuperan su saldo y el COGS queda en cero sin deriva", async () => {
        const variant = await seedVariant();
        const older = await seedLot(variant, 2, 1_400_000, {
          receivedAt: "2099-01-01T00:00:00Z",
          id: "ffffffff-0000-4000-8000-00000000c2a1",
        });
        const newer = await seedLot(variant, 5, 1_550_000, {
          receivedAt: "2099-02-01T00:00:00Z",
          id: "00000000-0000-4000-8000-00000000c2a2",
        });
        const orderId = await paid([{ variantId: variant, qty: "3" }]);
        expect((await orderRow(orderId)).cogs_pyg).toBe("4350000");
        const salesBefore = await movementsOf(orderId, "sale");
        const layersBefore = await layersOfMovements(salesBefore.map((m) => m.id));
        expect(await onHand(older)).toBe("0.000");
        expect(await onHand(newer)).toBe("4.000");

        const refunded = await refund(orderId);

        expect(refunded).toMatchObject({ id: orderId, status: "refunded" });
        expect(refunded.transitions.map((t) => [t.fromStatus, t.toStatus, t.reason])).toEqual([
          ["draft", "awaiting_payment", null],
          ["awaiting_payment", "paid", null],
          ["paid", "refunded", "Error de carga"],
        ]);
        // El ledger original, intacto: mismas filas, mismos valores, mismas capas.
        expect(await movementsOf(orderId, "sale")).toEqual(salesBefore);
        expect(await layersOfMovements(salesBefore.map((m) => m.id))).toEqual(layersBefore);
        // Una devolución por salida, espejo exacto, apuntando a la que revierte.
        const returns = await movementsOf(orderId, "return_in");
        expect(
          returns.map((m) => [m.reverses_movement_id, m.lot_id, m.qty, m.total_cost_pyg]),
        ).toEqual(
          salesBefore.map((m) => [m.id, m.lot_id, m.qty.replace("-", ""), m.total_cost_pyg]),
        );
        expect(returns.map((m) => m.sale_order_line_id)).toEqual(
          salesBefore.map((m) => m.sale_order_line_id),
        );
        expect(returns.every((m) => m.created_by === OWNER)).toBe(true);
        expect(returns.every((m) => m.occurred_at.getTime() === REFUND_AT.getTime())).toBe(true);
        expect(returns.every((m) => m.note === "Anulación " + refunded.code)).toBe(true);
        // Las mismas capas de costo, capa por capa.
        const returnLayers = await layersOfMovements(returns.map((m) => m.id));
        expect(
          returnLayers.map((l) => [l.lot_id, l.qty, l.unit_cost_pyg, l.total_cost_pyg]),
        ).toEqual(layersBefore.map((l) => [l.lot_id, l.qty, l.unit_cost_pyg, l.total_cost_pyg]));
        // Los lotes vuelven a su saldo y el costo vendido a cero.
        expect(await onHand(older)).toBe("2.000");
        expect(await onHand(newer)).toBe("5.000");
        await expectBooksBalanceAfterRefund(orderId);
      });

      it("un pedido de varias líneas y variantes se anula entero: cada lote vuelve a su saldo previo y cada línea queda en cero", async () => {
        const shared = await seedVariant();
        const other = await seedVariant();
        const first = await seedLot(shared, 3, 100, { receivedAt: "2099-01-01T00:00:00Z" });
        const second = await seedLot(shared, 4, 300, { receivedAt: "2099-02-01T00:00:00Z" });
        const third = await seedLot(other, 2, 5_000);
        const orderId = await paid([
          { variantId: shared, qty: "5" },
          { variantId: other, qty: "1" },
          { variantId: shared, qty: "1" },
        ]);
        expect(await lineCogs(orderId)).toEqual(["900", "5000", "300"]);

        await refund(orderId, managerCtx);

        expect(await lineCogs(orderId)).toEqual(["0", "0", "0"]);
        expect(await onHand(first)).toBe("3.000");
        expect(await onHand(second)).toBe("4.000");
        expect(await onHand(third)).toBe("2.000");
        expect((await movementsOf(orderId, "return_in")).length).toBe(
          (await movementsOf(orderId, "sale")).length,
        );
        await expectBooksBalanceAfterRefund(orderId);
      });

      it("un reloj serializado vuelve en estado returned (caso borde 14: lo decide la inspección) y suelto de la línea; el lote recupera su saldo y la unidad no se puede vender hasta liberarla", async () => {
        const variant = await seedVariant({
          kind: "watch",
          serialized: true,
          policy: "serial",
          price: 1_500_000,
        });
        const lot = await seedLot(variant, 3, 800_000);
        const unit = await seedUnit(variant, lot, "SN-C21-1");
        const orderId = await paid([{ variantId: variant, qty: "1", serialUnitId: unit }]);
        const sold = await q<{ status: string; sold_order_line_id: string | null }>(
          "SELECT status::text, sold_order_line_id FROM app.serialized_units WHERE id = $1",
          [unit],
        );
        expect(sold.rows[0]!.status).toBe("sold");

        await refund(orderId);

        const back = await q<{ status: string; sold_order_line_id: string | null }>(
          "SELECT status::text, sold_order_line_id FROM app.serialized_units WHERE id = $1",
          [unit],
        );
        expect(back.rows[0]).toEqual({ status: "returned", sold_order_line_id: null });
        const returned = await movementsOf(orderId, "return_in");
        expect(returned.map((m) => m.serial_unit_id)).toEqual([unit]);
        expect(await onHand(lot)).toBe("3.000");
        await expectBooksBalanceAfterRefund(orderId);
        // B-4 (WP-C21d, decisión de José del 2026-12-02): el saldo del lote ya repuso el reloj, pero
        // mientras no lo libere la inspección NO suma al disponible de la variante.
        expect(await stockOf(variant)).toEqual({ onHand: 3, reserved: 0, held: 1, available: 2 });
        // Mientras no la libere la inspección (WP-C21d), no se puede elegir para otra venta.
        const again = await rejection(
          sales.createOrder(
            db,
            ownerCtx,
            {
              channelId: CHANNEL,
              lines: [{ variantId: variant, qty: "1", serialUnitId: unit }],
            },
            deps,
          ),
        );
        expect(again.httpStatus).toBeGreaterThanOrEqual(400);
      });

      it("desde un estado posterior al cobro también se anula (RN-EST-02: shipped → refunded)", async () => {
        const variant = await seedVariant();
        const lot = await seedLot(variant, 3, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "2" }]);
        await q("UPDATE app.sale_orders SET status = 'shipped' WHERE id = $1", [orderId]);

        const refunded = await refund(orderId);

        expect(refunded.status).toBe("refunded");
        expect(await onHand(lot)).toBe("3.000");
        await expectBooksBalanceAfterRefund(orderId);
      });

      it("un pedido sin salidas (nada que devolver) se anula igual: solo cambia el estado", async () => {
        const variant = await seedVariant({ type: "supply" });
        // Un pedido cobrado a mano, sin salidas en el ledger.
        const manual = await sales.createOrder(
          db,
          ownerCtx,
          { channelId: CHANNEL, lines: [{ variantId: variant, qty: "1" }] },
          deps,
        );
        await q("UPDATE app.sale_orders SET status = 'paid' WHERE id = $1", [manual.id]);
        const before = await totalMovements();

        const refunded = await refund(manual.id);

        expect(refunded.status).toBe("refunded");
        expect(await totalMovements()).toBe(before);
      });
    });

    // -------------------------------------------------------------------
    describe("una sola anulación: doble anulación e idempotencia", () => {
      it("anular dos veces es un 409 del catálogo y no devuelve dos veces", async () => {
        const variant = await seedVariant();
        const lot = await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "2" }]);
        await refund(orderId);
        const movementsAfterFirst = await totalMovements();

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({ code: "CONFLICT_INVALID_TRANSITION", httpStatus: 409 });
        expect(await totalMovements()).toBe(movementsAfterFirst);
        expect(await onHand(lot)).toBe("5.000");
        await expectBooksBalanceAfterRefund(orderId);
      });

      it("la misma Idempotency-Key devuelve la respuesta guardada y no escribe otra vez; con otro contenido responde 409", async () => {
        const variant = await seedVariant();
        const lot = await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "2" }]);
        const otherId = await paid([{ variantId: variant, qty: "1" }]);
        const withKey = (id: string, key: string): IdempotencyRequest => ({
          scope: API_IDEMPOTENCY_SCOPE,
          key,
          requestHash: hashIdempotencyRequestBody({ id, reason: "Error de carga" }),
        });

        const first = await refund(orderId, ownerCtx, withKey(orderId, "anular-1"));
        const movements = await totalMovements();
        const second = await refund(orderId, ownerCtx, withKey(orderId, "anular-1"));
        const reused = await rejection(refund(otherId, ownerCtx, withKey(otherId, "anular-1")));

        expect(second).toEqual(first);
        expect(await totalMovements()).toBe(movements);
        expect(await onHand(lot)).toBe("4.000");
        expect(reused).toMatchObject({ code: "CONFLICT_IDEMPOTENCY_KEY_REUSE", httpStatus: 409 });
        expect((await orderRow(otherId)).status).toBe("paid");
      });

      it("dos anulaciones simultáneas del mismo pedido: una anula y la otra recibe 409; el ledger se revierte una sola vez", async () => {
        const variant = await seedVariant();
        const lot = await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "2" }]);

        const settled = await Promise.allSettled([refund(orderId), refund(orderId, managerCtx)]);

        expect(settled.map((s) => s.status).sort()).toEqual(["fulfilled", "rejected"]);
        const failure = settled.find((s) => s.status === "rejected") as PromiseRejectedResult;
        expect((failure.reason as { cause?: { code?: string } }).cause?.code).toBe(
          "CONFLICT_INVALID_TRANSITION",
        );
        expect((await movementsOf(orderId, "return_in")).length).toBe(1);
        expect(await onHand(lot)).toBe("5.000");
        await expectBooksBalanceAfterRefund(orderId);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-EST-02 · solo un pedido cobrado se anula", () => {
      it("un borrador, uno en espera de pago y uno cancelado dan 409 y no escriben nada", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const draft = await sales.createOrder(
          db,
          ownerCtx,
          { channelId: CHANNEL, lines: [{ variantId: variant, qty: "1" }] },
          deps,
        );
        const waiting = await sales.createOrder(
          db,
          ownerCtx,
          { channelId: CHANNEL, lines: [{ variantId: variant, qty: "1" }] },
          deps,
        );
        await sales.transitionOrder(
          db,
          ownerCtx,
          { id: waiting.id, toStatus: "awaiting_payment" },
          deps,
        );
        const cancelled = await sales.createOrder(
          db,
          ownerCtx,
          { channelId: CHANNEL, lines: [{ variantId: variant, qty: "1" }] },
          deps,
        );
        await sales.transitionOrder(
          db,
          ownerCtx,
          { id: cancelled.id, toStatus: "cancelled" },
          deps,
        );
        const before = await totalMovements();

        for (const id of [draft.id, waiting.id, cancelled.id]) {
          const rejected = await rejection(refund(id));
          expect(rejected).toMatchObject({ code: "CONFLICT_INVALID_TRANSITION", httpStatus: 409 });
        }

        expect(await totalMovements()).toBe(before);
      });
    });

    // -------------------------------------------------------------------
    describe("lo que la anulación no sabe deshacer se rechaza (409) sin escribir nada", () => {
      async function decantOrder() {
        const productId = await seedProduct("perfume");
        const bulk = await seedVariant({ productId, type: "bulk", uom: "ml" });
        const target = await seedVariant({
          productId,
          type: "decant",
          uom: "ml",
          sizeMl: 10,
          price: 245_000,
          madeToOrder: true,
          sourceVariantId: bulk,
        });
        const vial = await seedVariant({ type: "supply" });
        await q(
          "INSERT INTO app.bom_components (tenant_id, parent_variant_id, component_variant_id, qty_per_unit, uom) VALUES ($1, $2, $3, 1, 'unit')",
          [TENANT, target, vial],
        );
        await seedLot(bulk, 100, 11_972, {
          uom: "ml",
          status: "open_for_decant",
          openedAt: "2099-01-01T00:00:00Z",
        });
        await seedLot(vial, 20, 4_500);
        const sealed = await seedVariant();
        const sealedLot = await seedLot(sealed, 5, 2_000);
        const orderId = await paid([
          { variantId: sealed, qty: "1" },
          { variantId: target, qty: "2" },
        ]);
        return { orderId, sealedLot };
      }

      it("un pedido con una orden de fraccionamiento sin cancelar: el líquido ya fraccionado no vuelve a granel (decisión provisional)", async () => {
        const { orderId, sealedLot } = await decantOrder();
        const before = await totalMovements();

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({
          code: "CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS",
          httpStatus: 409,
        });
        expect(await totalMovements()).toBe(before);
        expect((await orderRow(orderId)).status).toBe("paid");
        expect(await onHand(sealedLot)).toBe("4.000");
      });

      it.each(["in_progress", "done"] as const)(
        "una orden de fraccionamiento %s también traba la anulación (409, caso borde 13): nada cambia",
        async (status) => {
          const { orderId, sealedLot } = await decantOrder();
          await q(
            status === "done"
              ? "UPDATE app.decant_work_orders SET status = 'done', waste_actual = 0, executed_at = now(), executed_by = $2 WHERE sale_order_id = $1"
              : "UPDATE app.decant_work_orders SET status = 'in_progress' WHERE sale_order_id = $1",
            status === "done" ? [orderId, OWNER] : [orderId],
          );
          const before = await totalMovements();

          const rejected = await rejection(refund(orderId));

          expect(rejected).toMatchObject({
            code: "CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS",
            httpStatus: 409,
          });
          expect(await totalMovements()).toBe(before);
          expect((await orderRow(orderId)).status).toBe("paid");
          expect(await onHand(sealedLot)).toBe("4.000");
        },
      );

      it("con la orden de fraccionamiento cancelada, la parte con movimientos se anula y el costo pendiente del decant sigue en cero", async () => {
        const { orderId, sealedLot } = await decantOrder();
        await q("UPDATE app.decant_work_orders SET status = 'cancelled' WHERE sale_order_id = $1", [
          orderId,
        ]);

        const refunded = await refund(orderId);

        expect(refunded.status).toBe("refunded");
        expect(await onHand(sealedLot)).toBe("5.000");
        expect(await lineCogs(orderId)).toEqual(["0", "0"]);
        await expectBooksBalanceAfterRefund(orderId);
      });

      it("un pedido con una seña aplicada: esta operación no la revierte", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        const customer = await q<{ id: string }>(
          "INSERT INTO app.customers (tenant_id, full_name) VALUES ($1, 'Cliente C21') RETURNING id",
          [TENANT],
        );
        // Desde 0044 la base exige que la seña y el pedido sean del mismo cliente y que el
        // contador `applied_pyg` cuadre con las aplicaciones al cierre de la transacción.
        await q("BEGIN");
        try {
          await q("UPDATE app.sale_orders SET customer_id = $2 WHERE id = $1", [
            orderId,
            customer.rows[0]!.id,
          ]);
          const deposit = await q<{ id: string }>(
            "INSERT INTO app.customer_deposits (tenant_id, customer_id, sale_order_id, amount_pyg, applied_pyg) VALUES ($1, $2, $3, 100000, 50000) RETURNING id",
            [TENANT, customer.rows[0]!.id, orderId],
          );
          await q(
            "INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg) VALUES ($1, $2, $3, 50000)",
            [TENANT, deposit.rows[0]!.id, orderId],
          );
          await q("COMMIT");
        } catch (error) {
          await q("ROLLBACK");
          throw error;
        }
        const before = await totalMovements();

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({
          code: "CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS",
          httpStatus: 409,
        });
        expect(await totalMovements()).toBe(before);
        expect((await orderRow(orderId)).status).toBe("paid");
      });

      it("un cobro del pedido (pending, captured…) traba la anulación; uno fallido no", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        await q(
          "INSERT INTO app.payments (tenant_id, sale_order_id, method, status, amount_pyg) VALUES ($1, $2, 'transfer_sipap', 'failed', 100000)",
          [TENANT, orderId],
        );
        await q(
          "INSERT INTO app.payments (tenant_id, sale_order_id, method, status, amount_pyg) VALUES ($1, $2, 'transfer_sipap', 'captured', 100000)",
          [TENANT, orderId],
        );
        const before = await totalMovements();

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({
          code: "CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS",
          httpStatus: 409,
        });
        expect(await totalMovements()).toBe(before);
        // Con solo el fallido (el cobro que no ocurrió) la anulación pasa.
        await q("DELETE FROM app.payments WHERE sale_order_id = $1 AND status = 'captured'", [
          orderId,
        ]);
        expect((await refund(orderId)).status).toBe("refunded");
      });

      it("un documento fiscal emitido traba la anulación (hace falta una nota de crédito); un borrador no", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        await q(
          "INSERT INTO app.fiscal_documents (tenant_id, sale_order_id, doc_type, status, exempt_pyg, total_pyg) VALUES ($1, $2, 'factura', 'draft', 100000, 100000)",
          [TENANT, orderId],
        );
        await q(
          "INSERT INTO app.fiscal_documents (tenant_id, sale_order_id, doc_type, status, exempt_pyg, total_pyg) VALUES ($1, $2, 'factura', 'sent', 100000, 100000)",
          [TENANT, orderId],
        );
        const before = await totalMovements();

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({
          code: "CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS",
          httpStatus: 409,
        });
        expect(await totalMovements()).toBe(before);
        await q("DELETE FROM app.fiscal_documents WHERE sale_order_id = $1 AND status = 'sent'", [
          orderId,
        ]);
        expect((await refund(orderId)).status).toBe("refunded");
      });

      it("una salida del pedido que ya tiene su devolución (revertida por otro camino): 409 y no se revierte el resto", async () => {
        const variant = await seedVariant();
        const lot = await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "2" }]);
        const sale = (await movementsOf(orderId, "sale"))[0]!;
        await q("BEGIN");
        await q(
          `INSERT INTO app.inventory_movements
             (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reference_type,
              reference_id, sale_order_line_id, reverses_movement_id)
           VALUES ($1, $2, $3, 2, 'unit', 'return_in', 2000, 'sale_order', $4, $5, $6)`,
          [TENANT, sale.lot_id, sale.variant_id, orderId, sale.sale_order_line_id, sale.id],
        );
        await q(
          `INSERT INTO app.movement_cost_allocations (tenant_id, movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg)
           SELECT $1, currval(pg_get_serial_sequence('app.inventory_movements', 'id')), lot_id, qty, unit_cost_pyg, total_cost_pyg
             FROM app.movement_cost_allocations WHERE movement_id = $2`,
          [TENANT, sale.id],
        );
        await q("COMMIT");
        const before = await totalMovements();

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({
          code: "CONFLICT_SALE_ORDER_ALREADY_REVERSED",
          httpStatus: 409,
        });
        expect(await totalMovements()).toBe(before);
        expect(await onHand(lot)).toBe("5.000");
        expect((await orderRow(orderId)).status).toBe("paid");
      });

      it("una salida sin línea (datos viejos o ETL) no se puede atribuir a ninguna: 409 y nada cambia", async () => {
        const variant = await seedVariant();
        const lot = await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        await q(
          "INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reference_type, reference_id) VALUES ($1, $2, $3, -1, 'unit', 'sale', 0, 'sale_order', $4)",
          [TENANT, lot, variant, orderId],
        );
        const before = await totalMovements();

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({
          code: "CONFLICT_REFUND_MOVEMENT_WITHOUT_LINE",
          httpStatus: 409,
        });
        expect(await totalMovements()).toBe(before);
        expect((await orderRow(orderId)).status).toBe("paid");
      });

      it("WP-B11g · la anulación agrega filas `refund` por el costo revertido y no reescribe las de la confirmación", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);

        await refund(orderId);

        const entries = await q<{ source: string; cogs: string }>(
          `SELECT source, sum(cogs_pyg)::text AS cogs FROM app.sale_cogs_entries
            WHERE sale_order_id = $1 GROUP BY source ORDER BY source`,
          [orderId],
        );
        expect(entries.rows).toEqual([
          { source: "confirm", cogs: "1000" },
          { source: "refund", cogs: "-1000" },
        ]);
      });

      it("un asiento contable del pedido: esta operación no lo revierte", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        const period = await q<{ id: string }>(
          "INSERT INTO app.accounting_periods (tenant_id, code, starts_on, ends_on) VALUES ($1, '2099-06', '2099-06-01', '2099-06-30') RETURNING id",
          [TENANT],
        );
        await q(
          "INSERT INTO app.journal_entries (tenant_id, period_id, entry_no, entry_date, memo, source_type, source_id) VALUES ($1, $2, 1, '2099-06-15', 'Venta', 'sale_order', $3)",
          [TENANT, period.rows[0]!.id, orderId],
        );

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({
          code: "CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS",
          httpStatus: 409,
        });
        expect((await orderRow(orderId)).status).toBe("paid");
      });

      it("un lote sellado que se abrió para decantar después de la venta no recibe la devolución: 409 y nada cambia", async () => {
        const variant = await seedVariant({ kind: "perfume", type: "sealed", sizeMl: 100 });
        const lot = await seedLot(variant, 1, 80_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        await q(
          "UPDATE app.inventory_lots SET status = 'open_for_decant', opened_at = now() WHERE id = $1",
          [lot],
        );
        const before = await totalMovements();

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({
          code: "CONFLICT_REFUND_LOT_NOT_RETURNABLE",
          httpStatus: 409,
        });
        expect(await totalMovements()).toBe(before);
        expect((await orderRow(orderId)).status).toBe("paid");
      });

      it("una unidad serializada que ya no figura como vendida en esta venta: 409 y nada cambia", async () => {
        const variant = await seedVariant({
          kind: "watch",
          serialized: true,
          policy: "serial",
          price: 1_500_000,
        });
        const lot = await seedLot(variant, 3, 800_000);
        const unit = await seedUnit(variant, lot, "SN-C21-2");
        const orderId = await paid([{ variantId: variant, qty: "1", serialUnitId: unit }]);
        await q("UPDATE app.serialized_units SET status = 'damaged' WHERE id = $1", [unit]);
        const before = await totalMovements();

        const rejected = await rejection(refund(orderId));

        expect(rejected).toMatchObject({
          code: "CONFLICT_SERIAL_UNIT_NOT_RETURNABLE",
          httpStatus: 409,
        });
        expect(await totalMovements()).toBe(before);
        expect(await onHand(lot)).toBe("2.000");
      });

      // WP-C21d, pregunta 2: una devolución no repone el saldo de un lote que no se vende. Decisión
      // provisional (docs/decisiones/WP-C21d.md): se rechaza, no vuelve a otro lote.
      it.each(["quarantine", "damaged", "depleted"] as const)(
        "un lote que pasó a %s después de la venta no recibe la devolución: 409, nada cambia y el saldo queda como estaba",
        async (lotStatus) => {
          const variant = await seedVariant();
          const lot = await seedLot(variant, 5, 1_000);
          const orderId = await paid([{ variantId: variant, qty: "2" }]);
          await q("UPDATE app.inventory_lots SET status = $2::app.lot_status WHERE id = $1", [
            lot,
            lotStatus,
          ]);
          const before = await totalMovements();

          const rejected = await rejection(refund(orderId));

          expect(rejected).toMatchObject({
            code: "CONFLICT_REFUND_LOT_NOT_RETURNABLE",
            httpStatus: 409,
          });
          expect(await totalMovements()).toBe(before);
          expect(await onHand(lot)).toBe("3.000");
          expect((await orderRow(orderId)).status).toBe("paid");
          expect(await driftRows()).toBe(0);
        },
      );
    });

    // -------------------------------------------------------------------
    describe("RN-VTA-04 · WP-C21d · una unidad devuelta no se vende hasta que la inspección la libere", () => {
      it("un pedido que eligió una unidad que mientras tanto quedó returned no se confirma: 409 y no se mueve nada", async () => {
        const variant = await seedVariant({
          kind: "watch",
          serialized: true,
          policy: "serial",
          price: 1_500_000,
        });
        const lot = await seedLot(variant, 3, 800_000);
        const unit = await seedUnit(variant, lot, "SN-C21D-1");
        currentNow = CONFIRM_AT;
        const order = await sales.createOrder(
          db,
          ownerCtx,
          { channelId: CHANNEL, lines: [{ variantId: variant, qty: "1", serialUnitId: unit }] },
          deps,
        );
        await sales.transitionOrder(
          db,
          ownerCtx,
          { id: order.id, toStatus: "awaiting_payment" },
          deps,
        );
        // La unidad se vendió por otro lado y volvió: por el camino legal, sold → returned.
        await q("UPDATE app.serialized_units SET status = 'sold' WHERE id = $1", [unit]);
        await q("UPDATE app.serialized_units SET status = 'returned' WHERE id = $1", [unit]);
        const before = await totalMovements();

        const rejected = await rejection(
          sales.confirmOrder(db, sellerCtx, { id: order.id }, deps, null),
        );

        expect(rejected).toMatchObject({
          code: "CONFLICT_SERIAL_UNIT_UNAVAILABLE",
          httpStatus: 409,
        });
        expect(await totalMovements()).toBe(before);
        expect(await onHand(lot)).toBe("3.000");
        expect((await orderRow(order.id)).status).toBe("awaiting_payment");
      });
    });

    // -------------------------------------------------------------------
    describe("RN-SER-05 · WP-C21d · la inspección de un reloj anulado, con la venta y la anulación en el medio", () => {
      async function watchSold(serial: string) {
        const variant = await seedVariant({
          kind: "watch",
          serialized: true,
          policy: "serial",
          price: 1_500_000,
        });
        const lot = await seedLot(variant, 3, 800_000);
        const unit = await seedUnit(variant, lot, serial);
        const orderId = await paid([{ variantId: variant, qty: "1", serialUnitId: unit }]);
        return { variant, lot, unit, orderId };
      }

      it("de punta a punta: se vende, se anula, se inspecciona a available y se vende otra vez; el disponible y el ledger cierran en cada paso", async () => {
        const { variant, lot, unit, orderId } = await watchSold("SN-C21D-E2E");
        await refund(orderId);
        expect(await stockOf(variant)).toEqual({ onHand: 3, reserved: 0, held: 1, available: 2 });

        const released = await releaseUnit(unit);

        expect(released).toMatchObject({ id: unit, status: "available", soldOrderLineId: null });
        expect(await stockOf(variant)).toEqual({ onHand: 3, reserved: 0, held: 0, available: 3 });
        const second = await paid([{ variantId: variant, qty: "1", serialUnitId: unit }]);
        const resold = await q<{ status: string; sold_order_line_id: string | null }>(
          "SELECT status::text, sold_order_line_id FROM app.serialized_units WHERE id = $1",
          [unit],
        );
        expect(resold.rows[0]!.status).toBe("sold");
        expect(resold.rows[0]!.sold_order_line_id).not.toBeNull();
        expect(await onHand(lot)).toBe("2.000");
        expect(await stockOf(variant)).toEqual({ onHand: 2, reserved: 0, held: 0, available: 2 });
        expect((await orderRow(second)).status).toBe("paid");
        expect(await driftRows()).toBe(0);
      });

      it("la unidad de otro tenant no se libera: 404 y no cambia (RLS y filtro por tenant)", async () => {
        const { unit, orderId } = await watchSold("SN-C21D-TENANT");
        await refund(orderId);

        const rejected = await rejection(releaseUnit(unit, otherCtx));

        expect(rejected).toMatchObject({ code: "NOT_FOUND", httpStatus: 404 });
        const row = await q<{ status: string }>(
          "SELECT status::text FROM app.serialized_units WHERE id = $1",
          [unit],
        );
        expect(row.rows[0]!.status).toBe("returned");
      });

      // WP-E08b: la cola de inspección (`inventory.serial.returned`) que lee la pantalla del admin.
      const listReturned = (who: sales.SalesContext = ownerCtx) =>
        inventoryService.listReturnedSerializedUnits(
          db,
          {
            audience: "staff",
            userId: who.userId,
            tenantId: who.tenantId,
            sessionId: who.sessionId,
            requestId: "req-returned",
            req: { ip: "127.0.0.1", headers: {} },
          } as unknown as RequestContext,
          { limit: 100 },
        );

      it("WP-E08b · la cola de inspección lista la unidad anulada con su serie, su lote y el pedido que la devolvió, sin costos; al liberarla sale de la cola", async () => {
        const { variant, lot, unit, orderId } = await watchSold("SN-E08B-COLA");
        expect((await listReturned()).items.map((item) => item.id)).not.toContain(unit);
        await refund(orderId);
        const facts = await q<{
          sku: string;
          lot_code: string | null;
          returned_at: Date;
          order_code: string;
        }>(
          `SELECT v.sku::text AS sku, l.lot_code, m.occurred_at AS returned_at, o.code AS order_code
             FROM app.serialized_units u
             JOIN app.product_variants v ON v.id = u.variant_id
             JOIN app.inventory_lots l ON l.id = u.lot_id
             JOIN app.inventory_movements m
               ON m.serial_unit_id = u.id AND m.movement_type = 'return_in'
             JOIN app.sale_orders o ON o.id = m.reference_id
            WHERE u.id = $1`,
          [unit],
        );
        const expected = facts.rows[0]!;

        const queued = (await listReturned()).items.find((item) => item.id === unit);

        expect(queued).toEqual({
          id: unit,
          serialNumber: "SN-E08B-COLA",
          variantId: variant,
          sku: expected.sku,
          productName: expect.any(String),
          lotId: lot,
          lotCode: expected.lot_code,
          returnedOrderId: orderId,
          returnedOrderCode: expected.order_code,
          returnedAt: expected.returned_at.toISOString(),
        });

        await releaseUnit(unit, ownerCtx, "quarantine");

        expect((await listReturned()).items.map((item) => item.id)).not.toContain(unit);
      });

      it("WP-E08b · la cola de inspección es del tenant: el de otro tenant no ve la unidad devuelta", async () => {
        const { unit, orderId } = await watchSold("SN-E08B-TENANT");
        await refund(orderId);

        expect((await listReturned()).items.map((item) => item.id)).toContain(unit);
        expect((await listReturned(otherCtx)).items.map((item) => item.id)).not.toContain(unit);
      });

      it("humo de concurrencia · anular una venta de otra unidad del mismo lote e inspeccionar esta a la vez: las dos terminan, sin interbloqueo ni 500 (el ORDEN de bloqueo lo prueban las sondas NOWAIT de inventory.integration.test.ts)", async () => {
        const variant = await seedVariant({
          kind: "watch",
          serialized: true,
          policy: "serial",
          price: 1_500_000,
        });
        const lot = await seedLot(variant, 4, 800_000);
        const returnedUnit = await seedUnit(variant, lot, "SN-C21D-RACE-A");
        const soldUnit = await seedUnit(variant, lot, "SN-C21D-RACE-B");
        const firstOrder = await paid([
          { variantId: variant, qty: "1", serialUnitId: returnedUnit },
        ]);
        await refund(firstOrder);
        const secondOrder = await paid([{ variantId: variant, qty: "1", serialUnitId: soldUnit }]);

        // Con la variante retenida, las dos operaciones llegan y esperan en el MISMO punto: al soltarla,
        // se ordenan por el bloqueo (variante, lote, unidad) y no pueden cruzarse.
        const settled = await pathWaitingOnVariant(
          variant,
          async () => {
            currentNow = REFUND_AT;
            return Promise.allSettled([
              sales.refundOrder(
                db,
                ownerCtx,
                { id: secondOrder, reason: "Error de carga" },
                deps,
                null,
              ),
              releaseUnit(returnedUnit),
            ]);
          },
          async () => {
            await waitForBlockedBackends(testDb.superuserClient, { count: 2 });
          },
        );

        expect(settled.status).toBe("fulfilled");
        const results = (settled as PromiseFulfilledResult<PromiseSettledResult<unknown>[]>).value;
        expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
        const states = await q<{ serial_number: string; status: string }>(
          "SELECT serial_number, status::text FROM app.serialized_units WHERE lot_id = $1 ORDER BY serial_number",
          [lot],
        );
        expect(states.rows.map((row) => [row.serial_number, row.status])).toEqual([
          ["SN-C21D-RACE-A", "available"],
          ["SN-C21D-RACE-B", "returned"],
        ]);
        expect(await onHand(lot)).toBe("4.000");
        expect(await stockOf(variant)).toEqual({ onHand: 4, reserved: 0, held: 1, available: 3 });
        expect(await driftRows()).toBe(0);
      });
    });

    // -------------------------------------------------------------------
    describe("docs/api-conventions.md §4.3 · §9 · quién puede anular", () => {
      it("el vendedor (sales.order:write, sin refund) y quien solo lee reciben 403; quien no tiene nada del módulo, 404; y el pedido no cambia", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        const nobody = appFor({ userId: OWNER, sessionId: OWNER_SESSION, granted: [] });
        const seller = appFor({
          userId: SELLER,
          sessionId: SELLER_SESSION,
          granted: ["sales.order:read", "sales.order:write"],
        });
        try {
          const hidden = await nobody.inject({
            method: "POST",
            url: "/trpc/sales.order.refund",
            payload: { id: orderId, reason: "x" },
          });
          const forbidden = await seller.inject({
            method: "POST",
            url: "/trpc/sales.order.refund",
            payload: { id: orderId, reason: "x" },
          });

          expect(hidden.statusCode).toBe(404);
          expect(forbidden.statusCode).toBe(403);
          expect((await orderRow(orderId)).status).toBe("paid");
        } finally {
          await nobody.close();
          await seller.close();
        }
      });

      it("quien reembolsa pero lee solo UNA de las dos cosas que la anulación necesita (el ledger o los asientos) recibe 403 y no se escribe nada", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        // Un asiento del pedido: si la guarda de asientos se saltara en silencio por falta de
        // lectura, quien solo lee el ledger anularía igual y se llevaría puesta la contabilidad.
        const period = await q<{ id: string }>(
          "INSERT INTO app.accounting_periods (tenant_id, code, starts_on, ends_on) VALUES ($1, '2099-07', '2099-07-01', '2099-07-31') RETURNING id",
          [TENANT],
        );
        await q(
          "INSERT INTO app.journal_entries (tenant_id, period_id, entry_no, entry_date, memo, source_type, source_id) VALUES ($1, $2, 2, '2099-07-15', 'Venta', 'sale_order', $3)",
          [TENANT, period.rows[0]!.id, orderId],
        );
        const before = await totalMovements();

        for (const who of [ledgerOnlyCtx, journalOnlyCtx]) {
          const rejected = await rejection(refund(orderId, who));
          expect(rejected).toMatchObject({
            code: "FORBIDDEN_INSUFFICIENT_PERMISSION",
            httpStatus: 403,
          });
        }

        expect(await totalMovements()).toBe(before);
        expect((await orderRow(orderId)).status).toBe("paid");
      });

      it("el servicio no se fía del router: quien no lee ni el ledger ni los asientos (el vendedor) no anula aunque llegue (403 antes de escribir)", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        const before = await totalMovements();

        const rejected = await rejection(refund(orderId, sellerCtx));

        expect(rejected).toMatchObject({
          code: "FORBIDDEN_INSUFFICIENT_PERMISSION",
          httpStatus: 403,
        });
        expect(await totalMovements()).toBe(before);
        expect((await orderRow(orderId)).status).toBe("paid");
      });

      it("el pedido de otro tenant no existe para quien anula: 404", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 1_000);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);

        const rejected = await rejection(refund(orderId, otherCtx));

        expect(rejected).toMatchObject({ code: "NOT_FOUND", httpStatus: 404 });
        expect((await orderRow(orderId)).status).toBe("paid");
      });

      it("por HTTP, el dueño anula con Idempotency-Key, el segundo envío devuelve lo mismo, el motivo es obligatorio y la respuesta no lleva costos", async () => {
        const variant = await seedVariant();
        const lot = await seedLot(variant, 5, 31_415);
        const orderId = await paid([{ variantId: variant, qty: "2" }]);
        const app = appFor({
          userId: OWNER,
          sessionId: OWNER_SESSION,
          granted: ["sales.order:read", "sales.order:write", "sales.order:refund"],
        });
        try {
          const send = (payload: Record<string, unknown>) =>
            app.inject({
              method: "POST",
              url: "/trpc/sales.order.refund",
              headers: { "idempotency-key": "http-anular-1" },
              payload,
            });
          const noReason = await send({ id: orderId });
          const first = await send({ id: orderId, reason: "Cliente se arrepintió" });
          const second = await send({ id: orderId, reason: "Cliente se arrepintió" });

          expect(noReason.statusCode).toBe(400);
          expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
          expect(second.json().result.data).toEqual(first.json().result.data);
          expect(first.json().result.data.status).toBe("refunded");
          expect(first.body).not.toMatch(/31415|62830|cogs/i);
          expect(await onHand(lot)).toBe("5.000");
        } finally {
          await app.close();
        }
      });
    });

    // -------------------------------------------------------------------
    describe("la respuesta, la auditoría y la clave de idempotencia no llevan costos", () => {
      it("sin importes de costo en ninguna de las tres", async () => {
        const variant = await seedVariant();
        await seedLot(variant, 5, 777_123);
        const orderId = await paid([{ variantId: variant, qty: "2" }]);
        const input = { id: orderId, reason: "Error de carga" };
        const idempotency: IdempotencyRequest = {
          scope: API_IDEMPOTENCY_SCOPE,
          key: "anular-sin-costos",
          requestHash: hashIdempotencyRequestBody(input),
        };

        const refunded = await refund(orderId, ownerCtx, idempotency);

        expect(JSON.stringify(refunded)).not.toMatch(/777123|1554246|cogs|cost/i);
        const stored = await q<{ response: unknown }>(
          "SELECT response FROM app.idempotency_keys WHERE key = 'anular-sin-costos'",
        );
        expect(JSON.stringify(stored.rows[0]!.response)).not.toMatch(/777123|1554246|cogs|cost/i);
        const audit = await q<{ before: unknown; after: unknown }>(
          "SELECT before, after FROM app.audit_log WHERE entity_id = $1 AND action = 'sales.order.refund'",
          [orderId],
        );
        expect(audit.rows).toHaveLength(1);
        expect(audit.rows[0]).toEqual({
          before: { status: "paid" },
          after: {
            status: "refunded",
            movementsReversed: 1,
            costLayers: 1,
            serialUnitsReturned: 0,
          },
        });
      });
    });

    // -------------------------------------------------------------------
    describe("RN-RES-07 · el pedido, después las variantes, después los lotes ascendentes", () => {
      it("toma el PEDIDO antes que la variante, y la variante antes que cualquier lote: mientras espera la variante, retiene el pedido y ningún lote ni devolución", async () => {
        const variant = await seedVariant({ id: "00000000-0000-4000-8000-00000000c2f1" });
        const lot = await seedLot(variant, 5, 100);
        const orderId = await paid([{ variantId: variant, qty: "1" }]);
        const before = await totalMovements();

        const outcome = await pathWaitingOnVariant(
          variant,
          () => refund(orderId),
          async () => {
            expect(await canLock("sale_orders", orderId)).toBe(false);
            expect(await canLock("inventory_lots", lot)).toBe(true);
            expect(await totalMovements()).toBe(before);
          },
        );

        expect(outcome.status).toBe("fulfilled");
        expect(await onHand(lot)).toBe("5.000");
      });

      it("dos anulaciones que comparten dos variantes con las líneas en orden contrario no se interbloquean", async () => {
        const low = await seedVariant({ id: "00000000-0000-4000-8000-00000000c2f2" });
        const high = await seedVariant({ id: "ffffffff-0000-4000-8000-00000000c2f3" });
        const lowLot = await seedLot(low, 10, 100, { id: "00000000-0000-4000-8000-00000000c2f4" });
        const highLot = await seedLot(high, 10, 200, {
          id: "ffffffff-0000-4000-8000-00000000c2f5",
        });
        const a = await paid([
          { variantId: low, qty: "1" },
          { variantId: high, qty: "1" },
        ]);
        const b = await paid([
          { variantId: high, qty: "2" },
          { variantId: low, qty: "2" },
        ]);

        const settled = await Promise.allSettled([refund(a), refund(b, managerCtx)]);

        expect(settled.map((s) => s.status)).toEqual(["fulfilled", "fulfilled"]);
        expect(await onHand(lowLot)).toBe("10.000");
        expect(await onHand(highLot)).toBe("10.000");
        await expectBooksBalanceAfterRefund(a);
        await expectBooksBalanceAfterRefund(b);
      });
    });
  },
);

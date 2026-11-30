import { PrismaClient } from "@joda/db";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { API_IDEMPOTENCY_SCOPE, hashIdempotencyRequestBody } from "../../middleware/idempotency.js";
import { router } from "../../trpc/trpc.js";
import * as deposits from "./depositService.js";
import { createSalesRouter } from "./router.js";
import * as sales from "./service.js";

// RF-VTA-07 y RF-VTA-08 (WP-C20), RN-SEN-01…03: registrar una seña (pasivo, nunca ingreso), aplicarla
// a un pedido en espera de pago (total o parcialmente, sin pasar lo recibido ni el total del pedido,
// solo del mismo cliente), desvincularla de un borrador y devolverla (lo devuelto más lo aplicado no
// supera lo recibido). Postgres real, el rol `joda_api` y los roles sembrados de verdad.
//
// El reloj va en 2099: las reservas de `awaiting_payment` vencen según el `now()` de la base (el real).
const TENANT = "c2000000-0000-4000-a000-000000000001";
const OTHER_TENANT = "c2000000-0000-4000-a000-000000000002";
const OWNER = "c2000000-0000-4000-a000-0000000000a1";
const SELLER = "c2000000-0000-4000-a000-0000000000a2";
const MANAGER = "c2000000-0000-4000-a000-0000000000a3";
const OTHER_OWNER = "c2000000-0000-4000-a000-0000000000a4";
const WAREHOUSE = "c2000000-0000-4000-a000-0000000000a5";
const READER = "c2000000-0000-4000-a000-0000000000a6";
const REFUND_ONLY = "c2000000-0000-4000-a000-0000000000a7";
const REFUND_BLIND = "c2000000-0000-4000-a000-0000000000a8";
const CANCEL_BLIND = "c2000000-0000-4000-a000-0000000000a9";
const OWNER_SESSION = "c2000000-0000-4000-a000-0000000000b1";
const SELLER_SESSION = "c2000000-0000-4000-a000-0000000000b2";
const MANAGER_SESSION = "c2000000-0000-4000-a000-0000000000b3";
const OTHER_SESSION = "c2000000-0000-4000-a000-0000000000b4";
const WAREHOUSE_SESSION = "c2000000-0000-4000-a000-0000000000b5";
const READER_SESSION = "c2000000-0000-4000-a000-0000000000b6";
const REFUND_ONLY_SESSION = "c2000000-0000-4000-a000-0000000000b7";
const REFUND_BLIND_SESSION = "c2000000-0000-4000-a000-0000000000b8";
const CANCEL_BLIND_SESSION = "c2000000-0000-4000-a000-0000000000b9";
const CHANNEL = "c2000000-0000-4000-a000-0000000000c1";
const OTHER_CHANNEL = "c2000000-0000-4000-a000-0000000000c2";

const LIST_URL = `/trpc/sales.deposit.list?input=${encodeURIComponent("{}")}`;
const NOW = new Date("2099-06-15T12:00:00.000Z");
const clock = { now: () => NOW };
const deps: sales.SalesServiceDeps = { clock };
const auditMeta = { ip: "127.0.0.1", userAgent: "deposits-test", requestId: "req-deposits" };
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
const warehouseCtx = ctxOf(WAREHOUSE, WAREHOUSE_SESSION);
const readerCtx = ctxOf(READER, READER_SESSION);
const refundOnlyCtx = ctxOf(REFUND_ONLY, REFUND_ONLY_SESSION);
// Anula (y lee el ledger y los asientos) pero NO lee señas: la guarda de C21 sobre las aplicaciones
// le vería cero filas bajo RLS (0044). Y otro que cancela pedidos sin leer señas.
const refundBlindCtx = ctxOf(REFUND_BLIND, REFUND_BLIND_SESSION);
const cancelBlindCtx = ctxOf(CANCEL_BLIND, CANCEL_BLIND_SESSION);

interface Rejection {
  readonly code: string;
  readonly httpStatus: number;
}

describe(
  "RF-VTA-07 · RF-VTA-08 · señas: registrar, aplicar, desvincular y devolver (WP-C20)",
  { timeout: 180_000 },
  () => {
    let testDb: TestDb;
    let db: PrismaClient;
    let counter = 0;
    let variantId: string;

    const q = <Row extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values: unknown[] = [],
    ) => testDb.superuserClient.query<Row>(text, values);

    // -------------------------------------------------------------------
    // Siembra
    // -------------------------------------------------------------------
    async function seedCustomer(tenant = TENANT): Promise<string> {
      const n = ++counter;
      const row = await q<{ id: string }>(
        "INSERT INTO app.customers (tenant_id, full_name) VALUES ($1, $2) RETURNING id",
        [tenant, `Cliente ${n}`],
      );
      return row.rows[0]!.id;
    }

    async function seedStockedVariant(): Promise<string> {
      const n = ++counter;
      const product = await q<{ id: string }>(
        "INSERT INTO app.products (tenant_id, kind, slug, name) VALUES ($1, 'accessory', $2, $3) RETURNING id",
        [TENANT, `c20-${n}`, `Producto ${n}`],
      );
      const variant = await q<{ id: string }>(
        `INSERT INTO app.product_variants (tenant_id, product_id, sku, variant_type, uom, price_pyg)
         VALUES ($1, $2, $3, 'unit', 'unit', 100000) RETURNING id`,
        [TENANT, product.rows[0]!.id, `C20-${n}`],
      );
      const id = variant.rows[0]!.id;
      const lot = await q<{ id: string }>(
        `INSERT INTO app.inventory_lots
           (tenant_id, variant_id, status, qty_initial, uom, unit_cost_minor, currency, fx_rate_to_pyg,
            landed_cost_pyg, unit_landed_cost_pyg, received_at)
         VALUES ($1, $2, 'available', 500, 'unit', 1000, 'PYG', 1, 500000, 1000, now()) RETURNING id`,
        [TENANT, id],
      );
      await q(
        "INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg) VALUES ($1, $2, $3, 500, 'unit', 'purchase_receipt', 500000)",
        [TENANT, lot.rows[0]!.id, id],
      );
      return id;
    }

    /** Un pedido de `units` unidades de 100.000 (total = units × 100.000) en el estado pedido. */
    async function seedOrder(
      customerId: string | null,
      units: number,
      status: "draft" | "awaiting_payment" = "awaiting_payment",
    ): Promise<string> {
      const order = await sales.createOrder(
        db,
        ownerCtx,
        {
          channelId: CHANNEL,
          ...(customerId !== null && { customerId }),
          lines: [{ variantId, qty: String(units) }],
        },
        deps,
      );
      if (status === "awaiting_payment") {
        await sales.transitionOrder(
          db,
          ownerCtx,
          { id: order.id, toStatus: "awaiting_payment" },
          deps,
        );
      }
      return order.id;
    }

    const register = (customerId: string, amountPyg: string, who = ownerCtx, extra = {}) =>
      deposits.createDeposit(db, who, { customerId, amountPyg, ...extra }, deps, null);

    const apply = (
      depositId: string,
      saleOrderId: string,
      amountPyg: string,
      who = ownerCtx,
      idempotency: IdempotencyRequest | null = null,
    ) => deposits.applyDeposit(db, who, { depositId, saleOrderId, amountPyg }, deps, idempotency);

    const refund = (
      depositId: string,
      amountPyg: string,
      who = ownerCtx,
      idempotency: IdempotencyRequest | null = null,
    ) =>
      deposits.refundDepositAmount(
        db,
        who,
        { depositId, amountPyg, reason: "El cliente desistió" },
        deps,
        idempotency,
      );

    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    const keyed = (key: string, input: unknown): IdempotencyRequest => ({
      scope: API_IDEMPOTENCY_SCOPE,
      key,
      requestHash: hashIdempotencyRequestBody(input),
    });

    async function rejection(promise: Promise<unknown>): Promise<Rejection> {
      try {
        await promise;
      } catch (error) {
        const cause = (error as { cause?: { code?: string; httpStatus?: number } }).cause;
        return { code: cause?.code ?? "SIN_CODIGO", httpStatus: cause?.httpStatus ?? 0 };
      }
      throw new Error("se esperaba un rechazo y la operación terminó");
    }

    // -------------------------------------------------------------------
    // Lecturas (superusuario)
    // -------------------------------------------------------------------
    async function depositRow(id: string) {
      const row = await q<{
        amount: string;
        applied: string;
        refunded: string;
        sale_order_id: string | null;
      }>(
        "SELECT amount_pyg::text AS amount, applied_pyg::text AS applied, refunded_pyg::text AS refunded, sale_order_id FROM app.customer_deposits WHERE id = $1",
        [id],
      );
      return row.rows[0]!;
    }

    async function applicationsOf(depositId: string) {
      const rows = await q<{ sale_order_id: string; amount: string; applied_by: string | null }>(
        "SELECT sale_order_id, amount_pyg::text AS amount, applied_by FROM app.customer_deposit_applications WHERE deposit_id = $1 ORDER BY applied_at, id",
        [depositId],
      );
      return rows.rows;
    }

    async function eventsOf(depositId: string) {
      const rows = await q<{
        event_code: string;
        reason: string;
        payload: Record<string, string | null>;
      }>(
        "SELECT event_code, reason, payload FROM app.unposted_events WHERE source_id = $1 ORDER BY id",
        [depositId],
      );
      return rows.rows;
    }

    async function orderStatus(id: string): Promise<string> {
      const row = await q<{ status: string }>(
        "SELECT status::text AS status FROM app.sale_orders WHERE id = $1",
        [id],
      );
      return row.rows[0]!.status;
    }

    async function auditOf(action: string, entityId: string) {
      const rows = await q<{
        before: Record<string, unknown> | null;
        after: Record<string, unknown> | null;
      }>(
        "SELECT before, after FROM app.audit_log WHERE action = $1 AND entity_id = $2 ORDER BY id",
        [action, entityId],
      );
      return rows.rows;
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
        [TENANT, "c20"],
        [OTHER_TENANT, "c20-otro"],
      ] as const) {
        await q(
          "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
          [tenant, slug],
        );
        await q("SELECT app.seed_roles($1)", [tenant]);
      }
      // Las reglas de posteo sembradas (apagadas): `deposit.received` y `deposit.applied`.
      await q("SELECT app.seed_posting_rules($1)", [TENANT]);
      const staff = [
        [OWNER, TENANT, "owner", OWNER_SESSION],
        [SELLER, TENANT, "vendedor", SELLER_SESSION],
        [MANAGER, TENANT, "manager", MANAGER_SESSION],
        [WAREHOUSE, TENANT, "deposito", WAREHOUSE_SESSION],
        [OTHER_OWNER, OTHER_TENANT, "owner", OTHER_SESSION],
      ] as const;
      const addStaff = async (id: string, tenant: string, roleId: string, session: string) => {
        await q(
          "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
          [id, tenant, `c20-${id}`, `c20-${id}@test.local`],
        );
        await q(
          "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)",
          [tenant, id, roleId],
        );
        await q(
          "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
          [session, tenant, id],
        );
      };
      for (const [id, tenant, role, session] of staff) {
        const roleRow = await q<{ id: string }>(
          "SELECT id FROM app.roles WHERE tenant_id = $1 AND code = $2",
          [tenant, role],
        );
        await addStaff(id, tenant, roleRow.rows[0]!.id, session);
      }
      // Un rol que solo lee señas y otro que reembolsa pero no las escribe.
      for (const [userId, sessionId, code, permissions] of [
        [READER, READER_SESSION, "c20_reader", ["accounting.deposit:read"]],
        [
          REFUND_ONLY,
          REFUND_ONLY_SESSION,
          "c20_refund_only",
          ["sales.order:read", "sales.order:refund", "accounting.deposit:read"],
        ],
        [
          REFUND_BLIND,
          REFUND_BLIND_SESSION,
          "c20_refund_blind",
          [
            "sales.order:read",
            "sales.order:refund",
            "inventory.stock:read",
            "accounting.journal:read",
          ],
        ],
        [
          CANCEL_BLIND,
          CANCEL_BLIND_SESSION,
          "c20_cancel_blind",
          ["sales.order:read", "sales.order:write"],
        ],
      ] as const) {
        const role = await q<{ id: string }>(
          "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id",
          [TENANT, code],
        );
        for (const granted of permissions) {
          await q(
            "INSERT INTO app.role_permissions (tenant_id, role_id, permission_code) VALUES ($1, $2, $3)",
            [TENANT, role.rows[0]!.id, granted],
          );
        }
        await addStaff(userId, TENANT, role.rows[0]!.id, sessionId);
      }
      await q(
        "INSERT INTO app.sales_channels (id, tenant_id, code, name) VALUES ($1, $2, 'presencial', 'Mostrador'), ($3, $4, 'presencial', 'Mostrador')",
        [CHANNEL, TENANT, OTHER_CHANNEL, OTHER_TENANT],
      );
      db = new PrismaClient({
        datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "8" }),
      });
      variantId = await seedStockedVariant();
    }, 180_000);

    afterAll(async () => {
      await db?.$disconnect();
      await testDb?.stop();
    });

    // -------------------------------------------------------------------
    describe("RN-SEN-01 · la seña recibida es un pasivo: queda como hecho contable, no como ingreso ni asiento", () => {
      it("el vendedor registra una seña de 500.000: todo queda disponible, con su evento deposit.received en la bandeja y su auditoría", async () => {
        const customer = await seedCustomer();

        const created = await register(customer, "500000", sellerCtx, {
          expiresAt: "2099-12-31",
          notes: "Seña por un Sauvage",
        });

        expect(created).toMatchObject({
          customerId: customer,
          saleOrderId: null,
          amountPyg: "500000",
          appliedPyg: "0",
          refundedPyg: "0",
          availablePyg: "500000",
          expiresAt: "2099-12-31",
          notes: "Seña por un Sauvage",
          createdBy: SELLER,
          applications: [],
        });
        const events = await eventsOf(created.id);
        expect(events).toEqual([
          {
            event_code: "deposit.received",
            // La regla de posteo está sembrada y apagada: el evento espera, visible (RN-CTB-05).
            reason: "rule_disabled",
            payload: {
              amount_pyg: "500000",
              deposit_id: created.id,
              customer_id: customer,
              sale_order_id: null,
            },
          },
        ]);
        const audited = await auditOf("sales.deposit.create", created.id);
        expect(audited).toHaveLength(1);
        expect(audited[0]!.before).toBeNull();
        expect(audited[0]!.after).toMatchObject({ amountPyg: "500000", appliedPyg: "0" });
        // La seña no genera ingreso ni asiento: eso es del motor de posteo (WP-H01).
        const entries = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.journal_entries WHERE source_id = $1",
          [created.id],
        );
        expect(entries.rows[0]!.n).toBe(0);
      });

      it("la misma Idempotency-Key devuelve la respuesta guardada sin registrar otra seña ni otro evento; con otro importe responde 409", async () => {
        const customer = await seedCustomer();
        const input = { customerId: customer, amountPyg: "250000" };

        const first = await deposits.createDeposit(
          db,
          ownerCtx,
          input,
          deps,
          keyed("senia-1", input),
        );
        const second = await deposits.createDeposit(
          db,
          ownerCtx,
          input,
          deps,
          keyed("senia-1", input),
        );
        const reused = await rejection(
          deposits.createDeposit(
            db,
            ownerCtx,
            { ...input, amountPyg: "999999" },
            deps,
            keyed("senia-1", { ...input, amountPyg: "999999" }),
          ),
        );

        expect(second).toEqual(first);
        expect(reused).toMatchObject({ code: "CONFLICT_IDEMPOTENCY_KEY_REUSE", httpStatus: 409 });
        const rows = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.customer_deposits WHERE customer_id = $1",
          [customer],
        );
        expect(rows.rows[0]!.n).toBe(1);
        expect(await eventsOf(first.id)).toHaveLength(1);
      });

      it("con la regla de posteo encendida el evento tampoco se pierde: queda sin postear porque todavía no hay motor (WP-H01)", async () => {
        const customer = await seedCustomer();
        await q(
          "UPDATE app.posting_rules SET is_enabled = true WHERE tenant_id = $1 AND code = 'deposit.received'",
          [TENANT],
        );
        try {
          const created = await register(customer, "70000");
          expect((await eventsOf(created.id)).map((e) => [e.event_code, e.reason])).toEqual([
            ["deposit.received", "error"],
          ]);
        } finally {
          await q(
            "UPDATE app.posting_rules SET is_enabled = false WHERE tenant_id = $1 AND code = 'deposit.received'",
            [TENANT],
          );
        }
      });

      it("rechaza, sin escribir nada: un cliente de otro tenant, un vencimiento pasado, un pedido de otro cliente y un pedido ya cobrado", async () => {
        const customer = await seedCustomer();
        const stranger = await seedCustomer(OTHER_TENANT);
        const otherCustomer = await seedCustomer();
        const orderOfOther = await seedOrder(otherCustomer, 1);
        const before = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.customer_deposits",
        );

        const foreignCustomer = await rejection(register(stranger, "100000"));
        const expired = await rejection(
          register(customer, "100000", ownerCtx, { expiresAt: "2099-06-14" }),
        );
        const mismatch = await rejection(
          register(customer, "100000", ownerCtx, { saleOrderId: orderOfOther }),
        );
        const cancelledOrder = await seedOrder(customer, 1, "draft");
        await sales.transitionOrder(
          db,
          ownerCtx,
          { id: cancelledOrder, toStatus: "cancelled" },
          deps,
        );
        const notOpen = await rejection(
          register(customer, "100000", ownerCtx, { saleOrderId: cancelledOrder }),
        );

        expect(foreignCustomer).toMatchObject({
          code: "VALIDATION_CUSTOMER_UNAVAILABLE",
          httpStatus: 400,
        });
        expect(expired).toMatchObject({
          code: "VALIDATION_DEPOSIT_EXPIRES_IN_PAST",
          httpStatus: 400,
        });
        expect(mismatch).toMatchObject({
          code: "CONFLICT_DEPOSIT_CUSTOMER_MISMATCH",
          httpStatus: 409,
        });
        expect(notOpen).toMatchObject({
          code: "CONFLICT_ORDER_NOT_OPEN_FOR_DEPOSIT",
          httpStatus: 409,
        });
        const after = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.customer_deposits",
        );
        expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-SEN-03 · aplicar una seña a un pedido: total o parcial, de varias señas a un pedido y de una seña a varios", () => {
      it("la seña de 500.000 aplicada a un pedido de 800.000 deja 300.000 por cubrir; una segunda seña de 300.000 lo cierra y una tercera ya no entra", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 8);
        const first = await register(customer, "500000");
        const second = await register(customer, "400000");

        const applied = await apply(first.id, order, "500000");

        expect(applied).toMatchObject({
          appliedPyg: "500000",
          availablePyg: "0",
          applications: [{ saleOrderId: order, amountPyg: "500000", appliedBy: OWNER }],
        });
        const tooMuch = await rejection(apply(second.id, order, "300001"));
        expect(tooMuch).toMatchObject({
          code: "CONFLICT_DEPOSIT_EXCEEDS_ORDER_BALANCE",
          httpStatus: 409,
        });
        const closed = await apply(second.id, order, "300000");
        expect(closed).toMatchObject({ appliedPyg: "300000", availablePyg: "100000" });
        const overflow = await rejection(apply(second.id, order, "1"));
        expect(overflow).toMatchObject({
          code: "CONFLICT_DEPOSIT_EXCEEDS_ORDER_BALANCE",
          httpStatus: 409,
        });

        expect(await depositRow(first.id)).toMatchObject({ applied: "500000" });
        expect(await depositRow(second.id)).toMatchObject({ applied: "300000" });
        expect((await applicationsOf(second.id)).map((a) => a.amount)).toEqual(["300000"]);
        const events = await eventsOf(first.id);
        expect(
          events.map((e) => [
            e.event_code,
            e.reason,
            e.payload.amount_pyg,
            e.payload.sale_order_id,
          ]),
        ).toEqual([
          ["deposit.received", "rule_disabled", "500000", null],
          ["deposit.applied", "rule_disabled", "500000", order],
        ]);
      });

      it("una seña se reparte entre dos pedidos y nunca pasa lo recibido: aplicar de más devuelve 409 y no escribe nada", async () => {
        const customer = await seedCustomer();
        const orderA = await seedOrder(customer, 5);
        const orderB = await seedOrder(customer, 5);
        const deposit = await register(customer, "500000");

        await apply(deposit.id, orderA, "300000");
        await apply(deposit.id, orderB, "200000");
        const exceeded = await rejection(apply(deposit.id, orderB, "1"));

        expect(exceeded).toMatchObject({
          code: "CONFLICT_DEPOSIT_LIMIT_EXCEEDED",
          httpStatus: 409,
        });
        expect(await depositRow(deposit.id)).toMatchObject({ applied: "500000", refunded: "0" });
        // El reloj es fijo: las dos aplicaciones comparten `applied_at`, así que se comparan sin orden.
        expect(
          (await applicationsOf(deposit.id)).map((a) => [a.sale_order_id, a.amount]).sort(),
        ).toEqual(
          [
            [orderA, "300000"],
            [orderB, "200000"],
          ].sort(),
        );
      });

      it("rechaza, sin escribir nada, una seña de otro cliente, un pedido sin cliente, un pedido que no espera el pago y una seña enganchada a otro pedido", async () => {
        const customer = await seedCustomer();
        const stranger = await seedCustomer();
        const deposit = await register(customer, "500000");
        const ofOther = await seedOrder(stranger, 5);
        const noCustomer = await seedOrder(null, 5);
        const draft = await seedOrder(customer, 5, "draft");
        const linkedTo = await seedOrder(customer, 5, "draft");
        const linked = await register(customer, "100000", ownerCtx, { saleOrderId: linkedTo });
        const target = await seedOrder(customer, 5);

        const results = await Promise.all([
          rejection(apply(deposit.id, ofOther, "100000")),
          rejection(apply(deposit.id, noCustomer, "100000")),
          rejection(apply(deposit.id, draft, "100000")),
          rejection(apply(linked.id, target, "100000")),
        ]);

        expect(results.map((r) => r.code)).toEqual([
          "CONFLICT_DEPOSIT_CUSTOMER_MISMATCH",
          "CONFLICT_DEPOSIT_CUSTOMER_MISMATCH",
          "CONFLICT_ORDER_NOT_AWAITING_PAYMENT",
          "CONFLICT_DEPOSIT_LINKED_TO_OTHER_ORDER",
        ]);
        expect(results.every((r) => r.httpStatus === 409)).toBe(true);
        expect(await depositRow(deposit.id)).toMatchObject({ applied: "0" });
        expect(await applicationsOf(deposit.id)).toEqual([]);
        expect(await applicationsOf(linked.id)).toEqual([]);
      });

      it("el aislamiento por tenant: una sesión de otro tenant no ve ni aplica una seña ni un pedido que no son suyos (404)", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 5);
        const deposit = await register(customer, "500000");

        const reads = await rejection(deposits.getDeposit(db, otherCtx, deposit.id));
        const applies = await rejection(apply(deposit.id, order, "100000", otherCtx));
        const refunds = await rejection(refund(deposit.id, "100000", otherCtx));
        const unlinks = await rejection(deposits.unlinkDeposit(db, otherCtx, deposit.id));

        for (const result of [reads, applies, refunds, unlinks]) {
          expect(result).toMatchObject({ code: "NOT_FOUND", httpStatus: 404 });
        }
        expect(await depositRow(deposit.id)).toMatchObject({ applied: "0", refunded: "0" });
        const listed = await deposits.listDeposits(db, otherCtx, {});
        expect(listed.items.map((item) => item.id)).not.toContain(deposit.id);
      });

      it("la misma Idempotency-Key aplica UNA vez: el reintento devuelve la respuesta guardada y no duplica la aplicación ni el evento", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 5);
        const deposit = await register(customer, "500000");
        const input = { depositId: deposit.id, saleOrderId: order, amountPyg: "200000" };

        const first = await apply(deposit.id, order, "200000", ownerCtx, keyed("aplicar-1", input));
        const second = await apply(
          deposit.id,
          order,
          "200000",
          ownerCtx,
          keyed("aplicar-1", input),
        );

        expect(second).toEqual(first);
        expect(await applicationsOf(deposit.id)).toHaveLength(1);
        expect(await depositRow(deposit.id)).toMatchObject({ applied: "200000" });
        expect(
          (await eventsOf(deposit.id)).filter((e) => e.event_code === "deposit.applied"),
        ).toHaveLength(1);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-SEN-02 · RF-VTA-08 · devolver una seña: lo devuelto más lo aplicado no supera lo recibido", () => {
      it("el dueño devuelve 150.000 de una seña de 500.000 con 200.000 aplicados: queda 150.000 por devolver, con motivo en la auditoría y su evento", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 5);
        const deposit = await register(customer, "500000");
        await apply(deposit.id, order, "200000");

        const refunded = await refund(deposit.id, "150000");

        expect(refunded).toMatchObject({
          appliedPyg: "200000",
          refundedPyg: "150000",
          availablePyg: "150000",
        });
        const audited = await auditOf("sales.deposit.refund", deposit.id);
        expect(audited).toHaveLength(1);
        expect(audited[0]!.after).toMatchObject({
          refundedPyg: "150000",
          refundPyg: "150000",
          reason: "El cliente desistió",
        });
        const events = await eventsOf(deposit.id);
        expect(events.at(-1)).toMatchObject({
          event_code: "deposit.refunded",
          // No hay regla de posteo `deposit.refunded` sembrada todavía.
          reason: "rule_missing",
          payload: { amount_pyg: "150000", sale_order_id: null },
        });
      });

      it("no se devuelve lo aplicado a una venta ni más de lo que queda: 409 y nada cambia; devolver todo el saldo agota la seña", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 5);
        const deposit = await register(customer, "500000");
        await apply(deposit.id, order, "300000");

        const exceeded = await rejection(refund(deposit.id, "200001"));
        expect(exceeded).toMatchObject({
          code: "CONFLICT_DEPOSIT_REFUND_EXCEEDS_AVAILABLE",
          httpStatus: 409,
        });
        expect(await depositRow(deposit.id)).toMatchObject({ refunded: "0" });

        const all = await refund(deposit.id, "200000");
        expect(all).toMatchObject({ refundedPyg: "200000", availablePyg: "0" });
        const again = await rejection(refund(deposit.id, "1"));
        expect(again).toMatchObject({
          code: "CONFLICT_DEPOSIT_REFUND_EXCEEDS_AVAILABLE",
          httpStatus: 409,
        });
        // La seña agotada tampoco se aplica.
        const applyMore = await rejection(apply(deposit.id, order, "1"));
        expect(applyMore).toMatchObject({
          code: "CONFLICT_DEPOSIT_LIMIT_EXCEEDED",
          httpStatus: 409,
        });
      });

      it("la misma Idempotency-Key devuelve UNA vez", async () => {
        const customer = await seedCustomer();
        const deposit = await register(customer, "500000");
        const input = { depositId: deposit.id, amountPyg: "100000", reason: "El cliente desistió" };

        await refund(deposit.id, "100000", ownerCtx, keyed("devolver-1", input));
        await refund(deposit.id, "100000", ownerCtx, keyed("devolver-1", input));

        expect(await depositRow(deposit.id)).toMatchObject({ refunded: "100000" });
        expect(
          (await eventsOf(deposit.id)).filter((e) => e.event_code === "deposit.refunded"),
        ).toHaveLength(1);
      });
    });

    // -------------------------------------------------------------------
    describe("docs/api-conventions.md §4.3 · §9.2 · quién puede qué con las señas", () => {
      it("devolver exige LOS DOS permisos (decisión provisional): el encargado devuelve; quien tiene sales.order:refund sin accounting.deposit:write y el vendedor (deposit:write sin refund) reciben 403 y no cambia nada", async () => {
        const customer = await seedCustomer();
        const deposit = await register(customer, "500000");

        const managerRefund = await refund(deposit.id, "50000", managerCtx);
        // Sin `deposit:write` el servicio rechaza antes de escribir, aunque el router lo dejara pasar.
        const refundOnly = await rejection(refund(deposit.id, "50000", refundOnlyCtx));
        const seller = appFor({
          userId: SELLER,
          sessionId: SELLER_SESSION,
          granted: [
            "sales.order:read",
            "sales.order:write",
            "accounting.deposit:read",
            "accounting.deposit:write",
          ],
        });
        const nothing = appFor({ userId: OWNER, sessionId: OWNER_SESSION, granted: [] });
        try {
          const forbidden = await seller.inject({
            method: "POST",
            url: "/trpc/sales.deposit.refund",
            payload: { depositId: deposit.id, amountPyg: "50000", reason: "x" },
          });
          const hidden = await nothing.inject({
            method: "POST",
            url: "/trpc/sales.deposit.refund",
            payload: { depositId: deposit.id, amountPyg: "50000", reason: "x" },
          });
          expect(forbidden.statusCode).toBe(403);
          expect(hidden.statusCode).toBe(404);
        } finally {
          await seller.close();
          await nothing.close();
        }

        expect(managerRefund).toMatchObject({ refundedPyg: "50000" });
        expect(refundOnly).toMatchObject({
          code: "FORBIDDEN_INSUFFICIENT_PERMISSION",
          httpStatus: 403,
        });
        expect(await depositRow(deposit.id)).toMatchObject({ refunded: "50000" });
      });

      it("el depósito, que no maneja señas, recibe 404 en todo; quien solo lee señas las ve y recibe 403 al escribir; el vendedor aplica", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 5);
        const deposit = await register(customer, "500000");
        const warehouse = appFor({
          userId: WAREHOUSE,
          sessionId: WAREHOUSE_SESSION,
          granted: ["inventory.stock:read", "inventory.decant:plan"],
        });
        const reader = appFor({
          userId: READER,
          sessionId: READER_SESSION,
          granted: ["accounting.deposit:read"],
        });
        try {
          const listAsWarehouse = await warehouse.inject({ method: "GET", url: LIST_URL });
          const createAsWarehouse = await warehouse.inject({
            method: "POST",
            url: "/trpc/sales.deposit.create",
            payload: { customerId: customer, amountPyg: "1000" },
          });
          const listAsReader = await reader.inject({ method: "GET", url: LIST_URL });
          const createAsReader = await reader.inject({
            method: "POST",
            url: "/trpc/sales.deposit.create",
            payload: { customerId: customer, amountPyg: "1000" },
          });
          expect(listAsWarehouse.statusCode).toBe(404);
          expect(createAsWarehouse.statusCode).toBe(404);
          expect(listAsReader.statusCode).toBe(200);
          expect(createAsReader.statusCode).toBe(403);
        } finally {
          await warehouse.close();
          await reader.close();
        }
        // El servicio tampoco se fía del router: la base niega la escritura a quien no tiene el permiso.
        const before = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.customer_deposits",
        );
        await rejection(register(customer, "1000", readerCtx));
        const warehouseReads = await rejection(deposits.getDeposit(db, warehouseCtx, deposit.id));
        const after = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.customer_deposits",
        );
        expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
        expect(warehouseReads).toMatchObject({ code: "NOT_FOUND", httpStatus: 404 });
        const applied = await apply(deposit.id, order, "100000", sellerCtx);
        expect(applied.applications[0]).toMatchObject({ appliedBy: SELLER });
        // `customer_deposit_applications` ya no es de cualquier staff del tenant (0044).
        const direct = await rejection(
          db.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.user_id', ${WAREHOUSE}, true), set_config('app.tenant_id', ${TENANT}, true), set_config('app.audience', 'staff', true), set_config('app.session_id', ${WAREHOUSE_SESSION}, true)`;
            await tx.customer_deposit_applications.create({
              data: {
                tenant_id: TENANT,
                deposit_id: deposit.id,
                sale_order_id: order,
                amount_pyg: 1n,
              },
            });
          }),
        );
        expect(direct.httpStatus).toBe(0);
        expect(await applicationsOf(deposit.id)).toHaveLength(1);
      });
    });

    // -------------------------------------------------------------------
    describe("WP-C17 · desvincular la seña de un borrador para poder borrarlo", () => {
      it("un borrador con la seña enganchada no se borra; desvinculada, sí; y la seña queda libre", async () => {
        const customer = await seedCustomer();
        const draft = await seedOrder(customer, 2, "draft");
        const deposit = await register(customer, "100000", ownerCtx, { saleOrderId: draft });

        const owner = appFor({
          userId: OWNER,
          sessionId: OWNER_SESSION,
          granted: ["sales.order:write"],
        });
        let blocked: { status: number; appCode: string };
        try {
          const response = await owner.inject({
            method: "POST",
            url: "/trpc/sales.order.remove",
            payload: { id: draft },
          });
          blocked = { status: response.statusCode, appCode: response.json().error.data.appCode };
        } finally {
          await owner.close();
        }
        const unlinked = await deposits.unlinkDeposit(db, sellerCtx, deposit.id);
        await sales.removeOrder(db, ownerCtx, draft);

        expect(blocked).toEqual({ status: 409, appCode: "CONFLICT_ORDER_HAS_DEPOSIT" });
        expect(unlinked.saleOrderId).toBeNull();
        expect((await depositRow(deposit.id)).sale_order_id).toBeNull();
        const audited = await auditOf("sales.deposit.unlink", deposit.id);
        expect(audited).toHaveLength(1);
        expect(audited[0]!.before).toMatchObject({ saleOrderId: draft });
      });

      it("no se desvincula una seña libre ni la de un pedido que ya no es borrador", async () => {
        const customer = await seedCustomer();
        const free = await register(customer, "100000");
        const order = await seedOrder(customer, 2);
        const linked = await register(customer, "100000", ownerCtx, { saleOrderId: order });

        const notLinked = await rejection(deposits.unlinkDeposit(db, ownerCtx, free.id));
        const notDraft = await rejection(deposits.unlinkDeposit(db, ownerCtx, linked.id));

        expect(notLinked).toMatchObject({ code: "CONFLICT_DEPOSIT_NOT_LINKED", httpStatus: 409 });
        expect(notDraft).toMatchObject({ code: "CONFLICT_ORDER_NOT_DRAFT", httpStatus: 409 });
        expect((await depositRow(linked.id)).sale_order_id).toBe(order);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-SEN · lo que una seña aplicada impide en el pedido (hasta la reversión de WP-C21c)", () => {
      it("un pedido con una seña aplicada no se cancela (409) y sigue en espera de pago; sin señas se cancela", async () => {
        const customer = await seedCustomer();
        const withDeposit = await seedOrder(customer, 5);
        const without = await seedOrder(customer, 5);
        const deposit = await register(customer, "100000");
        await apply(deposit.id, withDeposit, "100000");

        const blocked = await rejection(
          sales.transitionOrder(db, ownerCtx, { id: withDeposit, toStatus: "cancelled" }, deps),
        );
        const cancelled = await sales.transitionOrder(
          db,
          ownerCtx,
          { id: without, toStatus: "cancelled" },
          deps,
        );

        expect(blocked).toMatchObject({
          code: "CONFLICT_ORDER_HAS_DEPOSIT_APPLICATIONS",
          httpStatus: 409,
        });
        expect(await orderStatus(withDeposit)).toBe("awaiting_payment");
        expect(cancelled.status).toBe("cancelled");
      });

      it("un pedido con seña aplicada se confirma como cualquier otro, y anularlo sigue rechazado (C21) hasta que C21c revierta la aplicación", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 2);
        const deposit = await register(customer, "100000");
        await apply(deposit.id, order, "100000");

        const confirmed = await sales.confirmOrder(db, sellerCtx, { id: order }, deps, null);
        const refund = await rejection(
          sales.refundOrder(db, ownerCtx, { id: order, reason: "Error" }, deps, null),
        );

        expect(confirmed.status).toBe("paid");
        expect(refund).toMatchObject({
          code: "CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS",
          httpStatus: 409,
        });
        expect(await orderStatus(order)).toBe("paid");
        expect(await depositRow(deposit.id)).toMatchObject({ applied: "100000" });
      });
    });

    // -------------------------------------------------------------------
    describe("RN-RES-07 · concurrencia: el pedido primero y la seña después, sin interbloqueo ni sobre-aplicación", () => {
      it("dos aplicaciones simultáneas de 300.000 de una seña de 500.000: una entra y la otra recibe 409; lo aplicado nunca pasa lo recibido", async () => {
        for (let round = 0; round < 3; round += 1) {
          const customer = await seedCustomer();
          const orderA = await seedOrder(customer, 5);
          const orderB = await seedOrder(customer, 5);
          const deposit = await register(customer, "500000");

          const results = await Promise.allSettled([
            apply(deposit.id, orderA, "300000"),
            apply(deposit.id, orderB, "300000"),
          ]);

          expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
          const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
          expect((rejected.reason as { cause?: { code?: string } }).cause?.code).toBe(
            "CONFLICT_DEPOSIT_LIMIT_EXCEEDED",
          );
          expect(await depositRow(deposit.id)).toMatchObject({ applied: "300000" });
          expect(await applicationsOf(deposit.id)).toHaveLength(1);
        }
      });

      it("dos señas aplicadas a la vez al mismo pedido de 500.000: la suma nunca pasa su total", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 5);
        const first = await register(customer, "400000");
        const second = await register(customer, "400000");

        const results = await Promise.allSettled([
          apply(first.id, order, "400000"),
          apply(second.id, order, "400000"),
        ]);

        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        const total = await q<{ total: string }>(
          "SELECT COALESCE(sum(amount_pyg), 0)::text AS total FROM app.customer_deposit_applications WHERE sale_order_id = $1",
          [order],
        );
        expect(BigInt(total.rows[0]!.total)).toBeLessThanOrEqual(500000n);
      });

      it("dos devoluciones simultáneas de 300.000 de una seña de 500.000: una entra y la otra recibe 409", async () => {
        const customer = await seedCustomer();
        const deposit = await register(customer, "500000");

        const results = await Promise.allSettled([
          refund(deposit.id, "300000"),
          refund(deposit.id, "300000", managerCtx),
        ]);

        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        expect(await depositRow(deposit.id)).toMatchObject({ refunded: "300000" });
      });

      it("aplicar y cancelar el mismo pedido a la vez: nunca queda cancelado con una seña aplicada ni hay interbloqueo", async () => {
        for (let round = 0; round < 3; round += 1) {
          const customer = await seedCustomer();
          const order = await seedOrder(customer, 5);
          const deposit = await register(customer, "100000");

          const results = await Promise.allSettled([
            apply(deposit.id, order, "100000"),
            sales.transitionOrder(db, ownerCtx, { id: order, toStatus: "cancelled" }, deps),
          ]);

          const deadlocks = results.filter(
            (r) => r.status === "rejected" && JSON.stringify(r.reason).includes("40P01"),
          );
          expect(deadlocks).toEqual([]);
          const applications = await applicationsOf(deposit.id);
          const status = await orderStatus(order);
          expect(status === "cancelled" && applications.length > 0).toBe(false);
          expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        }
      });

      it("aplicar y confirmar el pago a la vez (el pedido y después la seña frente al pedido, las variantes y los lotes): ninguno se interbloquea y el pedido queda cobrado", async () => {
        for (let round = 0; round < 3; round += 1) {
          const customer = await seedCustomer();
          const order = await seedOrder(customer, 5);
          const deposit = await register(customer, "100000");

          const results = await Promise.allSettled([
            apply(deposit.id, order, "100000"),
            sales.confirmOrder(db, sellerCtx, { id: order }, deps, null),
          ]);

          const deadlocks = results.filter(
            (r) => r.status === "rejected" && JSON.stringify(r.reason).includes("40P01"),
          );
          expect(deadlocks).toEqual([]);
          expect(results[1]!.status).toBe("fulfilled");
          expect(await orderStatus(order)).toBe("paid");
        }
      });
    });

    // -------------------------------------------------------------------
    describe("RN-SEN-01 · el pasivo por señas cuadra con los hechos contables y el ledger sigue sin deriva", () => {
      it("recibido − aplicado − devuelto de los eventos es lo que queda disponible en las señas; ningún asiento se escribió y v_balance_drift sigue en cero", async () => {
        const events = await q<{ received: string; applied: string; refunded: string }>(
          `SELECT
             COALESCE(sum((payload->>'amount_pyg')::bigint) FILTER (WHERE event_code = 'deposit.received'), 0)::text AS received,
             COALESCE(sum((payload->>'amount_pyg')::bigint) FILTER (WHERE event_code = 'deposit.applied'), 0)::text AS applied,
             COALESCE(sum((payload->>'amount_pyg')::bigint) FILTER (WHERE event_code = 'deposit.refunded'), 0)::text AS refunded
             FROM app.unposted_events WHERE tenant_id = $1 AND source_type = 'customer_deposit'`,
          [TENANT],
        );
        const stored = await q<{
          available: string;
          applied: string;
          refunded: string;
          apps: string;
        }>(
          `SELECT COALESCE(sum(amount_pyg - applied_pyg - refunded_pyg), 0)::text AS available,
                  COALESCE(sum(applied_pyg), 0)::text AS applied,
                  COALESCE(sum(refunded_pyg), 0)::text AS refunded,
                  (SELECT COALESCE(sum(amount_pyg), 0)::text FROM app.customer_deposit_applications WHERE tenant_id = $1) AS apps
             FROM app.customer_deposits WHERE tenant_id = $1`,
          [TENANT],
        );
        const e = events.rows[0]!;
        const s = stored.rows[0]!;

        expect(BigInt(e.received) - BigInt(e.applied) - BigInt(e.refunded)).toBe(
          BigInt(s.available),
        );
        expect(e.applied).toBe(s.applied);
        expect(e.applied).toBe(s.apps);
        expect(e.refunded).toBe(s.refunded);
        const entries = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.journal_entries WHERE tenant_id = $1",
          [TENANT],
        );
        const drift = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.v_balance_drift WHERE tenant_id = $1",
          [TENANT],
        );
        expect(entries.rows[0]!.n).toBe(0);
        expect(drift.rows[0]!.n).toBe(0);
      });
    });

    // -------------------------------------------------------------------
    describe("revisión cruzada de C20 · la guarda de C21 y la cancelación no dependen de que quien actúa lea las señas", () => {
      it("anular exige TAMBIÉN accounting.deposit:read: quien reembolsa y lee ledger y asientos pero no señas recibe 403 y el pedido con seña aplicada sigue cobrado", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 2);
        const deposit = await register(customer, "100000");
        await apply(deposit.id, order, "100000");
        await sales.confirmOrder(db, sellerCtx, { id: order }, deps, null);

        const blind = await rejection(
          sales.refundOrder(db, refundBlindCtx, { id: order, reason: "Error" }, deps, null),
        );
        const owner = await rejection(
          sales.refundOrder(db, ownerCtx, { id: order, reason: "Error" }, deps, null),
        );

        expect(blind).toMatchObject({ code: "FORBIDDEN_INSUFFICIENT_PERMISSION", httpStatus: 403 });
        expect(owner).toMatchObject({
          code: "CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS",
          httpStatus: 409,
        });
        expect(await orderStatus(order)).toBe("paid");
      });

      it("cancelar sin poder leer señas: el pedido con una seña aplicada responde 409 con código estable (la base lo rechaza), no 500, y no cambia", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 2);
        const deposit = await register(customer, "100000");
        await apply(deposit.id, order, "100000");

        const blocked = await rejection(
          sales.transitionOrder(db, cancelBlindCtx, { id: order, toStatus: "cancelled" }, deps),
        );
        const other = await seedOrder(customer, 1);
        const cancelled = await sales.transitionOrder(
          db,
          cancelBlindCtx,
          { id: other, toStatus: "cancelled" },
          deps,
        );

        expect(blocked).toMatchObject({
          code: "CONFLICT_ORDER_HAS_DEPOSIT_APPLICATIONS",
          httpStatus: 409,
        });
        expect(await orderStatus(order)).toBe("awaiting_payment");
        expect(cancelled.status).toBe("cancelled");
      });

      it("la seña enganchada a un pedido cancelado se desvincula (no mueve dinero) y vuelve a poder aplicarse a otro pedido", async () => {
        const customer = await seedCustomer();
        const draft = await seedOrder(customer, 1, "draft");
        const deposit = await register(customer, "100000", ownerCtx, { saleOrderId: draft });
        await sales.transitionOrder(db, ownerCtx, { id: draft, toStatus: "cancelled" }, deps);
        const stuck = await rejection(apply(deposit.id, await seedOrder(customer, 1), "100000"));

        const unlinked = await deposits.unlinkDeposit(db, ownerCtx, deposit.id);
        const applied = await apply(deposit.id, await seedOrder(customer, 1), "100000");

        expect(stuck).toMatchObject({
          code: "CONFLICT_DEPOSIT_LINKED_TO_OTHER_ORDER",
          httpStatus: 409,
        });
        expect(unlinked).toMatchObject({ saleOrderId: null, appliedPyg: "0", refundedPyg: "0" });
        expect(applied.appliedPyg).toBe("100000");
      });
    });

    // -------------------------------------------------------------------
    describe("RN-RES-07 · el bloqueo propio de la base y devolver contra aplicar la misma seña", () => {
      /**
       * Aplica por la base, SIN el bloqueo de la API (el pedido primero): lo único que serializa dos
       * aplicaciones al mismo pedido es el `FOR UPDATE` del disparador de 0044. La primera inserta y
       * espera; la segunda arranca mientras la primera sigue abierta.
       */
      function directApply(
        depositId: string,
        orderId: string,
        hooks: { inserted?: () => void; gate?: Promise<void> } = {},
      ) {
        return db.$transaction(
          async (tx) => {
            await tx.$executeRaw`SELECT set_config('app.user_id', ${OWNER}, true), set_config('app.tenant_id', ${TENANT}, true), set_config('app.audience', 'staff', true), set_config('app.session_id', ${OWNER_SESSION}, true)`;
            await tx.customer_deposit_applications.create({
              data: {
                tenant_id: TENANT,
                deposit_id: depositId,
                sale_order_id: orderId,
                amount_pyg: 100000n,
                applied_by: OWNER,
              },
            });
            hooks.inserted?.();
            if (hooks.gate) await hooks.gate;
            await tx.customer_deposits.updateMany({
              where: { id: depositId, tenant_id: TENANT },
              data: { applied_pyg: { increment: 100000n } },
            });
          },
          { timeout: 20_000, maxWait: 20_000 },
        );
      }

      it("dos señas de 100.000 al mismo pedido de 100.000 por la base, a la vez: la segunda espera al pedido y se rechaza; nunca se aplica más que su total", async () => {
        const customer = await seedCustomer();
        const order = await seedOrder(customer, 1);
        const first = await register(customer, "100000");
        const second = await register(customer, "100000");
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        let inserted!: () => void;
        const insertedFirst = new Promise<void>((resolve) => (inserted = resolve));

        const one = directApply(first.id, order, { inserted, gate });
        await insertedFirst;
        const two = directApply(second.id, order);
        // Con el bloqueo, la segunda está esperando al pedido; sin él, ya habría terminado.
        await sleep(1500);
        release();
        const results = await Promise.allSettled([one, two]);

        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
        expect((rejected.reason as Error).message).toContain("superarían su total");
        const total = await q<{ total: string }>(
          "SELECT COALESCE(sum(amount_pyg), 0)::text AS total FROM app.customer_deposit_applications WHERE sale_order_id = $1",
          [order],
        );
        expect(total.rows[0]!.total).toBe("100000");
      });

      it("aplicar y devolver la MISMA seña a la vez: una entra y la otra recibe 409; aplicado más devuelto nunca pasa lo recibido", async () => {
        for (let round = 0; round < 3; round += 1) {
          const customer = await seedCustomer();
          const order = await seedOrder(customer, 5);
          const deposit = await register(customer, "500000");

          const results = await Promise.allSettled([
            apply(deposit.id, order, "300000"),
            refund(deposit.id, "300000"),
          ]);

          const deadlocks = results.filter(
            (r) => r.status === "rejected" && JSON.stringify(r.reason).includes("40P01"),
          );
          expect(deadlocks).toEqual([]);
          expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
          const row = await depositRow(deposit.id);
          expect(BigInt(row.applied) + BigInt(row.refunded)).toBe(300000n);
        }
      });
    });
  },
);

import { PrismaClient } from "@joda/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hasSqlState, sqlStateOfUnknownPrismaError } from "../../middleware/errorMapper.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { waitForBlockedBackends } from "../../db/testLocks.js";
import { API_IDEMPOTENCY_SCOPE, hashIdempotencyRequestBody } from "../../middleware/idempotency.js";
import * as accounts from "../accounts/service.js";
import * as cashbox from "../cashbox/service.js";
import * as categories from "../categories/service.js";
import * as deposits from "../sales/depositService.js";
import * as sales from "../sales/service.js";
import { withTenantTx } from "../../db/withTenantTx.js";
import * as collectionsService from "./service.js";

// WP-T04 · cobros y señas a una cuenta (docs/domain-rules.md RN-COB-01…09). Postgres real, el rol
// `joda_api` y los roles sembrados de verdad: quien cobra es el vendedor, que NO lee saldos, extractos
// ni categorías. Las pruebas del ledger leen con el superusuario lo que el vendedor no puede leer.
const TENANT = "10400000-0000-4000-a000-000000000001";
const OTHER_TENANT = "10400000-0000-4000-a000-000000000002";
const OWNER = "10400000-0000-4000-a000-0000000000a1";
const MANAGER = "10400000-0000-4000-a000-0000000000a2";
const SELLER = "10400000-0000-4000-a000-0000000000a3";
const NO_DEPOSIT = "10400000-0000-4000-a000-0000000000a4";
const OTHER_OWNER = "10400000-0000-4000-a000-0000000000a5";
const CHANNEL = "10400000-0000-4000-a000-0000000000c1";
const SESSIONS = {
  [OWNER]: "10400000-0000-4000-a000-0000000000b1",
  [MANAGER]: "10400000-0000-4000-a000-0000000000b2",
  [SELLER]: "10400000-0000-4000-a000-0000000000b3",
  [NO_DEPOSIT]: "10400000-0000-4000-a000-0000000000b4",
  [OTHER_OWNER]: "10400000-0000-4000-a000-0000000000b5",
} as const;

// El reloj es el de la hora: la base rechaza un cobro cuya fecha de registro se aleja más de 5 minutos del
// `now()` de la base (0060), así que un reloj fijo en el pasado o en 2099 ya no sirve.
const DAY_MS = 24 * 60 * 60 * 1000;
const deps: sales.SalesServiceDeps = { clock: { now: () => new Date() } };
const accountDeps = { clock: deps.clock };
const auditMeta = { ip: "127.0.0.1", userAgent: "collections-test", requestId: "req-collections" };
const ctxOf = (userId: keyof typeof SESSIONS, tenantId = TENANT): sales.SalesContext => ({
  tenantId,
  userId,
  audience: "staff",
  sessionId: SESSIONS[userId],
  auditMeta,
});
const ownerCtx = ctxOf(OWNER);
const managerCtx = ctxOf(MANAGER);
const sellerCtx = ctxOf(SELLER);
const noDepositCtx = ctxOf(NO_DEPOSIT);

interface Rejection {
  readonly code: string;
  readonly httpStatus: number;
}

describe("WP-T04 · cobros y señas a una cuenta (RN-COB)", { timeout: 240_000 }, () => {
  let testDb: TestDb;
  let db: PrismaClient;
  let counter = 0;
  let variantId: string;

  const q = <Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ) => testDb.superuserClient.query<Row>(text, values);

  async function rejection(promise: Promise<unknown>): Promise<Rejection> {
    try {
      await promise;
    } catch (error) {
      const cause = (error as { cause?: { code?: string; httpStatus?: number } }).cause;
      return { code: cause?.code ?? "SIN_CODIGO", httpStatus: cause?.httpStatus ?? 0 };
    }
    throw new Error("se esperaba un rechazo y la operación terminó");
  }

  // El SQLSTATE con el que la base rechazó la escritura (sin pasar por el mapa de la API).
  async function sqlState(promise: Promise<unknown>): Promise<string> {
    try {
      await promise;
    } catch (error) {
      return (
        sqlStateOfUnknownPrismaError(error) ??
        (hasSqlState(error, "42501") ? "42501" : "SIN_SQLSTATE")
      );
    }
    return "ACEPTADO";
  }

  // -------------------------------------------------------------------
  // Siembra
  // -------------------------------------------------------------------
  async function seedStock(units: number): Promise<void> {
    const lot = await q<{ id: string }>(
      `INSERT INTO app.inventory_lots
         (tenant_id, variant_id, status, qty_initial, uom, unit_cost_minor, currency, fx_rate_to_pyg,
          landed_cost_pyg, unit_landed_cost_pyg)
       VALUES ($1, $2, 'available', $3, 'unit', 40000, 'PYG', 1, $4, 40000) RETURNING id`,
      [TENANT, variantId, units, units * 40000],
    );
    await q(
      "INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg) VALUES ($1, $2, $3, $4, 'unit', 'purchase_receipt', $5)",
      [TENANT, lot.rows[0]!.id, variantId, units, units * 40000],
    );
  }

  async function customer(): Promise<string> {
    const row = await q<{ id: string }>(
      "INSERT INTO app.customers (tenant_id, full_name) VALUES ($1, $2) RETURNING id",
      [TENANT, `Cliente ${++counter}`],
    );
    return row.rows[0]!.id;
  }

  /** Un pedido de `units` a 100.000 en `awaiting_payment`, listo para cobrar. */
  async function awaiting(units = 1, customerId: string | null = null): Promise<string> {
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
    await sales.transitionOrder(db, ownerCtx, { id: order.id, toStatus: "awaiting_payment" }, deps);
    return order.id;
  }

  async function newAccount(type: "bank" | "wallet" | "credit_card" = "bank") {
    return accounts.createAccount(
      db,
      ownerCtx,
      { name: `Cuenta ${++counter}`, type, currency: "PYG" },
      accountDeps,
      null,
    );
  }
  const cashAccount = async () =>
    (await accounts.listAccounts(db, ownerCtx, {})).items.find(
      (a) => a.isCashbox && a.currency === "PYG",
    )!;
  const balanceOf = async (accountId: string) =>
    (await accounts.getAccount(db, ownerCtx, accountId)).balanceMinor;

  async function openCash(openingPyg = "50000") {
    const open = (fxRateToPyg: string | null) =>
      cashbox.openSession(
        db,
        ownerCtx,
        { openingPyg, openingUsdMinor: "0", note: "Fondo de prueba", fxRateToPyg },
        accountDeps,
        null,
      );
    return open(null).catch((error: unknown) => {
      if ((error as { cause?: { code?: string } }).cause?.code !== "VALIDATION_FX_RATE_REQUIRED") {
        throw error;
      }
      return open("7300");
    });
  }
  async function closeCash(countedExtra = 0n) {
    const { session } = await cashbox.getCurrentSession(db, ownerCtx);
    return cashbox.closeSession(
      db,
      ownerCtx,
      {
        sessionId: session!.id,
        countedPyg: (BigInt(session!.expectedPyg) + countedExtra).toString(),
        countedUsdMinor: session!.expectedUsdMinor,
      },
      accountDeps,
      null,
    );
  }

  const collect = (
    orderId: string,
    payment: NonNullable<Parameters<typeof sales.confirmOrder>[2]["payment"]>,
    who = sellerCtx,
    idempotency: Parameters<typeof sales.confirmOrder>[4] = null,
  ) => sales.confirmOrder(db, who, { id: orderId, payment }, deps, idempotency);

  // Lecturas del ledger con el superusuario: lo que el vendedor no puede leer.
  async function paymentOf(orderId: string) {
    return (
      await q<{
        id: string;
        method: string;
        provider: string | null;
        status: string;
        amount_pyg: string;
        fee_rate_bp: number;
        fee_pyg: string;
        account_id: string;
        captured_at: Date;
      }>(
        `SELECT id, method::text AS method, provider, status::text AS status, amount_pyg::text,
                fee_rate_bp, fee_pyg::text, account_id, captured_at
           FROM app.payments WHERE sale_order_id = $1`,
        [orderId],
      )
    ).rows;
  }
  async function movementsOf(paymentId: string) {
    return (
      await q<{
        payment_component: string;
        direction: string;
        amount_minor: string;
        account_id: string;
        session_id: string | null;
        category: string;
        created_by: string;
      }>(
        `SELECT m.payment_component, m.direction::text AS direction, m.amount_minor::text,
                m.account_id, m.session_id, c.system_code AS category, m.created_by
           FROM app.account_movements m
           JOIN app.movement_categories c ON c.id = m.category_id
          WHERE m.payment_id = $1 ORDER BY m.payment_component`,
        [paymentId],
      )
    ).rows;
  }
  const drift = async () => (await q("SELECT account_id FROM app.v_account_balance_drift")).rows;
  const orderStatus = async (id: string) =>
    (await q<{ status: string }>("SELECT status::text FROM app.sale_orders WHERE id = $1", [id]))
      .rows[0]!.status;

  beforeAll(async () => {
    testDb = await startTestDb();
    await q("SET search_path = app, public");
    for (const [tenant, slug] of [
      [TENANT, "t04"],
      [OTHER_TENANT, "t04-otro"],
    ] as const) {
      await q(
        "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
        [tenant, slug],
      );
      await q("SELECT app.seed_chart_of_accounts($1)", [tenant]);
      await q("SELECT app.seed_roles($1)", [tenant]);
    }
    // Un rol que vende pero no lee las señas: sin ellas no se sabe cuánto falta cobrar.
    const role = await q<{ id: string }>(
      "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, 'sin-senas', 'Sin señas') RETURNING id",
      [TENANT],
    );
    await q(
      `INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
         SELECT $1, $2, unnest(ARRAY['sales.order:write', 'sales.order:read'])`,
      [TENANT, role.rows[0]!.id],
    );
    for (const [id, tenant, roleCode] of [
      [OWNER, TENANT, "owner"],
      [MANAGER, TENANT, "manager"],
      [SELLER, TENANT, "vendedor"],
      [NO_DEPOSIT, TENANT, "sin-senas"],
      [OTHER_OWNER, OTHER_TENANT, "owner"],
    ] as const) {
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
        [id, tenant, `t04-${id}`, `t04-${id}@test.local`],
      );
      await q(
        `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id)
           SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = $3`,
        [tenant, id, roleCode],
      );
      await q(
        "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
        [SESSIONS[id], tenant, id],
      );
    }
    await q(
      "INSERT INTO app.sales_channels (id, tenant_id, code, name) VALUES ($1, $2, 'presencial', 'Mostrador')",
      [CHANNEL, TENANT],
    );
    const product = await q<{ id: string }>(
      "INSERT INTO app.products (tenant_id, kind, slug, name) VALUES ($1, 'accessory', 't04', 'Accesorio') RETURNING id",
      [TENANT],
    );
    variantId = (
      await q<{ id: string }>(
        `INSERT INTO app.product_variants (tenant_id, product_id, sku, variant_type, uom, price_pyg)
         VALUES ($1, $2, 'T04-1', 'unit', 'unit', 100000) RETURNING id`,
        [TENANT, product.rows[0]!.id],
      )
    ).rows[0]!.id;
    await seedStock(200);
    db = new PrismaClient({
      datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "10" }),
    });
  }, 240_000);

  afterAll(async () => {
    await db?.$disconnect();
    await testDb?.stop();
  });

  describe("RN-COB-01 · confirmar el pago deja la plata en la cuenta elegida", () => {
    it("el vendedor cobra con tarjeta: la cuenta recibe el neto (cobro menos 3,3 %) y nace el cobro", async () => {
      const bank = await newAccount();
      const orderId = await awaiting(2);

      const paid = await collect(orderId, { accountId: bank.id, method: "card" });

      expect(paid.status).toBe("paid");
      const [payment] = await paymentOf(orderId);
      expect(payment).toMatchObject({
        method: "card",
        provider: null,
        status: "captured",
        amount_pyg: "200000",
        fee_rate_bp: 330,
        fee_pyg: "6600",
        account_id: bank.id,
      });
      expect(await movementsOf(payment!.id)).toEqual([
        {
          payment_component: "collection",
          direction: "in",
          amount_minor: "200000",
          account_id: bank.id,
          session_id: null,
          category: "sale",
          created_by: SELLER,
        },
        {
          payment_component: "fee",
          direction: "out",
          amount_minor: "6600",
          account_id: bank.id,
          session_id: null,
          category: "fees",
          created_by: SELLER,
        },
      ]);
      expect(await balanceOf(bank.id)).toBe("193400");
      // WP-T06: el extracto dice de qué cobro viene cada movimiento (no se anula a mano).
      const statement = await accounts.listAccountMovements(db, ctxOf(OWNER), {
        accountId: bank.id,
      });
      expect(statement.items.map((m) => m.paymentId)).toEqual([payment!.id, payment!.id]);
      expect(await drift()).toEqual([]);
      const audit = await q<{ after: Record<string, unknown> }>(
        "SELECT after FROM app.audit_log WHERE entity_id = $1 AND action = 'sales.order.confirm'",
        [orderId],
      );
      expect(audit.rows[0]!.after).toMatchObject({ paymentAccountId: bank.id, feePyg: "6600" });
    });

    it("el QR es una tarjeta con proveedor y paga la misma comisión", async () => {
      const wallet = await newAccount("wallet");
      const orderId = await awaiting();

      await collect(orderId, { accountId: wallet.id, method: "card", provider: "qr" });

      const [payment] = await paymentOf(orderId);
      expect(payment).toMatchObject({ method: "card", provider: "qr", fee_pyg: "3300" });
      expect(await balanceOf(wallet.id)).toBe("96700");
    });

    it("una transferencia no paga comisión: sin movimiento de comisión y la cuenta recibe todo", async () => {
      const bank = await newAccount();
      const orderId = await awaiting();

      await collect(orderId, { accountId: bank.id, method: "transfer_sipap" });

      const [payment] = await paymentOf(orderId);
      expect(payment).toMatchObject({ fee_rate_bp: 0, fee_pyg: "0" });
      expect((await movementsOf(payment!.id)).map((m) => m.payment_component)).toEqual([
        "collection",
      ]);
      expect(await balanceOf(bank.id)).toBe("100000");
    });

    it("con una seña aplicada se cobra solo lo que falta del pedido", async () => {
      const bank = await newAccount();
      const clientId = await customer();
      const orderId = await awaiting(2, clientId);
      const deposit = await deposits.createDeposit(
        db,
        ownerCtx,
        { customerId: clientId, amountPyg: "150000" },
        deps,
        null,
      );
      await deposits.applyDeposit(
        db,
        ownerCtx,
        { depositId: deposit.id, saleOrderId: orderId, amountPyg: "150000" },
        deps,
        null,
      );

      await collect(orderId, { accountId: bank.id, method: "transfer_sipap" });

      expect((await paymentOf(orderId))[0]).toMatchObject({ amount_pyg: "50000" });
      expect(await balanceOf(bank.id)).toBe("50000");
    });

    it("un pedido ya cubierto por señas no tiene nada que cobrar: 400 y no cambia nada", async () => {
      const bank = await newAccount();
      const clientId = await customer();
      const orderId = await awaiting(1, clientId);
      const deposit = await deposits.createDeposit(
        db,
        ownerCtx,
        { customerId: clientId, amountPyg: "100000" },
        deps,
        null,
      );
      await deposits.applyDeposit(
        db,
        ownerCtx,
        { depositId: deposit.id, saleOrderId: orderId, amountPyg: "100000" },
        deps,
        null,
      );

      const error = await rejection(collect(orderId, { accountId: bank.id, method: "card" }));

      expect(error).toEqual({ code: "VALIDATION_COLLECTION_NOTHING_TO_COLLECT", httpStatus: 400 });
      expect(await orderStatus(orderId)).toBe("awaiting_payment");
    });

    it("sin `payment` el pedido se confirma como antes y no mueve dinero (compatibilidad)", async () => {
      const orderId = await awaiting();

      await sales.confirmOrder(db, sellerCtx, { id: orderId }, deps, null);

      expect(await orderStatus(orderId)).toBe("paid");
      expect(await paymentOf(orderId)).toEqual([]);
    });
  });

  describe("RN-COB-02 · el efectivo va a la caja y con la caja cerrada se rechaza", () => {
    it("con la caja cerrada el cobro en efectivo se rechaza (409) y el pedido queda como estaba", async () => {
      const cash = await cashAccount();
      const orderId = await awaiting();

      const error = await rejection(collect(orderId, { accountId: cash.id, method: "cash" }));

      expect(error).toEqual({ code: "CONFLICT_CASH_SESSION_CLOSED", httpStatus: 409 });
      expect(await orderStatus(orderId)).toBe("awaiting_payment");
      expect(await paymentOf(orderId)).toEqual([]);
    });

    it("con la caja abierta el efectivo entra a la caja, en la sesión, y el arqueo lo cuenta", async () => {
      const cash = await cashAccount();
      const session = await openCash();
      const orderId = await awaiting();

      await collect(orderId, { accountId: cash.id, method: "cash" });

      const [payment] = await paymentOf(orderId);
      expect(payment).toMatchObject({ method: "cash", fee_pyg: "0", account_id: cash.id });
      expect(await movementsOf(payment!.id)).toEqual([
        expect.objectContaining({
          payment_component: "collection",
          account_id: cash.id,
          session_id: session.id,
          category: "sale",
        }),
      ]);
      const current = (await cashbox.getCurrentSession(db, ownerCtx)).session!;
      expect(current.expectedPyg).toBe("150000");
      await closeCash();
    });

    it("el efectivo no entra a un banco y la tarjeta no entra a la caja (400)", async () => {
      const bank = await newAccount();
      const cash = await cashAccount();
      await openCash();
      const orderId = await awaiting();

      expect(await rejection(collect(orderId, { accountId: bank.id, method: "cash" }))).toEqual({
        code: "VALIDATION_COLLECTION_ACCOUNT_METHOD",
        httpStatus: 400,
      });
      expect(await rejection(collect(orderId, { accountId: cash.id, method: "card" }))).toEqual({
        code: "VALIDATION_COLLECTION_ACCOUNT_METHOD",
        httpStatus: 400,
      });
      await closeCash();
    });
  });

  describe("RN-COB-03 · las cuentas donde se puede cobrar", () => {
    it("una cuenta de otro tenant, una tarjeta de crédito o una archivada no existen para el cobro (400)", async () => {
      const foreign = await accounts.createAccount(
        db,
        ctxOf(OTHER_OWNER, OTHER_TENANT),
        { name: "Ajena", type: "bank", currency: "PYG" },
        accountDeps,
        null,
      );
      const card = await newAccount("credit_card");
      const archived = await newAccount();
      await accounts.setAccountArchived(
        db,
        ownerCtx,
        { id: archived.id, archived: true },
        accountDeps,
        null,
      );
      const orderId = await awaiting();

      for (const id of [foreign.id, card.id, archived.id]) {
        expect(await rejection(collect(orderId, { accountId: id, method: "card" }))).toEqual({
          code: "VALIDATION_ACCOUNT_NOT_FOUND",
          httpStatus: 400,
        });
      }
      expect(await orderStatus(orderId)).toBe("awaiting_payment");
    });

    it("una fecha anterior se acepta en un banco; una futura o con efectivo, no", async () => {
      const bank = await newAccount();
      const cash = await cashAccount();
      await openCash();
      const PAST = new Date(Date.now() - 3 * DAY_MS).toISOString();
      const past = await awaiting();
      const future = await awaiting();
      const withCash = await awaiting();

      await collect(past, {
        accountId: bank.id,
        method: "transfer_sipap",
        capturedAt: PAST,
      });

      expect((await paymentOf(past))[0]!.captured_at.toISOString()).toBe(PAST);
      expect(
        await rejection(
          collect(future, {
            accountId: bank.id,
            method: "card",
            capturedAt: new Date(Date.now() + DAY_MS).toISOString(),
          }),
        ),
      ).toEqual({ code: "VALIDATION_COLLECTION_DATE_IN_FUTURE", httpStatus: 400 });
      expect(
        await rejection(
          collect(withCash, {
            accountId: cash.id,
            method: "cash",
            capturedAt: PAST,
          }),
        ),
      ).toEqual({ code: "VALIDATION_COLLECTION_CASH_DATE", httpStatus: 400 });
      await closeCash();
    });

    it("un solo cobro por pedido: confirmar dos veces no cobra dos veces", async () => {
      const bank = await newAccount();
      const orderId = await awaiting();
      await collect(orderId, { accountId: bank.id, method: "transfer_sipap" });

      const again = await rejection(
        collect(orderId, { accountId: bank.id, method: "transfer_sipap" }),
      );

      expect(again.httpStatus).toBe(409);
      expect(await paymentOf(orderId)).toHaveLength(1);
      expect(await balanceOf(bank.id)).toBe("100000");
    });
  });

  describe("RN-COB-04 · la comisión es configurable solo por el dueño", () => {
    it("sin configurar rige la del v2; el dueño y el encargado la leen", async () => {
      const rates = await accounts.listFeeRates(db, managerCtx);

      expect(rates.items).toEqual([
        { method: "card", rateBp: 330, isDefault: true },
        { method: "transfer_sipap", rateBp: 0, isDefault: true },
        { method: "cash", rateBp: 0, isDefault: true },
        { method: "wallet", rateBp: 0, isDefault: true },
        { method: "other", rateBp: 0, isDefault: true },
      ]);
    });

    it("el dueño cambia la tarjeta: el cobro siguiente usa la nueva tasa, redondeada media unidad arriba", async () => {
      await accounts.setFeeRate(db, ownerCtx, { method: "card", rateBp: 250 }, accountDeps, null);
      const bank = await newAccount();
      const orderId = await awaiting();

      await collect(orderId, { accountId: bank.id, method: "card" });

      expect((await paymentOf(orderId))[0]).toMatchObject({ fee_rate_bp: 250, fee_pyg: "2500" });
      expect(
        (await accounts.listFeeRates(db, ownerCtx)).items.find((item) => item.method === "card"),
      ).toEqual({ method: "card", rateBp: 250, isDefault: false });
      const audit = await q("SELECT action FROM app.audit_log WHERE action = $1", [
        "accounting.accounts.setFeeRate",
      ]);
      expect(audit.rows).toHaveLength(1);
      // Se deja como estaba para el resto de las pruebas.
      await accounts.setFeeRate(db, ownerCtx, { method: "card", rateBp: 330 }, accountDeps, null);
    });

    it("el encargado no la cambia: sin `accounting.account:write` la política de la base lo rechaza (42501)", async () => {
      const state = await sqlState(
        accounts.setFeeRate(db, managerCtx, { method: "card", rateBp: 0 }, accountDeps, null),
      );

      expect(state).toBe("42501");
      expect(
        (await accounts.listFeeRates(db, ownerCtx)).items.find((item) => item.method === "card")!
          .rateBp,
      ).toBe(330);
    });

    it("la tasa del tenant vecino no se ve ni se hereda", async () => {
      await accounts.setFeeRate(
        db,
        ctxOf(OTHER_OWNER, OTHER_TENANT),
        { method: "wallet", rateBp: 900 },
        accountDeps,
        null,
      );

      const mine = (await accounts.listFeeRates(db, ownerCtx)).items.find(
        (item) => item.method === "wallet",
      );

      expect(mine).toEqual({ method: "wallet", rateBp: 0, isDefault: true });
    });
  });

  describe("RN-COB-05 · lo que el vendedor ve y no ve", () => {
    it("elige la cuenta de una lista sin saldos y no lee saldos, extracto ni categorías", async () => {
      const options = await accounts.listAccountOptions(db, sellerCtx);

      expect(options.items.length).toBeGreaterThan(0);
      for (const option of options.items) {
        expect(Object.keys(option).sort()).toEqual(["currency", "id", "isCashbox", "name", "type"]);
      }
      expect((await accounts.listAccounts(db, sellerCtx, {})).items).toEqual([]);
      expect((await categories.listCategories(db, sellerCtx, {})).items).toEqual([]);
    });

    it("un rol que vende pero no lee las señas no puede cobrar (403): no sabría cuánto falta", async () => {
      const bank = await newAccount();
      const orderId = await awaiting();

      const error = await rejection(
        collect(orderId, { accountId: bank.id, method: "card" }, noDepositCtx),
      );

      expect(error).toEqual({ code: "FORBIDDEN_INSUFFICIENT_PERMISSION", httpStatus: 403 });
      expect(await orderStatus(orderId)).toBe("awaiting_payment");
    });
  });

  describe("RN-COB-06 · reintentar no cobra dos veces", () => {
    it("la misma Idempotency-Key devuelve lo mismo y deja un solo cobro", async () => {
      const bank = await newAccount();
      const orderId = await awaiting();
      const input = { id: orderId, payment: { accountId: bank.id, method: "card" as const } };
      const key = {
        scope: API_IDEMPOTENCY_SCOPE,
        key: "t04-confirm",
        requestHash: hashIdempotencyRequestBody(input),
      };

      const first = await sales.confirmOrder(db, sellerCtx, input, deps, key);
      const second = await sales.confirmOrder(db, sellerCtx, input, deps, key);

      expect(second).toEqual(first);
      expect(await paymentOf(orderId)).toHaveLength(1);
      expect(await balanceOf(bank.id)).toBe("96700");
    });

    it("la misma clave con otra cuenta es un cuerpo distinto: 409 y no cobra", async () => {
      const bank = await newAccount();
      const other = await newAccount();
      const orderId = await awaiting();
      const input = { id: orderId, payment: { accountId: bank.id, method: "card" as const } };
      await sales.confirmOrder(db, sellerCtx, input, deps, {
        scope: API_IDEMPOTENCY_SCOPE,
        key: "t04-reuse",
        requestHash: hashIdempotencyRequestBody(input),
      });
      const different = { id: orderId, payment: { accountId: other.id, method: "card" as const } };

      const error = await rejection(
        sales.confirmOrder(db, sellerCtx, different, deps, {
          scope: API_IDEMPOTENCY_SCOPE,
          key: "t04-reuse",
          requestHash: hashIdempotencyRequestBody(different),
        }),
      );

      expect(error).toEqual({ code: "CONFLICT_IDEMPOTENCY_KEY_REUSE", httpStatus: 409 });
      expect(await balanceOf(other.id)).toBe("0");
    });
  });

  describe("RN-COB-08 · un cobro y un cierre de caja concurrentes no se pisan", () => {
    const hold = (sessionId: string) =>
      q("SELECT id FROM app.cash_sessions WHERE id = $1 FOR UPDATE", [sessionId]);

    it("si el cobro llega primero, el arqueo lo incluye", async () => {
      const cash = await cashAccount();
      const opened = await openCash();
      const orderId = await awaiting();
      await q("BEGIN");
      let gateOpen = true;
      try {
        await hold(opened.id);
        const collecting = collect(orderId, { accountId: cash.id, method: "cash" });
        await waitForBlockedBackends(testDb.superuserClient);
        const closing = closeCash(100_000n);
        await waitForBlockedBackends(testDb.superuserClient, { count: 2 });
        await q("COMMIT");
        gateOpen = false;
        const [collected, closed] = await Promise.allSettled([collecting, closing]);

        expect(collected.status).toBe("fulfilled");
        expect(closed.status).toBe("fulfilled");
      } finally {
        if (gateOpen) await q("ROLLBACK");
      }
      const [payment] = await paymentOf(orderId);
      expect(payment!.status).toBe("captured");
      expect(await drift()).toEqual([]);
    });

    it("si el cierre llega primero, el cobro en efectivo se rechaza y no queda nada a medias", async () => {
      const cash = await cashAccount();
      const opened = await openCash();
      const orderId = await awaiting();
      await q("BEGIN");
      let gateOpen = true;
      try {
        await hold(opened.id);
        const closing = closeCash();
        await waitForBlockedBackends(testDb.superuserClient);
        const collecting = collect(orderId, { accountId: cash.id, method: "cash" });
        await waitForBlockedBackends(testDb.superuserClient, { count: 2 });
        await q("COMMIT");
        gateOpen = false;
        const [closed, collected] = await Promise.allSettled([closing, collecting]);

        expect(closed.status).toBe("fulfilled");
        expect(collected.status).toBe("rejected");
        expect((collected as PromiseRejectedResult).reason.cause as { code: string }).toMatchObject(
          { code: "CONFLICT_CASH_SESSION_CLOSED" },
        );
      } finally {
        if (gateOpen) await q("ROLLBACK");
      }
      expect(await paymentOf(orderId)).toEqual([]);
      expect(await orderStatus(orderId)).toBe("awaiting_payment");
    });
  });

  describe("RN-COB-07 · devolver dinero es un egreso", () => {
    it("anular una venta cobrada a una cuenta devuelve el dinero de esa cuenta (la comisión no vuelve)", async () => {
      const bank = await newAccount();
      const orderId = await awaiting(2);
      await collect(orderId, { accountId: bank.id, method: "card" });
      expect(await balanceOf(bank.id)).toBe("193400");

      await sales.refundOrder(db, ownerCtx, { id: orderId, reason: "Devolvió todo" }, deps, null);

      const [payment] = await paymentOf(orderId);
      expect(payment!.status).toBe("refunded");
      expect(
        (await movementsOf(payment!.id)).find((m) => m.payment_component === "refund"),
      ).toEqual(
        expect.objectContaining({
          direction: "out",
          amount_minor: "200000",
          account_id: bank.id,
          category: "sale_refund",
          created_by: OWNER,
        }),
      );
      expect(await balanceOf(bank.id)).toBe("-6600");
      expect(await orderStatus(orderId)).toBe("refunded");
      expect(await drift()).toEqual([]);
    });

    it("se puede devolver desde otra cuenta que la del cobro", async () => {
      const bank = await newAccount();
      const other = await newAccount();
      const orderId = await awaiting();
      await collect(orderId, { accountId: bank.id, method: "transfer_sipap" });

      await sales.refundOrder(
        db,
        ownerCtx,
        { id: orderId, reason: "Devolución por otra cuenta", accountId: other.id },
        deps,
        null,
      );

      expect([await balanceOf(bank.id), await balanceOf(other.id)]).toEqual(["100000", "-100000"]);
    });

    it("un cobro en efectivo se devuelve desde la caja abierta; con la caja cerrada se rechaza y el pedido sigue cobrado", async () => {
      const cash = await cashAccount();
      await openCash();
      const orderId = await awaiting();
      await collect(orderId, { accountId: cash.id, method: "cash" });
      await closeCash();

      const error = await rejection(
        sales.refundOrder(db, ownerCtx, { id: orderId, reason: "Con caja cerrada" }, deps, null),
      );

      expect(error).toEqual({ code: "CONFLICT_CASH_SESSION_CLOSED", httpStatus: 409 });
      expect(await orderStatus(orderId)).toBe("paid");
      await openCash("200000");
      await sales.refundOrder(
        db,
        ownerCtx,
        { id: orderId, reason: "Con caja abierta" },
        deps,
        null,
      );
      const [payment] = await paymentOf(orderId);
      expect((await movementsOf(payment!.id)).map((m) => m.payment_component)).toEqual([
        "collection",
        "refund",
      ]);
      await closeCash();
    });

    it("el cobro viejo sin cuenta sigue bloqueando la anulación (409), como antes", async () => {
      const orderId = await awaiting();
      await sales.confirmOrder(db, sellerCtx, { id: orderId }, deps, null);
      await q(
        "INSERT INTO app.payments (tenant_id, sale_order_id, method, status, amount_pyg) VALUES ($1, $2, 'card', 'captured', 100000)",
        [TENANT, orderId],
      );

      const error = await rejection(
        sales.refundOrder(db, ownerCtx, { id: orderId, reason: "Cobro heredado" }, deps, null),
      );

      expect(error).toEqual({ code: "CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS", httpStatus: 409 });
    });
  });

  describe("RN-COB-09 · las señas dejan la plata en una cuenta y se devuelven de ella", () => {
    it("la seña con tarjeta entra neta a la cuenta, su cobro no es de ningún pedido y queda ligada", async () => {
      const bank = await newAccount();
      const clientId = await customer();

      const deposit = await deposits.createDeposit(
        db,
        sellerCtx,
        {
          customerId: clientId,
          amountPyg: "300000",
          payment: { accountId: bank.id, method: "card" },
        },
        deps,
        null,
      );

      const row = await q<{ payment_id: string }>(
        "SELECT payment_id FROM app.customer_deposits WHERE id = $1",
        [deposit.id],
      );
      const movements = await movementsOf(row.rows[0]!.payment_id);
      expect(movements.map((m) => [m.payment_component, m.amount_minor, m.category])).toEqual([
        ["collection", "300000", "deposit"],
        ["fee", "9900", "fees"],
      ]);
      expect(await balanceOf(bank.id)).toBe("290100");
      const payment = await q<{ sale_order_id: string | null }>(
        "SELECT sale_order_id FROM app.payments WHERE id = $1",
        [row.rows[0]!.payment_id],
      );
      expect(payment.rows[0]!.sale_order_id).toBeNull();
    });

    it("la devolución de la seña sale de la cuenta, no pasa de lo cobrado y al devolver todo el cobro queda devuelto", async () => {
      const bank = await newAccount();
      const clientId = await customer();
      const deposit = await deposits.createDeposit(
        db,
        ownerCtx,
        {
          customerId: clientId,
          amountPyg: "100000",
          payment: { accountId: bank.id, method: "transfer_sipap" },
        },
        deps,
        null,
      );

      await deposits.refundDepositAmount(
        db,
        ownerCtx,
        { depositId: deposit.id, amountPyg: "40000", reason: "Parte" },
        deps,
        null,
      );
      expect(await balanceOf(bank.id)).toBe("60000");
      const tooMuch = await rejection(
        deposits.refundDepositAmount(
          db,
          ownerCtx,
          { depositId: deposit.id, amountPyg: "70000", reason: "Demasiado" },
          deps,
          null,
        ),
      );
      expect(tooMuch.httpStatus).toBe(409);
      await deposits.refundDepositAmount(
        db,
        ownerCtx,
        { depositId: deposit.id, amountPyg: "60000", reason: "El resto" },
        deps,
        null,
      );

      expect(await balanceOf(bank.id)).toBe("0");
      const status = await q<{ status: string }>(
        `SELECT p.status::text FROM app.payments p
           JOIN app.customer_deposits d ON d.payment_id = p.id WHERE d.id = $1`,
        [deposit.id],
      );
      expect(status.rows[0]!.status).toBe("refunded");
      expect(await drift()).toEqual([]);
    });

    it("la seña en efectivo con la caja cerrada se rechaza (409) y no se registra", async () => {
      const cash = await cashAccount();
      const clientId = await customer();

      const error = await rejection(
        deposits.createDeposit(
          db,
          sellerCtx,
          {
            customerId: clientId,
            amountPyg: "50000",
            payment: { accountId: cash.id, method: "cash" },
          },
          deps,
          null,
        ),
      );

      expect(error).toEqual({ code: "CONFLICT_CASH_SESSION_CLOSED", httpStatus: 409 });
      const count = await q<{ n: number }>(
        "SELECT count(*)::int AS n FROM app.customer_deposits WHERE customer_id = $1",
        [clientId],
      );
      expect(count.rows[0]!.n).toBe(0);
    });

    it("una seña sin cuenta (anterior a WP-T04) se devuelve como antes, sin mover dinero", async () => {
      const clientId = await customer();
      const deposit = await deposits.createDeposit(
        db,
        sellerCtx,
        { customerId: clientId, amountPyg: "80000" },
        deps,
        null,
      );
      const before = await q<{ n: number }>(
        "SELECT count(*)::int AS n FROM app.account_movements WHERE payment_id IS NOT NULL",
      );

      await deposits.refundDepositAmount(
        db,
        ownerCtx,
        { depositId: deposit.id, amountPyg: "80000", reason: "Sin cuenta" },
        deps,
        null,
      );

      const after = await q<{ n: number }>(
        "SELECT count(*)::int AS n FROM app.account_movements WHERE payment_id IS NOT NULL",
      );
      expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
    });
  });

  describe("ronda 1 de revisión · desbordes, carreras y el cierre de caja", () => {
    it("un saldo que desbordaría un bigint al cobrar es 400, no un 500", async () => {
      const bank = await newAccount();
      const orderId = await awaiting();
      await q(
        "UPDATE app.account_balances SET balance_minor = 9223372036854775000 WHERE account_id = $1",
        [bank.id],
      );

      expect(
        await rejection(collect(orderId, { accountId: bank.id, method: "transfer_sipap" })),
      ).toEqual({
        code: "VALIDATION_COLLECTION_AMOUNT_TOO_LARGE",
        httpStatus: 400,
      });
      expect(await orderStatus(orderId)).toBe("awaiting_payment");
      // Se deja el saldo como estaba (la prueba lo fijó a mano): sin movimientos, cero.
      await q("UPDATE app.account_balances SET balance_minor = 0 WHERE account_id = $1", [bank.id]);
    });

    it("un saldo que desbordaría un bigint al devolver es 400, no un 500", async () => {
      const bank = await newAccount();
      const orderId = await awaiting();
      await collect(orderId, { accountId: bank.id, method: "transfer_sipap" });
      await q(
        "UPDATE app.account_balances SET balance_minor = -9223372036854775000 WHERE account_id = $1",
        [bank.id],
      );

      expect(
        await rejection(
          sales.refundOrder(db, ownerCtx, { id: orderId, reason: "Desborde" }, deps, null),
        ),
      ).toEqual({ code: "VALIDATION_COLLECTION_AMOUNT_TOO_LARGE", httpStatus: 400 });
      expect(await orderStatus(orderId)).toBe("paid");
      // Se deja el saldo como estaba: la entrada de 100.000 sin comisión.
      await q("UPDATE app.account_balances SET balance_minor = 100000 WHERE account_id = $1", [
        bank.id,
      ]);
    });

    it("la comisión o la cuenta que cambian entre que se decide y se escribe el cobro son un 409 claro", async () => {
      const bank = await newAccount();
      const orderId = await awaiting();
      const rejected = await rejection(
        withTenantTx(
          db,
          { tenantId: TENANT, userId: SELLER, audience: "staff", sessionId: SESSIONS[SELLER] },
          async (tx) => {
            const now = new Date();
            const prepared = await collectionsService.prepareCollection(tx, {
              payment: { accountId: bank.id, method: "card" },
              amountPyg: 100000n,
              now,
            });
            // Entre medio, el dueño archiva la cuenta (otra conexión, ya confirmada).
            await q(
              "UPDATE app.financial_accounts SET archived_at = now(), archived_by = $2 WHERE id = $1",
              [bank.id, OWNER],
            );
            await collectionsService.writeCollection(tx, {
              tenantId: TENANT,
              userId: SELLER,
              prepared,
              saleOrderId: orderId,
              concept: "Carrera",
              now,
            });
          },
        ),
      );

      expect(rejected).toEqual({ code: "CONFLICT_COLLECTION_CHANGED", httpStatus: 409 });
    });

    it("un reloj de la API desfasado más de 5 minutos respecto de la base es un error propio y no un conflicto del cobro", async () => {
      const bank = await newAccount();
      const orderId = await awaiting();
      const skewed: sales.SalesServiceDeps = {
        clock: { now: () => new Date(Date.now() + 60 * 60 * 1000) },
      };

      const rejected = await rejection(
        sales.confirmOrder(
          db,
          sellerCtx,
          { id: orderId, payment: { accountId: bank.id, method: "transfer_sipap" } },
          skewed,
          null,
        ),
      );

      expect(rejected).toEqual({ code: "INTERNAL_CLOCK_SKEW", httpStatus: 500 });
      expect(await orderStatus(orderId)).toBe("awaiting_payment");
    });

    it("anular un pedido cobrado en efectivo y cerrar la caja a la vez: la devolución entra al arqueo o se rechaza", async () => {
      const cash = await cashAccount();
      await openCash("200000");
      const orderId = await awaiting();
      await collect(orderId, { accountId: cash.id, method: "cash" });
      const { session } = await cashbox.getCurrentSession(db, ownerCtx);

      const [refunded, closed] = await Promise.all([
        sales
          .refundOrder(db, ownerCtx, { id: orderId, reason: "Carrera con el cierre" }, deps, null)
          .then(
            () => "ACEPTADO",
            (error: unknown) =>
              (error as { cause?: { code?: string } }).cause?.code ?? "SIN_CODIGO",
          ),
        cashbox.closeSession(
          db,
          ownerCtx,
          {
            sessionId: session!.id,
            countedPyg: session!.expectedPyg,
            countedUsdMinor: session!.expectedUsdMinor,
          },
          accountDeps,
          null,
        ),
      ]);

      // Gana el cierre (la devolución llega tarde y se rechaza) o gana la devolución (entra al arqueo).
      expect(["ACEPTADO", "CONFLICT_CASH_SESSION_CLOSED"]).toContain(refunded);
      expect(closed.expectedPyg).toBe(refunded === "ACEPTADO" ? "200000" : "300000");
      expect(await drift()).toEqual([]);
    });
  });

  describe("RN-COB-09 · el extracto dice de qué pedido es cada renglón (WP-T06b)", () => {
    it("el cobro y la seña aplicada traen su pedido, y se filtra por pedido y por seña", async () => {
      const bank = await newAccount();
      const clientId = await customer();
      const deposit = await deposits.createDeposit(
        db,
        ownerCtx,
        {
          customerId: clientId,
          amountPyg: "30000",
          payment: { accountId: bank.id, method: "transfer_sipap" },
        },
        deps,
        null,
      );
      const orderId = await awaiting(1, clientId);
      const list = async (filter: { saleOrderId?: string; depositId?: string }) =>
        (await accounts.listAccountMovements(db, ownerCtx, { accountId: bank.id, ...filter }))
          .items;

      // Libre, la seña no es de ningún pedido.
      expect((await list({ depositId: deposit.id })).map((m) => m.saleOrderId)).toEqual([null]);
      expect(await list({ saleOrderId: orderId })).toEqual([]);

      await deposits.applyDeposit(
        db,
        ownerCtx,
        { depositId: deposit.id, saleOrderId: orderId, amountPyg: "30000" },
        deps,
        null,
      );
      await collect(orderId, { accountId: bank.id, method: "transfer_sipap" });
      const otherOrder = await awaiting();
      await collect(otherOrder, { accountId: bank.id, method: "transfer_sipap" });

      const ofOrder = await list({ saleOrderId: orderId });
      expect(ofOrder.map((m) => [m.amountMinor, m.saleOrderId]).sort()).toEqual([
        ["30000", orderId],
        ["70000", orderId],
      ]);
      expect((await list({ depositId: deposit.id })).map((m) => m.amountMinor)).toEqual(["30000"]);
      expect(await list({ saleOrderId: orderId, depositId: deposit.id })).toHaveLength(1);
      expect((await list({})).length).toBe(3);
      expect(ofOrder.every((m) => m.purchaseOrderId === null)).toBe(true);
    });
  });
});

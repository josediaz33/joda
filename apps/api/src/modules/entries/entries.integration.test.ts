import { PrismaClient } from "@joda/db";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { hasSqlState, sqlStateOfUnknownPrismaError } from "../../middleware/errorMapper.js";
import { API_IDEMPOTENCY_SCOPE, hashIdempotencyRequestBody } from "../../middleware/idempotency.js";
import { router } from "../../trpc/trpc.js";
import * as accounts from "../accounts/service.js";
import { createAccountingRouter } from "../cashbox/router.js";
import * as cashbox from "../cashbox/service.js";
import { waitForBlockedBackends } from "../../db/testLocks.js";
import * as supplierPayments from "../supplierPayments/service.js";
import * as entries from "./service.js";

// WP-T05 · egresos, ingresos manuales y pagos a proveedor (docs/domain-rules.md RN-TES-10 y
// RN-TES-11). Postgres real, el rol `joda_api` y los roles sembrados de verdad, con sus carreras. El
// reloj es el real: la base rechaza una fecha de registro a más de 5 minutos de la suya.
const TENANT = "10500000-0000-4000-a000-000000000001";
const OTHER_TENANT = "10500000-0000-4000-a000-000000000002";
const OWNER = "10500000-0000-4000-a000-0000000000a1";
const MANAGER = "10500000-0000-4000-a000-0000000000a2";
const SELLER = "10500000-0000-4000-a000-0000000000a3";
const TREASURER = "10500000-0000-4000-a000-0000000000a4";
const NO_CASH = "10500000-0000-4000-a000-0000000000a5";
const NO_ORDERS = "10500000-0000-4000-a000-0000000000a6";
const OTHER_OWNER = "10500000-0000-4000-a000-0000000000a7";
const SESSIONS = {
  [OWNER]: "10500000-0000-4000-a000-0000000000b1",
  [MANAGER]: "10500000-0000-4000-a000-0000000000b2",
  [SELLER]: "10500000-0000-4000-a000-0000000000b3",
  [TREASURER]: "10500000-0000-4000-a000-0000000000b4",
  [NO_CASH]: "10500000-0000-4000-a000-0000000000b5",
  [NO_ORDERS]: "10500000-0000-4000-a000-0000000000b6",
  [OTHER_OWNER]: "10500000-0000-4000-a000-0000000000b7",
} as const;
const MISSING = "10500000-0000-4000-a000-00000000ffff";

const deps: entries.EntriesServiceDeps = { clock: { now: () => new Date() } };
const auditMeta = { ip: "127.0.0.1", userAgent: "entries-test", requestId: "req-entries" };
const ctxOf = (userId: keyof typeof SESSIONS, tenantId = TENANT): entries.EntriesContext => ({
  tenantId,
  userId,
  audience: "staff",
  sessionId: SESSIONS[userId],
  auditMeta,
});
const ownerCtx = ctxOf(OWNER);
const managerCtx = ctxOf(MANAGER);
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

describe(
  "WP-T05 · egresos y pagos a proveedor (RN-TES-10, RN-TES-11)",
  { timeout: 240_000 },
  () => {
    let testDb: TestDb;
    let db: PrismaClient;
    let sequence = 0;
    const variantIds = new Map<string, string>();
    const categoryIds = new Map<string, string>();
    const supplierIds = new Map<string, string>();

    const q = <Row extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values: unknown[] = [],
    ) => testDb.superuserClient.query<Row>(text, values);

    async function code(promise: Promise<unknown>): Promise<string> {
      try {
        await promise;
      } catch (error) {
        return (error as { cause?: { code?: string } }).cause?.code ?? "SIN_CODIGO";
      }
      return "ACEPTADO";
    }

    // El SQLSTATE con el que la base rechazó la escritura, o `ACEPTADO` (sin pasar por el mapa de la API).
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

    const create = (
      input: Partial<Parameters<typeof accounts.createAccount>[2]> = {},
      who = ownerCtx,
    ) => {
      sequence += 1;
      return accounts.createAccount(
        db,
        who,
        { name: `Cuenta ${sequence}`, type: "bank", currency: "PYG", ...input },
        { clock: deps.clock },
        null,
      );
    };
    const bank = (balance = "1000000") =>
      balance === "0" ? create() : create({ openingBalance: { amountMinor: balance } });

    const category = (systemCode: string) => categoryIds.get(systemCode)!;
    const spend = (
      accountId: string,
      amountMinor: string,
      extra: Partial<Parameters<typeof entries.createEntry>[2]> = {},
      who = managerCtx,
    ) =>
      entries.createEntry(
        db,
        who,
        {
          accountId,
          direction: "out",
          categoryId: category("services"),
          amountMinor,
          concept: "Luz del local",
          ...extra,
        },
        deps,
        null,
      );

    const balanceOf = async (accountId: string) =>
      (await accounts.getAccount(db, ownerCtx, accountId)).balanceMinor;
    const statement = async (accountId: string) =>
      (await accounts.listAccountMovements(db, ownerCtx, { accountId })).items;
    const drift = async () => (await q("SELECT account_id FROM app.v_account_balance_drift")).rows;
    const cashAccount = async (currency: "PYG" | "USD" = "PYG") =>
      (await accounts.listAccounts(db, ownerCtx, {})).items.find(
        (a) => a.isCashbox && a.currency === currency,
      )!;

    async function openCash(openingPyg = "100000") {
      const open = (fxRateToPyg: string | null) =>
        cashbox.openSession(
          db,
          ownerCtx,
          { openingPyg, openingUsdMinor: "0", note: "Fondo de prueba", fxRateToPyg },
          deps,
          null,
        );
      return open(null).catch((error: unknown) => {
        if (
          (error as { cause?: { code?: string } }).cause?.code !== "VALIDATION_FX_RATE_REQUIRED"
        ) {
          throw error;
        }
        return open("7300");
      });
    }
    async function closeCash(sessionId: string) {
      const { session } = await cashbox.getCurrentSession(db, ownerCtx);
      return cashbox.closeSession(
        db,
        ownerCtx,
        {
          sessionId,
          countedPyg: session!.expectedPyg,
          countedUsdMinor: session!.expectedUsdMinor,
          note: "Cierre de prueba",
        },
        deps,
        null,
      );
    }

    // Una orden de compra de verdad (una línea y flete), en el estado y moneda pedidos.
    async function order(
      options: {
        status?: string;
        currency?: "PYG" | "USD";
        qty?: number;
        price?: number;
        freight?: number;
        tenant?: string;
      } = {},
    ): Promise<{ id: string; code: string }> {
      const {
        status = "approved",
        currency = "PYG",
        qty = 2,
        price = 50000,
        freight = 10000,
      } = options;
      const tenant = options.tenant ?? TENANT;
      const author = tenant === TENANT ? OWNER : OTHER_OWNER;
      sequence += 1;
      const approved = ["approved", "sent", "partially_received", "received"].includes(status);
      const orderCode = `OC-T05-${sequence}`;
      const inserted = await q<{ id: string }>(
        `INSERT INTO app.purchase_orders (tenant_id, supplier_id, code, status, currency, fx_rate_to_pyg,
                                        freight_minor, created_by, approved_by, approved_at)
       VALUES ($1, $2, $3, $4::app.po_status, $5::app.currency_code, $6, $7, $8, $9, $10)
       RETURNING id`,
        [
          tenant,
          supplierIds.get(tenant),
          orderCode,
          status,
          currency,
          currency === "USD" ? 7300 : null,
          freight,
          author,
          approved ? author : null,
          approved ? new Date() : null,
        ],
      );
      await q(
        `INSERT INTO app.purchase_order_lines (tenant_id, purchase_order_id, variant_id, qty_ordered, uom,
                                             unit_price_minor)
       VALUES ($1, $2, $3, $4, 'unit', $5)`,
        [tenant, inserted.rows[0]!.id, variantIds.get(tenant), qty, price],
      );
      return { id: inserted.rows[0]!.id, code: orderCode };
    }

    const pay = (
      purchaseOrderId: string,
      accountId: string,
      amountMinor: string,
      extra: Partial<Parameters<typeof supplierPayments.createSupplierPayment>[2]> = {},
      who = managerCtx,
    ) =>
      supplierPayments.createSupplierPayment(
        db,
        who,
        { purchaseOrderId, accountId, amountMinor, ...extra },
        deps,
        null,
      );
    const unpay = (paymentId: string, who = ownerCtx) =>
      supplierPayments.reverseSupplierPayment(
        db,
        who,
        { paymentId, reason: "Pago mal cargado" },
        deps,
        null,
      );
    const summary = (orderId: string, who = ownerCtx) =>
      supplierPayments.getOrderPayments(db, who, orderId);

    function appFor(userId: string, sessionId: string, granted: string[]) {
      const app = Fastify();
      app.register(fastifyTRPCPlugin, {
        prefix: "/trpc",
        trpcOptions: {
          router: router({ accounting: createAccountingRouter(db, deps) }),
          createContext: ({ req, res }: CreateFastifyContextOptions) => ({
            requestId: req.id,
            userId,
            tenantId: TENANT,
            audience: "staff" as const,
            sessionId,
            mfaStatus: "satisfied" as const,
            grantedPermissions: new Set(granted),
            req,
            res,
          }),
        },
      });
      return app;
    }

    beforeAll(async () => {
      testDb = await startTestDb();
      await q("SET search_path = app, public");
      for (const [tenant, slug] of [
        [TENANT, "t05"],
        [OTHER_TENANT, "t05-otro"],
      ] as const) {
        await q(
          "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
          [tenant, slug],
        );
        await q("SELECT app.seed_chart_of_accounts($1)", [tenant]);
        await q("SELECT app.seed_roles($1)", [tenant]);
        await q("SELECT app.ensure_movement_categories($1)", [tenant]);
        const supplier = await q<{ id: string }>(
          "INSERT INTO app.suppliers (tenant_id, code, name) VALUES ($1, 'PROV-T05', 'Proveedor T05') RETURNING id",
          [tenant],
        );
        supplierIds.set(tenant, supplier.rows[0]!.id);
        const product = await q<{ id: string }>(
          "INSERT INTO app.products (tenant_id, kind, slug, name) VALUES ($1, 'accessory', 't05-p', 'T05') RETURNING id",
          [tenant],
        );
        const variant = await q<{ id: string }>(
          "INSERT INTO app.product_variants (tenant_id, product_id, sku, variant_type, uom, price_pyg) VALUES ($1, $2, 't05-v', 'unit', 'unit', 1000) RETURNING id",
          [tenant, product.rows[0]!.id],
        );
        variantIds.set(tenant, variant.rows[0]!.id);
      }
      for (const row of (
        await q<{ id: string; system_code: string }>(
          "SELECT id, system_code FROM app.movement_categories WHERE tenant_id = $1 AND system_code IS NOT NULL",
          [TENANT],
        )
      ).rows) {
        categoryIds.set(row.system_code, row.id);
      }
      // Roles a medida: quien administra cuentas y lee órdenes sin registrar egresos, quien los
      // registra sin la caja y quien los registra sin leer órdenes de compra.
      for (const [roleCode, permissions] of [
        [
          "tesorero",
          [
            "accounting.account:read",
            "accounting.account:write",
            "accounting.journal:read",
            "market.purchase_order:read",
          ],
        ],
        [
          "sin-caja",
          ["accounting.entry:write", "accounting.account:read", "market.purchase_order:read"],
        ],
        ["sin-ordenes", ["accounting.entry:write", "accounting.account:read"]],
      ] as const) {
        const role = await q<{ id: string }>(
          "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id",
          [TENANT, roleCode],
        );
        await q(
          `INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
           SELECT $1, $2, unnest($3::text[])`,
          [TENANT, role.rows[0]!.id, permissions],
        );
      }
      for (const [id, tenant, role] of [
        [OWNER, TENANT, "owner"],
        [MANAGER, TENANT, "manager"],
        [SELLER, TENANT, "vendedor"],
        [TREASURER, TENANT, "tesorero"],
        [NO_CASH, TENANT, "sin-caja"],
        [NO_ORDERS, TENANT, "sin-ordenes"],
        [OTHER_OWNER, OTHER_TENANT, "owner"],
      ] as const) {
        await q(
          "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
          [id, tenant, `t05-${id}`, `t05-${id}@test.local`],
        );
        await q(
          `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id)
           SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = $3`,
          [tenant, id, role],
        );
        await q(
          "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
          [SESSIONS[id], tenant, id],
        );
      }
      db = new PrismaClient({
        datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "10" }),
      });
    }, 240_000);

    afterAll(async () => {
      await db?.$disconnect();
      await testDb?.stop();
    });

    describe("RN-TES-10 · un gasto o un ingreso manual es UN movimiento del ledger, con categoría", () => {
      it("el encargado registra un gasto: baja la cuenta, con categoría, comprobante, autor y auditoría", async () => {
        const account = await bank("1000000");

        const movement = await spend(account.id, "250000", { reference: "FAC 001-001-123" });

        expect(movement).toMatchObject({
          accountId: account.id,
          kind: "regular",
          direction: "out",
          currency: "PYG",
          amountMinor: "250000",
          balanceChangeMinor: "-250000",
          fxRateToPyg: "1",
          amountPyg: "250000",
          concept: "Luz del local",
          reference: "FAC 001-001-123",
          category: { code: "services" },
          transferId: null,
          supplierPaymentId: null,
          cashSessionId: null,
          createdBy: MANAGER,
        });
        expect(await balanceOf(account.id)).toBe("750000");
        const audit = await q("SELECT action, actor_id FROM app.audit_log WHERE entity_id = $1", [
          movement.id,
        ]);
        expect(audit.rows).toEqual([{ action: "accounting.entries.create", actor_id: MANAGER }]);
        expect(await drift()).toEqual([]);
      });

      it("el retiro y la devolución personal y «otro ingreso» usan sus categorías del sistema", async () => {
        const account = await bank("100000");

        await spend(account.id, "30000", {
          categoryId: category("personal_withdrawal"),
          concept: "Retiro del dueño",
        });
        await spend(account.id, "10000", {
          direction: "in",
          categoryId: category("personal_return"),
          concept: "Devolución del dueño",
        });
        await spend(account.id, "5000", {
          direction: "in",
          categoryId: category("other_income"),
          concept: "Propina",
        });

        expect(await balanceOf(account.id)).toBe("85000");
        expect((await statement(account.id)).map((m) => m.category?.code).sort()).toEqual([
          "balance",
          "other_income",
          "personal_return",
          "personal_withdrawal",
        ]);
      });

      it("la categoría tiene que existir, ser del sentido del movimiento y no ser una que escribe el sistema", async () => {
        const account = await bank("100000");
        const foreignCategory = (
          await q<{ id: string }>(
            "SELECT id FROM app.movement_categories WHERE tenant_id = $1 AND system_code = 'services'",
            [OTHER_TENANT],
          )
        ).rows[0]!.id;

        expect(await code(spend(account.id, "10", { categoryId: MISSING }))).toBe(
          "VALIDATION_CATEGORY_NOT_FOUND",
        );
        expect(await code(spend(account.id, "10", { categoryId: foreignCategory }))).toBe(
          "VALIDATION_CATEGORY_NOT_FOUND",
        );
        expect(await code(spend(account.id, "10", { categoryId: category("other_income") }))).toBe(
          "VALIDATION_CATEGORY_DIRECTION",
        );
        for (const reserved of ["sale_refund", "deposit", "deposit_refund", "balance"]) {
          expect(await code(spend(account.id, "10", { categoryId: category(reserved) }))).toBe(
            "VALIDATION_CATEGORY_RESERVED",
          );
        }
        expect(await balanceOf(account.id)).toBe("100000");
      });

      it("la cuenta tiene que existir, ser del tenant y estar activa", async () => {
        const archived = await create();
        await accounts.setAccountArchived(
          db,
          ownerCtx,
          { id: archived.id, archived: true },
          deps,
          null,
        );
        const foreign = await create({}, ctxOf(OTHER_OWNER, OTHER_TENANT));

        expect(await code(spend(MISSING, "10"))).toBe("VALIDATION_ACCOUNT_NOT_FOUND");
        expect(await code(spend(foreign.id, "10"))).toBe("VALIDATION_ACCOUNT_NOT_FOUND");
        expect(await code(spend(archived.id, "10"))).toBe("CONFLICT_ACCOUNT_ARCHIVED");
      });

      it("la fecha puede ser anterior, nunca futura; el extracto la guarda como ocurrió", async () => {
        const account = await bank("100000");
        const past = hoursAgo(72);

        const movement = await spend(account.id, "10", { occurredAt: past });

        expect(movement.occurredAt).toBe(past);
        expect(movement.createdAt > movement.occurredAt).toBe(true);
        expect(
          await code(
            spend(account.id, "10", { occurredAt: new Date(Date.now() + 3_600_000).toISOString() }),
          ),
        ).toBe("VALIDATION_ENTRY_DATE_IN_FUTURE");
      });

      it("en dólares pide el cambio y guarda los cuatro campos; en guaraníes lo rechaza", async () => {
        const usd = await create({
          currency: "USD",
          openingBalance: { amountMinor: "100000", fxRateToPyg: "7300" },
        });
        const pyg = await bank();

        const movement = await spend(usd.id, "2500", { fxRateToPyg: "7350" });

        expect(movement).toMatchObject({
          currency: "USD",
          amountMinor: "2500",
          fxRateToPyg: "7350",
          amountPyg: "183750",
        });
        expect(await balanceOf(usd.id)).toBe("97500");
        expect(await code(spend(usd.id, "100"))).toBe("VALIDATION_FX_RATE_REQUIRED");
        expect(await code(spend(pyg.id, "100", { fxRateToPyg: "7300" }))).toBe(
          "VALIDATION_FX_RATE_NOT_ALLOWED",
        );
      });

      it("un cambio fuera de 1.000 a 1.000.000 es un error de tipeo: 400", async () => {
        const usd = await create({
          currency: "USD",
          openingBalance: { amountMinor: "100000", fxRateToPyg: "7300" },
        });

        for (const fxRateToPyg of ["7.3", "999.99999999", "1000000"]) {
          expect(await code(spend(usd.id, "100", { fxRateToPyg }))).toBe(
            "VALIDATION_FX_RATE_OUT_OF_RANGE",
          );
        }
        expect((await spend(usd.id, "100", { fxRateToPyg: "1000" })).amountPyg).toBe("1000");
      });

      it("un importe que convertido pasa el máximo es un 400, no un 500", async () => {
        const usd = await create({ currency: "USD" });

        expect(
          await code(
            spend(usd.id, "99999999999999", {
              direction: "in",
              fxRateToPyg: "999999.99999999",
              categoryId: category("other_income"),
            }),
          ),
        ).toBe("VALIDATION_ENTRY_AMOUNT_TOO_LARGE");
      });

      it("la misma Idempotency-Key no registra dos veces; con otro cuerpo es un conflicto", async () => {
        const account = await bank("1000");
        const input = {
          accountId: account.id,
          direction: "out" as const,
          categoryId: category("services"),
          amountMinor: "100",
          concept: "Agua",
        };
        const key = {
          scope: API_IDEMPOTENCY_SCOPE,
          key: "t05-entry",
          requestHash: hashIdempotencyRequestBody(input),
        };

        const first = await entries.createEntry(db, managerCtx, input, deps, key);
        const second = await entries.createEntry(db, managerCtx, input, deps, key);

        expect(second).toEqual(first);
        expect(await balanceOf(account.id)).toBe("900");
        const other = { ...input, amountMinor: "200" };
        expect(
          await code(
            entries.createEntry(db, managerCtx, other, deps, {
              ...key,
              requestHash: hashIdempotencyRequestBody(other),
            }),
          ),
        ).toBe("CONFLICT_IDEMPOTENCY_KEY_REUSE");
      });

      it("el dueño corrige un egreso con su inverso, que lleva la categoría del original", async () => {
        const account = await bank("1000");
        const movement = await spend(account.id, "300");

        await accounts.reverseMovement(
          db,
          ownerCtx,
          { movementId: movement.id, reason: "Se cargó dos veces" },
          deps,
          null,
        );

        expect(await balanceOf(account.id)).toBe("1000");
        expect((await statement(account.id)).find((m) => m.kind === "reversal")).toMatchObject({
          category: { code: "services" },
          reversesMovementId: movement.id,
        });
        expect(await drift()).toEqual([]);
      });
    });

    describe("RN-TES-10 y RN-CAJ-05 · en efectivo: la caja tiene que estar abierta", () => {
      it("con la caja cerrada se rechaza; abierta, el gasto lleva su sesión, entra en el arqueo y no admite otra fecha", async () => {
        const cash = await cashAccount();
        expect(await code(spend(cash.id, "100"))).toBe("CONFLICT_CASH_SESSION_CLOSED");

        const session = await openCash("100000");
        const movement = await spend(cash.id, "40000", { concept: "Café para el local" });

        expect(movement).toMatchObject({ cashSessionId: session.id, amountPyg: "40000" });
        expect(await balanceOf(cash.id)).toBe("60000");
        const { session: current } = await cashbox.getCurrentSession(db, ownerCtx);
        expect(current).toMatchObject({ expectedPyg: "60000" });
        expect(await code(spend(cash.id, "1", { occurredAt: hoursAgo(5) }))).toBe(
          "VALIDATION_ENTRY_CASH_DATE",
        );
        // No deja la caja en negativo.
        expect(await code(spend(cash.id, "60001"))).toBe("CONFLICT_INSUFFICIENT_FUNDS");
        await closeCash(session.id);
        expect(await code(spend(cash.id, "1"))).toBe("CONFLICT_CASH_SESSION_CLOSED");
        expect(await drift()).toEqual([]);
      });

      it("un gasto de una sesión ya cerrada no se anula (el arqueo lo absorbió): se corrige con un ingreso en la caja abierta", async () => {
        const cash = await cashAccount();
        const first = await openCash("100000");
        const expense = await spend(cash.id, "3000", { concept: "Compra de más" });
        await closeCash(first.id);

        expect(
          await code(
            accounts.reverseMovement(
              db,
              ownerCtx,
              { movementId: expense.id, reason: "Se cargó mal" },
              deps,
              null,
            ),
          ),
        ).toBe("CONFLICT_CASH_SESSION_CLOSED");

        const second = await openCash("97000");
        const before = BigInt(await balanceOf(cash.id));
        const correction = await spend(cash.id, "3000", {
          direction: "in",
          categoryId: category("other_income"),
          concept: "Corrección del gasto de la caja anterior",
        });

        expect(correction).toMatchObject({ cashSessionId: second.id, direction: "in" });
        expect(await balanceOf(cash.id)).toBe((before + 3000n).toString());
        await closeCash(second.id);
        expect(await drift()).toEqual([]);
      });

      it("sin el permiso de caja no se registra un egreso de la caja (403), pero sí de otra cuenta", async () => {
        const other = await bank("1000");
        const session = await openCash("1000");
        const cash = await cashAccount();
        const noCash = ctxOf(NO_CASH);

        expect(await code(spend(cash.id, "5", {}, noCash))).toBe(
          "FORBIDDEN_INSUFFICIENT_PERMISSION",
        );
        expect((await spend(other.id, "5", {}, noCash)).amountPyg).toBe("5");
        expect(await balanceOf(cash.id)).toBe("1000");
        await closeCash(session.id);
      });

      it("un egreso y el cierre de la caja a la vez: nadie escribe en una sesión ya cerrada", async () => {
        const cash = await cashAccount();
        const session = await openCash("500000");

        const [entry, closed] = await Promise.allSettled([
          spend(cash.id, "1000"),
          closeCash(session.id),
        ]);

        expect(closed.status).toBe("fulfilled");
        const late = await q(
          `SELECT m.id FROM app.account_movements m JOIN app.cash_sessions s ON s.id = m.session_id
          WHERE m.session_id = $1 AND m.kind = 'regular' AND m.created_at > s.closed_at`,
          [session.id],
        );
        expect(late.rows).toEqual([]);
        if (entry.status === "rejected") {
          expect(await code(Promise.reject(entry.reason))).toBe("CONFLICT_CASH_SESSION_CLOSED");
        }
        expect(await drift()).toEqual([]);
      });
    });

    describe("RN-TES-10 · quién registra: dueño y encargado, garantizado por la base", () => {
      it("el encargado registra por HTTP; el vendedor recibe 404 y la base lo rechaza aunque se llame al servicio", async () => {
        const account = await bank("1000");
        const seller = appFor(SELLER, SESSIONS[SELLER], ["sales.order:read", "sales.order:write"]);
        const manager = appFor(MANAGER, SESSIONS[MANAGER], [
          "accounting.entry:write",
          "accounting.account:read",
        ]);
        const body = {
          accountId: account.id,
          direction: "out",
          categoryId: category("services"),
          amountMinor: "10",
          concept: "Agua",
        };
        try {
          expect(
            (
              await seller.inject({
                method: "POST",
                url: "/trpc/accounting.entries.create",
                payload: body,
              })
            ).statusCode,
          ).toBe(404);
          const done = await manager.inject({
            method: "POST",
            url: "/trpc/accounting.entries.create",
            payload: body,
          });
          expect(done.statusCode).toBe(200);
          expect(done.json().result.data).toMatchObject({ amountMinor: "10", createdBy: MANAGER });
        } finally {
          await seller.close();
          await manager.close();
        }
        // El vendedor ni lee las cuentas: sin pasar por la capa de permisos de la API, no las encuentra.
        expect(await code(spend(account.id, "10", {}, ctxOf(SELLER)))).toBe(
          "VALIDATION_ACCOUNT_NOT_FOUND",
        );
        expect(await balanceOf(account.id)).toBe("990");
      });

      it("quien administra cuentas pero no registra egresos (tesorero) llega a la base y recibe 42501", async () => {
        const account = await bank("1000");

        expect(await sqlState(spend(account.id, "10", {}, ctxOf(TREASURER)))).toBe("42501");
        expect(await balanceOf(account.id)).toBe("1000");
      });

      it("el dueño de otro tenant no ve la cuenta ajena", async () => {
        const account = await bank("1000");

        expect(await code(spend(account.id, "10", {}, ctxOf(OTHER_OWNER, OTHER_TENANT)))).toBe(
          "VALIDATION_ACCOUNT_NOT_FOUND",
        );
      });
    });

    describe("RN-TES-11 · pagar una orden de compra: lo pagado y lo que falta", () => {
      it("pagos parciales hasta saldar la orden; el estado pasa de sin pagar a parcial y a pagada", async () => {
        const account = await bank("1000000");
        const po = await order({ qty: 2, price: 50000, freight: 10000 });
        expect(await summary(po.id)).toMatchObject({
          currency: "PYG",
          orderStatus: "approved",
          dueMinor: "110000",
          paidMinor: "0",
          remainingMinor: "110000",
          status: "unpaid",
          payable: true,
          payments: [],
        });

        const first = await pay(po.id, account.id, "30000", { reference: "REC-1" });
        expect(first).toMatchObject({
          paidMinor: "30000",
          remainingMinor: "80000",
          status: "partial",
        });
        expect(first.payments[0]).toMatchObject({
          kind: "payment",
          accountId: account.id,
          currency: "PYG",
          amountMinor: "30000",
          fxRateToPyg: "1",
          amountPyg: "30000",
          reference: "REC-1",
          createdBy: MANAGER,
          reversesPaymentId: null,
          reversedByPaymentId: null,
        });
        const done = await pay(po.id, account.id, "80000");

        expect(done).toMatchObject({
          paidMinor: "110000",
          remainingMinor: "0",
          status: "paid",
          payable: false,
        });
        expect(done.payments).toHaveLength(2);
        expect(await balanceOf(account.id)).toBe("890000");
        // Cada pago es un movimiento de reposición en el extracto, que nombra la orden y no al proveedor.
        const rows = (await statement(account.id)).filter((m) => m.supplierPaymentId !== null);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({
          direction: "out",
          category: { code: "restock" },
          concept: `Pago orden de compra ${po.code}`,
          reference: null,
        });
        expect(await drift()).toEqual([]);
      });

      it("no se paga más de lo que falta, ni una orden que no está aprobada o que se canceló", async () => {
        const account = await bank("1000000");
        const po = await order({ qty: 1, price: 100000, freight: 0 });
        const draft = await order({ status: "draft" });
        const pending = await order({ status: "pending_approval" });
        const cancelled = await order({ status: "cancelled" });
        await pay(po.id, account.id, "90000");

        expect(await code(pay(po.id, account.id, "10001"))).toBe(
          "CONFLICT_PAYMENT_EXCEEDS_REMAINING",
        );
        expect((await pay(po.id, account.id, "10000")).status).toBe("paid");
        expect(await code(pay(po.id, account.id, "1"))).toBe("CONFLICT_PAYMENT_EXCEEDS_REMAINING");
        for (const closed of [draft, pending, cancelled]) {
          expect(await code(pay(closed.id, account.id, "1"))).toBe("CONFLICT_ORDER_NOT_PAYABLE");
        }
        expect((await summary(cancelled.id)).payable).toBe(false);
        expect(await balanceOf(account.id)).toBe("900000");
      });

      it("lo que se debe suma las líneas y el flete", async () => {
        const account = await bank("1000000");
        const po = await order({ qty: 1, price: 40000, freight: 5000 });

        expect((await summary(po.id)).dueMinor).toBe("45000");
        expect(await code(pay(po.id, account.id, "45001"))).toBe(
          "CONFLICT_PAYMENT_EXCEEDS_REMAINING",
        );
      });

      it("una orden en dólares pagada desde una cuenta en guaraníes guarda los cuatro campos en dólares y mueve guaraníes", async () => {
        const account = await bank("5000000");
        const po = await order({ currency: "USD", qty: 1, price: 19000, freight: 1500 });
        expect(await summary(po.id)).toMatchObject({ currency: "USD", dueMinor: "20500" });

        const result = await pay(po.id, account.id, "10000", { fxRateToPyg: "7300" });

        expect(result).toMatchObject({
          paidMinor: "10000",
          remainingMinor: "10500",
          status: "partial",
        });
        expect(result.payments[0]).toMatchObject({
          currency: "USD",
          amountMinor: "10000",
          fxRateToPyg: "7300",
          amountPyg: "730000",
        });
        // La cuenta en guaraníes baja el valor en guaraníes del pago.
        expect(await balanceOf(account.id)).toBe("4270000");
        const moved = (await statement(account.id)).find((m) => m.supplierPaymentId !== null)!;
        expect(moved).toMatchObject({
          currency: "PYG",
          amountMinor: "730000",
          amountPyg: "730000",
        });
        expect(await code(pay(po.id, account.id, "10"))).toBe("VALIDATION_FX_RATE_REQUIRED");
        expect(await drift()).toEqual([]);
      });

      it("el cambio de una orden en dólares fuera de 1.000 a 1.000.000 es un 400 y no deja nada escrito", async () => {
        const account = await bank("1000000");
        const po = await order({ currency: "USD", qty: 1, price: 19000, freight: 1500 });

        expect(await code(pay(po.id, account.id, "100", { fxRateToPyg: "7.3" }))).toBe(
          "VALIDATION_FX_RATE_OUT_OF_RANGE",
        );
        expect((await summary(po.id)).paidMinor).toBe("0");
        expect(await balanceOf(account.id)).toBe("1000000");
      });

      it("una orden en dólares pagada desde una cuenta en dólares mueve los mismos dólares; una en guaraníes no sale de una en dólares", async () => {
        const usd = await create({
          currency: "USD",
          openingBalance: { amountMinor: "100000", fxRateToPyg: "7200" },
        });
        const usdOrder = await order({ currency: "USD", qty: 1, price: 19000, freight: 1500 });
        const pygOrder = await order();

        const result = await pay(usdOrder.id, usd.id, "5000", { fxRateToPyg: "7300" });

        expect(result.payments[0]).toMatchObject({ amountMinor: "5000", amountPyg: "365000" });
        expect(await balanceOf(usd.id)).toBe("95000");
        expect(await code(pay(pygOrder.id, usd.id, "1000"))).toBe(
          "VALIDATION_ORDER_ACCOUNT_CURRENCY",
        );
      });

      it("la orden y la cuenta tienen que existir y ser del tenant", async () => {
        const account = await bank();
        const foreignOrder = await order({ tenant: OTHER_TENANT });
        const po = await order();
        const foreign = await create({}, ctxOf(OTHER_OWNER, OTHER_TENANT));

        expect(await code(pay(MISSING, account.id, "1"))).toBe("VALIDATION_ORDER_NOT_FOUND");
        expect(await code(pay(foreignOrder.id, account.id, "1"))).toBe(
          "VALIDATION_ORDER_NOT_FOUND",
        );
        expect(await code(pay(po.id, foreign.id, "1"))).toBe("VALIDATION_ACCOUNT_NOT_FOUND");
        expect(await code(summary(foreignOrder.id))).toBe("NOT_FOUND");
        expect(await code(summary(po.id, ctxOf(OTHER_OWNER, OTHER_TENANT)))).toBe("NOT_FOUND");
      });

      it("la misma Idempotency-Key no paga dos veces; con otro cuerpo es un conflicto", async () => {
        const account = await bank();
        const po = await order();
        const input = { purchaseOrderId: po.id, accountId: account.id, amountMinor: "1000" };
        const key = {
          scope: API_IDEMPOTENCY_SCOPE,
          key: "t05-pay",
          requestHash: hashIdempotencyRequestBody(input),
        };

        const first = await supplierPayments.createSupplierPayment(
          db,
          managerCtx,
          input,
          deps,
          key,
        );
        const second = await supplierPayments.createSupplierPayment(
          db,
          managerCtx,
          input,
          deps,
          key,
        );

        expect(second).toEqual(first);
        expect((await summary(po.id)).paidMinor).toBe("1000");
        const other = { ...input, amountMinor: "2000" };
        expect(
          await code(
            supplierPayments.createSupplierPayment(db, managerCtx, other, deps, {
              ...key,
              requestHash: hashIdempotencyRequestBody(other),
            }),
          ),
        ).toBe("CONFLICT_IDEMPOTENCY_KEY_REUSE");
      });

      it("dos pagos de la misma orden se serializan en la orden: el segundo ve lo que pagó el primero (entra uno solo)", async () => {
        const account = await bank("1000000");
        const po = await order({ qty: 1, price: 100000, freight: 0 });

        // La orden retenida (`FOR NO KEY UPDATE`, que no choca con la FK del pago): solo una guarda
        // que la toma `FOR UPDATE` queda esperando. Sin esa espera la prueba falla, no se acomoda sola.
        await q("BEGIN");
        let gateOpen = true;
        try {
          await q("SELECT id FROM app.purchase_orders WHERE id = $1 FOR NO KEY UPDATE", [po.id]);
          const first = code(pay(po.id, account.id, "60000"));
          await waitForBlockedBackends(testDb.superuserClient);
          const second = code(pay(po.id, account.id, "60000"));
          await waitForBlockedBackends(testDb.superuserClient, { count: 2 });
          await q("COMMIT");
          gateOpen = false;
          const results = await Promise.all([first, second]);

          expect(results.filter((r) => r === "ACEPTADO")).toHaveLength(1);
          expect(results.filter((r) => r === "CONFLICT_ENTRY_CHANGED")).toHaveLength(1);
        } finally {
          if (gateOpen) await q("ROLLBACK");
        }
        expect((await summary(po.id)).paidMinor).toBe("60000");
        expect(await balanceOf(account.id)).toBe("940000");
        expect(await drift()).toEqual([]);
      });

      it("un pago de la caja y el cierre a la vez: nadie escribe en una sesión ya cerrada", async () => {
        const cash = await cashAccount();
        const po = await order();
        const session = await openCash("500000");

        const [payment, closed] = await Promise.allSettled([
          pay(po.id, cash.id, "1000"),
          closeCash(session.id),
        ]);

        expect(closed.status).toBe("fulfilled");
        const late = await q(
          `SELECT m.id FROM app.account_movements m JOIN app.cash_sessions s ON s.id = m.session_id
          WHERE m.session_id = $1 AND m.kind = 'regular' AND m.created_at > s.closed_at`,
          [session.id],
        );
        expect(late.rows).toEqual([]);
        if (payment.status === "rejected") {
          expect(await code(Promise.reject(payment.reason))).toBe("CONFLICT_CASH_SESSION_CLOSED");
          expect((await summary(po.id)).paidMinor).toBe("0");
        } else {
          expect((await summary(po.id)).paidMinor).toBe("1000");
        }
        expect(await drift()).toEqual([]);
      });
    });

    describe("RN-TES-11 · pagar desde la caja", () => {
      it("con la caja cerrada se rechaza; abierta, el pago entra en el arqueo y se anula mientras siga abierta", async () => {
        const cash = await cashAccount();
        const po = await order();
        expect(await code(pay(po.id, cash.id, "1000"))).toBe("CONFLICT_CASH_SESSION_CLOSED");

        const session = await openCash("100000");
        const paid = await pay(po.id, cash.id, "40000");

        expect(paid.payments[0]).toMatchObject({ cashSessionId: session.id, amountPyg: "40000" });
        expect(await balanceOf(cash.id)).toBe("60000");
        expect(await code(pay(po.id, cash.id, "1", { occurredAt: hoursAgo(3) }))).toBe(
          "VALIDATION_ENTRY_CASH_DATE",
        );
        const reversed = await unpay(paid.payments[0]!.id);
        expect(reversed).toMatchObject({ paidMinor: "0", status: "unpaid" });
        expect(await balanceOf(cash.id)).toBe("100000");

        await pay(po.id, cash.id, "5000");
        await closeCash(session.id);
        expect(await drift()).toEqual([]);
      });

      it("un pago en efectivo de una sesión ya cerrada se anula con la caja abierta de ahora: el efectivo vuelve a esa sesión", async () => {
        const cash = await cashAccount();
        const po = await order();
        const first = await openCash("100000");
        const paid = await pay(po.id, cash.id, "5000");
        const paymentId = paid.payments[0]!.id;
        await closeCash(first.id);

        // Sin caja abierta no hay dónde devolver el efectivo: se rechaza y la orden sigue pagada.
        expect(await code(unpay(paymentId))).toBe("CONFLICT_CASH_SESSION_CLOSED");
        expect((await summary(po.id)).paidMinor).toBe("5000");

        const second = await openCash("95000");
        const before = BigInt(await balanceOf(cash.id));
        const closedBefore = await q(
          "SELECT status, expected_pyg, counted_pyg, difference_pyg, expected_usd_minor, counted_usd_minor FROM app.cash_sessions WHERE id = $1",
          [first.id],
        );
        // Anular mueve la caja: sin su permiso (403) no se escribe nada.
        expect(await code(unpay(paymentId, ctxOf(TREASURER)))).toBe(
          "FORBIDDEN_INSUFFICIENT_PERMISSION",
        );
        const reversed = await unpay(paymentId);

        expect(reversed).toMatchObject({ paidMinor: "0", status: "unpaid" });
        expect(await balanceOf(cash.id)).toBe((before + 5000n).toString());
        const reversalId = reversed.payments.find((p) => p.kind === "reversal")!.id;
        const moved = await q(
          `SELECT session_id, kind, direction FROM app.account_movements WHERE supplier_payment_id = $1`,
          [reversalId],
        );
        expect(moved.rows).toEqual([{ session_id: second.id, kind: "reversal", direction: "in" }]);
        // El arqueo de la sesión abierta cuenta el efectivo que volvió (fondo 95.000 + 5.000)...
        const { session: current } = await cashbox.getCurrentSession(db, ownerCtx);
        expect(current).toMatchObject({ id: second.id, expectedPyg: "100000" });
        // ...y el de la cerrada (esperado, contado y diferencia) quedó como estaba.
        const closedAfter = await q(
          "SELECT status, expected_pyg, counted_pyg, difference_pyg, expected_usd_minor, counted_usd_minor FROM app.cash_sessions WHERE id = $1",
          [first.id],
        );
        expect(closedAfter.rows).toEqual(closedBefore.rows);
        const closedRow = await q<{ n: string }>(
          `SELECT count(*)::text AS n FROM app.account_movements WHERE session_id = $1 AND kind = 'reversal'`,
          [first.id],
        );
        expect(closedRow.rows[0]!.n).toBe("0");
        await closeCash(second.id);
        expect(await drift()).toEqual([]);
      });

      describe("anular un pago de la caja y el cierre de la caja a la vez (la sesión se toma antes que la orden)", () => {
        const hold = (sessionId: string) =>
          q("SELECT id FROM app.cash_sessions WHERE id = $1 FOR UPDATE", [sessionId]);

        it("si la anulación llega primero, el arqueo la incluye", async () => {
          const cash = await cashAccount();
          const po = await order();
          const session = await openCash("100000");
          const paid = await pay(po.id, cash.id, "5000");

          await q("BEGIN");
          let gateOpen = true;
          try {
            await hold(session.id);
            const reversing = unpay(paid.payments[0]!.id);
            await waitForBlockedBackends(testDb.superuserClient);
            const closing = closeCash(session.id);
            await waitForBlockedBackends(testDb.superuserClient, { count: 2 });
            await q("COMMIT");
            gateOpen = false;
            const [reversed, closed] = await Promise.allSettled([reversing, closing]);

            expect(reversed.status).toBe("fulfilled");
            expect(closed.status).toBe("fulfilled");
          } finally {
            if (gateOpen) await q("ROLLBACK");
          }
          expect((await summary(po.id)).paidMinor).toBe("0");
          const row = await q<{ expected_pyg: string }>(
            "SELECT expected_pyg FROM app.cash_sessions WHERE id = $1",
            [session.id],
          );
          expect(row.rows[0]!.expected_pyg).toBe("100000");
          expect(await drift()).toEqual([]);
        });

        it("si el cierre llega primero, la anulación se rechaza y el pago sigue pagado", async () => {
          const cash = await cashAccount();
          const po = await order();
          const session = await openCash("100000");
          const paid = await pay(po.id, cash.id, "5000");

          await q("BEGIN");
          let gateOpen = true;
          try {
            await hold(session.id);
            const closing = closeCash(session.id);
            await waitForBlockedBackends(testDb.superuserClient);
            const reversing = unpay(paid.payments[0]!.id);
            await waitForBlockedBackends(testDb.superuserClient, { count: 2 });
            await q("COMMIT");
            gateOpen = false;
            const [closed, reversed] = await Promise.allSettled([closing, reversing]);

            expect(closed.status).toBe("fulfilled");
            expect(reversed.status).toBe("rejected");
            expect(await code(Promise.reject((reversed as PromiseRejectedResult).reason))).toBe(
              "CONFLICT_CASH_SESSION_CLOSED",
            );
          } finally {
            if (gateOpen) await q("ROLLBACK");
          }
          expect((await summary(po.id)).paidMinor).toBe("5000");
          expect(await drift()).toEqual([]);
        });
      });

      it("el pago hecho en efectivo se anula en la misma sesión si sigue abierta", async () => {
        const cash = await cashAccount();
        const po = await order();
        const session = await openCash("100000");
        const paid = await pay(po.id, cash.id, "5000");

        const reversed = await unpay(paid.payments[0]!.id);

        const reversalId = reversed.payments.find((p) => p.kind === "reversal")!.id;
        const moved = await q(
          "SELECT session_id FROM app.account_movements WHERE supplier_payment_id = $1",
          [reversalId],
        );
        expect(moved.rows).toEqual([{ session_id: session.id }]);
        await closeCash(session.id);
      });

      it("una cuenta archivada no recibe el inverso: se la reactiva primero", async () => {
        const account = await bank("1000");
        const po = await order();
        const paid = await pay(po.id, account.id, "1000");
        expect(await balanceOf(account.id)).toBe("0");
        await accounts.setAccountArchived(
          db,
          ownerCtx,
          { id: account.id, archived: true },
          { clock: deps.clock },
          null,
        );

        expect(await code(unpay(paid.payments[0]!.id))).toBe("CONFLICT_ACCOUNT_ARCHIVED");
        expect((await summary(po.id)).paidMinor).toBe("1000");
        await accounts.setAccountArchived(
          db,
          ownerCtx,
          { id: account.id, archived: false },
          { clock: deps.clock },
          null,
        );
        expect((await unpay(paid.payments[0]!.id)).paidMinor).toBe("0");
      });

      it("sin el permiso de caja no se paga desde la caja (403)", async () => {
        const po = await order();
        const session = await openCash("1000");
        const cash = await cashAccount();

        expect(await code(pay(po.id, cash.id, "5", {}, ctxOf(NO_CASH)))).toBe(
          "FORBIDDEN_INSUFFICIENT_PERMISSION",
        );
        await closeCash(session.id);
      });
    });

    describe("RN-TES-11 · anular un pago: el inverso, una sola vez, y solo el dueño", () => {
      it("el extracto dice la orden de cada pago y de su anulación, y se filtra por ella (WP-T06b)", async () => {
        const account = await bank("1000000");
        const po = await order();
        const other = await order();
        const paid = await pay(po.id, account.id, "10000");
        await pay(other.id, account.id, "20000");
        await unpay(paid.payments[0]!.id);

        const ofOrder = (
          await accounts.listAccountMovements(db, ownerCtx, {
            accountId: account.id,
            purchaseOrderId: po.id,
          })
        ).items;

        expect(ofOrder.map((m) => [m.direction, m.amountMinor, m.purchaseOrderId]).sort()).toEqual([
          ["in", "10000", po.id],
          ["out", "10000", po.id],
        ]);
        expect(ofOrder.every((m) => m.saleOrderId === null)).toBe(true);
      });

      it("el dueño anula: la orden vuelve a deber lo pagado, con el vínculo en los dos sentidos y el movimiento inverso", async () => {
        const account = await bank("1000000");
        const po = await order({ currency: "USD", qty: 1, price: 19000, freight: 1500 });
        const paid = await pay(po.id, account.id, "10000", { fxRateToPyg: "7300" });
        const paymentId = paid.payments[0]!.id;

        const reversed = await unpay(paymentId);

        expect(reversed).toMatchObject({
          paidMinor: "0",
          remainingMinor: "20500",
          status: "unpaid",
        });
        const reversal = reversed.payments.find((p) => p.kind === "reversal")!;
        const original = reversed.payments.find((p) => p.id === paymentId)!;
        expect(reversal).toMatchObject({
          reversesPaymentId: paymentId,
          amountMinor: "10000",
          fxRateToPyg: "7300",
          amountPyg: "730000",
          reason: "Pago mal cargado",
        });
        expect(original).toMatchObject({ reversedByPaymentId: reversal.id });
        expect(await balanceOf(account.id)).toBe("1000000");
        const audit = await q("SELECT action FROM app.audit_log WHERE entity_id = $1", [
          reversal.id,
        ]);
        expect(audit.rows).toEqual([{ action: "accounting.supplierPayments.reverse" }]);
        expect(await drift()).toEqual([]);
      });

      it("una sola vez, y el inverso no se anula; dos anulaciones a la vez anulan una sola", async () => {
        const account = await bank("1000000");
        const po = await order();
        const paid = await pay(po.id, account.id, "1000");
        const paymentId = paid.payments[0]!.id;

        const both = await Promise.all([code(unpay(paymentId)), code(unpay(paymentId))]);

        expect(both.sort()).toEqual(["ACEPTADO", "CONFLICT_MOVEMENT_ALREADY_REVERSED"]);
        const reversalId = (await summary(po.id)).payments.find((p) => p.kind === "reversal")!.id;
        expect(await code(unpay(reversalId))).toBe("CONFLICT_MOVEMENT_NOT_REVERSIBLE");
        expect(await code(unpay(MISSING))).toBe("NOT_FOUND");
        expect(await balanceOf(account.id)).toBe("1000000");
      });

      it("un pago anulado libera el saldo de la orden: se puede pagar de nuevo", async () => {
        const account = await bank("1000000");
        const po = await order({ qty: 1, price: 10000, freight: 0 });
        const paid = await pay(po.id, account.id, "10000");
        expect(await code(pay(po.id, account.id, "1"))).toBe("CONFLICT_PAYMENT_EXCEEDS_REMAINING");

        await unpay(paid.payments[0]!.id);

        expect((await pay(po.id, account.id, "10000")).status).toBe("paid");
      });

      it("el movimiento de un pago no se anula a mano desde las cuentas (409)", async () => {
        const account = await bank("1000000");
        const po = await order();
        await pay(po.id, account.id, "1000");
        const movement = (await statement(account.id)).find((m) => m.supplierPaymentId !== null)!;

        expect(
          await code(
            accounts.reverseMovement(
              db,
              ownerCtx,
              { movementId: movement.id, reason: "A mano" },
              deps,
              null,
            ),
          ),
        ).toBe("CONFLICT_SUPPLIER_PAYMENT_MOVEMENT");
        expect(await balanceOf(account.id)).toBe("999000");
      });

      it("el encargado no anula (la base lo rechaza con 42501), y el de otro tenant no ve el pago", async () => {
        const account = await bank("1000000");
        const po = await order();
        const paid = await pay(po.id, account.id, "1000");
        const paymentId = paid.payments[0]!.id;

        expect(await sqlState(unpay(paymentId, managerCtx))).toBe("42501");
        expect(await code(unpay(paymentId, ctxOf(OTHER_OWNER, OTHER_TENANT)))).toBe("NOT_FOUND");
        expect((await summary(po.id)).paidMinor).toBe("1000");
      });
    });

    describe("RN-TES-11 · quién paga y quién ve lo pagado", () => {
      it("el vendedor recibe 404 al ver y al pagar; el encargado paga y ve; el encargado no anula (403)", async () => {
        const account = await bank("1000");
        const po = await order();
        const seller = appFor(SELLER, SESSIONS[SELLER], ["sales.order:read", "sales.order:write"]);
        const manager = appFor(MANAGER, SESSIONS[MANAGER], [
          "accounting.entry:write",
          "accounting.account:read",
          "market.purchase_order:read",
        ]);
        const body = { purchaseOrderId: po.id, accountId: account.id, amountMinor: "10" };
        const byOrder = `/trpc/accounting.supplierPayments.byOrder?input=${encodeURIComponent(
          JSON.stringify({ purchaseOrderId: po.id }),
        )}`;
        try {
          for (const [url, payload] of [
            ["/trpc/accounting.supplierPayments.create", body],
            ["/trpc/accounting.supplierPayments.reverse", { paymentId: MISSING, reason: "x" }],
          ] as const) {
            expect((await seller.inject({ method: "POST", url, payload })).statusCode).toBe(404);
          }
          expect((await seller.inject({ method: "GET", url: byOrder })).statusCode).toBe(404);
          const done = await manager.inject({
            method: "POST",
            url: "/trpc/accounting.supplierPayments.create",
            payload: body,
          });
          expect(done.statusCode).toBe(200);
          expect(done.json().result.data).toMatchObject({ paidMinor: "10" });
          const seen = await manager.inject({ method: "GET", url: byOrder });
          expect(seen.statusCode).toBe(200);
          expect(
            (
              await manager.inject({
                method: "POST",
                url: "/trpc/accounting.supplierPayments.reverse",
                payload: { paymentId: MISSING, reason: "x" },
              })
            ).statusCode,
          ).toBe(403);
        } finally {
          await seller.close();
          await manager.close();
        }
        // Sin la capa de permisos de la API el vendedor no ve las cuentas ni la orden.
        expect(await code(pay(po.id, account.id, "10", {}, ctxOf(SELLER)))).toBe(
          "VALIDATION_ACCOUNT_NOT_FOUND",
        );
      });

      it("quien registra egresos pero no lee órdenes (sin-ordenes) no paga ni ve lo pagado: la orden le es inexistente", async () => {
        const account = await bank("1000");
        const po = await order();
        const noOrders = ctxOf(NO_ORDERS);

        expect(await code(pay(po.id, account.id, "10", {}, noOrders))).toBe(
          "VALIDATION_ORDER_NOT_FOUND",
        );
        expect(await code(summary(po.id, noOrders))).toBe("NOT_FOUND");
        expect(await balanceOf(account.id)).toBe("1000");
      });

      it("quien administra cuentas y lee órdenes sin registrar egresos (tesorero) llega a la base y recibe 42501", async () => {
        const account = await bank("1000");
        const po = await order();

        expect(await sqlState(pay(po.id, account.id, "10", {}, ctxOf(TREASURER)))).toBe("42501");
        expect((await summary(po.id)).paidMinor).toBe("0");
      });
    });
  },
);

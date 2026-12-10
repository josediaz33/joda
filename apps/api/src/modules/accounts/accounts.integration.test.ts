import { PrismaClient } from "@joda/db";
import { ACCOUNT_TYPES, balanceDelta, Money } from "@joda/domain";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { API_IDEMPOTENCY_SCOPE, hashIdempotencyRequestBody } from "../../middleware/idempotency.js";
import { router } from "../../trpc/trpc.js";
import { createAccountingRouter } from "../cashbox/router.js";
import * as cashbox from "../cashbox/service.js";
import * as accounts from "./service.js";

// WP-T01 · las cuentas de dinero y su ledger (docs/domain-rules.md RN-TES-01…07). Postgres real, el
// rol `joda_api` y los roles sembrados de verdad, con sus carreras.
const TENANT = "10100000-0000-4000-a000-000000000001";
const OTHER_TENANT = "10100000-0000-4000-a000-000000000002";
const OWNER = "10100000-0000-4000-a000-0000000000a1";
const MANAGER = "10100000-0000-4000-a000-0000000000a2";
const SELLER = "10100000-0000-4000-a000-0000000000a3";
const WAREHOUSE = "10100000-0000-4000-a000-0000000000a4";
const OTHER_OWNER = "10100000-0000-4000-a000-0000000000a6";
const OWNER_SESSION = "10100000-0000-4000-a000-0000000000b1";
const MANAGER_SESSION = "10100000-0000-4000-a000-0000000000b2";
const SELLER_SESSION = "10100000-0000-4000-a000-0000000000b3";
const WAREHOUSE_SESSION = "10100000-0000-4000-a000-0000000000b4";
const OTHER_SESSION = "10100000-0000-4000-a000-0000000000b6";
const TREASURER = "10100000-0000-4000-a000-0000000000a5";
const TREASURER_SESSION = "10100000-0000-4000-a000-0000000000b5";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const deps: accounts.AccountsServiceDeps = { clock: { now: () => NOW } };
const auditMeta = { ip: "127.0.0.1", userAgent: "accounts-test", requestId: "req-accounts" };
const ctxOf = (userId: string, sessionId: string, tenantId = TENANT): accounts.AccountsContext => ({
  tenantId,
  userId,
  audience: "staff",
  sessionId,
  auditMeta,
});
const ownerCtx = ctxOf(OWNER, OWNER_SESSION);
const managerCtx = ctxOf(MANAGER, MANAGER_SESSION);
const otherCtx = ctxOf(OTHER_OWNER, OTHER_SESSION, OTHER_TENANT);

describe("WP-T01 · cuentas de dinero (RN-TES-01…07)", { timeout: 180_000 }, () => {
  let testDb: TestDb;
  let db: PrismaClient;
  let sequence = 0;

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

  const create = (
    input: Partial<Parameters<typeof accounts.createAccount>[2]> = {},
    who = ownerCtx,
  ) => {
    sequence += 1;
    return accounts.createAccount(
      db,
      who,
      { name: `Cuenta ${sequence}`, type: "bank", currency: "PYG", ...input },
      deps,
      null,
    );
  };

  const adjust = (accountId: string, change: "increase" | "decrease", amountMinor: string) =>
    accounts.adjustAccount(
      db,
      ownerCtx,
      { accountId, change, amountMinor, reason: "Prueba T01" },
      deps,
      null,
    );

  const reverse = (movementId: string) =>
    accounts.reverseMovement(db, ownerCtx, { movementId, reason: "Anular" }, deps, null);

  const statement = async (accountId: string) =>
    (await accounts.listAccountMovements(db, ownerCtx, { accountId })).items;

  const balanceOf = async (accountId: string) =>
    (await accounts.getAccount(db, ownerCtx, accountId)).balanceMinor;

  const drift = async () => (await q("SELECT account_id FROM app.v_account_balance_drift")).rows;

  beforeAll(async () => {
    testDb = await startTestDb();
    await q("SET search_path = app, public");
    for (const [tenant, slug] of [
      [TENANT, "t01"],
      [OTHER_TENANT, "t01-otro"],
    ] as const) {
      await q(
        "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
        [tenant, slug],
      );
      await q("SELECT app.seed_chart_of_accounts($1)", [tenant]);
      await q("SELECT app.seed_roles($1)", [tenant]);
    }
    for (const [id, tenant, role, session] of [
      [OWNER, TENANT, "owner", OWNER_SESSION],
      [MANAGER, TENANT, "manager", MANAGER_SESSION],
      [SELLER, TENANT, "vendedor", SELLER_SESSION],
      [WAREHOUSE, TENANT, "deposito", WAREHOUSE_SESSION],
      [OTHER_OWNER, OTHER_TENANT, "owner", OTHER_SESSION],
    ] as const) {
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
        [id, tenant, `t01-${id}`, `t01-${id}@test.local`],
      );
      await q(
        `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id)
           SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = $3`,
        [tenant, id, role],
      );
      await q(
        "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
        [session, tenant, id],
      );
    }
    db = new PrismaClient({
      datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "8" }),
    });
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    await testDb?.stop();
  });

  describe("RN-TES-01 · crear una cuenta con su saldo inicial", () => {
    it("el saldo inicial es un movimiento, con la cuenta contable de su tipo y auditado", async () => {
      const account = await create({ openingBalance: { amountMinor: "500000" } });

      expect(account).toMatchObject({
        type: "bank",
        currency: "PYG",
        isCashbox: false,
        chartAccountCode: "1.1.01.010",
        balanceMinor: "500000",
        archivedAt: null,
        createdAt: NOW.toISOString(),
      });
      expect(await statement(account.id)).toMatchObject([
        { kind: "opening_balance", direction: "in", balanceChangeMinor: "500000" },
      ]);
      const audit = await q("SELECT action FROM app.audit_log WHERE entity_id = $1", [account.id]);
      expect(audit.rows).toEqual([{ action: "accounting.accounts.create" }]);
    });

    it("en una deuda el saldo inicial es lo que se debe", async () => {
      const debt = await create({ type: "debt", openingBalance: { amountMinor: "900000" } });

      expect(debt).toMatchObject({ balanceMinor: "900000", chartAccountCode: "2.1.05.001" });
      expect(await statement(debt.id)).toMatchObject([
        { direction: "out", balanceChangeMinor: "900000" },
      ]);
    });

    it("en dólares exige el cambio y guarda los cuatro campos", async () => {
      const input = { currency: "USD" as const, openingBalance: { amountMinor: "19000" } };
      expect(await code(create(input))).toBe("VALIDATION_FX_RATE_REQUIRED");

      const account = await create({
        currency: "USD",
        openingBalance: { amountMinor: "19000", fxRateToPyg: "7300" },
      });
      expect(await statement(account.id)).toMatchObject([
        { amountMinor: "19000", fxRateToPyg: "7300", amountPyg: "1387000", currency: "USD" },
      ]);
    });

    it("rechaza una cuenta contable de otra naturaleza y un nombre repetido", async () => {
      const liability = await q<{ id: string }>(
        "SELECT id FROM app.chart_of_accounts WHERE tenant_id = $1 AND code = '2.1.05.001'",
        [TENANT],
      );
      expect(await code(create({ chartAccountId: liability.rows[0]!.id }))).toBe(
        "VALIDATION_CHART_ACCOUNT",
      );
      await create({ name: "Banco repetido" });
      expect(await code(create({ name: "banco REPETIDO" }))).toBe("CONFLICT_ACCOUNT_NAME_TAKEN");
      const other = await create({ name: "Otro banco" });
      expect(
        await code(
          accounts.updateAccount(db, ownerCtx, { id: other.id, name: "Banco repetido" }, null),
        ),
      ).toBe("CONFLICT_ACCOUNT_NAME_TAKEN");
    });

    it("el tipo se corrige sin cambiar de naturaleza y arrastra la cuenta contable", async () => {
      const account = await create({ name: "Era billetera" });

      const edited = await accounts.updateAccount(
        db,
        ownerCtx,
        { id: account.id, type: "wallet" },
        null,
      );

      expect([edited.type, edited.chartAccountCode]).toEqual(["wallet", "1.1.01.030"]);
      expect(
        await code(accounts.updateAccount(db, ownerCtx, { id: account.id, type: "debt" }, null)),
      ).toBe("CONFLICT_ACCOUNT_NATURE");
    });

    it("el seed deja las dos cuentas de la caja", async () => {
      const { items } = await accounts.listAccounts(db, managerCtx, {});

      expect(items.filter((a) => a.isCashbox).map((a) => [a.currency, a.chartAccountCode])).toEqual(
        expect.arrayContaining([
          ["PYG", "1.1.01.001"],
          ["USD", "1.1.01.002"],
        ]),
      );
    });
  });

  describe("RN-TES-02 · el saldo se corrige con movimientos", () => {
    it("ajusta, anula una sola vez y no anula un inverso", async () => {
      const account = await create({ openingBalance: { amountMinor: "100000" } });
      await adjust(account.id, "decrease", "30000");
      const target = (await statement(account.id)).find((m) => m.kind === "adjustment")!;

      expect((await reverse(target.id)).balanceMinor).toBe("100000");
      expect(await code(reverse(target.id))).toBe("CONFLICT_MOVEMENT_ALREADY_REVERSED");
      const reversal = (await statement(account.id)).find((m) => m.kind === "reversal")!;
      expect(reversal).toMatchObject({ reversesMovementId: target.id, direction: "in" });
      expect(await code(reverse(reversal.id))).toBe("CONFLICT_MOVEMENT_NOT_REVERSIBLE");
      expect((await statement(account.id)).find((m) => m.id === target.id)).toMatchObject({
        reversedByMovementId: reversal.id,
      });
    });

    it("una cuenta que no es la caja puede quedar en negativo, también al cargar el saldo inicial", async () => {
      // Sobregiro en un banco y saldo a favor en una tarjeta.
      const account = await create({ openingBalance: { amountMinor: "100" } });
      expect((await adjust(account.id, "decrease", "101")).balanceMinor).toBe("-1");
      const card = await create({ type: "credit_card", openingBalance: { amountMinor: "100" } });
      expect((await adjust(card.id, "decrease", "101")).balanceMinor).toBe("-1");

      const overdrawn = await create({
        openingBalance: { amountMinor: "5000", change: "decrease" },
      });
      expect(overdrawn.balanceMinor).toBe("-5000");
      expect(await statement(overdrawn.id)).toMatchObject([
        { kind: "opening_balance", direction: "out", balanceChangeMinor: "-5000" },
      ]);
      expect(await drift()).toEqual([]);
    });

    it("la misma Idempotency-Key no ajusta dos veces", async () => {
      const account = await create();
      const input = {
        accountId: account.id,
        change: "increase" as const,
        amountMinor: "700",
        reason: "Reintento",
      };
      const key = {
        scope: API_IDEMPOTENCY_SCOPE,
        key: "t01-adjust",
        requestHash: hashIdempotencyRequestBody(input),
      };
      await accounts.adjustAccount(db, ownerCtx, input, deps, key);
      await accounts.adjustAccount(db, ownerCtx, input, deps, key);

      expect(await balanceOf(account.id)).toBe("700");
    });

    it("dos salidas simultáneas no se pisan: el saldo refleja las dos", async () => {
      const account = await create({ openingBalance: { amountMinor: "100" } });

      const results = await Promise.all([
        code(adjust(account.id, "decrease", "60")),
        code(adjust(account.id, "decrease", "60")),
      ]);

      expect(results).toEqual(["ACEPTADO", "ACEPTADO"]);
      expect(await balanceOf(account.id)).toBe("-20");
      expect(await drift()).toEqual([]);
    });

    it("dos anulaciones simultáneas del mismo movimiento: anula una sola", async () => {
      const account = await create({ openingBalance: { amountMinor: "100" } });
      await adjust(account.id, "increase", "50");
      const target = (await statement(account.id)).find((m) => m.kind === "adjustment")!;

      const results = await Promise.all([code(reverse(target.id)), code(reverse(target.id))]);

      expect(results.sort()).toEqual(["ACEPTADO", "CONFLICT_MOVEMENT_ALREADY_REVERSED"]);
      expect(await balanceOf(account.id)).toBe("100");
    });

    it("el extracto filtra por fecha y pagina sin repetir", async () => {
      const account = await create({ openingBalance: { amountMinor: "100" } });
      await adjust(account.id, "increase", "1");
      await adjust(account.id, "increase", "2");
      const list = (extra: { from?: string; to?: string; cursor?: string; limit?: number }) =>
        accounts.listAccountMovements(db, ownerCtx, { accountId: account.id, ...extra });

      const first = await list({ limit: 2 });
      const second = await list({ limit: 2, cursor: first.nextCursor! });
      expect([first.items.length, second.items.length, second.nextCursor]).toEqual([2, 1, null]);
      expect(new Set([...first.items, ...second.items].map((m) => m.id)).size).toBe(3);
      expect((await list({ from: NOW.toISOString() })).items).toHaveLength(3);
      expect((await list({ to: NOW.toISOString() })).items).toHaveLength(0);
    });
  });

  describe("RN-TES-05 · la caja y sus cuentas son el mismo ledger", () => {
    const cashAccount = async () =>
      (await accounts.listAccounts(db, ownerCtx, {})).items.find(
        (a) => a.isCashbox && a.currency === "PYG",
      )!;

    it("abrir, mover, anular y arquear dejan el saldo igual al efectivo", async () => {
      const session = await cashbox.openSession(
        db,
        ownerCtx,
        { openingPyg: "100000", openingUsdMinor: "0", note: "Fondo inicial" },
        deps,
        null,
      );
      const cash = await cashAccount();
      expect(cash.balanceMinor).toBe("100000");

      await cashbox.recordMovement(
        db,
        managerCtx,
        {
          sessionId: session.id,
          direction: "out",
          currency: "PYG",
          amountMinor: "30000",
          concept: "Bolsas",
        },
        deps,
        null,
      );
      expect(await balanceOf(cash.id)).toBe("70000");

      // El saldo de la caja no se toca a mano.
      expect(await code(adjust(cash.id, "increase", "1"))).toBe("CONFLICT_CASHBOX_ACCOUNT");
      expect(
        await code(
          accounts.setAccountArchived(db, ownerCtx, { id: cash.id, archived: true }, deps, null),
        ),
      ).toBe("CONFLICT_CASHBOX_ACCOUNT");

      // Anular desde las cuentas, con la sesión abierta, cambia también el esperado de la caja.
      const recorded = (await statement(cash.id)).find((m) => m.concept === "Bolsas")!;
      await reverse(recorded.id);
      const { session: current } = await cashbox.getCurrentSession(db, ownerCtx);
      expect([current!.expectedPyg, await balanceOf(cash.id)]).toEqual(["100000", "100000"]);

      await cashbox.recordMovement(
        db,
        managerCtx,
        {
          sessionId: session.id,
          direction: "in",
          currency: "PYG",
          amountMinor: "5000",
          concept: "Vuelto",
        },
        deps,
        null,
      );
      const closed = await cashbox.closeSession(
        db,
        ownerCtx,
        { sessionId: session.id, countedPyg: "104000", countedUsdMinor: "0", note: "Faltan" },
        deps,
        null,
      );
      // Las diferencias no son movimientos de la sesión: la caja muestra lo registrado.
      expect(closed.movements.map((m) => m.concept)).toEqual(
        expect.arrayContaining(["Bolsas", "Anular", "Vuelto"]),
      );
      expect(closed.movements).toHaveLength(3);
      expect(await balanceOf(cash.id)).toBe("104000");
      expect((await statement(cash.id)).filter((m) => m.kind === "cash_count")).toMatchObject([
        { direction: "out", amountMinor: "1000" },
      ]);

      const late = (await statement(cash.id)).find((m) => m.concept === "Vuelto")!;
      expect(await code(reverse(late.id))).toBe("CONFLICT_CASH_SESSION_CLOSED");
      expect(await drift()).toEqual([]);
    });

    it("sin permiso de caja no se anula un movimiento de caja, aunque se administren las cuentas", async () => {
      const role = await q<{ id: string }>(
        "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, 'tesorero', 'Tesorero') RETURNING id",
        [TENANT],
      );
      await q(
        `INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
           SELECT $1, $2, unnest($3::text[])`,
        [
          TENANT,
          role.rows[0]!.id,
          ["accounting.account:read", "accounting.account:write", "accounting.journal:read"],
        ],
      );
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, 't01-tesorero', 't01-tesorero@test.local', 'Tesorero')",
        [TREASURER, TENANT],
      );
      await q(
        "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)",
        [TENANT, TREASURER, role.rows[0]!.id],
      );
      await q(
        "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
        [TREASURER_SESSION, TENANT, TREASURER],
      );
      const treasurer = ctxOf(TREASURER, TREASURER_SESSION);
      const reverseAs = (movementId: string) =>
        accounts.reverseMovement(db, treasurer, { movementId, reason: "Anular" }, deps, null);

      const { bookCash } = await cashbox.getCurrentSession(db, ownerCtx);
      const session = await cashbox.openSession(
        db,
        ownerCtx,
        { openingPyg: bookCash.pyg, openingUsdMinor: bookCash.usdMinor },
        deps,
        null,
      );
      const out = {
        sessionId: session.id,
        direction: "out" as const,
        currency: "PYG" as const,
        amountMinor: "400",
        concept: "Salida del tesorero",
      };
      await cashbox.recordMovement(db, ownerCtx, out, deps, null);
      const cash = await cashAccount();
      const target = (await statement(cash.id)).find((m) => m.concept === out.concept)!;
      const before = await balanceOf(cash.id);

      expect(await code(reverseAs(target.id))).toBe("FORBIDDEN_INSUFFICIENT_PERMISSION");
      expect(await balanceOf(cash.id)).toBe(before);

      // Control: ese mismo rol sí anula fuera de la caja.
      const bank = await create({ openingBalance: { amountMinor: "100" } });
      const opening = (await statement(bank.id))[0]!;
      expect((await reverseAs(opening.id)).balanceMinor).toBe("0");

      await reverse(target.id);
    });
  });

  describe("RN-TES-07 · archivar sin borrar", () => {
    const archive = (id: string, archived: boolean) =>
      accounts.setAccountArchived(db, ownerCtx, { id, archived }, deps, null);

    it("solo con saldo cero; sale de la lista, no se mueve y se puede reactivar", async () => {
      const account = await create({ openingBalance: { amountMinor: "10" } });
      expect(await code(archive(account.id, true))).toBe("CONFLICT_ACCOUNT_HAS_BALANCE");
      await adjust(account.id, "decrease", "10");

      expect((await archive(account.id, true)).archivedAt).toBe(NOW.toISOString());
      const ids = async (includeArchived: boolean) =>
        (await accounts.listAccounts(db, ownerCtx, { includeArchived })).items.map((a) => a.id);
      expect((await ids(false)).includes(account.id)).toBe(false);
      expect((await ids(true)).includes(account.id)).toBe(true);
      expect(await code(adjust(account.id, "increase", "1"))).toBe("CONFLICT_ACCOUNT_ARCHIVED");
      expect(await statement(account.id)).toHaveLength(2);
      expect((await archive(account.id, false)).archivedAt).toBeNull();
    });

    it("archivar y mover a la vez no deja una cuenta archivada con saldo", async () => {
      const account = await create();

      const results = await Promise.all([
        code(archive(account.id, true)),
        code(adjust(account.id, "increase", "5")),
      ]);

      const after = await accounts.getAccount(db, ownerCtx, account.id);
      expect(results.filter((r) => r === "ACEPTADO")).toHaveLength(1);
      expect(after.archivedAt !== null && after.balanceMinor !== "0").toBe(false);
    });
  });

  describe("RN-TES-06 · saldos y extractos son del dueño y el encargado", () => {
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

    const get = (app: ReturnType<typeof appFor>, procedure: string, input?: unknown) =>
      app.inject({
        method: "GET",
        url: `/trpc/accounting.accounts.${procedure}${
          input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`
        }`,
      });

    it("el vendedor recibe la lista para cobrar sin saldos y 404 en todo lo demás", async () => {
      const account = await create({ openingBalance: { amountMinor: "123456" } });
      await create({ type: "debt" });
      const seller = appFor(SELLER, SELLER_SESSION, ["sales.order:read", "sales.order:write"]);
      const warehouse = appFor(WAREHOUSE, WAREHOUSE_SESSION, ["inventory.stock:read"]);
      try {
        const options = await get(seller, "options");
        expect(options.statusCode).toBe(200);
        expect(options.body).not.toContain("123456");
        const items = options.json().result.data.items as Record<string, unknown>[];
        expect(items.find((item) => item.id === account.id)).toEqual({
          id: account.id,
          name: account.name,
          type: "bank",
          currency: "PYG",
          isCashbox: false,
        });
        expect(items.some((item) => item.type === "debt")).toBe(false);

        expect((await get(seller, "list", {})).statusCode).toBe(404);
        expect((await get(seller, "byId", { id: account.id })).statusCode).toBe(404);
        expect((await get(seller, "movements", { accountId: account.id })).statusCode).toBe(404);
        expect((await get(warehouse, "options")).statusCode).toBe(404);
      } finally {
        await seller.close();
        await warehouse.close();
      }
    });

    it("el encargado lee y no administra, ni por la API ni por la base", async () => {
      const account = await create({ openingBalance: { amountMinor: "100" } });
      const manager = appFor(MANAGER, MANAGER_SESSION, ["accounting.account:read"]);
      try {
        expect((await get(manager, "list", {})).statusCode).toBe(200);
        const denied = await manager.inject({
          method: "POST",
          url: "/trpc/accounting.accounts.adjust",
          payload: {
            accountId: account.id,
            change: "increase",
            amountMinor: "1",
            reason: "No puedo",
          },
        });
        expect(denied.statusCode).toBe(403);
      } finally {
        await manager.close();
      }
      // Llamando al servicio sin la capa de permisos, la base rechaza igual.
      expect(
        await code(
          accounts.adjustAccount(
            db,
            managerCtx,
            { accountId: account.id, change: "increase", amountMinor: "1", reason: "Directo" },
            deps,
            null,
          ),
        ),
      ).not.toBe("ACEPTADO");
      expect(await balanceOf(account.id)).toBe("100");
    });

    it("el dueño de otro tenant no encuentra la cuenta", async () => {
      const account = await create();
      expect(await code(accounts.getAccount(db, otherCtx, account.id))).toBe("NOT_FOUND");
      expect(
        await code(accounts.listAccountMovements(db, otherCtx, { accountId: account.id })),
      ).toBe("NOT_FOUND");
    });
  });

  describe("RN-TES-03 · el signo del dominio y el de la base son el mismo", () => {
    it("coincide para cada tipo de cuenta y cada sentido", async () => {
      const cases = ACCOUNT_TYPES.flatMap((type) =>
        (["in", "out"] as const).map((direction) => ({ type, direction })),
      );
      const fromDomain = cases.map(({ type, direction }) =>
        balanceDelta(type, direction, Money.pyg(7n)).minor.toString(),
      );
      const fromDb = await q<{ delta: string }>(
        `SELECT app.account_balance_delta(t.type, t.direction, 7)::text AS delta
             FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS t(type, direction, n)
            ORDER BY t.n`,
        [cases.map((c) => c.type), cases.map((c) => c.direction)],
      );

      expect(fromDb.rows.map((row) => row.delta)).toEqual(fromDomain);
    });
  });
});

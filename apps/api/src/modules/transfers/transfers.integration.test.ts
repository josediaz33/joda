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
import * as transfers from "./service.js";

// WP-T03 · transferencias entre cuentas (docs/domain-rules.md RN-TES-09). Postgres real, el rol
// `joda_api` y los roles sembrados de verdad, con sus carreras.
const TENANT = "10300000-0000-4000-a000-000000000001";
const OTHER_TENANT = "10300000-0000-4000-a000-000000000002";
const OWNER = "10300000-0000-4000-a000-0000000000a1";
const MANAGER = "10300000-0000-4000-a000-0000000000a2";
const SELLER = "10300000-0000-4000-a000-0000000000a3";
const TREASURER = "10300000-0000-4000-a000-0000000000a4";
const NO_CASH = "10300000-0000-4000-a000-0000000000a5";
const OTHER_OWNER = "10300000-0000-4000-a000-0000000000a6";
const SESSIONS = {
  [OWNER]: "10300000-0000-4000-a000-0000000000b1",
  [MANAGER]: "10300000-0000-4000-a000-0000000000b2",
  [SELLER]: "10300000-0000-4000-a000-0000000000b3",
  [TREASURER]: "10300000-0000-4000-a000-0000000000b4",
  [NO_CASH]: "10300000-0000-4000-a000-0000000000b5",
  [OTHER_OWNER]: "10300000-0000-4000-a000-0000000000b6",
} as const;

const NOW = new Date("2026-12-15T12:00:00.000Z");
const deps: transfers.TransfersServiceDeps = { clock: { now: () => NOW } };
const auditMeta = { ip: "127.0.0.1", userAgent: "transfers-test", requestId: "req-transfers" };
const ctxOf = (userId: keyof typeof SESSIONS, tenantId = TENANT): transfers.TransfersContext => ({
  tenantId,
  userId,
  audience: "staff",
  sessionId: SESSIONS[userId],
  auditMeta,
});
const ownerCtx = ctxOf(OWNER);
const managerCtx = ctxOf(MANAGER);

describe("WP-T03 · transferencias entre cuentas (RN-TES-09)", { timeout: 180_000 }, () => {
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

  const transfer = (
    fromAccountId: string,
    toAccountId: string,
    amountMinor: string,
    extra: Partial<Parameters<typeof transfers.createTransfer>[2]> = {},
    who = managerCtx,
  ) =>
    transfers.createTransfer(
      db,
      who,
      { fromAccountId, toAccountId, amountMinor, ...extra },
      deps,
      null,
    );
  const reverse = (transferId: string, who = managerCtx) =>
    transfers.reverseTransfer(db, who, { transferId, reason: "Error de carga" }, deps, null);

  const balanceOf = async (accountId: string) =>
    (await accounts.getAccount(db, ownerCtx, accountId)).balanceMinor;
  const statement = async (accountId: string) =>
    (await accounts.listAccountMovements(db, ownerCtx, { accountId })).items;
  const drift = async () => (await q("SELECT account_id FROM app.v_account_balance_drift")).rows;
  const cashAccount = async (currency: "PYG" | "USD" = "PYG") =>
    (await accounts.listAccounts(db, ownerCtx, {})).items.find(
      (a) => a.isCashbox && a.currency === currency,
    )!;

  // El tipo de cambio solo se pide (y solo se admite) si hay diferencia en dólares contra los libros.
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
      if ((error as { cause?: { code?: string } }).cause?.code !== "VALIDATION_FX_RATE_REQUIRED") {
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
      },
      deps,
      null,
    );
  }

  beforeAll(async () => {
    testDb = await startTestDb();
    await q("SET search_path = app, public");
    for (const [tenant, slug] of [
      [TENANT, "t03"],
      [OTHER_TENANT, "t03-otro"],
    ] as const) {
      await q(
        "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
        [tenant, slug],
      );
      await q("SELECT app.seed_chart_of_accounts($1)", [tenant]);
      await q("SELECT app.seed_roles($1)", [tenant]);
    }
    // Roles a medida: quien administra cuentas pero no transfiere, y quien transfiere sin la caja.
    for (const [code, permissions] of [
      [
        "tesorero",
        ["accounting.account:read", "accounting.account:write", "accounting.journal:read"],
      ],
      ["sin-caja", ["accounting.transfer:write", "accounting.account:read"]],
    ] as const) {
      const role = await q<{ id: string }>(
        "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id",
        [TENANT, code],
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
      [OTHER_OWNER, OTHER_TENANT, "owner"],
    ] as const) {
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
        [id, tenant, `t03-${id}`, `t03-${id}@test.local`],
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
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    await testDb?.stop();
  });

  describe("RN-TES-09 · dos movimientos en una sola transacción", () => {
    it("el encargado transfiere: salida del origen, entrada al destino, ligadas, auditadas y sin categoría", async () => {
      const from = await bank("1000000");
      const to = await bank("0");

      const result = await transfer(from.id, to.id, "300000", { concept: "Para gastos" });

      expect(result).toMatchObject({
        fromAccountId: from.id,
        toAccountId: to.id,
        fromAmountMinor: "300000",
        fromCurrency: "PYG",
        toAmountMinor: "300000",
        toCurrency: "PYG",
        fxRateToPyg: "1",
        amountPyg: "300000",
        concept: "Para gastos",
        occurredAt: NOW.toISOString(),
        createdBy: MANAGER,
        cashSessionId: null,
        reversesTransferId: null,
        reversedByTransferId: null,
      });
      expect([await balanceOf(from.id), await balanceOf(to.id)]).toEqual(["700000", "300000"]);
      // En el extracto de las dos cuentas, con el mismo vínculo y sin categoría.
      for (const [account, direction] of [
        [from, "out"],
        [to, "in"],
      ] as const) {
        expect((await statement(account.id)).find((m) => m.kind === "transfer")).toMatchObject({
          direction,
          transferId: result.id,
          category: null,
          concept: "Para gastos",
        });
      }
      const audit = await q("SELECT action, actor_id FROM app.audit_log WHERE entity_id = $1", [
        result.id,
      ]);
      expect(audit.rows).toEqual([{ action: "accounting.transfers.create", actor_id: MANAGER }]);
      expect(await transfers.getTransfer(db, ownerCtx, result.id)).toEqual(result);
      expect(await drift()).toEqual([]);
    });

    it("sin concepto, cada pata nombra a la otra cuenta", async () => {
      const from = await bank();
      const to = await bank("0");

      await transfer(from.id, to.id, "10");

      expect((await statement(from.id)).find((m) => m.kind === "transfer")!.concept).toBe(
        `Transferencia a ${to.name}`,
      );
      expect((await statement(to.id)).find((m) => m.kind === "transfer")!.concept).toBe(
        `Transferencia desde ${from.name}`,
      );
    });

    it("pagar una tarjeta o una deuda es transferir hacia ella: baja lo que se debe", async () => {
      const from = await bank("500000");
      const card = await create({ type: "credit_card", openingBalance: { amountMinor: "300000" } });
      const debt = await create({ type: "debt", openingBalance: { amountMinor: "900000" } });

      await transfer(from.id, card.id, "120000");
      await transfer(from.id, debt.id, "400000");

      expect([
        await balanceOf(card.id),
        await balanceOf(debt.id),
        await balanceOf(from.id),
      ]).toEqual(["180000", "500000", "-20000"]);
      expect((await statement(card.id)).find((m) => m.kind === "transfer")).toMatchObject({
        direction: "in",
        balanceChangeMinor: "-120000",
      });
    });

    it("una cuenta que no es la caja puede quedar en rojo, y una deuda saldada de más deja saldo a favor", async () => {
      const from = await bank("100");
      const debt = await create({ type: "debt", openingBalance: { amountMinor: "50" } });

      await transfer(from.id, debt.id, "500");

      expect([await balanceOf(from.id), await balanceOf(debt.id)]).toEqual(["-400", "-450"]);
    });

    it("la misma Idempotency-Key no transfiere dos veces", async () => {
      const from = await bank("1000");
      const to = await bank("0");
      const input = { fromAccountId: from.id, toAccountId: to.id, amountMinor: "700" };
      const key = {
        scope: API_IDEMPOTENCY_SCOPE,
        key: "t03-transfer",
        requestHash: hashIdempotencyRequestBody(input),
      };

      const first = await transfers.createTransfer(db, managerCtx, input, deps, key);
      const second = await transfers.createTransfer(db, managerCtx, input, deps, key);

      expect(second).toEqual(first);
      expect(await balanceOf(to.id)).toBe("700");
    });

    it("el origen y el destino, distintos; las dos cuentas, existentes, del tenant y activas", async () => {
      const a = await bank("100");
      const b = await bank("0");
      const foreign = await create({}, ctxOf(OTHER_OWNER, OTHER_TENANT));
      const archived = await create();
      await accounts.setAccountArchived(
        db,
        ownerCtx,
        { id: archived.id, archived: true },
        deps,
        null,
      );

      expect(await code(transfer(a.id, a.id, "1"))).toBe("VALIDATION_TRANSFER_SAME_ACCOUNT");
      expect(await code(transfer(a.id, foreign.id, "1"))).toBe("VALIDATION_ACCOUNT_NOT_FOUND");
      expect(await code(transfer(a.id, "10300000-0000-4000-a000-00000000ffff", "1"))).toBe(
        "VALIDATION_ACCOUNT_NOT_FOUND",
      );
      expect(await code(transfer(a.id, archived.id, "1"))).toBe("CONFLICT_ACCOUNT_ARCHIVED");
      expect(await code(transfer(archived.id, a.id, "1"))).toBe("CONFLICT_ACCOUNT_ARCHIVED");
      expect([await balanceOf(a.id), await balanceOf(b.id)]).toEqual(["100", "0"]);
    });

    it("la fecha puede ser anterior (como en el v2), nunca futura", async () => {
      const a = await bank();
      const b = await bank("0");

      const past = await transfer(a.id, b.id, "5", { occurredAt: "2026-11-01T10:00:00.000Z" });
      expect(past).toMatchObject({
        occurredAt: "2026-11-01T10:00:00.000Z",
        createdAt: NOW.toISOString(),
      });
      expect(
        await code(transfer(a.id, b.id, "5", { occurredAt: "2026-12-15T12:00:00.001Z" })),
      ).toBe("VALIDATION_TRANSFER_DATE_IN_FUTURE");
      // El extracto la ordena por la fecha en que ocurrió, no por la de registro.
      const rows = await statement(b.id);
      expect(rows.map((m) => [m.kind, m.occurredAt])).toEqual([
        ["transfer", "2026-11-01T10:00:00.000Z"],
      ]);
    });
  });

  describe("RN-TES-09 · entre monedas, con tipo de cambio y los cuatro campos", () => {
    it("de dólares a guaraníes: el importe es el del dólar y las dos patas valen lo mismo en guaraníes", async () => {
      const usd = await create({
        currency: "USD",
        openingBalance: { amountMinor: "10000", fxRateToPyg: "7300" },
      });
      const pyg = await bank("0");

      const result = await transfer(usd.id, pyg.id, "1000", { fxRateToPyg: "7300" });

      expect(result).toMatchObject({
        fromAmountMinor: "1000",
        fromCurrency: "USD",
        toAmountMinor: "73000",
        toCurrency: "PYG",
        fxRateToPyg: "7300",
        amountPyg: "73000",
      });
      expect([await balanceOf(usd.id), await balanceOf(pyg.id)]).toEqual(["9000", "73000"]);
      const legs = await q(
        `SELECT currency, amount_minor::text, fx_rate_to_pyg::text, amount_pyg::text
           FROM app.account_movements WHERE transfer_id = $1 ORDER BY currency`,
        [result.id],
      );
      expect(legs.rows).toEqual([
        {
          currency: "PYG",
          amount_minor: "73000",
          fx_rate_to_pyg: "1.00000000",
          amount_pyg: "73000",
        },
        {
          currency: "USD",
          amount_minor: "1000",
          fx_rate_to_pyg: "7300.00000000",
          amount_pyg: "73000",
        },
      ]);
    });

    it("de guaraníes a dólares, con un cambio con decimales: el redondeo es el de money.ts", async () => {
      const pyg = await bank("1000000");
      const usd = await create({ currency: "USD" });

      const result = await transfer(pyg.id, usd.id, "333", { fxRateToPyg: "7300.5" });

      // 3,33 USD × 7.300,5 = 24.310,665 → 24.311.
      expect(result).toMatchObject({
        fromAmountMinor: "24311",
        toAmountMinor: "333",
        amountPyg: "24311",
      });
      expect(await drift()).toEqual([]);
    });

    it("entre dos cuentas en dólares se mueven los mismos dólares, al mismo cambio", async () => {
      const a = await create({
        currency: "USD",
        openingBalance: { amountMinor: "5000", fxRateToPyg: "7200" },
      });
      const b = await create({ currency: "USD" });

      const result = await transfer(a.id, b.id, "2500", { fxRateToPyg: "7300" });

      expect(result).toMatchObject({
        fromAmountMinor: "2500",
        toAmountMinor: "2500",
        amountPyg: "182500",
      });
      expect([await balanceOf(a.id), await balanceOf(b.id)]).toEqual(["2500", "2500"]);
    });

    it("el cambio es obligatorio con dólares y sobra entre guaraníes (400)", async () => {
      const usd = await create({ currency: "USD" });
      const a = await bank();
      const b = await bank("0");

      expect(await code(transfer(a.id, usd.id, "100"))).toBe("VALIDATION_FX_RATE_REQUIRED");
      expect(await code(transfer(a.id, b.id, "100", { fxRateToPyg: "7300" }))).toBe(
        "VALIDATION_FX_RATE_NOT_ALLOWED",
      );
    });
  });

  describe("RN-TES-09 · se corrige con la transferencia inversa, las dos patas, una sola vez", () => {
    it("anula las dos patas, deja los saldos como estaban y se vinculan en los dos sentidos", async () => {
      const from = await bank("1000");
      const to = await bank("0");
      const original = await transfer(from.id, to.id, "400");

      const reversal = await reverse(original.id);

      expect(reversal).toMatchObject({
        fromAccountId: to.id,
        toAccountId: from.id,
        fromAmountMinor: "400",
        concept: "Error de carga",
        reversesTransferId: original.id,
        reversedByTransferId: null,
      });
      expect([await balanceOf(from.id), await balanceOf(to.id)]).toEqual(["1000", "0"]);
      expect(await transfers.getTransfer(db, ownerCtx, original.id)).toMatchObject({
        reversedByTransferId: reversal.id,
      });
      expect((await statement(from.id)).find((m) => m.kind === "reversal")).toMatchObject({
        transferId: reversal.id,
        category: null,
      });
      const audit = await q("SELECT action FROM app.audit_log WHERE entity_id = $1", [reversal.id]);
      expect(audit.rows).toEqual([{ action: "accounting.transfers.reverse" }]);
      expect(await drift()).toEqual([]);
    });

    it("una sola vez, y el inverso no se anula", async () => {
      const from = await bank();
      const to = await bank("0");
      const original = await transfer(from.id, to.id, "10");
      const reversal = await reverse(original.id);

      expect(await code(reverse(original.id))).toBe("CONFLICT_MOVEMENT_ALREADY_REVERSED");
      expect(await code(reverse(reversal.id))).toBe("CONFLICT_MOVEMENT_NOT_REVERSIBLE");
      expect(await code(reverse("10300000-0000-4000-a000-00000000ffff"))).toBe("NOT_FOUND");
    });

    it("dos anulaciones simultáneas de la misma transferencia: anula una sola", async () => {
      const from = await bank();
      const to = await bank("0");
      const original = await transfer(from.id, to.id, "10");

      const results = await Promise.all([code(reverse(original.id)), code(reverse(original.id))]);

      expect(results.sort()).toEqual(["ACEPTADO", "CONFLICT_MOVEMENT_ALREADY_REVERSED"]);
      expect(await balanceOf(to.id)).toBe("0");
      expect(await drift()).toEqual([]);
    });

    it("una pata no se anula sola desde las cuentas: 409, y la base tampoco lo permite", async () => {
      const from = await bank("1000");
      const to = await bank("0");
      const original = await transfer(from.id, to.id, "10");
      const leg = (await statement(from.id)).find((m) => m.transferId === original.id)!;

      expect(
        await code(
          accounts.reverseMovement(
            db,
            ownerCtx,
            { movementId: leg.id, reason: "Sola" },
            deps,
            null,
          ),
        ),
      ).toBe("CONFLICT_TRANSFER_LEG");
      expect(await balanceOf(from.id)).toBe("990");
    });

    it("anular lo que dejó sin efectivo a la caja se rechaza", async () => {
      const source = await bank("500");
      const session = await openCash("100");
      const cash = await cashAccount();
      const original = await transfer(source.id, cash.id, "300");
      await cashbox.recordMovement(
        db,
        ownerCtx,
        {
          sessionId: session.id,
          direction: "out",
          currency: "PYG",
          amountMinor: "350",
          concept: "Gasto",
        },
        deps,
        null,
      );

      expect(await code(reverse(original.id))).toBe("CONFLICT_INSUFFICIENT_FUNDS");
      expect(await balanceOf(cash.id)).toBe("50");
      await closeCash(session.id);
    });
  });

  describe("RN-TES-09 y RN-TES-05 · transferir desde o hacia la caja", () => {
    it("sin caja abierta se rechaza; con ella, la pata de la caja lleva su sesión y entra en el arqueo", async () => {
      const target = await bank("0");
      const cash = await cashAccount();
      expect(await code(transfer(cash.id, target.id, "100"))).toBe("CONFLICT_CASH_SESSION_CLOSED");

      const session = await openCash("100000");
      const result = await transfer(cash.id, target.id, "40000");

      expect(result).toMatchObject({ cashSessionId: session.id, amountPyg: "40000" });
      expect([await balanceOf(cash.id), await balanceOf(target.id)]).toEqual(["60000", "40000"]);
      const { session: current } = await cashbox.getCurrentSession(db, ownerCtx);
      expect(current).toMatchObject({ expectedPyg: "60000" });
      expect(
        current!.movements.map((m) => [m.direction, m.amountMinor, m.category]),
      ).toContainEqual(["out", "40000", null]);

      // Hacia la caja: entra al efectivo; con la sesión abierta se anula.
      const deposit = await transfer(target.id, cash.id, "10000");
      expect(await balanceOf(cash.id)).toBe("70000");
      await reverse(deposit.id);
      expect(await balanceOf(cash.id)).toBe("60000");

      const closed = await closeCash(session.id);
      expect(closed.expectedPyg).toBe("60000");
      // Cerrada la sesión, la transferencia ya no se anula: el arqueo la absorbió.
      expect(await code(reverse(result.id))).toBe("CONFLICT_CASH_SESSION_CLOSED");
      expect(await drift()).toEqual([]);
    });

    it("la caja no queda negativa; las demás cuentas sí", async () => {
      const target = await bank("0");
      const session = await openCash("1000");
      const cash = await cashAccount();

      expect(await code(transfer(cash.id, target.id, "1001"))).toBe("CONFLICT_INSUFFICIENT_FUNDS");
      expect(await balanceOf(cash.id)).toBe("1000");
      expect((await transfer(target.id, cash.id, "5")).fromAccountId).toBe(target.id);
      await closeCash(session.id);
    });

    it("una transferencia desde la caja ocurre en el momento: no admite otra fecha (400)", async () => {
      const target = await bank("0");
      const session = await openCash("1000");
      const cash = await cashAccount();

      expect(
        await code(transfer(cash.id, target.id, "5", { occurredAt: "2026-12-01T10:00:00.000Z" })),
      ).toBe("VALIDATION_TRANSFER_CASH_DATE");
      await closeCash(session.id);
    });

    it("entre las dos cajas (guaraníes y dólares) es un cambio de moneda dentro del cajón", async () => {
      const session = await openCash("200000");
      const pyg = await cashAccount("PYG");
      const usd = await cashAccount("USD");
      expect(await balanceOf(usd.id)).toBe("0");

      const result = await transfer(pyg.id, usd.id, "100", { fxRateToPyg: "7300" });

      expect(result).toMatchObject({ fromAmountMinor: "7300", toAmountMinor: "100" });
      expect([await balanceOf(pyg.id), await balanceOf(usd.id)]).toEqual(["192700", "100"]);
      await closeCash(session.id);
    });

    it("sin el permiso de caja no se transfiere desde ni hacia la caja (403), pero sí entre cuentas", async () => {
      const target = await bank("0");
      const other = await bank("100");
      const session = await openCash("1000");
      const cash = await cashAccount();
      const noCash = ctxOf(NO_CASH);

      expect(await code(transfer(cash.id, target.id, "5", {}, noCash))).toBe(
        "FORBIDDEN_INSUFFICIENT_PERMISSION",
      );
      expect(await code(transfer(target.id, cash.id, "5", {}, noCash))).toBe(
        "FORBIDDEN_INSUFFICIENT_PERMISSION",
      );
      expect((await transfer(other.id, target.id, "5", {}, noCash)).amountPyg).toBe("5");
      expect(await balanceOf(cash.id)).toBe("1000");
      await closeCash(session.id);
    });
  });

  describe("RN-TES-09 · quién transfiere: dueño y encargado, garantizado por la base", () => {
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

    it("el dueño transfiere; el vendedor recibe 404 por HTTP y la base lo rechaza aunque se llame al servicio", async () => {
      const from = await bank("1000");
      const to = await bank("0");
      const seller = appFor(SELLER, SESSIONS[SELLER], ["sales.order:read", "sales.order:write"]);
      const owner = appFor(OWNER, SESSIONS[OWNER], [
        "accounting.transfer:write",
        "accounting.account:read",
      ]);
      try {
        const body = { fromAccountId: from.id, toAccountId: to.id, amountMinor: "10" };
        expect(
          (
            await seller.inject({
              method: "POST",
              url: "/trpc/accounting.transfers.create",
              payload: body,
            })
          ).statusCode,
        ).toBe(404);
        const done = await owner.inject({
          method: "POST",
          url: "/trpc/accounting.transfers.create",
          payload: body,
        });
        expect(done.statusCode).toBe(200);
        expect(done.json().result.data).toMatchObject({ fromAmountMinor: "10", amountPyg: "10" });
      } finally {
        await seller.close();
        await owner.close();
      }
      // Sin la capa de permisos de la API, la base rechaza igual: el vendedor no transfiere.
      // El vendedor ni lee las cuentas: ya no las encuentra, y la base no le habría dejado escribir.
      expect(await code(transfer(from.id, to.id, "10", {}, ctxOf(SELLER)))).toBe(
        "VALIDATION_ACCOUNT_NOT_FOUND",
      );
      expect(await balanceOf(to.id)).toBe("10");
      expect(await drift()).toEqual([]);
    });

    it("quien administra cuentas pero no transfiere (tesorero) no transfiere ni anula una transferencia", async () => {
      const from = await bank("1000");
      const to = await bank("0");
      const original = await transfer(from.id, to.id, "10");
      const treasurer = ctxOf(TREASURER);

      // Lee las cuentas y llega a la base, que rechaza con 42501 (permiso insuficiente).
      expect(await sqlState(transfer(from.id, to.id, "10", {}, treasurer))).toBe("42501");
      expect(await sqlState(reverse(original.id, treasurer))).toBe("42501");
      expect([await balanceOf(from.id), await balanceOf(to.id)]).toEqual(["990", "10"]);
    });

    it("el dueño de otro tenant no ve ni anula la transferencia ajena", async () => {
      const from = await bank();
      const to = await bank("0");
      const original = await transfer(from.id, to.id, "10");
      const foreign = ctxOf(OTHER_OWNER, OTHER_TENANT);

      expect(await code(transfers.getTransfer(db, foreign, original.id))).toBe("NOT_FOUND");
      expect(await code(reverse(original.id, foreign))).toBe("NOT_FOUND");
      expect(await code(transfer(from.id, to.id, "1", {}, foreign))).toBe(
        "VALIDATION_ACCOUNT_NOT_FOUND",
      );
    });
  });

  describe("RN-TES-04 y RN-TES-09 · bloqueo en orden ascendente de cuenta", () => {
    it("transferencias cruzadas simultáneas (A→B y B→A) no se interbloquean y conservan el total", async () => {
      const a = await bank("1000000");
      const b = await bank("1000000");

      const results = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          code(i % 2 === 0 ? transfer(a.id, b.id, "1000") : transfer(b.id, a.id, "1000")),
        ),
      );

      expect(results).toEqual(Array(12).fill("ACEPTADO"));
      expect([await balanceOf(a.id), await balanceOf(b.id)]).toEqual(["1000000", "1000000"]);
      expect(await drift()).toEqual([]);
    });

    it("tres cuentas en ciclo (A→B, B→C, C→A) simultáneas tampoco", async () => {
      const [a, b, c] = [await bank("100000"), await bank("100000"), await bank("100000")];

      const results = await Promise.all([
        ...Array.from({ length: 4 }, () => code(transfer(a.id, b.id, "10"))),
        ...Array.from({ length: 4 }, () => code(transfer(b.id, c.id, "10"))),
        ...Array.from({ length: 4 }, () => code(transfer(c.id, a.id, "10"))),
      ]);

      expect(results).toEqual(Array(12).fill("ACEPTADO"));
      expect(
        (await Promise.all([a, b, c].map((x) => balanceOf(x.id)))).reduce(
          (s, v) => s + Number(v),
          0,
        ),
      ).toBe(300000);
    });

    it("dos transferencias desde la caja que juntas superan el efectivo: una entra y la otra es 409", async () => {
      const target = await bank("0");
      const session = await openCash("1000");
      const cash = await cashAccount();

      const results = await Promise.all([
        code(transfer(cash.id, target.id, "700")),
        code(transfer(cash.id, target.id, "700")),
      ]);

      expect(results.sort()).toEqual(["ACEPTADO", "CONFLICT_INSUFFICIENT_FUNDS"]);
      expect([await balanceOf(cash.id), await balanceOf(target.id)]).toEqual(["300", "700"]);
      await closeCash(session.id);
    });

    it("una transferencia y un cierre de caja simultáneos: el arqueo incluye la transferencia o esta llega tarde", async () => {
      const target = await bank("0");
      const session = await openCash("1000");
      const cash = await cashAccount();

      const [moved, closed] = await Promise.all([
        transfer(cash.id, target.id, "400").then(
          () => "ACEPTADO",
          (error: unknown) => (error as { cause?: { code?: string } }).cause?.code ?? "SIN_CODIGO",
        ),
        cashbox.closeSession(
          db,
          ownerCtx,
          { sessionId: session.id, countedPyg: "1000", countedUsdMinor: "0", note: "Carrera" },
          deps,
          null,
        ),
      ]);

      // Gana el cierre o gana la transferencia; nunca queda una transferencia fuera del arqueo.
      expect(["ACEPTADO", "CONFLICT_CASH_SESSION_CLOSED"]).toContain(moved);
      expect(closed.expectedPyg).toBe(moved === "ACEPTADO" ? "600" : "1000");
      expect(await drift()).toEqual([]);
    });
  });

  describe("RN-TES-09 · el importe tiene tope y un desborde no es un 500", () => {
    it("un importe en dólares que convertido pasa el máximo de una transferencia es 400", async () => {
      const usd = await create({
        currency: "USD",
        openingBalance: { amountMinor: "10000", fxRateToPyg: "7300" },
      });
      const to = await bank("0");

      expect(await code(transfer(usd.id, to.id, "10000000000001", { fxRateToPyg: "10000" }))).toBe(
        "VALIDATION_TRANSFER_AMOUNT_TOO_LARGE",
      );
      expect(await balanceOf(to.id)).toBe("0");
    });

    it("un saldo que desbordaría un bigint al sumar la entrada es 400, no un 500", async () => {
      const from = await bank("1000");
      const full = await bank("0");
      await q(
        "UPDATE app.account_balances SET balance_minor = 9223372036854775000 WHERE account_id = $1",
        [full.id],
      );

      expect(await code(transfer(from.id, full.id, "1000"))).toBe(
        "VALIDATION_TRANSFER_AMOUNT_TOO_LARGE",
      );
      expect(await balanceOf(from.id)).toBe("1000");
      // Se devuelve el saldo que se forzó: el resto de las pruebas exige que no haya deriva.
      await q("UPDATE app.account_balances SET balance_minor = 0 WHERE account_id = $1", [full.id]);
    });
  });

  describe("RN-TES-09 · el concepto por defecto y la repetición de una anulación", () => {
    it("la pata de la caja no nombra la cuenta de enfrente; la de la cuenta sí", async () => {
      const target = await bank("0");
      const session = await openCash("1000");
      const cash = await cashAccount();

      const made = await transfer(cash.id, target.id, "100");

      const cashLeg = (await statement(cash.id)).find((m) => m.transferId === made.id)!;
      const bankLeg = (await statement(target.id)).find((m) => m.transferId === made.id)!;
      expect(cashLeg.concept).toBe("Transferencia enviada");
      expect(bankLeg.concept).toBe(`Transferencia desde ${cash.name}`);
      await closeCash(session.id);
    });

    it("la misma Idempotency-Key no anula dos veces", async () => {
      const from = await bank("1000");
      const to = await bank("0");
      const original = await transfer(from.id, to.id, "300");
      const input = { transferId: original.id, reason: "Error de carga" };
      const key = {
        scope: API_IDEMPOTENCY_SCOPE,
        key: "t03-reverse",
        requestHash: hashIdempotencyRequestBody(input),
      };

      const first = await transfers.reverseTransfer(db, managerCtx, input, deps, key);
      const second = await transfers.reverseTransfer(db, managerCtx, input, deps, key);

      expect(second).toEqual(first);
      expect([await balanceOf(from.id), await balanceOf(to.id)]).toEqual(["1000", "0"]);
      expect(await drift()).toEqual([]);
    });
  });
});

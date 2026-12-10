import { PrismaClient } from "@joda/db";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { IdempotencyRequest } from "../../db/withIdempotentTx.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { API_IDEMPOTENCY_SCOPE, hashIdempotencyRequestBody } from "../../middleware/idempotency.js";
import { router } from "../../trpc/trpc.js";
import { createAccountingRouter } from "./router.js";
import * as cashbox from "./service.js";

// RF-CTB-02 (WP-C22), RN-CAJ-01…04: abrir la caja con el fondo, registrar entradas y salidas en
// guaraníes y dólares, y cerrarla con el arqueo. Postgres real, el rol `joda_api` y los roles
// sembrados de verdad. Incluye las carreras: dos aperturas, dos salidas y dos cierres simultáneos.
const TENANT = "c2200000-0000-4000-a000-000000000001";
const OTHER_TENANT = "c2200000-0000-4000-a000-000000000002";
const OWNER = "c2200000-0000-4000-a000-0000000000a1";
const MANAGER = "c2200000-0000-4000-a000-0000000000a2";
const SELLER = "c2200000-0000-4000-a000-0000000000a3";
const WAREHOUSE = "c2200000-0000-4000-a000-0000000000a4";
const READER = "c2200000-0000-4000-a000-0000000000a5";
const OTHER_OWNER = "c2200000-0000-4000-a000-0000000000a6";
const OWNER_SESSION = "c2200000-0000-4000-a000-0000000000b1";
const MANAGER_SESSION = "c2200000-0000-4000-a000-0000000000b2";
const SELLER_SESSION = "c2200000-0000-4000-a000-0000000000b3";
const WAREHOUSE_SESSION = "c2200000-0000-4000-a000-0000000000b4";
const READER_SESSION = "c2200000-0000-4000-a000-0000000000b5";
const OTHER_SESSION = "c2200000-0000-4000-a000-0000000000b6";

const NOW = new Date("2026-12-08T12:00:00.000Z");
const deps: cashbox.CashboxServiceDeps = { clock: { now: () => NOW } };
const auditMeta = { ip: "127.0.0.1", userAgent: "cashbox-test", requestId: "req-cashbox" };
const ctxOf = (userId: string, sessionId: string, tenantId = TENANT): cashbox.CashboxContext => ({
  tenantId,
  userId,
  audience: "staff",
  sessionId,
  auditMeta,
});
const ownerCtx = ctxOf(OWNER, OWNER_SESSION);
const managerCtx = ctxOf(MANAGER, MANAGER_SESSION);
const sellerCtx = ctxOf(SELLER, SELLER_SESSION);
const readerCtx = ctxOf(READER, READER_SESSION);
const otherCtx = ctxOf(OTHER_OWNER, OTHER_SESSION, OTHER_TENANT);

interface Rejection {
  readonly code: string;
  readonly httpStatus: number;
}

describe(
  "RF-CTB-02 · la caja: apertura, movimientos y arqueo (WP-C22)",
  { timeout: 180_000 },
  () => {
    let testDb: TestDb;
    let db: PrismaClient;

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

    const keyed = (key: string, input: unknown): IdempotencyRequest => ({
      scope: API_IDEMPOTENCY_SCOPE,
      key,
      requestHash: hashIdempotencyRequestBody(input),
    });

    /** La apertura con la nota y el tipo de cambio que pida la diferencia con los libros. */
    async function openingInput(openingPyg: string, openingUsdMinor: string, who = ownerCtx) {
      const reader = who.tenantId === OTHER_TENANT ? otherCtx : ownerCtx;
      const { bookCash } = await cashbox.getCurrentSession(db, reader);
      const usdDiffers = openingUsdMinor !== bookCash.usdMinor;
      return {
        openingPyg,
        openingUsdMinor,
        ...((usdDiffers || openingPyg !== bookCash.pyg) && { note: "Prueba: fondo" }),
        ...(usdDiffers && { fxRateToPyg: "7300" }),
      };
    }

    const open = async (openingPyg = "100000", openingUsdMinor = "0", who = ownerCtx) =>
      cashbox.openSession(
        db,
        who,
        await openingInput(openingPyg, openingUsdMinor, who),
        deps,
        null,
      );

    const record = (
      sessionId: string,
      movement: {
        direction: "in" | "out";
        currency: "PYG" | "USD";
        amountMinor: string;
        fxRateToPyg?: string | null;
      },
      who = managerCtx,
    ) =>
      cashbox.recordMovement(
        db,
        who,
        { sessionId, concept: "Prueba C22", ...movement },
        deps,
        null,
      );

    /** Deja la caja del tenant cerrada (cuadrada), venga de donde venga la prueba anterior. */
    async function closeAnyOpen(): Promise<void> {
      const { session } = await cashbox.getCurrentSession(db, ownerCtx);
      if (session === null) return;
      await cashbox.closeSession(
        db,
        ownerCtx,
        {
          sessionId: session.id,
          countedPyg: session.expectedPyg,
          countedUsdMinor: session.expectedUsdMinor,
        },
        deps,
        null,
      );
    }

    async function openSessions(tenant = TENANT): Promise<number> {
      const rows = await q<{ n: number }>(
        "SELECT count(*)::int AS n FROM app.cash_sessions WHERE tenant_id = $1 AND status = 'open'",
        [tenant],
      );
      return rows.rows[0]!.n;
    }

    function appFor(who: { userId: string; sessionId: string; granted: string[] }) {
      const app = Fastify();
      app.register(fastifyTRPCPlugin, {
        prefix: "/trpc",
        trpcOptions: {
          router: router({ accounting: createAccountingRouter(db, deps) }),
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
        [TENANT, "c22"],
        [OTHER_TENANT, "c22-otro"],
      ] as const) {
        await q(
          "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
          [tenant, slug],
        );
        await q("SELECT app.seed_roles($1)", [tenant]);
      }
      const addStaff = async (id: string, tenant: string, roleId: string, session: string) => {
        await q(
          "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
          [id, tenant, `c22-${id}`, `c22-${id}@test.local`],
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
      for (const [id, tenant, role, session] of [
        [OWNER, TENANT, "owner", OWNER_SESSION],
        [MANAGER, TENANT, "manager", MANAGER_SESSION],
        [SELLER, TENANT, "vendedor", SELLER_SESSION],
        [WAREHOUSE, TENANT, "deposito", WAREHOUSE_SESSION],
        [OTHER_OWNER, OTHER_TENANT, "owner", OTHER_SESSION],
      ] as const) {
        const roleRow = await q<{ id: string }>(
          "SELECT id FROM app.roles WHERE tenant_id = $1 AND code = $2",
          [tenant, role],
        );
        await addStaff(id, tenant, roleRow.rows[0]!.id, session);
      }
      // Un rol que solo lee la caja.
      const reader = await q<{ id: string }>(
        "INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, 'c22_reader', 'Lee caja') RETURNING id",
        [TENANT],
      );
      await q(
        "INSERT INTO app.role_permissions (tenant_id, role_id, permission_code) VALUES ($1, $2, 'accounting.cashbox:read')",
        [TENANT, reader.rows[0]!.id],
      );
      await addStaff(READER, TENANT, reader.rows[0]!.id, READER_SESSION);
      db = new PrismaClient({
        datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "8" }),
      });
    }, 180_000);

    afterAll(async () => {
      await db?.$disconnect();
      await testDb?.stop();
    });

    beforeEach(async () => {
      await closeAnyOpen();
    });

    describe("RN-CAJ-01 · una caja por tenant: a lo sumo una sesión abierta", () => {
      it("el dueño abre con el fondo en las dos monedas; el esperado es el fondo y queda auditado", async () => {
        const session = await open("250000", "5000");

        expect(session).toMatchObject({
          status: "open",
          openingPyg: "250000",
          openingUsdMinor: "5000",
          openedAt: NOW.toISOString(),
          openedBy: OWNER,
          expectedPyg: "250000",
          expectedUsdMinor: "5000",
          countedPyg: null,
          closedAt: null,
          movements: [],
        });
        expect(await cashbox.getCurrentSession(db, managerCtx)).toMatchObject({ session });
        const audit = await q("SELECT action FROM app.audit_log WHERE entity_id = $1", [
          session.id,
        ]);
        expect(audit.rows).toEqual([{ action: "accounting.cashbox.open" }]);
      });

      it("con una sesión abierta, abrir otra es 409", async () => {
        await open();
        expect(await rejection(open())).toEqual({
          code: "CONFLICT_CASH_SESSION_ALREADY_OPEN",
          httpStatus: 409,
        });
        expect(await openSessions()).toBe(1);
      });

      it("dos aperturas simultáneas: una abre y la otra recibe 409", async () => {
        const results = await Promise.allSettled([open("1000"), open("2000", "0", managerCtx)]);

        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        const failed = results.find((result) => result.status === "rejected");
        expect((failed as PromiseRejectedResult).reason.cause as { code: string }).toMatchObject({
          code: "CONFLICT_CASH_SESSION_ALREADY_OPEN",
        });
        expect(await openSessions()).toBe(1);
      });

      it("reintentar la apertura con la misma Idempotency-Key no abre otra", async () => {
        const input = await openingInput("7000", "0");
        const first = await cashbox.openSession(
          db,
          ownerCtx,
          input,
          deps,
          keyed("c22-open", input),
        );
        const again = await cashbox.openSession(
          db,
          ownerCtx,
          input,
          deps,
          keyed("c22-open", input),
        );

        expect(again.id).toBe(first.id);
        expect(await openSessions()).toBe(1);
      });

      it("la caja de otro tenant es otra: no ve la sesión ajena ni choca con ella", async () => {
        const mine = await open();
        const theirs = await open("1", "0", otherCtx);

        expect(theirs.id).not.toBe(mine.id);
        expect(await rejection(cashbox.getSession(db, otherCtx, mine.id))).toEqual({
          code: "NOT_FOUND",
          httpStatus: 404,
        });
        expect(
          await rejection(
            record(mine.id, { direction: "in", currency: "PYG", amountMinor: "1" }, otherCtx),
          ),
        ).toEqual({ code: "NOT_FOUND", httpStatus: 404 });
        await cashbox.closeSession(
          db,
          otherCtx,
          { sessionId: theirs.id, countedPyg: "1", countedUsdMinor: "0" },
          deps,
          null,
        );
      });
    });

    describe("RN-CAJ-02 · RN-CAJ-03 · movimientos en guaraníes y dólares; el esperado se deriva", () => {
      it("el encargado registra en guaraníes y en dólares: cuatro campos y el esperado por moneda", async () => {
        const session = await open("100000", "0");
        await record(session.id, { direction: "in", currency: "PYG", amountMinor: "50000" });
        const after = await record(session.id, {
          direction: "in",
          currency: "USD",
          amountMinor: "19000",
          fxRateToPyg: "7300",
        });

        expect(after).toMatchObject({ expectedPyg: "150000", expectedUsdMinor: "19000" });
        // El reloj es fijo: los dos movimientos tienen la misma hora y el orden entre ellos es el id.
        expect(after.movements).toHaveLength(2);
        expect(after.movements).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              direction: "in",
              currency: "PYG",
              amountMinor: "50000",
              fxRateToPyg: "1",
              amountPyg: "50000",
              createdBy: MANAGER,
            }),
            expect.objectContaining({
              currency: "USD",
              amountMinor: "19000",
              fxRateToPyg: "7300",
              amountPyg: "1387000",
            }),
          ]),
        );
      });

      it("una salida mayor que el efectivo de su moneda es 409, aunque sobren guaraníes", async () => {
        const session = await open("100000", "0");

        expect(
          await rejection(
            record(session.id, {
              direction: "out",
              currency: "USD",
              amountMinor: "1",
              fxRateToPyg: "7300",
            }),
          ),
        ).toEqual({ code: "CONFLICT_INSUFFICIENT_CASH", httpStatus: 409 });
        expect(
          await rejection(
            record(session.id, { direction: "out", currency: "PYG", amountMinor: "100001" }),
          ),
        ).toEqual({ code: "CONFLICT_INSUFFICIENT_CASH", httpStatus: 409 });
        const exact = await record(session.id, {
          direction: "out",
          currency: "PYG",
          amountMinor: "100000",
        });
        expect(exact.expectedPyg).toBe("0");
      });

      it("reintentar el movimiento con la misma Idempotency-Key devuelve el mismo resultado y no duplica el efectivo", async () => {
        const session = await open("100000", "0");
        const input = {
          sessionId: session.id,
          direction: "in" as const,
          currency: "PYG" as const,
          amountMinor: "40000",
          concept: "Reintento C22",
        };
        const first = await cashbox.recordMovement(
          db,
          managerCtx,
          input,
          deps,
          keyed("c22-mov", input),
        );
        const again = await cashbox.recordMovement(
          db,
          managerCtx,
          input,
          deps,
          keyed("c22-mov", input),
        );

        expect(again).toEqual(first);
        expect(again).toMatchObject({ expectedPyg: "140000" });
        const rows = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.account_movements WHERE session_id = $1 AND kind = 'regular'",
          [session.id],
        );
        expect(rows.rows[0]).toEqual({ n: 1 });
        const audit = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.audit_log WHERE entity_id = $1 AND action = 'accounting.cashbox.movement'",
          [session.id],
        );
        expect(audit.rows[0]).toEqual({ n: 1 });
        // Control: con OTRA clave el mismo cuerpo es otro movimiento.
        const another = await cashbox.recordMovement(
          db,
          managerCtx,
          input,
          deps,
          keyed("c22-mov-otra", input),
        );
        expect(another).toMatchObject({ expectedPyg: "180000" });
      });

      it("dos salidas simultáneas que juntas superan el efectivo: una entra y la otra recibe 409", async () => {
        const session = await open("100000", "0");
        const out = { direction: "out" as const, currency: "PYG" as const, amountMinor: "70000" };

        const results = await Promise.allSettled([
          record(session.id, out, ownerCtx),
          record(session.id, out, managerCtx),
        ]);

        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        const failed = results.find((result) => result.status === "rejected");
        expect((failed as PromiseRejectedResult).reason.cause).toMatchObject({
          code: "CONFLICT_INSUFFICIENT_CASH",
        });
        const current = await cashbox.getSession(db, ownerCtx, session.id);
        expect(current.expectedPyg).toBe("30000");
      });

      it("en dólares el tipo de cambio es obligatorio, y en guaraníes no se manda (400)", async () => {
        const session = await open();
        expect(
          await rejection(
            record(session.id, { direction: "in", currency: "USD", amountMinor: "1" }),
          ),
        ).toEqual({ code: "VALIDATION_FX_RATE_REQUIRED", httpStatus: 400 });
        expect(
          await rejection(
            record(session.id, {
              direction: "in",
              currency: "PYG",
              amountMinor: "1",
              fxRateToPyg: "1",
            }),
          ),
        ).toEqual({ code: "VALIDATION_FX_RATE_NOT_ALLOWED", httpStatus: 400 });
      });
    });

    describe("RN-CAJ-04 · el arqueo cierra la caja", () => {
      it("un arqueo que no cuadra exige la nota; con ella cierra y guarda la diferencia", async () => {
        const session = await open("100000", "1000");
        await record(session.id, { direction: "out", currency: "PYG", amountMinor: "20000" });

        expect(
          await rejection(
            cashbox.closeSession(
              db,
              ownerCtx,
              { sessionId: session.id, countedPyg: "75000", countedUsdMinor: "1000" },
              deps,
              null,
            ),
          ),
        ).toEqual({ code: "VALIDATION_CASH_CLOSING_NOTE_REQUIRED", httpStatus: 400 });

        const closed = await cashbox.closeSession(
          db,
          managerCtx,
          {
            sessionId: session.id,
            countedPyg: "75000",
            countedUsdMinor: "1000",
            note: "Faltan 5.000: vuelto mal dado",
          },
          deps,
          null,
        );

        expect(closed).toMatchObject({
          status: "closed",
          expectedPyg: "80000",
          expectedUsdMinor: "1000",
          countedPyg: "75000",
          countedUsdMinor: "1000",
          differencePyg: "-5000",
          differenceUsdMinor: "0",
          closedAt: NOW.toISOString(),
          closedBy: MANAGER,
          closingNote: "Faltan 5.000: vuelto mal dado",
        });
        // Los libros quedan en lo contado.
        expect(await cashbox.getCurrentSession(db, ownerCtx)).toEqual({
          session: null,
          bookCash: { pyg: "75000", usdMinor: "1000" },
        });
        // El reloj es fijo: todas las sesiones abren a la misma hora, así que se busca por id.
        const history = await cashbox.listSessions(db, ownerCtx, { limit: 100 });
        expect(history.items.find((item) => item.id === session.id)).toMatchObject({
          status: "closed",
          differencePyg: "-5000",
          movementCount: 1,
        });
      });

      it("abrir con otro fondo exige la nota y, en dólares, el tipo de cambio (400)", async () => {
        const session = await open("5000", "2000");
        await cashbox.closeSession(
          db,
          ownerCtx,
          { sessionId: session.id, countedPyg: "5000", countedUsdMinor: "2000" },
          deps,
          null,
        );
        const opening = (extra: { note?: string; fxRateToPyg?: string }) =>
          cashbox.openSession(
            db,
            ownerCtx,
            { openingPyg: "5000", openingUsdMinor: "1500", ...extra },
            deps,
            null,
          );

        expect(await rejection(opening({}))).toEqual({
          code: "VALIDATION_CASH_OPENING_NOTE_REQUIRED",
          httpStatus: 400,
        });
        expect(await rejection(opening({ note: "Faltan USD 5" }))).toEqual({
          code: "VALIDATION_FX_RATE_REQUIRED",
          httpStatus: 400,
        });
        const opened = await opening({ note: "Faltan USD 5", fxRateToPyg: "7300" });

        expect(opened).toMatchObject({ openingNote: "Faltan USD 5" });
        const rows = await q<{ amount: string; pyg: string }>(
          "SELECT amount_minor::text AS amount, amount_pyg::text AS pyg FROM app.account_movements WHERE session_id = $1 AND kind = 'cash_opening'",
          [opened.id],
        );
        expect(rows.rows).toEqual([{ amount: "500", pyg: "36500" }]);
      });

      it("un arqueo con diferencia en dólares exige el tipo de cambio y lo guarda en el ledger", async () => {
        const session = await open("0", "1000");
        const count = (fxRateToPyg?: string) =>
          cashbox.closeSession(
            db,
            ownerCtx,
            {
              sessionId: session.id,
              countedPyg: "0",
              countedUsdMinor: "1100",
              note: "Sobra un dólar",
              ...(fxRateToPyg && { fxRateToPyg }),
            },
            deps,
            null,
          );

        expect(await rejection(count())).toEqual({
          code: "VALIDATION_FX_RATE_REQUIRED",
          httpStatus: 400,
        });
        expect(await count("7000")).toMatchObject({ status: "closed" });

        const rows = await q<{ amount: string; pyg: string }>(
          "SELECT amount_minor::text AS amount, amount_pyg::text AS pyg FROM app.account_movements WHERE session_id = $1 AND kind = 'cash_count'",
          [session.id],
        );
        expect(rows.rows).toEqual([{ amount: "100", pyg: "7000" }]);
      });

      it("reintentar el cierre con la misma Idempotency-Key devuelve el arqueo ya hecho, no un 409, y audita una vez", async () => {
        const session = await open("5000", "0");
        const input = { sessionId: session.id, countedPyg: "5000", countedUsdMinor: "0" };
        const first = await cashbox.closeSession(
          db,
          ownerCtx,
          input,
          deps,
          keyed("c22-close", input),
        );
        const again = await cashbox.closeSession(
          db,
          ownerCtx,
          input,
          deps,
          keyed("c22-close", input),
        );

        expect(first.status).toBe("closed");
        expect(again).toEqual(first);
        const audit = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.audit_log WHERE entity_id = $1 AND action = 'accounting.cashbox.close'",
          [session.id],
        );
        expect(audit.rows[0]).toEqual({ n: 1 });
      });

      it("quien solo lee la caja no la cierra aunque llame al servicio: el bloqueo de la fila no la ve (404) y sigue abierta", async () => {
        const session = await open("5000", "0");

        expect(
          await rejection(
            cashbox.closeSession(
              db,
              readerCtx,
              { sessionId: session.id, countedPyg: "5000", countedUsdMinor: "0" },
              deps,
              null,
            ),
          ),
        ).toEqual({ code: "NOT_FOUND", httpStatus: 404 });
        expect(await openSessions()).toBe(1);
        const audit = await q<{ n: number }>(
          "SELECT count(*)::int AS n FROM app.audit_log WHERE entity_id = $1 AND action = 'accounting.cashbox.close'",
          [session.id],
        );
        expect(audit.rows[0]).toEqual({ n: 0 });
      });

      it("una caja cerrada no admite movimientos ni otro arqueo (409)", async () => {
        const session = await open("0", "0");
        await cashbox.closeSession(
          db,
          ownerCtx,
          { sessionId: session.id, countedPyg: "0", countedUsdMinor: "0" },
          deps,
          null,
        );

        expect(
          await rejection(
            record(session.id, { direction: "in", currency: "PYG", amountMinor: "1" }),
          ),
        ).toEqual({ code: "CONFLICT_CASH_SESSION_CLOSED", httpStatus: 409 });
        expect(
          await rejection(
            cashbox.closeSession(
              db,
              ownerCtx,
              { sessionId: session.id, countedPyg: "0", countedUsdMinor: "0" },
              deps,
              null,
            ),
          ),
        ).toEqual({ code: "CONFLICT_CASH_SESSION_CLOSED", httpStatus: 409 });
      });

      it("dos cierres simultáneos: uno cierra y el otro recibe 409", async () => {
        const session = await open("5000", "0");
        const close = (who: cashbox.CashboxContext) =>
          cashbox.closeSession(
            db,
            who,
            { sessionId: session.id, countedPyg: "5000", countedUsdMinor: "0" },
            deps,
            null,
          );

        const results = await Promise.allSettled([close(ownerCtx), close(managerCtx)]);

        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        const failed = results.find((result) => result.status === "rejected");
        expect((failed as PromiseRejectedResult).reason.cause).toMatchObject({
          code: "CONFLICT_CASH_SESSION_CLOSED",
        });
        const audit = await q(
          "SELECT count(*)::int AS n FROM app.audit_log WHERE entity_id = $1 AND action = 'accounting.cashbox.close'",
          [session.id],
        );
        expect(audit.rows[0]).toEqual({ n: 1 });
      });

      it("un cierre y una salida simultáneos: el esperado del arqueo incluye la salida, o la salida llega tarde", async () => {
        const session = await open("10000", "0");
        const results = await Promise.allSettled([
          record(session.id, { direction: "out", currency: "PYG", amountMinor: "4000" }),
          cashbox.closeSession(
            db,
            ownerCtx,
            { sessionId: session.id, countedPyg: "6000", countedUsdMinor: "0", note: "Carrera" },
            deps,
            null,
          ),
        ]);

        const closed = await cashbox.getSession(db, ownerCtx, session.id);
        const recorded = results[0].status === "fulfilled";
        expect(closed.status).toBe("closed");
        expect(closed.expectedPyg).toBe(recorded ? "6000" : "10000");
        expect(closed.movements).toHaveLength(recorded ? 1 : 0);
      });
    });

    describe("docs/security-spec.md §2.1 · la caja es del dueño y el encargado", () => {
      const CURRENT_URL = "/trpc/accounting.cashbox.current";

      it("el vendedor y el depósito reciben 404 al leer y al abrir; quien solo lee ve y recibe 403 al abrir", async () => {
        const seller = appFor({
          userId: SELLER,
          sessionId: SELLER_SESSION,
          granted: ["sales.order:read", "sales.order:write", "accounting.deposit:read"],
        });
        const warehouse = appFor({
          userId: WAREHOUSE,
          sessionId: WAREHOUSE_SESSION,
          granted: ["inventory.stock:read", "inventory.decant:plan"],
        });
        const reader = appFor({
          userId: READER,
          sessionId: READER_SESSION,
          granted: ["accounting.cashbox:read"],
        });
        const payload = { openingPyg: "1", openingUsdMinor: "0" };
        try {
          for (const app of [seller, warehouse]) {
            expect((await app.inject({ method: "GET", url: CURRENT_URL })).statusCode).toBe(404);
            expect(
              (await app.inject({ method: "POST", url: "/trpc/accounting.cashbox.open", payload }))
                .statusCode,
            ).toBe(404);
          }
          expect((await reader.inject({ method: "GET", url: CURRENT_URL })).statusCode).toBe(200);
          expect(
            (await reader.inject({ method: "POST", url: "/trpc/accounting.cashbox.open", payload }))
              .statusCode,
          ).toBe(403);
        } finally {
          await seller.close();
          await warehouse.close();
          await reader.close();
        }
        expect(await openSessions()).toBe(0);
      });

      it("por HTTP, la cabecera Idempotency-Key llega a recordMovement y a close: reintentar no duplica ni da 409", async () => {
        const session = await open("100000", "0");
        const manager = appFor({
          userId: MANAGER,
          sessionId: MANAGER_SESSION,
          granted: ["accounting.cashbox:read", "accounting.cashbox:write"],
        });
        const post = (procedure: string, key: string, payload: Record<string, string>) =>
          manager.inject({
            method: "POST",
            url: `/trpc/accounting.cashbox.${procedure}`,
            headers: { "idempotency-key": key },
            payload,
          });
        const movement = {
          sessionId: session.id,
          direction: "in",
          currency: "PYG",
          amountMinor: "40000",
          concept: "Reintento por HTTP",
        };
        const count = { sessionId: session.id, countedPyg: "140000", countedUsdMinor: "0" };
        try {
          const first = await post("recordMovement", "c22-http-mov", movement);
          const again = await post("recordMovement", "c22-http-mov", movement);
          expect([first.statusCode, again.statusCode]).toEqual([200, 200]);
          expect(again.json()).toEqual(first.json());
          const rows = await q<{ n: number }>(
            "SELECT count(*)::int AS n FROM app.account_movements WHERE session_id = $1 AND kind = 'regular'",
            [session.id],
          );
          expect(rows.rows[0]).toEqual({ n: 1 });

          const closed = await post("close", "c22-http-close", count);
          const replay = await post("close", "c22-http-close", count);
          // Sin la clave, el segundo cierre sería un 409 CONFLICT_CASH_SESSION_CLOSED.
          expect([closed.statusCode, replay.statusCode]).toEqual([200, 200]);
          expect(replay.json()).toEqual(closed.json());
        } finally {
          await manager.close();
        }
      });

      it("aunque el servicio se llame directo, RLS no deja al vendedor abrir ni ver la caja", async () => {
        await expect(open("1", "0", sellerCtx)).rejects.toBeDefined();
        expect(await openSessions()).toBe(0);
        const session = await open();
        // Ni la sesión ni lo que hay en los libros.
        expect(await cashbox.getCurrentSession(db, sellerCtx)).toEqual({
          session: null,
          bookCash: { pyg: "0", usdMinor: "0" },
        });
        expect(await rejection(cashbox.getSession(db, sellerCtx, session.id))).toEqual({
          code: "NOT_FOUND",
          httpStatus: 404,
        });
      });
    });
  },
);

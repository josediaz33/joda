import { SYSTEM_CATEGORY_CODES as CONTRACT_CODES } from "@joda/contracts";
import { PrismaClient } from "@joda/db";
import { isProtectedCategory, SYSTEM_CATEGORY_CODES } from "@joda/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import * as accounts from "../accounts/service.js";
import * as cashbox from "../cashbox/service.js";
import * as categories from "./service.js";

// WP-T02 · categorías de movimiento (docs/domain-rules.md RN-TES-08). Postgres real, el rol
// `joda_api` y los roles sembrados de verdad.
const TENANT = "10200000-0000-4000-a000-000000000001";
const OTHER_TENANT = "10200000-0000-4000-a000-000000000002";
const OWNER = "10200000-0000-4000-a000-0000000000a1";
const MANAGER = "10200000-0000-4000-a000-0000000000a2";
const SELLER = "10200000-0000-4000-a000-0000000000a3";
const OTHER_OWNER = "10200000-0000-4000-a000-0000000000a6";
const OWNER_SESSION = "10200000-0000-4000-a000-0000000000b1";
const MANAGER_SESSION = "10200000-0000-4000-a000-0000000000b2";
const SELLER_SESSION = "10200000-0000-4000-a000-0000000000b3";
const OTHER_SESSION = "10200000-0000-4000-a000-0000000000b6";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const deps = { clock: { now: () => NOW } };
const auditMeta = { ip: "127.0.0.1", userAgent: "categories-test", requestId: "req-categories" };
const ctxOf = (userId: string, sessionId: string, tenantId = TENANT) => ({
  tenantId,
  userId,
  audience: "staff" as const,
  sessionId,
  auditMeta,
});
const owner = ctxOf(OWNER, OWNER_SESSION);
const manager = ctxOf(MANAGER, MANAGER_SESSION);
const seller = ctxOf(SELLER, SELLER_SESSION);
const otherOwner = ctxOf(OTHER_OWNER, OTHER_SESSION, OTHER_TENANT);

describe("WP-T02 · categorías de movimiento (RN-TES-08)", { timeout: 180_000 }, () => {
  let testDb: TestDb;
  let db: PrismaClient;
  let sequence = 0;
  let sessionId: string;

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

  const create = (direction: "in" | "out" = "out", who = owner) => {
    sequence += 1;
    return categories.createCategory(
      db,
      who,
      { name: `Categoría ${sequence}`, direction },
      deps,
      null,
    );
  };

  const all = async (who = owner) =>
    (await categories.listCategories(db, who, { includeInactive: true })).items;

  const bySystemCode = async (systemCode: string) =>
    (await all()).find((category) => category.code === systemCode)!;

  const record = (
    input: Partial<Parameters<typeof cashbox.recordMovement>[2]> & { direction: "in" | "out" },
  ) =>
    cashbox.recordMovement(
      db,
      manager,
      { sessionId, currency: "PYG", amountMinor: "1000", concept: "Prueba T02", ...input },
      deps,
      null,
    );

  const bankAccount = async (name: string) =>
    accounts.createAccount(
      db,
      owner,
      { name, type: "bank", currency: "PYG", openingBalance: { amountMinor: "50000" } },
      deps,
      null,
    );

  beforeAll(async () => {
    testDb = await startTestDb();
    await q("SET search_path = app, public");
    for (const [tenant, slug] of [
      [TENANT, "t02"],
      [OTHER_TENANT, "t02-otro"],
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
      [OTHER_OWNER, OTHER_TENANT, "owner", OTHER_SESSION],
    ] as const) {
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, $3)",
        [id, tenant, `t02-${id}`, `t02-${id}@test.local`],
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
    const opened = await cashbox.openSession(
      db,
      manager,
      { openingPyg: "100000", openingUsdMinor: "0", note: "Prueba T02" },
      deps,
      null,
    );
    sessionId = opened.id;
  }, 180_000);

  afterAll(async () => {
    await db?.$disconnect();
    await testDb?.stop();
  });

  describe("quién las ve", () => {
    it("el dueño y el encargado ven las quince del sistema con su sentido; el vendedor, ninguna", async () => {
      const seen = (await all(manager)).map(
        (c) => `${c.code}:${c.direction ?? "-"}:${c.isProtected ? "P" : "-"}`,
      );

      expect(seen).toHaveLength(15);
      expect(seen).toContain("personal_withdrawal:out:P");
      expect(seen).toContain("personal_return:in:P");
      expect(seen).toContain("services:out:-");
      expect(seen).toContain("balance:-:P");
      expect(await all(owner)).toHaveLength(15);
      expect(await all(seller)).toEqual([]);
    });

    it("cada tenant ve las suyas, no las del vecino", async () => {
      await create("out", otherOwner);

      expect(await all(otherOwner)).toHaveLength(16);
      expect(await all(owner)).toHaveLength(15);
    });

    it("la protección del dominio coincide con la de la base", async () => {
      for (const systemCode of SYSTEM_CATEGORY_CODES) {
        const { rows } = await q<{ protected: boolean }>(
          "SELECT app.movement_category_is_protected($1) AS protected",
          [systemCode],
        );
        expect(rows[0]!.protected, systemCode).toBe(isProtectedCategory(systemCode));
      }
    });

    it("la lista de códigos es la misma en el dominio, los contratos, el CHECK y ensure_movement_categories", async () => {
      const expected = [...SYSTEM_CATEGORY_CODES].sort();
      const { rows: check } = await q<{ def: string }>(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
          WHERE conname = 'movement_category_system_code'
            AND conrelid = 'app.movement_categories'::regclass`,
      );
      const inCheck = [...check[0]!.def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]!).sort();
      const { rows: ensured } = await q<{ system_code: string }>(
        `SELECT system_code FROM app.movement_categories
          WHERE tenant_id = $1 AND system_code IS NOT NULL ORDER BY system_code`,
        [TENANT],
      );

      expect(expected).toHaveLength(15);
      expect([...CONTRACT_CODES].sort()).toEqual(expected);
      expect(inCheck).toEqual(expected);
      expect(ensured.map((row) => row.system_code)).toEqual(expected);
    });
  });

  describe("alta, renombre y desactivación", () => {
    it("el dueño crea una categoría con su sentido y queda auditada", async () => {
      const created = await create("out");

      expect(created).toMatchObject({
        direction: "out",
        code: null,
        isProtected: false,
        isActive: true,
      });
      const audit = await q("SELECT action FROM app.audit_log WHERE entity_id = $1", [created.id]);
      expect(audit.rows).toEqual([{ action: "accounting.categories.create" }]);
    });

    it("el encargado no administra: lee y nada más", async () => {
      const first = await create("out");

      // La base lo rechaza (guarda y política, 42501); la API lo muestra como 403.
      expect(await code(create("out", manager))).not.toBe("ACEPTADO");
      expect((await all()).filter((c) => c.name === `Categoría ${sequence}`)).toEqual([]);
      expect(
        await code(categories.renameCategory(db, manager, { id: first.id, name: "Otro" }, null)),
      ).toBe("NOT_FOUND");
    });

    it("el nombre es único por tenant sin distinguir mayúsculas, también al renombrar", async () => {
      const first = await create("in");
      const second = await create("in");

      expect(
        await code(
          categories.createCategory(
            db,
            owner,
            { name: first.name.toUpperCase(), direction: "in" },
            deps,
            null,
          ),
        ),
      ).toBe("CONFLICT_CATEGORY_NAME_TAKEN");
      expect(
        await code(categories.renameCategory(db, owner, { id: second.id, name: first.name }, null)),
      ).toBe("CONFLICT_CATEGORY_NAME_TAKEN");
    });

    it("renombrar una del sistema le cambia el nombre y no el código ni el sentido", async () => {
      const withdrawal = await bySystemCode("personal_withdrawal");

      const renamed = await categories.renameCategory(
        db,
        owner,
        { id: withdrawal.id, name: "Retiro de socios" },
        null,
      );

      expect(renamed).toMatchObject({
        name: "Retiro de socios",
        code: "personal_withdrawal",
        direction: "out",
      });
      const audit = await q("SELECT action FROM app.audit_log WHERE entity_id = $1", [
        withdrawal.id,
      ]);
      expect(audit.rows).toEqual([{ action: "accounting.categories.rename" }]);
    });

    it("las del sistema que escribe el sistema no se desactivan; una común sí, y se reactiva", async () => {
      const sale = await bySystemCode("sale");
      const custom = await create("out");

      expect(
        await code(
          categories.setCategoryActive(db, owner, { id: sale.id, active: false }, deps, null),
        ),
      ).toBe("CONFLICT_CATEGORY_PROTECTED");
      const off = await categories.setCategoryActive(
        db,
        owner,
        { id: custom.id, active: false },
        deps,
        null,
      );
      expect(off.isActive).toBe(false);
      expect((await all()).some((c) => c.id === custom.id && c.isActive)).toBe(false);
      expect(
        (await categories.listCategories(db, owner, {})).items.some((c) => c.id === custom.id),
      ).toBe(false);
      const on = await categories.setCategoryActive(
        db,
        owner,
        { id: custom.id, active: true },
        deps,
        null,
      );
      expect(on.isActive).toBe(true);
    });

    it("repetir una desactivación no audita dos veces", async () => {
      const custom = await create("out");
      await categories.setCategoryActive(db, owner, { id: custom.id, active: false }, deps, null);
      await categories.setCategoryActive(db, owner, { id: custom.id, active: false }, deps, null);

      const audit = await q(
        "SELECT action FROM app.audit_log WHERE entity_id = $1 ORDER BY occurred_at, id",
        [custom.id],
      );
      expect(audit.rows).toEqual([
        { action: "accounting.categories.create" },
        { action: "accounting.categories.deactivate" },
      ]);
    });

    it("una categoría de otro tenant es 404", async () => {
      const foreign = (await all(otherOwner))[0]!;

      expect(
        await code(categories.renameCategory(db, owner, { id: foreign.id, name: "Mía" }, null)),
      ).toBe("NOT_FOUND");
      expect(
        await code(
          categories.setCategoryActive(db, owner, { id: foreign.id, active: false }, deps, null),
        ),
      ).toBe("NOT_FOUND");
    });
  });

  describe("la categoría de un movimiento de caja", () => {
    it("lleva la que se elige, o «Otro ingreso» u «Otro egreso» según el sentido", async () => {
      const withdrawal = await bySystemCode("personal_withdrawal");
      await record({ direction: "out", categoryId: withdrawal.id, concept: "Retiro T02" });
      const session = await record({ direction: "in", concept: "Entrada suelta T02" });

      const names = Object.fromEntries(
        session.movements.map((m) => [m.concept, m.category?.code ?? null]),
      );
      expect(names["Retiro T02"]).toBe("personal_withdrawal");
      expect(names["Entrada suelta T02"]).toBe("other_income");
      await record({ direction: "out", concept: "Salida suelta T02" });
      expect(
        (await cashbox.getSession(db, manager, sessionId)).movements.find(
          (m) => m.concept === "Salida suelta T02",
        )?.category?.code,
      ).toBe("other_expense");
    });

    it("rechaza una categoría de otro sentido, desactivada, reservada o que no existe", async () => {
      const withdrawal = await bySystemCode("personal_withdrawal");
      const balance = await bySystemCode("balance");
      const custom = await create("out");
      await categories.setCategoryActive(db, owner, { id: custom.id, active: false }, deps, null);
      const foreign = (await all(otherOwner))[0]!;

      expect(await code(record({ direction: "in", categoryId: withdrawal.id }))).toBe(
        "VALIDATION_CATEGORY_DIRECTION",
      );
      expect(await code(record({ direction: "out", categoryId: custom.id }))).toBe(
        "CONFLICT_CATEGORY_INACTIVE",
      );
      expect(await code(record({ direction: "out", categoryId: balance.id }))).toBe(
        "VALIDATION_CATEGORY_RESERVED",
      );
      expect(await code(record({ direction: "out", categoryId: foreign.id }))).toBe(
        "VALIDATION_CATEGORY_NOT_FOUND",
      );
    });

    it("la categoría de una salida queda en la auditoría del movimiento", async () => {
      const supplies = await bySystemCode("supplies");
      await record({ direction: "out", categoryId: supplies.id, concept: "Auditada T02" });

      const audit = await q<{ category: string | null }>(
        `SELECT after->>'categoryId' AS category FROM app.audit_log
          WHERE action = 'accounting.cashbox.movement' AND after->>'concept' = 'Auditada T02'`,
      );
      expect(audit.rows).toEqual([{ category: supplies.id }]);
    });
  });

  describe("la categoría en las cuentas", () => {
    it("el saldo inicial y el ajuste van a «Saldos y ajustes»", async () => {
      const account = await bankAccount("Banco T02");
      await accounts.adjustAccount(
        db,
        owner,
        { accountId: account.id, change: "decrease", amountMinor: "100", reason: "Prueba T02" },
        deps,
        null,
      );

      const { items } = await accounts.listAccountMovements(db, owner, { accountId: account.id });

      expect(items.map((m) => m.category?.code)).toEqual(["balance", "balance"]);
    });

    it("el inverso de un movimiento de caja lleva la categoría del original y el extracto se filtra por ella", async () => {
      const withdrawal = await bySystemCode("personal_withdrawal");
      const session = await record({
        direction: "out",
        categoryId: withdrawal.id,
        concept: "Para anular T02",
      });
      const original = session.movements.find((m) => m.concept === "Para anular T02")!;

      await accounts.reverseMovement(
        db,
        owner,
        { movementId: original.id, reason: "Error" },
        deps,
        null,
      );

      const cashAccount = (await accounts.listAccounts(db, owner, {})).items.find(
        (a) => a.isCashbox && a.currency === "PYG",
      )!;
      const filtered = await accounts.listAccountMovements(db, owner, {
        accountId: cashAccount.id,
        categoryId: withdrawal.id,
      });
      expect(
        filtered.items.map((m) => `${m.kind}:${m.direction}:${m.category?.code}`).sort(),
      ).toEqual([
        "regular:out:personal_withdrawal",
        "regular:out:personal_withdrawal",
        "reversal:in:personal_withdrawal",
      ]);
    });

    it("el saldo sigue siendo Σ movimientos", async () => {
      expect((await q("SELECT account_id FROM app.v_account_balance_drift")).rows).toEqual([]);
    });
  });
});

import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listSqlFilesSorted, readSqlFile } from "../../scripts/lib/sql-files.mjs";

// WP-T02 (0058_movement_categories.sql). Regla que verifica: RN-TES-08 sobre un ledger que ya
// tenía movimientos de todos los tipos: se migra hasta 0057, se registra dinero y recién entonces
// se aplica 0058, que tiene que categorizar cada fila sin romper el «solo se agrega».
const TENANT = "71000000-0000-4000-8000-000000000001";
const EMPTY = "71000000-0000-4000-8000-000000000002";
const USER = "71000000-0000-4000-8000-000000000003";
const SESSION = "71000000-0000-4000-8000-000000000004";
const BANK = "71000000-0000-4000-8000-000000000005";
const OUT = "71000000-0000-4000-8000-000000000011";
const OPENING = "71000000-0000-4000-8000-000000000012";
const ADJUSTMENT = "71000000-0000-4000-8000-000000000013";
const IN = "71000000-0000-4000-8000-000000000014";
const BANK_REVERSAL = "71000000-0000-4000-8000-000000000015";
const CASH_REVERSAL = "71000000-0000-4000-8000-000000000016";

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "migrations");

const movement = (
  id: string,
  account: string,
  kind: string,
  direction: "in" | "out",
  amount: number,
  extra: { session?: string; reverses?: string } = {},
) =>
  `INSERT INTO app.account_movements (id, tenant_id, account_id, session_id, kind, direction,
                                      currency, amount_minor, fx_rate_to_pyg, amount_pyg, concept,
                                      reverses_movement_id, created_by)
   VALUES ('${id}', '${TENANT}', ${account}, ${extra.session ? `'${extra.session}'` : "NULL"},
           '${kind}', '${direction}', 'PYG', ${amount}, 1, ${amount}, 'Antes de 0058',
           ${extra.reverses ? `'${extra.reverses}'` : "NULL"}, '${USER}')`;

describe("0058 sobre un ledger con movimientos de todos los tipos (RN-TES-08, WP-T02)", () => {
  let container: StartedPostgreSqlContainer;
  let client: Client;

  const rows = async (sql: string) => (await client.query(sql)).rows;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16").start();
    client = new Client({ connectionString: container.getConnectionUri() });
    await client.connect();

    const files = listSqlFilesSorted(migrationsDir);
    for (const file of files.filter((f) => basename(f) < "0058")) {
      await client.query(readSqlFile(file));
    }

    for (const [id, slug] of [
      [TENANT, "con-dinero"],
      [EMPTY, "vacio"],
    ]) {
      await client.query(
        `INSERT INTO app.tenants (id, slug, legal_name, trade_name)
         VALUES ('${id}', '${slug}', '${slug}', '${slug}')`,
      );
    }
    await client.query(
      `INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name)
       VALUES ('${USER}', '${TENANT}', 'sub-t02', 'dinero@t02.test', 'Dinero T02')`,
    );
    await client.query(
      `INSERT INTO app.chart_of_accounts (tenant_id, code, name, account_type, is_postable)
       VALUES ('${TENANT}', '1.1.01.010', 'Banco', 'asset', true)`,
    );
    await client.query(
      `INSERT INTO app.financial_accounts (id, tenant_id, name, account_type, currency, chart_account_id)
       SELECT '${BANK}', tenant_id, 'Banco T02', 'bank', 'PYG', id FROM app.chart_of_accounts
        WHERE tenant_id = '${TENANT}' AND code = '1.1.01.010'`,
    );
    // Una caja abierta con fondo (la base escribe sola la diferencia de apertura), una salida y una
    // entrada, y la anulación de la salida; en el banco, saldo inicial, ajuste y su anulación.
    await client.query(
      `INSERT INTO app.cash_sessions (id, tenant_id, opening_pyg, opening_usd_minor, opened_by,
                                      opening_note)
       VALUES ('${SESSION}', '${TENANT}', 5000, 0, '${USER}', 'Antes de 0058')`,
    );
    await client.query(
      movement(
        IN,
        "(SELECT id FROM app.financial_accounts WHERE is_cashbox AND currency = 'PYG' AND tenant_id = '" +
          TENANT +
          "')",
        "regular",
        "in",
        700,
        { session: SESSION },
      ),
    );
    await client.query(
      movement(
        OUT,
        "(SELECT id FROM app.financial_accounts WHERE is_cashbox AND currency = 'PYG' AND tenant_id = '" +
          TENANT +
          "')",
        "regular",
        "out",
        300,
        { session: SESSION },
      ),
    );
    await client.query(
      movement(
        CASH_REVERSAL,
        "(SELECT id FROM app.financial_accounts WHERE is_cashbox AND currency = 'PYG' AND tenant_id = '" +
          TENANT +
          "')",
        "reversal",
        "in",
        300,
        { session: SESSION, reverses: OUT },
      ),
    );
    await client.query(movement(OPENING, `'${BANK}'`, "opening_balance", "in", 10000));
    await client.query(movement(ADJUSTMENT, `'${BANK}'`, "adjustment", "out", 400));
    await client.query(
      movement(BANK_REVERSAL, `'${BANK}'`, "reversal", "in", 400, { reverses: ADJUSTMENT }),
    );

    for (const file of files.filter((f) => basename(f) >= "0058")) {
      await client.query(readSqlFile(file));
    }
  }, 120_000);

  afterAll(async () => {
    await client.end();
    await container.stop();
  });

  it("cada fila tiene categoría: los movimientos de caja van a «Otro» según su sentido y el resto, a «Saldos y ajustes»", async () => {
    const byKind = await rows(
      `SELECT m.kind || ':' || m.direction || ':' || c.system_code AS tag, count(*)::int AS n
         FROM app.account_movements m JOIN app.movement_categories c ON c.id = m.category_id
        WHERE m.tenant_id = '${TENANT}' GROUP BY 1 ORDER BY 1`,
    );

    expect(byKind).toEqual([
      { tag: "adjustment:out:balance", n: 1 },
      { tag: "cash_opening:in:balance", n: 1 },
      { tag: "opening_balance:in:balance", n: 1 },
      { tag: "regular:in:other_income", n: 1 },
      { tag: "regular:out:other_expense", n: 1 },
      { tag: "reversal:in:balance", n: 1 },
      { tag: "reversal:in:other_expense", n: 1 },
    ]);
    expect(
      await rows("SELECT count(*)::int AS n FROM app.account_movements WHERE category_id IS NULL"),
    ).toEqual([{ n: 0 }]);
  });

  it("el inverso quedó con la categoría de su original", async () => {
    const mismatched = await rows(
      `SELECT r.id FROM app.account_movements r JOIN app.account_movements o ON o.id = r.reverses_movement_id
        WHERE r.category_id IS DISTINCT FROM o.category_id`,
    );

    expect(mismatched).toEqual([]);
  });

  it("todo tenant, también el que no tenía dinero, tiene las trece categorías del sistema (las doce de 0058 y `sale_refund` de 0060)", async () => {
    const counts = await rows(
      `SELECT tenant_id, count(*)::int AS n FROM app.movement_categories
        WHERE system_code IS NOT NULL GROUP BY tenant_id ORDER BY tenant_id`,
    );

    expect(counts).toEqual([
      { tenant_id: TENANT, n: 13 },
      { tenant_id: EMPTY, n: 13 },
    ]);
  });

  it("el ledger sigue sin UPDATE: el guarda quedó encendido y ya no admite escribir la categoría", async () => {
    const trigger = await rows(
      `SELECT tgenabled FROM pg_trigger
        WHERE tgname = 'trg_account_movements_immutable'
          AND tgrelid = 'app.account_movements'::regclass`,
    );
    const update = await client
      .query(`UPDATE app.account_movements SET category_id = NULL WHERE id = '${IN}'`)
      .then(
        () => "ACEPTADO",
        (error: Error) => error.message,
      );

    expect(trigger).toEqual([{ tgenabled: "O" }]);
    expect(update).toMatch(/append-only/);
  });
});

import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listSqlFilesSorted, readSqlFile } from "../../scripts/lib/sql-files.mjs";

// WP-T01 (0057_financial_accounts.sql). Reglas que verifica: RN-TES-02 y RN-TES-05 sobre una base
// que ya tenía la caja de WP-C22 en uso: se migra hasta 0056, se opera la caja y recién entonces se
// aplica el resto.
const TENANT = "70000000-0000-4000-8000-000000000001";
const USER = "70000000-0000-4000-8000-000000000002";
const WITH_PLAN = "70000000-0000-4000-8000-000000000003";
const EMPTY = "70000000-0000-4000-8000-000000000004";
const USD_ONLY = "70000000-0000-4000-8000-000000000005";
const USD_ONLY_USER = "70000000-0000-4000-8000-000000000006";
const session = (n: number) => `70000000-0000-4000-8000-00000000010${n}`;

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "migrations");

const open = (n: number, pyg: number, usd: number, day: number) =>
  `INSERT INTO app.cash_sessions (id, tenant_id, opening_pyg, opening_usd_minor, opened_by, opened_at)
   VALUES ('${session(n)}', '${TENANT}', ${pyg}, ${usd}, '${USER}', '2026-11-0${day} 08:00Z')`;

const move = (
  n: number,
  direction: "in" | "out",
  currency: "PYG" | "USD",
  amount: number,
  usdRate = 7300,
) =>
  `INSERT INTO app.cash_movements (tenant_id, session_id, direction, currency, amount_minor,
                                   fx_rate_to_pyg, amount_pyg, concept, created_by)
   VALUES ('${TENANT}', '${session(n)}', '${direction}', '${currency}', ${amount},
           ${currency === "PYG" ? 1 : usdRate}, ${currency === "PYG" ? amount : (amount * usdRate) / 100},
           'Antes de 0057', '${USER}')`;

const close = (n: number, expected: [number, number], counted: [number, number], day: number) =>
  `UPDATE app.cash_sessions
      SET status = 'closed', closed_at = '2026-11-0${day} 20:00Z', closed_by = '${USER}',
          expected_pyg = ${expected[0]}, expected_usd_minor = ${expected[1]},
          counted_pyg = ${counted[0]}, counted_usd_minor = ${counted[1]},
          closing_note = 'Antes de 0057'
    WHERE id = '${session(n)}'`;

describe("0057 sobre una caja en uso (RN-TES-02, RN-TES-05, WP-T01)", () => {
  let container: StartedPostgreSqlContainer;
  let client: Client;
  let before: string[];
  let withoutRate: string;
  let thousandsSeparator: string;

  const rows = async (sql: string) => (await client.query(sql)).rows;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:16").start();
    client = new Client({ connectionString: container.getConnectionUri() });
    await client.connect();

    const files = listSqlFilesSorted(migrationsDir);
    for (const file of files.filter((f) => basename(f) < "0057")) {
      await client.query(readSqlFile(file));
    }

    for (const [id, slug] of [
      [TENANT, "con-caja"],
      [WITH_PLAN, "con-plan"],
      [EMPTY, "vacio"],
      [USD_ONLY, "solo-dolares"],
    ]) {
      await client.query(
        `INSERT INTO app.tenants (id, slug, legal_name, trade_name)
         VALUES ('${id}', '${slug}', '${slug}', '${slug}')`,
      );
    }
    await client.query(
      `INSERT INTO app.chart_of_accounts (tenant_id, code, name, account_type, is_postable)
       VALUES ('${WITH_PLAN}', '1.1.01.001', 'Caja en guaraníes', 'asset', true)`,
    );
    await client.query(
      `INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name)
       VALUES ('${USER}', '${TENANT}', 'sub-t01', 'caja@t01.test', 'Caja T01')`,
    );

    // Un tenant con dólares en la caja y ningún movimiento en dólares: no hay cambio que copiar.
    await client.query(
      `INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name)
       VALUES ('${USD_ONLY_USER}', '${USD_ONLY}', 'sub-t01-usd', 'usd@t01.test', 'Caja USD')`,
    );
    await client.query(
      `INSERT INTO app.cash_sessions (id, tenant_id, opening_pyg, opening_usd_minor, opened_by)
       VALUES ('${session(4)}', '${USD_ONLY}', 0, 500, '${USD_ONLY_USER}')`,
    );

    // Primera sesión: faltan 1.000 guaraníes y un dólar al cerrar.
    await client.query(open(1, 100000, 5000, 1));
    await client.query(move(1, "in", "PYG", 50000));
    await client.query(move(1, "out", "PYG", 20000));
    await client.query(move(1, "in", "USD", 1000));
    await client.query(close(1, [130000, 6000], [129000, 5900], 1));
    // Segunda: se abre con más guaraníes y sin los dólares, y cuadra.
    await client.query(open(2, 200000, 0, 2));
    await client.query(move(2, "in", "PYG", 10000));
    await client.query(close(2, [210000, 0], [210000, 0], 2));
    // Tercera, todavía abierta al migrar.
    await client.query(open(3, 210000, 100, 3));
    await client.query(move(3, "out", "PYG", 10000));
    // El último cambio del tenant ya no es el de la primera sesión.
    await client.query(move(3, "in", "USD", 200, 7500));

    before = (await rows("SELECT id FROM app.cash_movements ORDER BY id")).map((r) => r.id);

    const rest = files.filter((f) => basename(f) >= "0057");
    const attempt = () =>
      client.query(readSqlFile(rest[0]!)).then(
        () => "ACEPTADO",
        (error: Error) => error.message,
      );
    withoutRate = await attempt();
    await client.query("SET app.backfill_usd_fx_rate = '7.300'");
    thousandsSeparator = await attempt();
    await client.query("SET app.backfill_usd_fx_rate = '7000'");
    for (const file of rest) {
      await client.query(readSqlFile(file));
    }
  }, 90_000);

  afterAll(async () => {
    await client.end();
    await container.stop();
  });

  it("los movimientos pasan al ledger con su mismo id y la tabla vieja no pierde filas", async () => {
    const copied = await rows(
      "SELECT id FROM app.account_movements WHERE kind = 'regular' ORDER BY id",
    );

    expect(copied.map((r) => r.id)).toEqual(before);
    expect(before).toHaveLength(6);
    expect(await rows("SELECT count(*)::int AS n FROM app.cash_movements")).toEqual([{ n: 6 }]);
  });

  it("reconstruye las diferencias de apertura y de arqueo de cada sesión", async () => {
    const differences = await rows(
      `SELECT right(session_id::text, 1) AS s, kind, currency, direction, amount_minor::text AS amount
         FROM app.account_movements WHERE kind <> 'regular' AND tenant_id = '${TENANT}'
        ORDER BY session_id, kind DESC, currency`,
    );

    expect(differences.map((d) => Object.values(d).join(" "))).toEqual([
      "1 cash_opening PYG in 100000",
      "1 cash_opening USD in 5000",
      "1 cash_count PYG out 1000",
      "1 cash_count USD out 100",
      "2 cash_opening PYG in 71000",
      "2 cash_opening USD out 5900",
      "3 cash_opening USD in 100",
    ]);
  });

  it("las diferencias en dólares usan el cambio de su sesión y, si no tuvo, el último del tenant", async () => {
    const differences = await rows(
      `SELECT trim_scale(fx_rate_to_pyg::numeric)::text AS rate, amount_pyg::text AS pyg
         FROM app.account_movements
        WHERE kind <> 'regular' AND currency = 'USD' AND tenant_id = '${TENANT}'
        ORDER BY session_id, kind DESC`,
    );

    expect(differences.map((d) => Object.values(d).join(" "))).toEqual([
      "7300 365000",
      "7300 7300",
      "7500 442500",
      "7500 7500",
    ]);
  });

  it("sin ningún cambio registrado no migra: lo pide en app.backfill_usd_fx_rate y usa ese", async () => {
    expect(withoutRate).toMatch(/app\.backfill_usd_fx_rate/);
    expect(
      await rows(
        `SELECT trim_scale(fx_rate_to_pyg::numeric)::text AS rate, amount_pyg::text AS pyg
           FROM app.account_movements WHERE tenant_id = '${USD_ONLY}'`,
      ),
    ).toEqual([{ rate: "7000", pyg: "35000" }]);
  });

  it("rechaza un cambio escrito con separador de miles", () => {
    expect(thousandsSeparator).toMatch(/sin separador de miles/);
  });

  it("el saldo de las cuentas de caja es el efectivo esperado de la sesión abierta, sin deriva", async () => {
    const balances = await rows(
      `SELECT a.currency, b.balance_minor::text AS balance
         FROM app.financial_accounts a JOIN app.account_balances b ON b.account_id = a.id
        WHERE a.tenant_id = '${TENANT}' ORDER BY a.currency`,
    );

    expect(balances).toEqual([
      { currency: "PYG", balance: "200000" },
      { currency: "USD", balance: "300" },
    ]);
    expect(await rows("SELECT * FROM app.v_account_balance_drift")).toEqual([]);
  });

  it("un tenant con plan de cuentas recibe sus dos cuentas en cero y uno vacío, ninguna", async () => {
    const accounts = await rows(
      `SELECT a.tenant_id, count(*)::int AS n, sum(b.balance_minor)::int AS total
         FROM app.financial_accounts a JOIN app.account_balances b ON b.account_id = a.id
        WHERE a.tenant_id IN ('${WITH_PLAN}', '${EMPTY}') GROUP BY a.tenant_id`,
    );

    expect(accounts).toEqual([{ tenant_id: WITH_PLAN, n: 2, total: 0 }]);
  });

  it("la sesión que quedó abierta se cierra con el esperado que sale del ledger", async () => {
    await client.query(close(3, [200000, 300], [199000, 300], 3));

    const balance = await rows(
      `SELECT b.balance_minor::text AS balance
         FROM app.financial_accounts a JOIN app.account_balances b ON b.account_id = a.id
        WHERE a.tenant_id = '${TENANT}' AND a.currency = 'PYG'`,
    );
    expect(balance).toEqual([{ balance: "199000" }]);
  });
});

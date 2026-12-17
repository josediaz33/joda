import { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startTestDb, type TestDb } from "../setup/db.js";
import { runSmokeBusinessFlow } from "../../scripts/lib/smoke.mjs";

// WP-T01 (0057_financial_accounts.sql) y WP-T02 (0058_movement_categories.sql). Reglas que verifica:
// RN-TES-04, RN-TES-07 y RN-TES-08 con dos
// transacciones a la vez y SIN el bloqueo previo del servicio: lo que protege a quien inserte
// directo (los cobros de WP-T04) son los guardas de la base.
const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const OWNER_ID = "22222222-2222-2222-2222-222222222222";

const MOVEMENT = (accountId: string, direction: "in" | "out", amount: number) =>
  `INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                                      amount_minor, fx_rate_to_pyg, amount_pyg, concept, created_by)
   VALUES ('${TENANT_ID}', '${accountId}', 'adjustment', '${direction}', 'PYG', ${amount}, 1,
           ${amount}, 'Concurrencia T01', '${OWNER_ID}')`;

describe("dos transacciones sobre la misma cuenta (RN-TES-04, RN-TES-07, WP-T01)", () => {
  let db: TestDb;
  let first: Client;
  let second: Client;

  async function connect(): Promise<Client> {
    const client = new Client({
      host: db.container.getHost(),
      port: db.container.getPort(),
      database: db.container.getDatabase(),
      user: db.container.getUsername(),
      password: db.container.getPassword(),
    });
    await client.connect();
    return client;
  }

  async function account(name: string, opening: number): Promise<string> {
    const { rows } = await db.client.query(
      `INSERT INTO app.financial_accounts (tenant_id, name, account_type, currency, chart_account_id)
       SELECT tenant_id, $2, 'bank', 'PYG', id FROM app.chart_of_accounts
        WHERE tenant_id = $1 AND code = '1.1.01.010'
       RETURNING id`,
      [TENANT_ID, name],
    );
    const id = rows[0].id as string;
    if (opening > 0) await db.client.query(MOVEMENT(id, "in", opening));
    return id;
  }

  // Espera a que `client` esté parado en un bloqueo: sin esto la prueba pasaría aunque la segunda
  // transacción no esperara a la primera.
  async function waitUntilBlocked(client: Client): Promise<void> {
    const pid = (client as unknown as { processID: number }).processID;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const { rows } = await db.client.query(
        "SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked",
        [pid],
      );
      if (rows[0].blocked === true) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error("la segunda transacción nunca quedó esperando");
  }

  const outcome = (promise: Promise<unknown>) =>
    promise.then(
      () => ({ code: "ACEPTADO", message: "" }),
      (error: { code: string; message: string }) => ({ code: error.code, message: error.message }),
    );

  const state = async (id: string) =>
    (
      await db.client.query(
        `SELECT b.balance_minor::text AS balance, a.archived_at IS NOT NULL AS archived
           FROM app.financial_accounts a JOIN app.account_balances b ON b.account_id = a.id
          WHERE a.id = $1`,
        [id],
      )
    ).rows[0];

  beforeAll(async () => {
    db = await startTestDb();
    await runSmokeBusinessFlow(db.client);
    first = await connect();
    second = await connect();
  }, 60_000);

  afterEach(async () => {
    await first.query("ROLLBACK");
    await second.query("ROLLBACK");
  });

  afterAll(async () => {
    await first.end();
    await second.end();
    await db.stop();
  });

  it("dos salidas a la vez no se pisan: la segunda espera y el saldo refleja las dos", async () => {
    const id = await account("Concurrencia salidas", 100);
    await first.query("BEGIN");
    await first.query(MOVEMENT(id, "out", 60));
    await second.query("BEGIN");
    const pending = outcome(second.query(MOVEMENT(id, "out", 60)));
    await waitUntilBlocked(second);
    await first.query("COMMIT");

    expect((await pending).code).toBe("ACEPTADO");
    await second.query("COMMIT");
    expect(await state(id)).toEqual({ balance: "-20", archived: false });
    expect((await db.client.query("SELECT * FROM app.v_account_balance_drift")).rows).toEqual([]);
  });

  it("en la caja, dos salidas que juntas no alcanzan: la segunda espera y se rechaza", async () => {
    const { rows } = await db.client.query(
      `INSERT INTO app.cash_sessions (tenant_id, opening_pyg, opening_usd_minor, opening_note, opened_by)
       VALUES ('${TENANT_ID}', 100, 0, 'Concurrencia T01', '${OWNER_ID}') RETURNING id`,
    );
    const out = `INSERT INTO app.account_movements (tenant_id, session_id, direction, currency,
                   amount_minor, fx_rate_to_pyg, amount_pyg, concept, created_by)
                 VALUES ('${TENANT_ID}', '${rows[0].id}', 'out', 'PYG', 60, 1, 60,
                         'Concurrencia T01', '${OWNER_ID}')`;
    await first.query("BEGIN");
    await first.query(out);
    await second.query("BEGIN");
    const pending = outcome(second.query(out));
    await waitUntilBlocked(second);
    await first.query("COMMIT");

    const result = await pending;
    expect(result.code).toBe("23514");
    expect(result.message).toMatch(/negativ/);
  });

  it("un movimiento que llega mientras se archiva la cuenta espera y se rechaza", async () => {
    const id = await account("Concurrencia archivo", 0);
    await first.query("BEGIN");
    await first.query(
      `UPDATE app.financial_accounts SET archived_at = now(), archived_by = '${OWNER_ID}'
        WHERE id = '${id}'`,
    );
    await second.query("BEGIN");
    const pending = outcome(second.query(MOVEMENT(id, "in", 5)));
    await waitUntilBlocked(second);
    await first.query("COMMIT");

    const result = await pending;
    expect(result.code).toBe("23514");
    expect(result.message).toMatch(/está archivada/);
    await second.query("ROLLBACK");
    expect(await state(id)).toEqual({ balance: "0", archived: true });
  });

  it("archivar mientras entra un movimiento espera y se rechaza por el saldo", async () => {
    const id = await account("Concurrencia archivo tardío", 0);
    await first.query("BEGIN");
    await first.query(MOVEMENT(id, "in", 5));
    await second.query("BEGIN");
    const pending = outcome(
      second.query(
        `UPDATE app.financial_accounts SET archived_at = now(), archived_by = '${OWNER_ID}'
          WHERE id = '${id}'`,
      ),
    );
    await waitUntilBlocked(second);
    await first.query("COMMIT");

    const result = await pending;
    expect(result.code).toBe("23514");
    expect(result.message).toMatch(/tiene saldo/);
    await second.query("ROLLBACK");
    expect(await state(id)).toEqual({ balance: "5", archived: false });
  });

  async function category(name: string): Promise<string> {
    const { rows } = await db.client.query(
      `INSERT INTO app.movement_categories (tenant_id, name, direction)
       VALUES ('${TENANT_ID}', $1, 'out') RETURNING id`,
      [name],
    );
    return rows[0].id as string;
  }

  const CATEGORIZED = (accountId: string, categoryId: string) =>
    `INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency,
                                        amount_minor, fx_rate_to_pyg, amount_pyg, concept,
                                        category_id, created_by)
     VALUES ('${TENANT_ID}', '${accountId}', 'regular', 'out', 'PYG', 5, 1, 5,
             'Concurrencia T02', '${categoryId}', '${OWNER_ID}')`;

  const DEACTIVATE = (categoryId: string) =>
    `UPDATE app.movement_categories SET deactivated_at = now(), deactivated_by = '${OWNER_ID}'
      WHERE id = '${categoryId}'`;

  it("un movimiento que llega mientras se desactiva su categoría espera y se rechaza (RN-TES-08)", async () => {
    const id = await account("Concurrencia categoría", 100);
    const categoryId = await category("Concurrencia desactivada");
    await first.query("BEGIN");
    await first.query(DEACTIVATE(categoryId));
    await second.query("BEGIN");
    const pending = outcome(second.query(CATEGORIZED(id, categoryId)));
    await waitUntilBlocked(second);
    await first.query("COMMIT");

    const result = await pending;
    expect(result.code).toBe("23514");
    expect(result.message).toMatch(/está desactivada/);
    await second.query("ROLLBACK");
    expect(await state(id)).toEqual({ balance: "100", archived: false });
  });

  it("desactivar mientras entra un movimiento con esa categoría espera: el movimiento queda y la categoría se desactiva (RN-TES-08)", async () => {
    const id = await account("Concurrencia categoría tardía", 100);
    const categoryId = await category("Concurrencia en uso");
    await first.query("BEGIN");
    await first.query(CATEGORIZED(id, categoryId));
    await second.query("BEGIN");
    const pending = outcome(second.query(DEACTIVATE(categoryId)));
    await waitUntilBlocked(second);
    await first.query("COMMIT");

    expect((await pending).code).toBe("ACEPTADO");
    await second.query("COMMIT");
    expect(await state(id)).toEqual({ balance: "95", archived: false });
    expect(
      (
        await db.client.query(
          "SELECT deactivated_at IS NOT NULL AS off FROM app.movement_categories WHERE id = $1",
          [categoryId],
        )
      ).rows,
    ).toEqual([{ off: true }]);
  });

  // WP-T04 (0060), ronda 1 de revisión. El guarda toma el cobro `FOR UPDATE` antes de sumar lo ya
  // devuelto: sin ese bloqueo dos devoluciones leen la misma suma y juntas pasan de lo cobrado.
  it("dos devoluciones del mismo cobro a la vez: la segunda espera al cobro y se rechaza por pasarse (RN-COB-05)", async () => {
    const id = await account("Concurrencia devoluciones", 0);
    const orderId = "f1040000-0000-0000-0000-000000000001";
    const paymentId = "f1040000-0000-0000-0000-000000000002";
    await db.client.query(
      `INSERT INTO app.sale_orders (id, tenant_id, channel_id, code, status, subtotal_pyg, total_pyg)
       VALUES ($1, $2, 'bbbbbbbb-0000-0000-0000-000000000001', 'VTA-T04-CONC', 'paid', 100000, 100000)`,
      [orderId, TENANT_ID],
    );
    // El cobro y su entrada entran en una transacción: el control diferido los pide juntos.
    await db.client.query("BEGIN");
    await db.client.query(
      `INSERT INTO app.payments (id, tenant_id, sale_order_id, method, status, amount_pyg, account_id,
                                 captured_at, created_at)
       VALUES ($1, $2, $3, 'wallet', 'captured', 100000, $4, now(), now())`,
      [paymentId, TENANT_ID, orderId, id],
    );
    await db.client.query(
      `INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency, amount_minor,
                                          fx_rate_to_pyg, amount_pyg, concept, payment_id, payment_component,
                                          occurred_at, created_at, created_by)
       SELECT $1, $2, 'regular', 'in', 'PYG', 100000, 1, 100000, 'Cobro T04', $3, 'collection',
              p.captured_at, p.created_at, $4
         FROM app.payments p WHERE p.id = $3`,
      [TENANT_ID, id, paymentId, OWNER_ID],
    );
    await db.client.query("COMMIT");

    const refund = (amount: number) =>
      `INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency, amount_minor,
                                          fx_rate_to_pyg, amount_pyg, concept, payment_id, payment_component,
                                          occurred_at, created_at, created_by)
       VALUES ('${TENANT_ID}', '${id}', 'regular', 'out', 'PYG', ${amount}, 1, ${amount}, 'Devolución T04',
               '${paymentId}', 'refund', now(), now(), '${OWNER_ID}')`;
    await first.query("BEGIN");
    await first.query(refund(60000));
    await second.query("BEGIN");
    const pending = outcome(second.query(refund(60000)));
    await waitUntilBlocked(second);
    await first.query("COMMIT");

    const result = await pending;
    expect(result.code).toBe("23514");
    expect(result.message).toMatch(/superarían lo cobrado/);
    await second.query("ROLLBACK");
    expect(await state(id)).toEqual({ balance: "40000", archived: false });
    expect((await db.client.query("SELECT * FROM app.v_account_balance_drift")).rows).toEqual([]);
  });

  // WP-T04 (0060), ronda 2 de revisión. El cobro de un pedido es lo que falta cobrar (total menos
  // señas aplicadas) y una seña no se aplica a un pedido ya cobrado. Las dos carreras entre una
  // aplicación de seña y el cobro del mismo pedido las cierran los bloqueos del pedido: la aplicación
  // lo toma FOR UPDATE y el INSERT del cobro toma su clave foránea (FOR KEY SHARE), así que una espera a
  // la otra y juzga con lo que la otra dejó.
  async function raceFixture(label: string) {
    const id = await account(`Concurrencia cobro y seña ${label}`, 0);
    const n = label === "A" ? 20 : 30;
    const ids = {
      account: id,
      customer: `f1040000-0000-0000-0000-0000000000${n}`,
      order: `f1040000-0000-0000-0000-0000000000${n + 1}`,
      deposit: `f1040000-0000-0000-0000-0000000000${n + 2}`,
      payment: `f1040000-0000-0000-0000-0000000000${n + 3}`,
    };
    await db.client.query(
      `INSERT INTO app.customers (id, tenant_id, full_name, email, phone)
       VALUES ($1, $2, $3, $4, '+595 985 000104')`,
      [
        ids.customer,
        TENANT_ID,
        `Cliente concurrencia T04 ${label}`,
        `conc-t04-${label}@example.com`,
      ],
    );
    await db.client.query(
      `INSERT INTO app.sale_orders (id, tenant_id, channel_id, customer_id, code, status, subtotal_pyg, total_pyg)
       VALUES ($1, $2, 'bbbbbbbb-0000-0000-0000-000000000001', $3, $4, 'paid', 100000, 100000)`,
      [ids.order, TENANT_ID, ids.customer, `VTA-T04-CONC-${label}`],
    );
    await db.client.query(
      `INSERT INTO app.customer_deposits (id, tenant_id, customer_id, amount_pyg, applied_pyg)
       VALUES ($1, $2, $3, 100000, 0)`,
      [ids.deposit, TENANT_ID, ids.customer],
    );
    return ids;
  }

  const insertPayment = (ids: Awaited<ReturnType<typeof raceFixture>>) =>
    `INSERT INTO app.payments (id, tenant_id, sale_order_id, method, status, amount_pyg, account_id,
                               captured_at, created_at)
     VALUES ('${ids.payment}', '${TENANT_ID}', '${ids.order}', 'wallet', 'captured', 100000,
             '${ids.account}', now(), now())`;
  const insertEntry = (ids: Awaited<ReturnType<typeof raceFixture>>) =>
    `INSERT INTO app.account_movements (tenant_id, account_id, kind, direction, currency, amount_minor,
                                        fx_rate_to_pyg, amount_pyg, concept, payment_id, payment_component,
                                        occurred_at, created_at, created_by)
     SELECT '${TENANT_ID}', '${ids.account}', 'regular', 'in', 'PYG', 100000, 1, 100000, 'Cobro T04',
            '${ids.payment}', 'collection', p.captured_at, p.created_at, '${OWNER_ID}'
       FROM app.payments p WHERE p.id = '${ids.payment}'`;
  const applyDeposit = (ids: Awaited<ReturnType<typeof raceFixture>>) =>
    `INSERT INTO app.customer_deposit_applications (tenant_id, deposit_id, sale_order_id, amount_pyg)
     VALUES ('${TENANT_ID}', '${ids.deposit}', '${ids.order}', 20000)`;

  it("una seña que se aplica mientras se cobra el pedido espera al cobro y se rechaza: ya está cobrado (RN-COB-03)", async () => {
    const ids = await raceFixture("A");
    await second.query("BEGIN");
    await second.query(insertPayment(ids));
    await second.query(insertEntry(ids));
    await first.query("BEGIN");
    const pending = outcome(first.query(applyDeposit(ids)));
    await waitUntilBlocked(first);
    await second.query("COMMIT");

    const result = await pending;
    expect(result.code).toBe("23514");
    expect(result.message).toMatch(/ya tiene su cobro/);
    await first.query("ROLLBACK");
    expect(
      (
        await db.client.query(
          "SELECT count(*)::int AS n FROM app.customer_deposit_applications WHERE sale_order_id = $1",
          [ids.order],
        )
      ).rows,
    ).toEqual([{ n: 0 }]);
    expect(await state(ids.account)).toEqual({ balance: "100000", archived: false });
  });

  it("un cobro del pedido por el total mientras se aplica una seña espera a la aplicación y se rechaza: ya no es lo que falta (RN-COB-03)", async () => {
    const ids = await raceFixture("B");
    await first.query("BEGIN");
    await first.query(applyDeposit(ids));
    await first.query("UPDATE app.customer_deposits SET applied_pyg = 20000 WHERE id = $1", [
      ids.deposit,
    ]);
    await second.query("BEGIN");
    const insert = outcome(second.query(insertPayment(ids)));
    await waitUntilBlocked(second);
    await first.query("COMMIT");
    expect((await insert).code).toBe("ACEPTADO");

    await second.query(insertEntry(ids));
    const result = await outcome(second.query("COMMIT"));
    expect(result.code).toBe("23514");
    expect(result.message).toMatch(/no es lo que falta cobrar del pedido/);
    expect(
      (await db.client.query("SELECT 1 FROM app.payments WHERE id = $1", [ids.payment])).rows,
    ).toEqual([]);
    expect(await state(ids.account)).toEqual({ balance: "0", archived: false });
  });
});

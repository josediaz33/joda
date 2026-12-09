import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";

// WP-C24 · el login contra la baja del mismo usuario (0056, `guard_session_active_user`). El login
// lee `is_active` ANTES de abrir su transacción, así que una baja concurrente puede llegar entre la
// lectura y el INSERT de la sesión. Esto fuerza los dos intercalados con dos conexiones reales como
// `joda_api` y comprueba que en ninguno queda una sesión viva de un usuario inactivo. Sin el
// `FOR SHARE` de la guarda, el primer caso no espera (la espera no ocurre) y el segundo termina
// con la sesión creada: las dos pruebas fallan.

const TENANT_ID = "c24d0000-0000-4000-a000-000000000001";

describe("RF-SEG-06 · una baja concurrente con un login no deja una sesión viva (0056)", () => {
  let testDb: TestDb;
  let counter = 0;

  async function insertUser(name: string): Promise<string> {
    counter += 1;
    const rows = await testDb.superuserClient.query<{ id: string }>(
      `INSERT INTO app.staff_users (tenant_id, auth_subject, email, full_name)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [TENANT_ID, `auth|${name}-${counter}`, `${name}-${counter}@c24d.test`, name],
    );
    return rows.rows[0]!.id;
  }

  async function open(actor: string): Promise<{ client: Client; pid: number }> {
    const client = new Client({
      connectionString: jodaApiConnectionUrl(testDb.container).split("?")[0],
    });
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await client.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.tenant_id', $2, true),
              set_config('app.audience', 'staff', true), set_config('app.session_id', $3, true)`,
      [actor, TENANT_ID, randomUUID()],
    );
    const pid = (await client.query<{ pid: number }>(`SELECT pg_backend_pid() AS pid`)).rows[0]!
      .pid;
    return { client, pid };
  }

  /** Espera a que la conexión `pid` quede detenida en un candado de fila o de transacción. */
  async function waitUntilBlocked(pid: number) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const rows = await testDb.superuserClient.query(
        `SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock'`,
        [pid],
      );
      if (rows.rowCount === 1) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("la segunda conexión nunca quedó esperando: falta el FOR SHARE de la guarda");
  }

  async function liveSessionsOf(userId: string): Promise<number> {
    const rows = await testDb.superuserClient.query<{ n: string }>(
      `SELECT count(*) AS n FROM app.staff_sessions WHERE staff_user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
    return Number(rows.rows[0]!.n);
  }

  beforeAll(async () => {
    testDb = await startTestDb();
    await testDb.superuserClient.query(
      `INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, 'c24d', 'C24 SA', 'C24')`,
      [TENANT_ID],
    );
    // La guarda del último dueño falla cerrado si el tenant no tiene el rol `owner` sembrado.
    await testDb.superuserClient.query(`SELECT app.seed_roles($1)`, [TENANT_ID]);
  }, 120_000);

  afterAll(async () => {
    await testDb.stop();
  });

  it("el login crea la sesión primero: la baja espera y su revocación, en una sentencia nueva, la ve y la revoca", async () => {
    const target = await insertUser("objetivo");
    const admin = await insertUser("admin");
    const login = await open(target);
    const deactivation = await open(admin);

    await login.client.query(
      `INSERT INTO app.staff_sessions (tenant_id, staff_user_id, expires_at)
       VALUES ($1, $2, now() + interval '1 hour')`,
      [TENANT_ID, target],
    );
    const deactivate = deactivation.client.query(
      `UPDATE app.staff_users SET is_active = false WHERE id = $1`,
      [target],
    );
    await waitUntilBlocked(deactivation.pid);
    await login.client.query("COMMIT");
    await deactivate;
    await deactivation.client.query(
      `UPDATE app.staff_sessions SET revoked_at = now(), revoked_reason = 'user_deactivated'
        WHERE staff_user_id = $1 AND revoked_at IS NULL`,
      [target],
    );
    await deactivation.client.query("COMMIT");
    await login.client.end();
    await deactivation.client.end();

    expect(await liveSessionsOf(target)).toBe(0);
  }, 20_000);

  it("la baja confirma primero: el login que esperaba se rechaza con 23514 y no queda sesión", async () => {
    const target = await insertUser("objetivo");
    const admin = await insertUser("admin");
    const login = await open(target);
    const deactivation = await open(admin);

    await deactivation.client.query(`UPDATE app.staff_users SET is_active = false WHERE id = $1`, [
      target,
    ]);
    const insert = login.client
      .query(
        `INSERT INTO app.staff_sessions (tenant_id, staff_user_id, expires_at)
         VALUES ($1, $2, now() + interval '1 hour')`,
        [TENANT_ID, target],
      )
      .then(
        () => "aceptado",
        (error: { code?: string; constraint?: string }) => `${error.code}:${error.constraint}`,
      );
    await waitUntilBlocked(login.pid);
    await deactivation.client.query("COMMIT");
    const outcome = await insert;
    await login.client.query("ROLLBACK");
    await login.client.end();
    await deactivation.client.end();

    expect(outcome).toBe("23514:staff_session_active_user");
    expect(await liveSessionsOf(target)).toBe(0);
  }, 20_000);
});

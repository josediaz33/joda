import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";

// WP-C24 · la carrera del último dueño (0056, `guard_last_owner`). Una guarda en la API que cuenta
// y después borra no alcanza: con dos dueños, dos peticiones concurrentes que quitan uno cada una
// ven, cada una, «queda otro». Esto la reproduce con dos conexiones reales como `joda_api`, cada
// una con la sesión de un dueño distinto, y fuerza el intercalado: B empieza su DELETE mientras A
// todavía no confirmó, y se comprueba que B quedó esperando el candado antes de confirmar A.

const TENANT_ID = "c24c0000-0000-4000-a000-000000000001";

describe("WP-B11c · la regla del último dueño resiste dos peticiones concurrentes (0056)", () => {
  let testDb: TestDb;
  let ownerRole: string;
  let ana: { user: string; session: string };
  let bea: { user: string; session: string };

  async function insertOwner(name: string) {
    const user = await testDb.superuserClient.query<{ id: string }>(
      `INSERT INTO app.staff_users (tenant_id, auth_subject, email, full_name)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [TENANT_ID, `auth|${name}-c24c`, `${name}@c24c.test`, name],
    );
    const userId = user.rows[0]!.id;
    await testDb.superuserClient.query(
      `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)`,
      [TENANT_ID, userId, ownerRole],
    );
    const session = await testDb.superuserClient.query<{ id: string }>(
      `INSERT INTO app.staff_sessions (tenant_id, staff_user_id, expires_at)
       VALUES ($1, $2, now() + interval '1 hour') RETURNING id`,
      [TENANT_ID, userId],
    );
    return { user: userId, session: session.rows[0]!.id };
  }

  /** Una conexión como `joda_api` con la transacción abierta y el contexto del dueño, como `withTenantTx`. */
  async function openAs(
    owner: { user: string; session: string },
    isolation = "READ COMMITTED",
  ): Promise<Client> {
    const client = new Client({
      connectionString: jodaApiConnectionUrl(testDb.container).split("?")[0],
    });
    await client.connect();
    await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    await client.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.tenant_id', $2, true),
              set_config('app.audience', 'staff', true), set_config('app.session_id', $3, true)`,
      [owner.user, TENANT_ID, owner.session],
    );
    return client;
  }

  /** Espera a que la conexión `pid` quede bloqueada en un candado de transacción (advisory). */
  async function waitUntilBlockedOnAdvisoryLock(pid: number) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const rows = await testDb.superuserClient.query(
        `SELECT 1 FROM pg_locks WHERE pid = $1 AND locktype = 'advisory' AND NOT granted`,
        [pid],
      );
      if (rows.rowCount === 1) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("la segunda conexión nunca quedó esperando el candado del último dueño");
  }

  async function ownersLeft(): Promise<number> {
    const rows = await testDb.superuserClient.query<{ n: string }>(
      `SELECT count(*) AS n FROM app.staff_user_roles WHERE role_id = $1`,
      [ownerRole],
    );
    return Number(rows.rows[0]!.n);
  }

  beforeAll(async () => {
    testDb = await startTestDb();
    await testDb.superuserClient.query(
      `INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, 'c24c', 'C24 SA', 'C24')`,
      [TENANT_ID],
    );
    await testDb.superuserClient.query(`SELECT app.seed_roles($1)`, [TENANT_ID]);
    const role = await testDb.superuserClient.query<{ id: string }>(
      `SELECT id FROM app.roles WHERE tenant_id = $1 AND code = 'owner'`,
      [TENANT_ID],
    );
    ownerRole = role.rows[0]!.id;
  }, 120_000);

  afterAll(async () => {
    await testDb.stop();
  });

  it("dos dueños que se quitan el rol a la vez: el primero confirma, el segundo se rechaza y queda un dueño", async () => {
    ana = await insertOwner("ana");
    bea = await insertOwner("bea");
    const a = await openAs(ana);
    const b = await openAs(bea);
    const bPid = (await b.query<{ pid: number }>(`SELECT pg_backend_pid() AS pid`)).rows[0]!.pid;

    await a.query(`DELETE FROM app.staff_user_roles WHERE staff_user_id = $1`, [ana.user]);
    const bDelete = b
      .query(`DELETE FROM app.staff_user_roles WHERE staff_user_id = $1`, [bea.user])
      .then(
        () => "aceptado",
        (error: { code?: string }) => error.code,
      );
    await waitUntilBlockedOnAdvisoryLock(bPid);
    await a.query("COMMIT");
    const bOutcome = await bDelete;
    await b.query("ROLLBACK");
    await a.end();
    await b.end();

    expect(bOutcome).toBe("23514");
    expect(await ownersLeft()).toBe(1);
  }, 20_000);

  it("en REPEATABLE READ, quitar un dueño falla cerrado con 40001 (la foto de la transacción no vería al otro)", async () => {
    const carla = await insertOwner("carla");
    const c = await openAs(carla, "REPEATABLE READ");

    const outcome = await c
      .query(`DELETE FROM app.staff_user_roles WHERE staff_user_id = $1`, [carla.user])
      .then(
        () => "aceptado",
        (error: { code?: string }) => error.code,
      );
    await c.query("ROLLBACK");
    await c.end();

    expect(outcome).toBe("40001");
  });
});

// Tres transacciones: la que reduce «algo que no es un dueño activo» (una asignación de un inactivo,
// o desactivar a quien no tiene el rol) deja de serlo si otra cambia ese dato antes de que confirme.
// La guarda toma el candado antes de leerlo, así la que quita al otro dueño espera y recuenta.
describe("WP-B11c · tres transacciones concurrentes no dejan al tenant sin dueño activo (0056)", () => {
  const TENANT = "c24f0000-0000-4000-a000-000000000001";
  let testDb: TestDb;
  let ownerRole: string;
  let counter = 0;

  async function insertUser(isActive: boolean, roleId: string | null) {
    counter += 1;
    const user = await testDb.superuserClient.query<{ id: string }>(
      `INSERT INTO app.staff_users (tenant_id, auth_subject, email, full_name, is_active)
       VALUES ($1, $2, $3, 'Persona', $4) RETURNING id`,
      [TENANT, `auth|c24f-${counter}`, `c24f-${counter}@joda.test`, isActive],
    );
    const id = user.rows[0]!.id;
    if (roleId) {
      await testDb.superuserClient.query(
        `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)`,
        [TENANT, id, roleId],
      );
    }
    return id;
  }

  async function open() {
    const client = new Client({ connectionString: testDb.connectionUri });
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const pid = (await client.query<{ pid: number }>(`SELECT pg_backend_pid() AS pid`)).rows[0]!
      .pid;
    return { client, pid };
  }

  async function waitUntilBlocked(pid: number) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const rows = await testDb.superuserClient.query(
        `SELECT 1 FROM pg_locks WHERE pid = $1 AND locktype = 'advisory' AND NOT granted`,
        [pid],
      );
      if (rows.rowCount === 1) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("quien quita al otro dueño no esperó: la guarda salió sin tomar el candado");
  }

  async function activeOwners(): Promise<number> {
    const rows = await testDb.superuserClient.query<{ n: string }>(
      `SELECT count(*) AS n FROM app.staff_user_roles sur
         JOIN app.staff_users su ON su.id = sur.staff_user_id
        WHERE sur.role_id = $1 AND su.is_active`,
      [ownerRole],
    );
    return Number(rows.rows[0]!.n);
  }

  beforeAll(async () => {
    testDb = await startTestDb();
    await testDb.superuserClient.query(
      `INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, 'c24f', 'C24 SA', 'C24')`,
      [TENANT],
    );
    await testDb.superuserClient.query(`SELECT app.seed_roles($1)`, [TENANT]);
    const role = await testDb.superuserClient.query<{ id: string }>(
      `SELECT id FROM app.roles WHERE tenant_id = $1 AND code = 'owner'`,
      [TENANT],
    );
    ownerRole = role.rows[0]!.id;
  }, 120_000);

  beforeEach(async () => {
    // Cada caso parte sin dueños: se saca a los anteriores sin pasar por la guarda.
    await testDb.superuserClient.query(`SET session_replication_role = replica`);
    await testDb.superuserClient.query(`DELETE FROM app.staff_user_roles WHERE tenant_id = $1`, [
      TENANT,
    ]);
    await testDb.superuserClient.query(`SET session_replication_role = origin`);
  });

  afterAll(async () => {
    await testDb.stop();
  });

  it("quitar la asignación de un inactivo mientras se lo reactiva y se quita al otro dueño: se rechaza el último", async () => {
    const active = await insertUser(true, ownerRole);
    const inactive = await insertUser(false, ownerRole);
    const first = await open();
    const third = await open();

    await first.client.query(`DELETE FROM app.staff_user_roles WHERE staff_user_id = $1`, [
      inactive,
    ]);
    await testDb.superuserClient.query(
      `UPDATE app.staff_users SET is_active = true WHERE id = $1`,
      [inactive],
    );
    const removal = third.client
      .query(`DELETE FROM app.staff_user_roles WHERE staff_user_id = $1`, [active])
      .then(
        () => "aceptado",
        (error: { constraint?: string }) => error.constraint,
      );
    await waitUntilBlocked(third.pid);
    await first.client.query("COMMIT");
    const outcome = await removal;
    await third.client.query("ROLLBACK");
    await first.client.end();
    await third.client.end();

    expect(outcome).toBe("staff_last_owner");
    expect(await activeOwners()).toBe(1);
  }, 20_000);

  it("desactivar a quien todavía no es dueño mientras se le asigna el rol y se quita al otro: se rechaza el último", async () => {
    const active = await insertUser(true, ownerRole);
    const promoted = await insertUser(true, null);
    const first = await open();
    const third = await open();

    await first.client.query(`UPDATE app.staff_users SET is_active = false WHERE id = $1`, [
      promoted,
    ]);
    await testDb.superuserClient.query(
      `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)`,
      [TENANT, promoted, ownerRole],
    );
    const removal = third.client
      .query(`DELETE FROM app.staff_user_roles WHERE staff_user_id = $1`, [active])
      .then(
        () => "aceptado",
        (error: { constraint?: string }) => error.constraint,
      );
    await waitUntilBlocked(third.pid);
    await first.client.query("COMMIT");
    const outcome = await removal;
    await third.client.query("ROLLBACK");
    await first.client.end();
    await third.client.end();

    expect(outcome).toBe("staff_last_owner");
    expect(await activeOwners()).toBe(1);
  }, 20_000);
});

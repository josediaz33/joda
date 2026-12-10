import { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startTestDb, type TestDb } from "../setup/db.js";
import { runSmokeBusinessFlow } from "../../scripts/lib/smoke.mjs";

// WP-C22 (packages/db/migrations/0054_cash_sessions.sql). Reglas que verifican: RN-CAJ-01 a
// RN-CAJ-04 (docs/domain-rules.md) y docs/security-spec.md §3.1: la caja se LEE con
// `accounting.cashbox:read` y se ESCRIBE con `accounting.cashbox:write`, y quien abre, cierra o
// registra es el usuario de la sesión.
//
// Cada prueba de permisos ejercita la operación REAL del rol, conectado como `joda_api` (nunca
// como el superusuario del contenedor, que elude RLS). Las de concurrencia usan dos conexiones
// del superusuario con transacciones abiertas a la vez: lo que `invariants.sql`, que corre en una
// sola sesión, no puede ejercitar. Superusuario a propósito: el interés es el bloqueo de la sesión
// entre transacciones, no RLS.
const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const OWNER_ID = "22222222-2222-2222-2222-222222222222";
const JODA_API_TEST_PASSWORD = "cashbox-permissions-test-only";
// Otro tenant con su caja abierta: el blanco de quien llega sin contexto. Su fondo es una cifra
// reconocible, para comprobar que ningún mensaje la lleva.
const PEER_TENANT_ID = "c2200000-0000-0000-0000-0000000000ff";
const PEER_USER_ID = "c2200000-0000-0000-0000-00000000a0ff";
const PEER_SESSION_ID = "c2200000-0000-0000-0000-0000000000f0";
const PEER_OPENING = 777000;
const WAIT_MS = 10_000;

interface Actor {
  userId: string;
  sessionId: string;
}

// Roles personalizados de este archivo: cada uno es una lista literal de permisos.
const ROLES = {
  // Solo lee la caja.
  reader: { n: 1, permissions: ["accounting.cashbox:read"] },
  // Escribe sin leer: la trampa de la lectura (security-spec §3.1).
  writerNoRead: { n: 2, permissions: ["accounting.cashbox:write"] },
  // Lee y escribe: el que opera la caja. Hay dos, para firmar «a nombre de otro».
  writer: { n: 3, permissions: ["accounting.cashbox:read", "accounting.cashbox:write"] },
  otherWriter: { n: 4, permissions: ["accounting.cashbox:read", "accounting.cashbox:write"] },
} as const;

const INSERT_SESSION = `INSERT INTO app.cash_sessions (tenant_id, opening_pyg, opening_usd_minor, opening_note)
  VALUES ('${TENANT_ID}', 100000, 0, 'Fondo')`;
const INSERT_MOVEMENT = (sessionId: string, direction: "in" | "out", amount: number) =>
  `INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                   fx_rate_to_pyg, amount_pyg, concept)
   VALUES ('${TENANT_ID}', '${sessionId}', '${direction}', 'PYG', ${amount}, 1, ${amount},
           'Prueba de permisos')`;
const CLOSE_SESSION = (sessionId: string, closedBy: string, expected = 100000) =>
  `UPDATE app.cash_sessions
      SET status = 'closed', closed_at = now(), closed_by = '${closedBy}',
          expected_pyg = ${expected}, expected_usd_minor = 0, counted_pyg = ${expected}, counted_usd_minor = 0
    WHERE id = '${sessionId}'`;

describe("la caja: quién lee, quién escribe y a nombre de quién (WP-C22, RN-CAJ-01 a 04, security-spec §3.1)", () => {
  let db: TestDb;
  let api: Client;
  const actors = {} as Record<keyof typeof ROLES, Actor>;

  async function actAs(actor: Actor): Promise<void> {
    await api.query(
      `SELECT set_config('app.user_id', $1, true),
              set_config('app.tenant_id', $2, true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', $3, true)`,
      [actor.userId, TENANT_ID, actor.sessionId],
    );
  }

  // Abre la transacción, fija el contexto del actor y ejecuta. El ROLLBACK lo hace el afterEach.
  async function as(actor: Actor, sql: string) {
    await api.query("BEGIN");
    await actAs(actor);
    return api.query(sql);
  }

  // Una sesión abierta por quien opera la caja, dentro de la transacción de la prueba (a lo sumo
  // una por tenant: la que se abre acá no sobrevive al ROLLBACK).
  async function openSessionAs(actor: Actor): Promise<string> {
    const { rows } = await as(actor, `${INSERT_SESSION} RETURNING id`);
    return rows[0].id as string;
  }

  async function rejection(promise: Promise<unknown>): Promise<{ code?: string; message: string }> {
    try {
      await promise;
    } catch (error) {
      return error as { code?: string; message: string };
    }
    throw new Error("se esperaba un rechazo y la sentencia fue aceptada");
  }

  beforeAll(async () => {
    db = await startTestDb();
    await runSmokeBusinessFlow(db.client);
    for (const [name, role] of Object.entries(ROLES)) {
      const n = String(role.n).padStart(2, "0");
      const roleId = `c2200000-0000-0000-0000-0000000000${n}`;
      const actor = {
        userId: `c2200000-0000-0000-0000-00000000a0${n}`,
        sessionId: `c2250000-0000-0000-0000-00000000a0${n}`,
      };
      await db.client.query(
        `INSERT INTO app.roles (id, tenant_id, code, name) VALUES ($1, $2, $3, $3)`,
        [roleId, TENANT_ID, `c22-${name}`],
      );
      await db.client.query(
        `INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
         SELECT $2, $1, unnest($3::text[])`,
        [roleId, TENANT_ID, role.permissions],
      );
      await db.client.query(
        `INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name)
         VALUES ($1, $2, $3, $4, $5)`,
        [actor.userId, TENANT_ID, `sub-c22-${n}`, `c22-${n}@joda.test`, `Actor C22 ${n}`],
      );
      await db.client.query(
        `INSERT INTO app.staff_user_roles (staff_user_id, role_id, tenant_id) VALUES ($1, $2, $3)`,
        [actor.userId, roleId, TENANT_ID],
      );
      await db.client.query(
        `INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at)
         VALUES ($1, $2, $3, now() + interval '8 hours')`,
        [actor.sessionId, TENANT_ID, actor.userId],
      );
      actors[name as keyof typeof ROLES] = actor;
    }
    await db.client.query(
      `INSERT INTO app.tenants (id, slug, legal_name, trade_name)
       VALUES ($1, 'c22-vecino', 'Vecino C22 SA', 'Vecino C22')`,
      [PEER_TENANT_ID],
    );
    await db.client.query(
      `INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name)
       VALUES ($1, $2, 'sub-c22-vecino', 'c22-vecino@joda.test', 'Vecino C22')`,
      [PEER_USER_ID, PEER_TENANT_ID],
    );
    await db.client.query(
      `INSERT INTO app.cash_sessions (id, tenant_id, opening_pyg, opening_usd_minor, opening_note, opened_by)
       VALUES ($1, $2, $3, 0, 'Fondo', $4)`,
      [PEER_SESSION_ID, PEER_TENANT_ID, PEER_OPENING, PEER_USER_ID],
    );
    await db.client.query(`ALTER ROLE joda_api PASSWORD '${JODA_API_TEST_PASSWORD}'`);
    api = new Client({
      host: db.container.getHost(),
      port: db.container.getPort(),
      database: db.container.getDatabase(),
      user: "joda_api",
      password: JODA_API_TEST_PASSWORD,
    });
    await api.connect();
  }, 120_000);

  afterEach(async () => {
    await api.query("ROLLBACK");
  });

  afterAll(async () => {
    await api?.end().catch(() => undefined);
    await db?.stop();
  });

  describe("quien solo lee no escribe (cashbox:read sin cashbox:write)", () => {
    it("control: quien opera la caja abre la sesión, registra y la cierra", async () => {
      const sessionId = await openSessionAs(actors.writer);
      const moved = await api.query(INSERT_MOVEMENT(sessionId, "in", 5000));
      expect(moved.rowCount).toBe(1);
      await api.query(CLOSE_SESSION(sessionId, actors.writer.userId, 105000));
      const { rows } = await api.query(
        `SELECT status FROM app.cash_sessions WHERE id = '${sessionId}'`,
      );
      expect(rows[0].status).toBe("closed");
    });

    it("no abre una sesión: INSERT rechazado con 42501", async () => {
      await expect(as(actors.reader, INSERT_SESSION)).rejects.toMatchObject({ code: "42501" });
    });

    it("no registra un movimiento en una sesión abierta que sí ve: 42501", async () => {
      const sessionId = await openSessionAs(actors.writer);
      await actAs(actors.reader);
      const { rows } = await api.query("SELECT count(*)::int AS n FROM app.cash_sessions");
      expect(rows[0].n).toBe(1);

      await expect(api.query(INSERT_MOVEMENT(sessionId, "in", 1))).rejects.toMatchObject({
        code: "42501",
      });
    });

    it("no cierra la sesión: el UPDATE no alcanza ninguna fila y la sesión sigue abierta", async () => {
      const sessionId = await openSessionAs(actors.writer);
      await actAs(actors.reader);

      const closed = await api.query(CLOSE_SESSION(sessionId, actors.reader.userId));
      expect(closed.rowCount).toBe(0);
      const { rows } = await api.query(
        `SELECT status FROM app.cash_sessions WHERE id = '${sessionId}'`,
      );
      expect(rows[0].status).toBe("open");
    });
  });

  describe("quien escribe sin leer no averigua cuánto efectivo hay (cashbox:write sin cashbox:read)", () => {
    it("una salida de más se rechaza con 42501 y un mensaje sin cifras, no con «deja negativo»", async () => {
      const sessionId = await openSessionAs(actors.writer);
      await actAs(actors.writerNoRead);

      const error = await rejection(api.query(INSERT_MOVEMENT(sessionId, "out", 999_999_999)));

      expect(error.code).toBe("42501");
      expect(error.message).not.toMatch(/negativo/);
      expect(error.message).not.toMatch(/\d/);
    });

    it("tampoco averigua si una sesión existe: la inexistente da el mismo rechazo", async () => {
      await api.query("BEGIN");
      await actAs(actors.writerNoRead);

      const error = await rejection(
        api.query(INSERT_MOVEMENT("c2200000-0000-0000-0000-00000000dead", "out", 1)),
      );

      expect(error.code).toBe("42501");
    });
  });

  describe("sin contexto de tenant, los guardas fallan cerrado (joda_api sin set_config)", () => {
    const peerMovement = (sessionId: string) =>
      `INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                       fx_rate_to_pyg, amount_pyg, concept, created_by)
       VALUES ('${PEER_TENANT_ID}', '${sessionId}', 'out', 'PYG', 999999999, 1, 999999999,
               'Sin contexto', '${PEER_USER_ID}')`;

    it("una salida de más sobre la sesión de otro tenant se rechaza sin decir cuánto efectivo hay", async () => {
      const error = await rejection(api.query(peerMovement(PEER_SESSION_ID)));

      expect(error.code).toBe("42501");
      expect(error.message).toBe("Sin permiso para escribir en la caja");
    });

    it("una sesión que existe y una que no existe dan exactamente el mismo rechazo", async () => {
      const existing = await rejection(api.query(peerMovement(PEER_SESSION_ID)));
      const missing = await rejection(
        api.query(peerMovement("c2200000-0000-0000-0000-00000000dead")),
      );

      expect({ code: missing.code, message: missing.message }).toEqual({
        code: existing.code,
        message: existing.message,
      });
    });

    it("tampoco abre una sesión: el guarda de la sesión corta antes que la política", async () => {
      const error = await rejection(
        api.query(
          `INSERT INTO app.cash_sessions (tenant_id, status, opening_pyg, opening_usd_minor, opened_by)
           VALUES ('${PEER_TENANT_ID}', 'closed', 0, 0, '${PEER_USER_ID}')`,
        ),
      );

      expect(error.code).toBe("42501");
      expect(error.message).toBe("Sin permiso para escribir en la caja");
    });

    it("quien escribe sin leer no adivina el esperado probando un cierre: no recibe «no coincide»", async () => {
      await openSessionAs(actors.writer);
      await actAs(actors.writerNoRead);

      // Sin WHERE: no lee columnas, así que RLS de lectura no lo filtra y el guarda sí corre.
      const error = await rejection(
        api.query(
          `UPDATE app.cash_sessions
              SET status = 'closed', closed_at = now(), closed_by = '${actors.writerNoRead.userId}',
                  expected_pyg = 1, expected_usd_minor = 0, counted_pyg = 1, counted_usd_minor = 0`,
        ),
      );

      expect(error.code).toBe("42501");
      expect(error.message).toBe("Sin permiso para escribir en la caja");
    });
  });

  describe("quien abre, cierra o registra es el usuario de la sesión (opened_by, closed_by, created_by)", () => {
    it("una sesión no se abre a nombre de otro usuario: 42501 por la política de INSERT", async () => {
      const error = await rejection(
        as(
          actors.writer,
          `INSERT INTO app.cash_sessions (tenant_id, opening_pyg, opening_usd_minor, opened_by)
           VALUES ('${TENANT_ID}', 0, 0, '${actors.otherWriter.userId}')`,
        ),
      );
      expect(error.code).toBe("42501");
      expect(error.message).toMatch(/row-level security/);
    });

    it("una sesión no se cierra a nombre de otro usuario: el UPDATE se rechaza por RLS", async () => {
      const sessionId = await openSessionAs(actors.writer);

      const error = await rejection(api.query(CLOSE_SESSION(sessionId, actors.otherWriter.userId)));

      expect(error.code).toBe("42501");
      expect(error.message).toMatch(/row-level security/);
    });

    it("un movimiento no se registra a nombre de otro usuario: 42501 por la política de INSERT", async () => {
      const sessionId = await openSessionAs(actors.writer);

      const error = await rejection(
        api.query(
          `INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                           fx_rate_to_pyg, amount_pyg, concept, created_by)
           VALUES ('${TENANT_ID}', '${sessionId}', 'in', 'PYG', 1, 1, 1, 'Ajeno',
                   '${actors.otherWriter.userId}')`,
        ),
      );

      expect(error.code).toBe("42501");
      expect(error.message).toMatch(/row-level security/);
    });
  });
});

describe("dos salidas simultáneas se serializan por la sesión (WP-C22, RN-CAJ-03, trg_account_movement_guard)", () => {
  let db: TestDb;
  let a: Client;
  let b: Client;
  let pidB = 0;

  const outMovement = (sessionId: string, amount: number) =>
    `INSERT INTO app.account_movements (tenant_id, session_id, direction, currency, amount_minor,
                                     fx_rate_to_pyg, amount_pyg, concept, created_by)
     VALUES ('${TENANT_ID}', '${sessionId}', 'out', 'PYG', ${amount}, 1, ${amount},
             'Salida simultánea', '${OWNER_ID}')`;

  // La conexión `pid` está esperando un bloqueo de fila. Sin esta espera, «todavía no terminó»
  // podría ser solo que no empezó.
  async function waitUntilBlocked(pid: number): Promise<void> {
    const deadline = Date.now() + WAIT_MS;
    for (;;) {
      const { rowCount } = await db.client.query(
        `SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock'`,
        [pid],
      );
      if (rowCount === 1) return;
      if (Date.now() > deadline) {
        throw new Error(`la conexión ${pid} no quedó esperando el bloqueo de la sesión`);
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  beforeAll(async () => {
    db = await startTestDb();
    await runSmokeBusinessFlow(db.client);
    const uri = db.container.getConnectionUri();
    a = new Client({ connectionString: uri });
    b = new Client({ connectionString: uri });
    await a.connect();
    await b.connect();
    pidB = (await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
  }, 120_000);

  afterEach(async () => {
    await a.query("ROLLBACK").catch(() => undefined);
    await b.query("ROLLBACK").catch(() => undefined);
  });

  afterAll(async () => {
    await a?.end().catch(() => undefined);
    await b?.end().catch(() => undefined);
    await db?.stop();
  });

  it("la segunda espera a la primera, la ve al despertar y se rechaza: nunca quedan dos salidas sobre un saldo que alcanza para una", async () => {
    const opened = await a.query(
      `INSERT INTO app.cash_sessions (tenant_id, opening_pyg, opening_usd_minor, opening_note, opened_by)
       VALUES ('${TENANT_ID}', 100000, 0, 'Fondo', '${OWNER_ID}') RETURNING id`,
    );
    const sessionId = opened.rows[0].id as string;

    await a.query("BEGIN");
    await a.query(outMovement(sessionId, 100000));
    await b.query("BEGIN");
    const second = b.query(outMovement(sessionId, 100000)).then(
      () => ({ ok: true as const }),
      (error: { code?: string; message: string }) => ({ ok: false as const, error }),
    );
    // Con el guarda sin `FOR UPDATE` la segunda no esperaría: leería el fondo sin ver la salida de
    // la primera, que no confirmó, y entrarían las dos.
    await waitUntilBlocked(pidB);
    await a.query("COMMIT");

    const settled = await second;
    expect(settled.ok).toBe(false);
    if (!settled.ok) {
      expect(settled.error.code).toBe("23514");
      expect(settled.error.message).toMatch(/deja negativo/);
    }
    await b.query("ROLLBACK");
    const { rows } = await db.client.query(
      `SELECT count(*)::int AS n, COALESCE(sum(amount_minor), 0)::bigint AS total
         FROM app.account_movements WHERE session_id = $1 AND kind = 'regular'`,
      [sessionId],
    );
    expect(rows[0]).toEqual({ n: 1, total: "100000" });

    await db.client.query(
      `UPDATE app.cash_sessions
          SET status = 'closed', closed_at = now(), closed_by = '${OWNER_ID}',
              expected_pyg = 0, expected_usd_minor = 0, counted_pyg = 0, counted_usd_minor = 0
        WHERE id = $1`,
      [sessionId],
    );
  });
});

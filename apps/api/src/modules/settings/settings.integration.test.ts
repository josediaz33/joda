import { PrismaClient } from "@joda/db";
import { findMissingReadPermissions, type Clock } from "@joda/domain";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import type { FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFakeStaffAuthProvider } from "../../adapters/staffAuth/fakeStaffAuthProvider.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { buildTestServer } from "../../trpc/testCsrf.js";
import type { AuthServiceDeps } from "../auth/service.js";

// WP-C24 · administración de usuarios y roles (RF-SEG-03, RF-SEG-06) contra Postgres y Redis reales,
// por HTTP como el admin. Cada escenario arma su propio tenant (con los roles de sistema de
// `seed_roles`) para no depender del orden de los `it()`.

const PASSWORD = "correcta";
const MFA_KEY = Buffer.from("0".repeat(64), "hex");
const PLACEHOLDER_MFA_SECRET = "placeholder-nunca-se-descifra-en-este-test";
const credentials = new Map<string, { password: string; authSubject: string }>();

function createManualClock(initial: Date): Clock {
  return { now: () => initial };
}

function toRequestCookie(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!raw) throw new Error("se esperaba un header Set-Cookie en la respuesta");
  const separator = raw.indexOf(";");
  return separator === -1 ? raw : raw.slice(0, separator);
}

describe("WP-C24 · usuarios y roles del personal (RF-SEG-03, RF-SEG-06)", () => {
  let testDb: TestDb;
  let redisContainer: StartedRedisContainer;
  let db: PrismaClient;
  let redis: Redis;
  let app: FastifyInstance;
  let tenantCounter = 0;

  interface Tenant {
    readonly id: string;
    readonly roles: Readonly<Record<"owner" | "manager" | "vendedor" | "deposito", string>>;
  }

  async function createTenant(): Promise<Tenant> {
    tenantCounter += 1;
    const id = `c2400000-0000-4000-a000-${String(tenantCounter).padStart(12, "0")}`;
    await testDb.superuserClient.query(
      `INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'C24 SA', 'C24')`,
      [id, `c24-${tenantCounter}`],
    );
    await testDb.superuserClient.query(`SELECT app.seed_roles($1)`, [id]);
    const rows = await testDb.superuserClient.query<{ code: string; id: string }>(
      `SELECT code, id FROM app.roles WHERE tenant_id = $1`,
      [id],
    );
    const roles = Object.fromEntries(rows.rows.map((row) => [row.code, row.id]));
    return { id, roles: roles as Tenant["roles"] };
  }

  /** Un usuario activo con el segundo factor inscripto, y opcionalmente un rol de sistema. */
  async function createUser(tenant: Tenant, name: string, roleId: string | null) {
    const email = `${name}-${tenant.id.slice(-4)}@joda.test`;
    const authSubject = `auth|${name}-${tenant.id}`;
    const rows = await testDb.superuserClient.query<{ id: string }>(
      `INSERT INTO app.staff_users
         (tenant_id, auth_subject, email, full_name, is_active, mfa_enrolled, mfa_secret_encrypted)
       VALUES ($1, $2, $3, $4, true, true, $5) RETURNING id`,
      [tenant.id, authSubject, email, name, PLACEHOLDER_MFA_SECRET],
    );
    const id = rows.rows[0]!.id;
    if (roleId) {
      await testDb.superuserClient.query(
        `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)`,
        [tenant.id, id, roleId],
      );
    }
    credentials.set(email, { password: PASSWORD, authSubject });
    return { id, email };
  }

  /** Un rol personalizado escrito por el superusuario: sin pasar por la validación de pares. */
  async function createRawRole(tenant: Tenant, code: string, permissions: readonly string[]) {
    const rows = await testDb.superuserClient.query<{ id: string }>(
      `INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, $2, $2) RETURNING id`,
      [tenant.id, code],
    );
    const id = rows.rows[0]!.id;
    for (const code of permissions) {
      await testDb.superuserClient.query(
        `INSERT INTO app.role_permissions (tenant_id, role_id, permission_code) VALUES ($1, $2, $3)`,
        [tenant.id, id, code],
      );
    }
    return id;
  }

  /** Login real y el segundo factor satisfecho directo en la base (como permission.integration.test.ts). */
  async function login(email: string): Promise<string> {
    const response = await app.inject({
      method: "POST",
      url: "/trpc/auth.session.login",
      payload: { email, password: PASSWORD },
    });
    const cookie = toRequestCookie(response.headers["set-cookie"]);
    await testDb.superuserClient.query(
      `UPDATE app.staff_sessions SET mfa_verified_at = now()
        WHERE id = (SELECT s.id FROM app.staff_sessions s JOIN app.staff_users u ON u.id = s.staff_user_id
                     WHERE u.email = $1 AND s.revoked_at IS NULL ORDER BY s.created_at DESC LIMIT 1)`,
      [email],
    );
    // El caché de sesión guardó `pending_verification` antes del UPDATE: se fuerza el camino lento.
    await redis.flushall();
    return cookie;
  }

  function query(path: string, cookie: string, input?: unknown) {
    const suffix = input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`;
    return app.inject({ method: "GET", url: `/trpc/${path}${suffix}`, headers: { cookie } });
  }

  function mutate(path: string, cookie: string, input: unknown) {
    return app.inject({
      method: "POST",
      url: `/trpc/${path}`,
      payload: input as object,
      headers: { cookie },
    });
  }

  /** Espera a que alguna conexión quede detenida en el candado del último dueño. */
  async function waitForAdvisoryLockWaiter() {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const rows = await testDb.superuserClient.query(
        `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`,
      );
      if (rows.rowCount !== 0) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("la petición nunca llegó al candado del último dueño");
  }

  beforeAll(async () => {
    testDb = await startTestDb();
    db = new PrismaClient({ datasourceUrl: jodaApiConnectionUrl(testDb.container) });
    redisContainer = await new RedisContainer("redis:7").start();
  }, 120_000);

  afterAll(async () => {
    await db.$disconnect();
    await testDb.stop();
    await redisContainer.stop();
  });

  beforeEach(() => {
    redis = new Redis(redisContainer.getConnectionUrl());
    const authDeps: AuthServiceDeps = {
      db,
      redis,
      authProvider: createFakeStaffAuthProvider(credentials),
      clock: createManualClock(new Date("2099-01-01T12:00:00.000Z")),
      mfaEncryptionKey: MFA_KEY,
    };
    app = buildTestServer(authDeps, "0".repeat(32));
  });

  afterEach(async () => {
    await app.close();
    await redis.flushall();
    redis.disconnect();
  });

  describe("docs/security-spec.md §3.1 · asignar una escritura exige la lectura de su par", () => {
    it("crear un rol con `market.supplier:write` solo falla y no crea nada", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const cookie = await login(owner.email);

      const response = await mutate("settings.role.create", cookie, {
        code: "compras_sin_lectura",
        name: "Compras sin lectura",
        permissions: ["market.supplier:write"],
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.data.appCode).toBe("VALIDATION_PERMISSION_PAIR");
      expect(response.json().error.data.details).toEqual({
        missing: [{ write: "market.supplier:write", read: "market.supplier:read" }],
      });
      const rows = await testDb.superuserClient.query(
        `SELECT 1 FROM app.roles WHERE tenant_id = $1 AND code = 'compras_sin_lectura'`,
        [tenant.id],
      );
      expect(rows.rowCount).toBe(0);
    });

    it("editar un rol para dejarle la escritura de órdenes sin leer el stock falla (el par de B11f)", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const roleId = await createRawRole(tenant, "compras", ["market.purchase_order:read"]);
      const cookie = await login(owner.email);

      const response = await mutate("settings.role.update", cookie, {
        id: roleId,
        name: "Compras",
        permissions: ["market.purchase_order:read", "market.purchase_order:write"],
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.data.details).toEqual({
        missing: [{ write: "market.purchase_order:write", read: "inventory.stock:read" }],
      });
    });

    it("con el par completo, y con las dos excepciones registradas, el rol se crea", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const cookie = await login(owner.email);

      const response = await mutate("settings.role.create", cookie, {
        code: "mostrador_deposito",
        name: "Mostrador y depósito",
        permissions: [
          "sales.order:write",
          "market.purchase_order:receive",
          "inventory.stock:read",
          "market.supplier:write",
          "market.supplier:read",
        ],
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().result.data.permissions).toEqual([
        "inventory.stock:read",
        "market.purchase_order:receive",
        "market.supplier:read",
        "market.supplier:write",
        "sales.order:write",
      ]);
    });

    it("los cuatro roles sembrados cumplen la misma tabla de pares que la administración exige (invariantes 94 y 129)", async () => {
      const tenant = await createTenant();
      const rows = await testDb.superuserClient.query<{ code: string; perms: string[] }>(
        `SELECT r.code, array_agg(rp.permission_code) AS perms
           FROM app.roles r JOIN app.role_permissions rp ON rp.role_id = r.id
          WHERE r.tenant_id = $1 GROUP BY r.code ORDER BY r.code`,
        [tenant.id],
      );
      const missing = Object.fromEntries(
        rows.rows.map((row) => [row.code, findMissingReadPermissions(row.perms)]),
      );

      expect(missing).toEqual({ deposito: [], manager: [], owner: [], vendedor: [] });
    });
  });

  describe("docs/security-spec.md §3.1 · el 42501 de escribir sin leer se traduce (antes era un 500)", () => {
    it("un rol armado por fuera de la API con `market.supplier:write` sin su lectura recibe 403 con un mensaje", async () => {
      const tenant = await createTenant();
      const roleId = await createRawRole(tenant, "solo_escribe_proveedores", [
        "market.supplier:write",
      ]);
      const user = await createUser(tenant, "escribe", roleId);
      const cookie = await login(user.email);

      const response = await mutate("market.supplier.create", cookie, {
        code: "PROV-C24",
        name: "Proveedor C24",
        defaultCurrency: "USD",
        paymentTermsDays: 30,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error.data.appCode).toBe("FORBIDDEN_INSUFFICIENT_PERMISSION");
      expect(response.json().error.message).toContain("permiso de lectura");
    });
  });

  describe("WP-B11c · los roles de sistema no se tocan desde la API (23514 y 42501 de 0033)", () => {
    it("renombrar o cambiar los permisos del rol de vendedor responde 409 con un mensaje", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const cookie = await login(owner.email);

      const response = await mutate("settings.role.update", cookie, {
        id: tenant.roles.vendedor,
        name: "Vendedor",
        permissions: [],
      });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_SYSTEM_ROLE");
    });

    it("borrar el rol de dueño responde 409 y el rol sigue", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const cookie = await login(owner.email);

      const response = await mutate("settings.role.remove", cookie, { id: tenant.roles.owner });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_SYSTEM_ROLE");
      const rows = await testDb.superuserClient.query(`SELECT 1 FROM app.roles WHERE id = $1`, [
        tenant.roles.owner,
      ]);
      expect(rows.rowCount).toBe(1);
    });
  });

  describe("WP-B11c · la regla del último dueño (0056)", () => {
    it("el único dueño no se quita a sí mismo el rol de dueño", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const cookie = await login(owner.email);

      const response = await mutate("settings.user.removeRole", cookie, {
        userId: owner.id,
        roleId: tenant.roles.owner,
      });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_LAST_OWNER");
      const rows = await testDb.superuserClient.query(
        `SELECT 1 FROM app.staff_user_roles WHERE staff_user_id = $1`,
        [owner.id],
      );
      expect(rows.rowCount).toBe(1);
    });

    it("con dos dueños, uno le quita el rol al otro; al que queda ya no se le puede quitar", async () => {
      const tenant = await createTenant();
      const ana = await createUser(tenant, "ana", tenant.roles.owner);
      const bea = await createUser(tenant, "bea", tenant.roles.owner);
      const cookie = await login(ana.email);

      const first = await mutate("settings.user.removeRole", cookie, {
        userId: bea.id,
        roleId: tenant.roles.owner,
      });
      const second = await mutate("settings.user.removeRole", cookie, {
        userId: ana.id,
        roleId: tenant.roles.owner,
      });

      expect(first.statusCode).toBe(200);
      expect(first.json().result.data.roles).toEqual([]);
      expect(second.statusCode).toBe(409);
      expect(second.json().error.data.appCode).toBe("CONFLICT_LAST_OWNER");
    });

    it("otro administrador (no dueño) no desactiva al único dueño: lo frena el tope antes que la base", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const adminRole = await createRawRole(tenant, "admin_usuarios", [
        "settings.user:read",
        "settings.user:write",
      ]);
      const admin = await createUser(tenant, "admin", adminRole);
      const cookie = await login(admin.email);

      const response = await mutate("settings.user.setActive", cookie, {
        userId: owner.id,
        isActive: false,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error.data.appCode).toBe("FORBIDDEN_OWNER_ONLY");
    });
  });

  describe("WP-B11c · la baja que pierde la carrera por el último dueño recibe un mensaje (0056)", () => {
    it("desactivar a un dueño mientras al otro se le quita el rol responde 409 CONFLICT_LAST_OWNER", async () => {
      const tenant = await createTenant();
      const actor = await createUser(tenant, "duena", tenant.roles.owner);
      const target = await createUser(tenant, "otra", tenant.roles.owner);
      const cookie = await login(actor.email);
      const other = new Client({ connectionString: testDb.connectionUri });
      await other.connect();
      await other.query("BEGIN");
      await other.query(`DELETE FROM app.staff_user_roles WHERE staff_user_id = $1`, [actor.id]);

      const pending = mutate("settings.user.setActive", cookie, {
        userId: target.id,
        isActive: false,
      }).then((response) => response);
      await waitForAdvisoryLockWaiter();
      await other.query("COMMIT");
      const response = await pending;
      await other.end();

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_LAST_OWNER");
    }, 20_000);
  });

  describe("RF-SEG-03 · el correo repetido en otro negocio no bloquea ni confunde el login", () => {
    it("otro negocio carga el correo de una persona ajena y ella sigue entrando a su cuenta", async () => {
      const victimTenant = await createTenant();
      const otherTenant = await createTenant();
      const victim = await createUser(victimTenant, "victima", victimTenant.roles.vendedor);
      const attacker = await createUser(otherTenant, "duena", otherTenant.roles.owner);
      const attackerCookie = await login(attacker.email);
      const planted = await mutate("settings.user.create", attackerCookie, {
        email: victim.email,
        fullName: "Copia",
        authSubject: `auth|copia-${otherTenant.id}`,
      });

      const response = await app.inject({
        method: "POST",
        url: "/trpc/auth.session.login",
        payload: { email: victim.email, password: PASSWORD },
      });
      const session = await testDb.superuserClient.query<{ staff_user_id: string }>(
        `SELECT staff_user_id FROM app.staff_sessions WHERE tenant_id = ANY($1::uuid[])
            AND staff_user_id <> $2`,
        [[victimTenant.id, otherTenant.id], attacker.id],
      );

      expect(planted.statusCode).toBe(200);
      expect(response.statusCode).toBe(200);
      expect(session.rows).toEqual([{ staff_user_id: victim.id }]);
    });

    it("si ninguna fila con ese correo es la identidad que verificó el proveedor, no entra", async () => {
      const first = await createTenant();
      const second = await createTenant();
      const email = `nadie-${first.id.slice(-4)}@joda.test`;
      for (const tenant of [first, second]) {
        await testDb.superuserClient.query(
          `INSERT INTO app.staff_users (tenant_id, auth_subject, email, full_name)
           VALUES ($1, $2, $3, 'Otra identidad')`,
          [tenant.id, `auth|ajena-${tenant.id}`, email],
        );
      }
      credentials.set(email, { password: PASSWORD, authSubject: "auth|ninguna-fila" });

      const response = await app.inject({
        method: "POST",
        url: "/trpc/auth.session.login",
        payload: { email, password: PASSWORD },
      });

      expect(response.statusCode).toBe(401);
    });
  });

  describe("RF-SEG-06 · revocar tiene efecto en la petición siguiente, sin esperar el TTL de 60 s", () => {
    it("quitarle el rol a un vendedor le corta el acceso enseguida", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const seller = await createUser(tenant, "vende", tenant.roles.vendedor);
      const sellerCookie = await login(seller.email);
      const ownerCookie = await login(owner.email);
      const before = await query("catalog.product.list", sellerCookie, { limit: 1 });

      const removed = await mutate("settings.user.removeRole", ownerCookie, {
        userId: seller.id,
        roleId: tenant.roles.vendedor,
      });
      const after = await query("catalog.product.list", sellerCookie, { limit: 1 });

      expect(before.statusCode).toBe(200);
      expect(removed.statusCode).toBe(200);
      expect(after.statusCode).toBe(404);
    });

    it("sacarle un permiso a un rol personalizado se nota enseguida en quien lo tiene", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const roleId = await createRawRole(tenant, "catalogo", ["catalog.product:read"]);
      const user = await createUser(tenant, "cata", roleId);
      const userCookie = await login(user.email);
      const ownerCookie = await login(owner.email);
      const before = await query("catalog.product.list", userCookie, { limit: 1 });

      const updated = await mutate("settings.role.update", ownerCookie, {
        id: roleId,
        name: "Catálogo",
        permissions: [],
      });
      const after = await query("catalog.product.list", userCookie, { limit: 1 });

      expect(before.statusCode).toBe(200);
      expect(updated.statusCode).toBe(200);
      expect(after.statusCode).toBe(404);
    });

    it("desactivar a un usuario revoca sus sesiones: la siguiente petición ya no tiene sesión", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const seller = await createUser(tenant, "vende", tenant.roles.vendedor);
      const sellerCookie = await login(seller.email);
      const ownerCookie = await login(owner.email);
      const before = await query("auth.session.current", sellerCookie);

      const response = await mutate("settings.user.setActive", ownerCookie, {
        userId: seller.id,
        isActive: false,
      });
      const after = await query("catalog.product.list", sellerCookie, { limit: 1 });
      const sessions = await testDb.superuserClient.query<{ revoked_reason: string | null }>(
        `SELECT revoked_reason FROM app.staff_sessions WHERE staff_user_id = $1`,
        [seller.id],
      );

      expect(before.json().result.data.profile.mfaStatus).toBe("satisfied");
      expect(response.statusCode).toBe(200);
      expect(response.json().result.data.isActive).toBe(false);
      expect(after.statusCode).toBe(404);
      expect(sessions.rows).toEqual([{ revoked_reason: "user_deactivated" }]);
    });

    it("un usuario desactivado no vuelve a entrar", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const seller = await createUser(tenant, "vende", tenant.roles.vendedor);
      const ownerCookie = await login(owner.email);
      await mutate("settings.user.setActive", ownerCookie, { userId: seller.id, isActive: false });

      const response = await app.inject({
        method: "POST",
        url: "/trpc/auth.session.login",
        payload: { email: seller.email, password: PASSWORD },
      });

      expect(response.statusCode).toBe(401);
    });
  });

  describe("decisiones provisionales de WP-C24 (docs/decisiones/WP-C24.md)", () => {
    it("nadie se desactiva a sí mismo", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      await createUser(tenant, "otra", tenant.roles.owner);
      const cookie = await login(owner.email);

      const response = await mutate("settings.user.setActive", cookie, {
        userId: owner.id,
        isActive: false,
      });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_SELF_DEACTIVATION");
    });

    it("el encargado lee usuarios pero no los administra (403); el vendedor ni los ve (404)", async () => {
      const tenant = await createTenant();
      const manager = await createUser(tenant, "enca", tenant.roles.manager);
      const seller = await createUser(tenant, "vende", tenant.roles.vendedor);
      const managerCookie = await login(manager.email);
      const sellerCookie = await login(seller.email);

      const list = await query("settings.user.list", managerCookie, {});
      const create = await mutate("settings.user.create", managerCookie, {
        email: "nuevo@joda.test",
        fullName: "Nuevo",
        authSubject: "auth|nuevo",
      });
      const sellerList = await query("settings.user.list", sellerCookie, {});

      expect(list.statusCode).toBe(200);
      expect(create.statusCode).toBe(403);
      expect(sellerList.statusCode).toBe(404);
    });
  });

  describe("RF-SEG-03 · alta, asignación y aislamiento entre tenants", () => {
    it("el dueño da de alta a una persona, le asigna un rol y la ve en el listado", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const cookie = await login(owner.email);

      const created = await mutate("settings.user.create", cookie, {
        email: "cajera@joda.test",
        fullName: "Cajera Nueva",
        authSubject: `auth|cajera-${tenant.id}`,
      });
      const assigned = await mutate("settings.user.assignRole", cookie, {
        userId: created.json().result.data.id,
        roleId: tenant.roles.vendedor,
      });
      const list = await query("settings.user.list", cookie, {});

      expect(created.statusCode).toBe(200);
      expect(created.json().result.data).toMatchObject({
        isActive: true,
        mfaEnrolled: false,
        roles: [],
      });
      expect(assigned.json().result.data.roles).toEqual([
        { id: tenant.roles.vendedor, code: "vendedor", name: expect.any(String), isSystem: true },
      ]);
      expect(
        list
          .json()
          .result.data.items.map((user: { email: string }) => user.email)
          .sort(),
      ).toEqual(["cajera@joda.test", owner.email].sort());
    });

    it("un rol de otro tenant no se asigna: 404, como si no existiera", async () => {
      const tenant = await createTenant();
      const other = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const cookie = await login(owner.email);

      const response = await mutate("settings.user.assignRole", cookie, {
        userId: owner.id,
        roleId: other.roles.owner,
      });

      expect(response.statusCode).toBe(404);
    });

    it("un correo repetido responde 409 con un mensaje", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const cookie = await login(owner.email);

      const response = await mutate("settings.user.create", cookie, {
        email: owner.email,
        fullName: "Duplicada",
        authSubject: `auth|dup-${tenant.id}`,
      });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_DUPLICATE_USER");
    });
  });

  describe("RF-SEG-03 · el tope de lo que se concede (docs/decisiones/WP-C24.md): `settings.user:write` no es ser dueño", () => {
    /** Un encargado delegado: administra usuarios (`settings.user:write`) pero no es dueño. */
    async function setupDelegate() {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const roleId = await createRawRole(tenant, "admin_usuarios", [
        "settings.user:read",
        "settings.user:write",
      ]);
      const delegate = await createUser(tenant, "delegado", roleId);
      return { tenant, owner, delegate, delegateRoleId: roleId };
    }

    it("un delegado no se asigna el rol de dueño", async () => {
      const { tenant, delegate } = await setupDelegate();
      const cookie = await login(delegate.email);

      const response = await mutate("settings.user.assignRole", cookie, {
        userId: delegate.id,
        roleId: tenant.roles.owner,
      });
      const owners = await testDb.superuserClient.query(
        `SELECT 1 FROM app.staff_user_roles WHERE staff_user_id = $1 AND role_id = $2`,
        [delegate.id, tenant.roles.owner],
      );

      expect(response.statusCode).toBe(403);
      expect(response.json().error.data.appCode).toBe("FORBIDDEN_OWNER_ONLY");
      expect(owners.rowCount).toBe(0);
    });

    it("un delegado no arma un rol con los 31 permisos del catálogo para dárselo", async () => {
      const { tenant, delegate } = await setupDelegate();
      const cookie = await login(delegate.email);
      const catalog = await query("settings.permission.list", cookie);
      const everything = catalog
        .json()
        .result.data.items.map((item: { code: string }) => item.code) as string[];

      const response = await mutate("settings.role.create", cookie, {
        code: "casi_dueno",
        name: "Casi dueño",
        permissions: everything,
      });
      const created = await testDb.superuserClient.query(
        `SELECT 1 FROM app.roles WHERE tenant_id = $1 AND code = 'casi_dueno'`,
        [tenant.id],
      );

      expect(everything.length).toBeGreaterThanOrEqual(31);
      expect(response.statusCode).toBe(403);
      expect(response.json().error.data.appCode).toBe("FORBIDDEN_PERMISSION_ESCALATION");
      expect(created.rowCount).toBe(0);
    });

    it("un delegado crea un rol que solo tiene lo que él ya tiene", async () => {
      const { delegate } = await setupDelegate();
      const cookie = await login(delegate.email);

      const response = await mutate("settings.role.create", cookie, {
        code: "solo_ver_usuarios",
        name: "Solo ver usuarios",
        permissions: ["settings.user:read"],
      });

      expect(response.statusCode).toBe(200);
    });

    it("un delegado no agrega a un rol un permiso que no tiene, aunque el dueño sí puede", async () => {
      const { tenant, owner, delegate } = await setupDelegate();
      const roleId = await createRawRole(tenant, "catalogo", ["catalog.product:read"]);
      const delegateCookie = await login(delegate.email);
      const ownerCookie = await login(owner.email);
      const input = {
        id: roleId,
        name: "Catálogo",
        permissions: ["catalog.product:read", "catalog.product:publish"],
      };

      const refused = await mutate("settings.role.update", delegateCookie, input);
      const allowed = await mutate("settings.role.update", ownerCookie, input);

      expect(refused.statusCode).toBe(403);
      expect(refused.json().error.data.appCode).toBe("FORBIDDEN_PERMISSION_ESCALATION");
      expect(allowed.statusCode).toBe(200);
    });

    it("un delegado no le asigna a nadie un rol con permisos que él no tiene", async () => {
      const { tenant, delegate } = await setupDelegate();
      const seller = await createUser(tenant, "vende", null);
      const cookie = await login(delegate.email);

      const response = await mutate("settings.user.assignRole", cookie, {
        userId: seller.id,
        roleId: tenant.roles.vendedor,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error.data.appCode).toBe("FORBIDDEN_PERMISSION_ESCALATION");
    });

    it("un delegado no quita el rol ni desactiva a un dueño; el dueño sí", async () => {
      const { tenant, owner, delegate } = await setupDelegate();
      const other = await createUser(tenant, "otro", tenant.roles.owner);
      const delegateCookie = await login(delegate.email);
      const ownerCookie = await login(owner.email);

      const removeRole = await mutate("settings.user.removeRole", delegateCookie, {
        userId: other.id,
        roleId: tenant.roles.owner,
      });
      const deactivate = await mutate("settings.user.setActive", delegateCookie, {
        userId: other.id,
        isActive: false,
      });
      const byOwner = await mutate("settings.user.setActive", ownerCookie, {
        userId: other.id,
        isActive: false,
      });

      expect(removeRole.json().error.data.appCode).toBe("FORBIDDEN_OWNER_ONLY");
      expect(deactivate.json().error.data.appCode).toBe("FORBIDDEN_OWNER_ONLY");
      expect(byOwner.statusCode).toBe(200);
    });

    it("un delegado no reactiva a un encargado: le devolvería permisos que él no tiene", async () => {
      const { tenant, owner, delegate } = await setupDelegate();
      const manager = await createUser(tenant, "enca", tenant.roles.manager);
      const delegateCookie = await login(delegate.email);
      const ownerCookie = await login(owner.email);
      await mutate("settings.user.setActive", ownerCookie, { userId: manager.id, isActive: false });
      const permissions = await testDb.superuserClient.query(
        `SELECT 1 FROM app.role_permissions WHERE role_id = $1`,
        [tenant.roles.manager],
      );

      const refused = await mutate("settings.user.setActive", delegateCookie, {
        userId: manager.id,
        isActive: true,
      });
      const stillInactive = await testDb.superuserClient.query<{ is_active: boolean }>(
        `SELECT is_active FROM app.staff_users WHERE id = $1`,
        [manager.id],
      );
      const allowed = await mutate("settings.user.setActive", ownerCookie, {
        userId: manager.id,
        isActive: true,
      });

      expect(permissions.rowCount).toBeGreaterThanOrEqual(29);
      expect(refused.statusCode).toBe(403);
      expect(refused.json().error.data.appCode).toBe("FORBIDDEN_PERMISSION_ESCALATION");
      expect(stillInactive.rows).toEqual([{ is_active: false }]);
      expect(allowed.statusCode).toBe(200);
    });

    it("un delegado no le asigna a un dueño ni siquiera un rol cuyos permisos sí tiene", async () => {
      const { tenant, owner, delegate } = await setupDelegate();
      const roleId = await createRawRole(tenant, "solo_ver", ["settings.user:read"]);
      const cookie = await login(delegate.email);

      const response = await mutate("settings.user.assignRole", cookie, {
        userId: owner.id,
        roleId,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error.data.appCode).toBe("FORBIDDEN_OWNER_ONLY");
    });

    it("un delegado no le quita a un dueño un rol que no es el de dueño", async () => {
      const { tenant, owner, delegate } = await setupDelegate();
      const roleId = await createRawRole(tenant, "solo_ver", ["settings.user:read"]);
      await testDb.superuserClient.query(
        `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)`,
        [tenant.id, owner.id, roleId],
      );
      const cookie = await login(delegate.email);

      const response = await mutate("settings.user.removeRole", cookie, {
        userId: owner.id,
        roleId,
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error.data.appCode).toBe("FORBIDDEN_OWNER_ONLY");
    });

    it("el dueño asigna el rol de dueño a otra persona", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const other = await createUser(tenant, "otra", null);
      const cookie = await login(owner.email);

      const response = await mutate("settings.user.assignRole", cookie, {
        userId: other.id,
        roleId: tenant.roles.owner,
      });

      expect(response.statusCode).toBe(200);
    });

    it("sin el rol de dueño sembrado en el negocio, el rechazo lo explica", async () => {
      const tenantId = "c2400000-0000-4000-a000-0000000000ff";
      await testDb.superuserClient.query(
        `INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, 'c24-sin-dueno', 'C24', 'C24')`,
        [tenantId],
      );
      const tenant: Tenant = { id: tenantId, roles: {} as Tenant["roles"] };
      const roleId = await createRawRole(tenant, "admin_usuarios", [
        "settings.user:read",
        "settings.user:write",
      ]);
      const admin = await createUser(tenant, "admin", roleId);
      const target = await createUser(tenant, "objetivo", null);
      const cookie = await login(admin.email);

      const response = await mutate("settings.user.setActive", cookie, {
        userId: target.id,
        isActive: false,
      });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_OWNER_ROLE_MISSING");
    });
  });

  describe("RF-SEG-06 · el caché de permisos se borra con cada cambio de roles", () => {
    const permissionKey = (userId: string) => `staff-permissions:${userId}`;

    it("borrar un rol personalizado le corta el acceso a quien lo tenía, enseguida", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const roleId = await createRawRole(tenant, "catalogo", ["catalog.product:read"]);
      const user = await createUser(tenant, "cata", roleId);
      const userCookie = await login(user.email);
      const ownerCookie = await login(owner.email);
      const before = await query("catalog.product.list", userCookie, { limit: 1 });

      const removed = await mutate("settings.role.remove", ownerCookie, { id: roleId });
      const cachedAfter = await redis.get(permissionKey(user.id));
      const after = await query("catalog.product.list", userCookie, { limit: 1 });

      expect(before.statusCode).toBe(200);
      expect(removed.statusCode).toBe(200);
      expect(cachedAfter).toBeNull();
      expect(after.statusCode).toBe(404);
    });

    it("asignar un rol también borra el caché: el permiso nuevo se ve en la petición siguiente", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const roleId = await createRawRole(tenant, "catalogo", ["catalog.product:read"]);
      const user = await createUser(tenant, "cata", tenant.roles.vendedor);
      const userCookie = await login(user.email);
      const ownerCookie = await login(owner.email);
      await query("auth.session.current", userCookie);
      const cachedBefore = await redis.get(permissionKey(user.id));

      const assigned = await mutate("settings.user.assignRole", ownerCookie, {
        userId: user.id,
        roleId,
      });
      const cachedAfter = await redis.get(permissionKey(user.id));

      expect(cachedBefore).not.toBeNull();
      expect(assigned.statusCode).toBe(200);
      expect(cachedAfter).toBeNull();
    });
  });

  describe("RF-SEG-06 · una baja que no terminó de limpiar los cachés se repara", () => {
    it("repetir la baja borra el caché de las sesiones que la primera ya revocó en la base", async () => {
      const tenant = await createTenant();
      const owner = await createUser(tenant, "duena", tenant.roles.owner);
      const seller = await createUser(tenant, "vende", tenant.roles.vendedor);
      const sellerCookie = await login(seller.email);
      const ownerCookie = await login(owner.email);
      await query("auth.session.current", sellerCookie);
      // La primera baja confirmó en la base (usuario inactivo y sesiones revocadas) y falló al
      // borrar Redis: la sesión y los permisos siguen cacheados.
      const revoked = await testDb.superuserClient.query<{ id: string }>(
        `UPDATE app.staff_sessions SET revoked_at = now(), revoked_reason = 'user_deactivated'
          WHERE staff_user_id = $1 RETURNING id`,
        [seller.id],
      );
      await testDb.superuserClient.query(
        `UPDATE app.staff_users SET is_active = false WHERE id = $1`,
        [seller.id],
      );
      const sessionKey = `staff-session:${revoked.rows[0]!.id}`;
      const cachedBefore = await redis.get(sessionKey);

      const retry = await mutate("settings.user.setActive", ownerCookie, {
        userId: seller.id,
        isActive: false,
      });
      const cachedAfter = await redis.get(sessionKey);
      const after = await query("catalog.product.list", sellerCookie, { limit: 1 });

      expect(cachedBefore).not.toBeNull();
      expect(retry.statusCode).toBe(200);
      expect(cachedAfter).toBeNull();
      expect(after.statusCode).toBe(404);
    });

    it("sin ningún borrado de Redis, la sesión cacheada deja de valer apenas vence el caché de permisos (60 s)", async () => {
      const tenant = await createTenant();
      const seller = await createUser(tenant, "vende", tenant.roles.vendedor);
      const cookie = await login(seller.email);
      const before = await query("catalog.product.list", cookie, { limit: 1 });
      // Una baja hecha por fuera de la API: la base cambia, los cachés de Redis quedan como estaban.
      await testDb.superuserClient.query(
        `UPDATE app.staff_sessions SET revoked_at = now(), revoked_reason = 'user_deactivated'
          WHERE staff_user_id = $1`,
        [seller.id],
      );
      await testDb.superuserClient.query(
        `UPDATE app.staff_users SET is_active = false WHERE id = $1`,
        [seller.id],
      );

      const withinTtl = await query("catalog.product.list", cookie, { limit: 1 });
      await redis.del(`staff-permissions:${seller.id}`); // lo que hace el vencimiento del TTL de 60 s
      const afterTtl = await query("catalog.product.list", cookie, { limit: 1 });
      const sessionStillCached = (await redis.keys("staff-session:*")).length;

      expect(before.statusCode).toBe(200);
      expect(withinTtl.statusCode).toBe(200);
      expect(afterTtl.statusCode).toBe(404);
      expect(sessionStillCached).toBe(0);
    });
  });
});

import { PrismaClient } from "@joda/db";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import type { FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFakeStaffAuthProvider } from "../../adapters/staffAuth/fakeStaffAuthProvider.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { buildServer } from "../../index.js";
import { STAFF_SESSION_COOKIE } from "./cookie.js";
import { CSRF_COOKIE, CSRF_HEADER, TRPC_ROUTE } from "./csrf.js";
import type { AuthServiceDeps } from "./service.js";

// Integración real (Postgres + Redis) contra `buildServer` SIN el envoltorio de
// trpc/testCsrf.ts: acá el token se arma a mano para poder omitirlo o romperlo.
const TENANT_ID = "12121212-1212-4121-a121-121212121212";
const STAFF_OWNER_ID = "34343434-3434-4343-a343-343434343434";
const STAFF_EMAIL = "owner-csrf@jodaparfums.com";
const STAFF_PASSWORD = "correcta";
const TOKEN = "token_csrf_de_la_prueba_".padEnd(43, "a");
const OTHER_TOKEN = "otro_token_csrf_distinto".padEnd(43, "b");

function setCookies(header: string | string[] | undefined): string[] {
  if (header === undefined) return [];
  return Array.isArray(header) ? header : [header];
}

function findSetCookie(header: string | string[] | undefined, name: string): string | undefined {
  return setCookies(header).find((value) => value.startsWith(`${name}=`));
}

function toRequestCookie(setCookie: string): string {
  const separator = setCookie.indexOf(";");
  return separator === -1 ? setCookie : setCookie.slice(0, separator);
}

describe("docs/security-spec.md §5 · CSRF de doble envío en las mutaciones del admin (WP-C26)", () => {
  let testDb: TestDb;
  let redisContainer: StartedRedisContainer;
  let db: PrismaClient;
  let redis: Redis;
  let app: FastifyInstance;

  beforeAll(async () => {
    testDb = await startTestDb();
    await testDb.superuserClient.query(
      `INSERT INTO app.tenants (id, slug, legal_name, trade_name)
       VALUES ($1, 'joda-c26', 'JODA Parfums SRL', 'JODA Parfums')`,
      [TENANT_ID],
    );
    await testDb.superuserClient.query(`SELECT app.seed_roles($1)`, [TENANT_ID]);
    await testDb.superuserClient.query(
      `INSERT INTO app.staff_users
         (id, tenant_id, auth_subject, email, full_name, is_active, mfa_enrolled, mfa_secret_encrypted)
       VALUES ($1, $2, 'auth|owner-c26', $3, 'Test Owner', true, true, 'nunca-se-descifra')`,
      [STAFF_OWNER_ID, TENANT_ID, STAFF_EMAIL],
    );
    await testDb.superuserClient.query(
      `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id)
       SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = 'owner'`,
      [TENANT_ID, STAFF_OWNER_ID],
    );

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
      authProvider: createFakeStaffAuthProvider(
        new Map([[STAFF_EMAIL, { password: STAFF_PASSWORD, authSubject: "auth|owner-c26" }]]),
      ),
      clock: { now: () => new Date("2026-01-01T12:00:00.000Z") },
      mfaEncryptionKey: Buffer.from("3".repeat(64), "hex"),
    };
    app = buildServer(authDeps, "0".repeat(32));
  });

  afterEach(async () => {
    await app.close();
    await redis.flushall();
    redis.disconnect();
  });

  function login(headers: Record<string, string>) {
    return app.inject({
      method: "POST",
      url: "/trpc/auth.session.login",
      headers,
      payload: { email: STAFF_EMAIL, password: STAFF_PASSWORD },
    });
  }

  /** Sesión con el segundo factor satisfecho, obtenida con el token correcto. */
  async function signedInCookie(): Promise<string> {
    const response = await login({ cookie: `${CSRF_COOKIE}=${TOKEN}`, [CSRF_HEADER]: TOKEN });
    expect(response.statusCode).toBe(200);
    const session = findSetCookie(response.headers["set-cookie"], STAFF_SESSION_COOKIE);
    if (!session) throw new Error("se esperaba la cookie de sesión");
    await testDb.superuserClient.query(
      `UPDATE app.staff_sessions SET mfa_verified_at = now()
       WHERE staff_user_id = $1 AND revoked_at IS NULL`,
      [STAFF_OWNER_ID],
    );
    await redis.flushall();
    return toRequestCookie(session);
  }

  async function categoryCount(slug: string): Promise<number> {
    const result = await testDb.superuserClient.query(
      `SELECT count(*)::int AS n FROM app.categories WHERE tenant_id = $1 AND slug = $2`,
      [TENANT_ID, slug],
    );
    return result.rows[0].n;
  }

  it("una lectura sin token pasa y deja la cookie __Host-joda_csrf: Secure, SameSite=Strict, Path=/, legible por el admin", async () => {
    const response = await app.inject({ method: "GET", url: "/trpc/auth.session.current" });

    expect(response.statusCode).not.toBe(403);
    const csrf = findSetCookie(response.headers["set-cookie"], CSRF_COOKIE);
    expect(csrf).toBeDefined();
    expect(csrf).toMatch(new RegExp(`^${CSRF_COOKIE}=[A-Za-z0-9_-]{43};`));
    expect(csrf).toContain("Secure");
    expect(csrf).toContain("SameSite=Strict");
    expect(csrf).toContain("Path=/");
    expect(csrf).not.toContain("HttpOnly");
    expect(csrf).not.toContain("Domain=");
  });

  it("con la cookie ya presente no se emite otra", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/trpc/auth.session.current",
      headers: { cookie: `${CSRF_COOKIE}=${TOKEN}` },
    });
    expect(findSetCookie(response.headers["set-cookie"], CSRF_COOKIE)).toBeUndefined();
  });

  it("login sin token: 403 FORBIDDEN_CSRF, sin sesión, y el rechazo ya trae la cookie para reintentar", async () => {
    const response = await login({});

    expect(response.statusCode).toBe(403);
    expect(response.json().error.data.appCode).toBe("FORBIDDEN_CSRF");
    expect(findSetCookie(response.headers["set-cookie"], STAFF_SESSION_COOKIE)).toBeUndefined();
    expect(findSetCookie(response.headers["set-cookie"], CSRF_COOKIE)).toBeDefined();
  });

  it("login con cookie y cabecera distintas: 403", async () => {
    const response = await login({ cookie: `${CSRF_COOKIE}=${TOKEN}`, [CSRF_HEADER]: OTHER_TOKEN });

    expect(response.statusCode).toBe(403);
    expect(response.json().error.data.appCode).toBe("FORBIDDEN_CSRF");
    expect(findSetCookie(response.headers["set-cookie"], STAFF_SESSION_COOKIE)).toBeUndefined();
  });

  it("login con cabecera pero sin cookie (lo único que un sitio ajeno podría fabricar): 403", async () => {
    const response = await login({ [CSRF_HEADER]: TOKEN });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.data.appCode).toBe("FORBIDDEN_CSRF");
  });

  it("una cabecera repetida o con otra forma no vale aunque contenga el token: 403", async () => {
    for (const header of [`${TOKEN}, ${TOKEN}`, `${TOKEN} `, TOKEN.slice(0, 42)]) {
      const response = await login({ cookie: `${CSRF_COOKIE}=${TOKEN}`, [CSRF_HEADER]: header });
      expect(response.statusCode).toBe(403);
    }
  });

  it("login con cookie y cabecera iguales: 200 y la cookie de sesión conserva SameSite=Strict y HttpOnly", async () => {
    const response = await login({ cookie: `${CSRF_COOKIE}=${TOKEN}`, [CSRF_HEADER]: TOKEN });

    expect(response.statusCode).toBe(200);
    const session = findSetCookie(response.headers["set-cookie"], STAFF_SESSION_COOKIE);
    expect(session).toContain("SameSite=Strict");
    expect(session).toContain("HttpOnly");
    expect(session).toContain("Secure");
  });

  it("una mutación de negocio con sesión válida pero sin token: 403 y no escribe nada; con el token, escribe", async () => {
    const session = await signedInCookie();
    const payload = { slug: "csrf-sin-token", name: "Sin token" };

    const rejected = await app.inject({
      method: "POST",
      url: "/trpc/catalog.category.create",
      headers: { cookie: `${session}; ${CSRF_COOKIE}=${TOKEN}` },
      payload,
    });
    expect(rejected.statusCode).toBe(403);
    expect(rejected.json().error.data.appCode).toBe("FORBIDDEN_CSRF");
    expect(await categoryCount("csrf-sin-token")).toBe(0);

    const mismatched = await app.inject({
      method: "POST",
      url: "/trpc/catalog.category.create",
      headers: { cookie: `${session}; ${CSRF_COOKIE}=${TOKEN}`, [CSRF_HEADER]: OTHER_TOKEN },
      payload,
    });
    expect(mismatched.statusCode).toBe(403);
    expect(await categoryCount("csrf-sin-token")).toBe(0);

    const accepted = await app.inject({
      method: "POST",
      url: "/trpc/catalog.category.create",
      headers: { cookie: `${session}; ${CSRF_COOKIE}=${TOKEN}`, [CSRF_HEADER]: TOKEN },
      payload,
    });
    expect(accepted.statusCode).toBe(200);
    expect(await categoryCount("csrf-sin-token")).toBe(1);
  });

  it("un lote de mutaciones (httpBatchLink) sin token: 403 en cada operación, sin efectos", async () => {
    const session = await signedInCookie();

    const response = await app.inject({
      method: "POST",
      url: "/trpc/catalog.category.create,catalog.category.create?batch=1",
      headers: { cookie: `${session}; ${CSRF_COOKIE}=${TOKEN}` },
      payload: {
        0: { slug: "csrf-lote-1", name: "Lote 1" },
        1: { slug: "csrf-lote-2", name: "Lote 2" },
      },
    });

    expect(response.statusCode).toBe(403);
    const body: { error: { data: { appCode: string } } }[] = response.json();
    expect(body).toHaveLength(2);
    expect(body.map((item) => item.error.data.appCode)).toEqual([
      "FORBIDDEN_CSRF",
      "FORBIDDEN_CSRF",
    ]);
    expect(await categoryCount("csrf-lote-1")).toBe(0);
    expect(await categoryCount("csrf-lote-2")).toBe(0);
  });

  it("la subida de medios (fuera de tRPC) sin token: 403 FORBIDDEN_CSRF antes de leer el archivo", async () => {
    const session = await signedInCookie();
    const boundary = "----jodaCsrfBoundary";

    const response = await app.inject({
      method: "POST",
      url: "/media/products",
      headers: {
        cookie: `${session}; ${CSRF_COOKIE}=${TOKEN}`,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload: `--${boundary}\r\nContent-Disposition: form-data; name="productId"\r\n\r\nx\r\n--${boundary}--\r\n`,
    });

    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe("FORBIDDEN_CSRF");
  });

  it("una escritura fuera de tRPC a una ruta que no existe también se rechaza por CSRF (la red cubre rutas futuras)", async () => {
    const response = await app.inject({ method: "POST", url: "/otra/ruta", payload: {} });
    expect(response.statusCode).toBe(403);
    expect(response.json().code).toBe("FORBIDDEN_CSRF");
  });

  it("en tRPC, un procedimiento inexistente da el 404 de tRPC antes de la guarda (no es uniforme con lo existente)", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/trpc/catalog.noExiste.create",
      payload: {},
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.data.appCode).not.toBe("FORBIDDEN_CSRF");
  });

  it("la excepción del gancho es exactamente la ruta que registra tRPC", async () => {
    await app.ready();
    expect(app.hasRoute({ method: "POST", url: TRPC_ROUTE })).toBe(true);
  });

  it("un preflight CORS desde un origen ajeno no recibe permiso de origen ni de credenciales", async () => {
    const response = await app.inject({
      method: "OPTIONS",
      url: "/trpc/catalog.category.create",
      headers: {
        origin: "https://sitio-ajeno.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": `${CSRF_HEADER}, content-type`,
      },
    });
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
    expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(response.headers["access-control-allow-headers"]).toBeUndefined();
  });

  it("con sesión y token válidos, la subida de medios pasa la guarda y llega a la validación propia de la ruta", async () => {
    const session = await signedInCookie();
    const boundary = "----jodaCsrfBoundary";

    const response = await app.inject({
      method: "POST",
      url: "/media/products",
      headers: {
        cookie: `${session}; ${CSRF_COOKIE}=${TOKEN}`,
        [CSRF_HEADER]: TOKEN,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload: `--${boundary}\r\nContent-Disposition: form-data; name="productId"\r\n\r\nx\r\n--${boundary}--\r\n`,
    });

    expect(response.statusCode).not.toBe(403);
    expect(response.json().code).not.toBe("FORBIDDEN_CSRF");
  });
});

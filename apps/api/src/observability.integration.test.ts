import { Writable } from "node:stream";
import { PrismaClient } from "@joda/db";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import type { FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFakeStaffAuthProvider } from "./adapters/staffAuth/fakeStaffAuthProvider.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "./db/testDb.js";
import { buildServer } from "./index.js";
import { STAFF_SESSION_COOKIE } from "./modules/auth/cookie.js";
import { CSRF_COOKIE, CSRF_HEADER } from "./modules/auth/csrf.js";
import type { AuthServiceDeps } from "./modules/auth/service.js";
import { REQUEST_ID_HEADER } from "./requestLog.js";

// WP-C25, con el cableado real de `buildServer` (sesión, contexto, `onError` de tRPC, middleware
// que traduce errores de la base y ruta de medios) sobre Postgres y Redis reales.
const TENANT_ID = "13131313-1313-4131-a131-131313131313";
const STAFF_OWNER_ID = "35353535-3535-4535-a535-353535353535";
const STAFF_EMAIL = "owner-c25@jodaparfums.com";
const STAFF_PASSWORD = "correcta";
const TOKEN = "token_csrf_c25_".padEnd(43, "c");
const CSRF_HEADERS = { cookie: `${CSRF_COOKIE}=${TOKEN}`, [CSRF_HEADER]: TOKEN };

function captureLog() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(...String(chunk).split("\n").filter(Boolean));
      done();
    },
  });
  return {
    stream,
    text: () => lines.join("\n"),
    entries: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

describe("RNF-OBS-02 y RNF-OBS-04 · la bitácora con el cableado real (WP-C25)", () => {
  let testDb: TestDb;
  let redisContainer: StartedRedisContainer;
  let db: PrismaClient;
  let redis: Redis;
  let app: FastifyInstance;
  let log: ReturnType<typeof captureLog>;
  let sessionCookie: string;

  beforeAll(async () => {
    testDb = await startTestDb();
    await testDb.superuserClient.query(
      `INSERT INTO app.tenants (id, slug, legal_name, trade_name)
       VALUES ($1, 'joda-c25', 'JODA Parfums SRL', 'JODA Parfums')`,
      [TENANT_ID],
    );
    await testDb.superuserClient.query(`SELECT app.seed_roles($1)`, [TENANT_ID]);
    await testDb.superuserClient.query(
      `INSERT INTO app.staff_users
         (id, tenant_id, auth_subject, email, full_name, is_active, mfa_enrolled, mfa_secret_encrypted)
       VALUES ($1, $2, 'auth|owner-c25', $3, 'Test Owner', true, true, 'nunca-se-descifra')`,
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

  beforeEach(async () => {
    redis = new Redis(redisContainer.getConnectionUrl());
    const authDeps: AuthServiceDeps = {
      db,
      redis,
      authProvider: createFakeStaffAuthProvider(
        new Map([[STAFF_EMAIL, { password: STAFF_PASSWORD, authSubject: "auth|owner-c25" }]]),
      ),
      clock: { now: () => new Date("2026-01-01T12:00:00.000Z") },
      mfaEncryptionKey: Buffer.from("4".repeat(64), "hex"),
    };
    log = captureLog();
    // Sin almacenamiento de medios configurado: la subida termina en un 500 deliberado.
    app = buildServer(authDeps, "0".repeat(32), undefined, log.stream);

    const login = await app.inject({
      method: "POST",
      url: "/trpc/auth.session.login",
      headers: CSRF_HEADERS,
      payload: { email: STAFF_EMAIL, password: STAFF_PASSWORD },
    });
    const setCookies = ([] as string[]).concat(login.headers["set-cookie"] ?? []);
    const session = setCookies.find((value) => value.startsWith(`${STAFF_SESSION_COOKIE}=`));
    sessionCookie = `${session?.split(";")[0]}; ${CSRF_COOKIE}=${TOKEN}`;
    await testDb.superuserClient.query(
      `UPDATE app.staff_sessions SET mfa_verified_at = now()
       WHERE staff_user_id = $1 AND revoked_at IS NULL`,
      [STAFF_OWNER_ID],
    );
    await redis.flushall();
  });

  afterEach(async () => {
    await app.close();
    await redis.flushall();
    redis.disconnect();
  });

  it("un error de la base que sale como 500, con sesión real: el reporte lleva requestId, actor, tenant, SQLSTATE y traza; nunca el valor de la fila", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/trpc/example.ping.failWithUnmappedDbError",
      headers: { cookie: sessionCookie, [CSRF_HEADER]: TOKEN },
      payload: {},
    });
    const requestId = response.headers[REQUEST_ID_HEADER];

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({
      error: { data: { appCode: "INTERNAL", requestId } },
    });
    const entries = log.entries().filter((entry) => entry.requestId === requestId);
    const report = entries.find((entry) => entry.msg === "error no controlado");
    expect(report).toMatchObject({
      level: 50,
      actorId: STAFF_OWNER_ID,
      tenantId: TENANT_ID,
      procedure: "example.ping.failWithUnmappedDbError",
      kind: "mutation",
      err: { type: "error", code: "XX001", constraint: "customers_document_key" },
    });
    expect(String((report?.err as { stack: string }).stack)).toContain("at ");
    expect(entries.find((entry) => entry.msg === "request completed")).toMatchObject({
      actorId: STAFF_OWNER_ID,
      tenantId: TENANT_ID,
      res: { statusCode: 500 },
    });
    for (const leaked of ["4567890", "Benítez", "detail", "duplicate key"]) {
      expect(log.text()).not.toContain(leaked);
    }
  });

  it("un 500 de la subida de medios se reporta con traza y contexto, sin los campos del formulario ni el archivo", async () => {
    const jpeg = await sharp({
      create: { width: 20, height: 20, channels: 3, background: "red" },
    })
      .jpeg()
      .toBuffer();
    const boundary = "----c25";
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="productId"\r\n\r\n` +
          `77777777-7777-4777-a777-777777777701\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="altText"\r\n\r\n` +
          `texto-del-formulario-4567890\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.jpg"\r\n` +
          `Content-Type: image/jpeg\r\n\r\n`,
      ),
      jpeg,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    const response = await app.inject({
      method: "POST",
      url: "/media/products?token=secreto-4567890",
      headers: {
        cookie: sessionCookie,
        [CSRF_HEADER]: TOKEN,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    });
    const requestId = response.headers[REQUEST_ID_HEADER];

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ code: "INTERNAL", requestId });
    const report = log
      .entries()
      .find((entry) => entry.requestId === requestId && entry.route === "POST /media/products");
    expect(report).toMatchObject({
      level: 50,
      actorId: STAFF_OWNER_ID,
      tenantId: TENANT_ID,
      err: { type: "Object", code: "INTERNAL" },
    });
    expect(log.text()).not.toContain("4567890");
  });
});

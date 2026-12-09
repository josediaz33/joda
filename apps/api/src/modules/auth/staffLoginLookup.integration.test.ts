import { PrismaClient } from "@joda/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { findStaffLoginByEmail } from "./repository.js";

// WP-C24 · el correo del personal es único por tenant, no en toda la base (`UNIQUE (tenant_id,
// email)`), y el login lo busca antes de saber el tenant. Con el mismo correo en dos tenants no hay
// forma de saber a quién se está autenticando: se falla cerrado (docs/security-spec.md §4).

describe("RF-SEG-03 · el login no elige a ciegas entre dos usuarios con el mismo correo", () => {
  let testDb: TestDb;
  let db: PrismaClient;

  async function insertUser(tenantSlug: string, tenantId: string, email: string, subject: string) {
    await testDb.superuserClient.query(
      `INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'C24', 'C24')
       ON CONFLICT DO NOTHING`,
      [tenantId, tenantSlug],
    );
    await testDb.superuserClient.query(
      `INSERT INTO app.staff_users (tenant_id, auth_subject, email, full_name)
       VALUES ($1, $2, $3, 'Persona')`,
      [tenantId, subject, email],
    );
  }

  beforeAll(async () => {
    testDb = await startTestDb();
    db = new PrismaClient({ datasourceUrl: jodaApiConnectionUrl(testDb.container) });
  }, 120_000);

  afterAll(async () => {
    await db.$disconnect();
    await testDb.stop();
  });

  it("con un solo usuario con ese correo, lo encuentra", async () => {
    await insertUser(
      "c24l-1",
      "c24e0000-0000-4000-a000-000000000001",
      "unica@joda.test",
      "auth|u1",
    );

    const found = await findStaffLoginByEmail(db, "unica@joda.test");

    expect(found?.authSubject).toBe("auth|u1");
  });

  it("con el mismo correo en dos tenants, no encuentra a ninguno", async () => {
    await insertUser(
      "c24l-2",
      "c24e0000-0000-4000-a000-000000000002",
      "repetida@joda.test",
      "auth|r1",
    );
    await insertUser(
      "c24l-3",
      "c24e0000-0000-4000-a000-000000000003",
      "repetida@joda.test",
      "auth|r2",
    );

    const found = await findStaffLoginByEmail(db, "repetida@joda.test");

    expect(found).toBeNull();
  });
});

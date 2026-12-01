import { salesChannelSchema } from "@joda/contracts";
import { PrismaClient } from "@joda/db";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { router } from "../../trpc/trpc.js";
import { createSalesRouter } from "./router.js";
import * as sales from "./service.js";

// Dos tenants sembrados SOLO con `app.seed_sales_channels` (como los deja el alta
// de un tenant real): ninguna prueba inserta un canal a mano, que es la brecha de
// WP-C17b. Un tercero tiene un canal propio para probar el aislamiento.
const TENANT = "a17b0001-0000-4000-a000-000000000001";
const PEER_TENANT = "a17b0001-0000-4000-a000-000000000002";
const OWNER = "a17b0002-0000-4000-a000-000000000001";
const SELLER = "a17b0002-0000-4000-a000-000000000002";
const PEER_OWNER = "a17b0002-0000-4000-a000-000000000003";
const OWNER_SESSION = "a17b0003-0000-4000-a000-000000000001";
const SELLER_SESSION = "a17b0003-0000-4000-a000-000000000002";
const PEER_SESSION = "a17b0003-0000-4000-a000-000000000003";
const VARIANT = "a17b0004-0000-4000-a000-000000000001";

const NOW = new Date("2026-11-30T15:00:00.000Z");
const deps: sales.SalesServiceDeps = { clock: { now: () => NOW } };
const auditMeta = { ip: "127.0.0.1", userAgent: "channels-test", requestId: "req-channels-test" };
const ctx = (tenantId: string, userId: string, sessionId: string): sales.SalesContext => ({
  tenantId,
  userId,
  audience: "staff",
  sessionId,
  auditMeta,
});

describe(
  "WP-C17b · canales de venta del tenant (RF-VTA-01, RF-MKT-08 es P2)",
  { timeout: 30_000 },
  () => {
    let testDb: TestDb;
    let db: PrismaClient;

    const q = <Row extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values: unknown[] = [],
    ) => testDb.superuserClient.query<Row>(text, values);

    async function seedTenant(
      tenantId: string,
      slug: string,
      staff: { id: string; session: string; role: string }[],
    ) {
      await q(
        "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
        [tenantId, slug],
      );
      await q("SELECT app.seed_roles($1)", [tenantId]);
      await q("SELECT app.seed_sales_channels($1)", [tenantId]);
      for (const member of staff) {
        await q(
          "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, 'Staff')",
          [member.id, tenantId, `ch-${member.id}`, `${member.id}@test.local`],
        );
        await q(
          "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = $3",
          [tenantId, member.id, member.role],
        );
        await q(
          "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
          [member.session, tenantId, member.id],
        );
      }
    }

    beforeAll(async () => {
      testDb = await startTestDb();
      await seedTenant(TENANT, "ch-a", [
        { id: OWNER, session: OWNER_SESSION, role: "owner" },
        { id: SELLER, session: SELLER_SESSION, role: "vendedor" },
      ]);
      await seedTenant(PEER_TENANT, "ch-b", [
        { id: PEER_OWNER, session: PEER_SESSION, role: "owner" },
      ]);
      // El canal que solo tiene el vecino: no puede aparecer en el listado de TENANT.
      await q(
        "INSERT INTO app.sales_channels (tenant_id, code, name) VALUES ($1, 'instagram', 'Instagram')",
        [PEER_TENANT],
      );
      const product = await q<{ id: string }>(
        "INSERT INTO app.products (tenant_id, kind, slug, name) VALUES ($1, 'accessory', 'ch-prod', 'Producto') RETURNING id",
        [TENANT],
      );
      await q(
        "INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg, vat_rate) VALUES ($1, $2, $3, 'CH-1', 'unit', 'unit', 100000, 'iva_10')",
        [VARIANT, TENANT, product.rows[0]!.id],
      );
      db = new PrismaClient({ datasourceUrl: jodaApiConnectionUrl(testDb.container) });
    }, 120_000);

    afterAll(async () => {
      await db?.$disconnect();
      await testDb?.stop();
    });

    function appFor(who: { userId: string; sessionId: string; granted: string[] }) {
      const app = Fastify();
      app.register(fastifyTRPCPlugin, {
        prefix: "/trpc",
        trpcOptions: {
          router: router({ sales: createSalesRouter(db, deps) }),
          createContext: ({ req, res }: CreateFastifyContextOptions) => ({
            requestId: req.id,
            userId: who.userId,
            tenantId: TENANT,
            audience: "staff" as const,
            sessionId: who.sessionId,
            mfaStatus: "satisfied" as const,
            grantedPermissions: new Set(who.granted),
            req,
            res,
          }),
        },
      });
      return app;
    }

    it("el alta del tenant siembra `presencial` activo y `web` inactivo, y volver a sembrar no pisa lo que el negocio cambió", async () => {
      const seeded = await q<{ code: string; is_active: boolean; stock_policy: string }>(
        "SELECT code::text, is_active, stock_policy::text FROM app.sales_channels WHERE tenant_id = $1 ORDER BY code",
        [TENANT],
      );
      expect(seeded.rows).toEqual([
        { code: "presencial", is_active: true, stock_policy: "shared" },
        { code: "web", is_active: false, stock_policy: "shared" },
      ]);

      await q(
        "UPDATE app.sales_channels SET name = 'Mostrador', is_active = false WHERE tenant_id = $1 AND code = 'presencial'",
        [TENANT],
      );
      await q("SELECT app.seed_sales_channels($1)", [TENANT]);
      const again = await q<{ code: string; name: string; is_active: boolean }>(
        "SELECT code::text, name, is_active FROM app.sales_channels WHERE tenant_id = $1 ORDER BY code",
        [TENANT],
      );
      expect(again.rows).toEqual([
        { code: "presencial", name: "Mostrador", is_active: false },
        { code: "web", name: "Tienda online", is_active: false },
      ]);
      // Se deja como lo siembra el alta para las demás pruebas.
      await q(
        "UPDATE app.sales_channels SET name = 'Presencial', is_active = true WHERE tenant_id = $1 AND code = 'presencial'",
        [TENANT],
      );
    });

    it("sales.channel.list devuelve los canales del tenant en el DTO administrativo, ordenados por código, sin los de otro tenant", async () => {
      const result = await sales.listChannels(db, ctx(TENANT, OWNER, OWNER_SESSION));

      expect(result.items.map((channel) => channel.code)).toEqual(["presencial", "web"]);
      for (const channel of result.items) {
        expect(salesChannelSchema.safeParse(channel).success).toBe(true);
      }
      expect(result.items[0]).toMatchObject({
        name: "Presencial",
        stockPolicy: "shared",
        isActive: true,
      });
      expect(result.items[1]).toMatchObject({ name: "Tienda online", isActive: false });

      const peer = await sales.listChannels(db, ctx(PEER_TENANT, PEER_OWNER, PEER_SESSION));
      expect(peer.items.map((channel) => channel.code)).toEqual(["instagram", "presencial", "web"]);
      const ids = new Set(result.items.map((channel) => channel.id));
      expect(peer.items.some((channel) => ids.has(channel.id))).toBe(false);
    });

    it("con el canal sembrado un vendedor crea un pedido, y el canal `web` inactivo lo rechaza (el criterio del WP)", async () => {
      const app = appFor({
        userId: SELLER,
        sessionId: SELLER_SESSION,
        granted: ["sales.order:read", "sales.order:write"],
      });
      try {
        const list = await app.inject({ method: "GET", url: "/trpc/sales.channel.list" });
        expect(list.statusCode).toBe(200);
        const items: { id: string; code: string }[] = list.json().result.data.items;
        const presencial = items.find((channel) => channel.code === "presencial")!;
        const web = items.find((channel) => channel.code === "web")!;

        const created = await app.inject({
          method: "POST",
          url: "/trpc/sales.order.create",
          payload: { channelId: presencial.id, lines: [{ variantId: VARIANT, qty: "1" }] },
        });
        expect(created.statusCode).toBe(200);
        expect(created.json().result.data).toMatchObject({
          channelId: presencial.id,
          status: "draft",
        });

        const rejected = await app.inject({
          method: "POST",
          url: "/trpc/sales.order.create",
          payload: { channelId: web.id, lines: [{ variantId: VARIANT, qty: "1" }] },
        });
        expect(rejected.statusCode).toBe(400);
        expect(rejected.json().error.data.appCode).toBe("VALIDATION_CHANNEL_UNAVAILABLE");
      } finally {
        await app.close();
      }
    });

    it("el listado exige sales.order:read: sin el permiso responde 403 y no lee la base", async () => {
      const denied = appFor({
        userId: SELLER,
        sessionId: SELLER_SESSION,
        granted: ["sales.order:write"],
      });
      const allowed = appFor({
        userId: SELLER,
        sessionId: SELLER_SESSION,
        granted: ["sales.order:read"],
      });
      try {
        const rejected = await denied.inject({ method: "GET", url: "/trpc/sales.channel.list" });
        expect(rejected.statusCode).toBe(403);
        expect(rejected.json().error.data.appCode).toBe("FORBIDDEN_INSUFFICIENT_PERMISSION");

        const accepted = await allowed.inject({ method: "GET", url: "/trpc/sales.channel.list" });
        expect(accepted.statusCode).toBe(200);
        expect(Object.keys(accepted.json().result.data.items[0]).sort()).toEqual([
          "code",
          "id",
          "isActive",
          "name",
          "stockPolicy",
        ]);
      } finally {
        await denied.close();
        await allowed.close();
      }
    });

    it("no hay alta ni edición de canales por la API (RF-MKT-08 es P2)", async () => {
      const app = appFor({
        userId: OWNER,
        sessionId: OWNER_SESSION,
        granted: ["sales.order:read", "sales.order:write", "market.channel:write"],
      });
      try {
        for (const name of ["create", "update", "remove"]) {
          const response = await app.inject({
            method: "POST",
            url: `/trpc/sales.channel.${name}`,
            payload: {},
          });
          expect(response.statusCode).toBe(404);
        }
      } finally {
        await app.close();
      }
    });
  },
);

import { PrismaClient } from "@joda/db";
import type { AdminDecantAvailability, PlanDecantOutput } from "@joda/contracts";
import type { Clock } from "@joda/domain";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import type { FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFakeStaffAuthProvider } from "../../adapters/staffAuth/fakeStaffAuthProvider.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { buildTestServer } from "../../trpc/testCsrf.js";
import type { AuthServiceDeps } from "../auth/service.js";

// Integración real contra Postgres (.claude/rules/testing.md: "nunca
// simulacros de Prisma"), mismo arnés que inventory.integration.test.ts
// (WP-C10…C12). Cubre RF-FRA-01…06 (WP-C13): planificar, iniciar, ejecutar y
// listar órdenes de fraccionamiento, de punta a punta sobre el router real.
// Las validaciones de forma de los inputs (merma real obligatoria, qtyUnits
// entero, strict) ya están en packages/contracts/src/decant.test.ts.
const TENANT_ID = "77777777-7777-4777-a777-777777777713";
const OTHER_TENANT_ID = "88888888-8888-4888-a888-888888888813";
const STAFF_OWNER_ID = "99999999-9999-4999-a999-999999999913";
const STAFF_OWNER_EMAIL = "owner@jodaparfums-c13.com";
// Usuarios para probar quién NO puede (docs/api-conventions.md §4.3, §8.4): un
// vendedor del seed (sin `inventory.decant:execute` ni `inventory.stock:read`),
// un rol personalizado con SOLO `inventory.decant:execute`, y el dueño de otro tenant.
const STAFF_VENDEDOR_ID = "99999999-9999-4999-a999-999999999914";
const STAFF_VENDEDOR_EMAIL = "vendedor@jodaparfums-c13.com";
const STAFF_DEPOSITO_ID = "99999999-9999-4999-a999-999999999917";
const STAFF_DEPOSITO_EMAIL = "deposito@jodaparfums-c13.com";
const STAFF_SOLO_DECANT_ID = "99999999-9999-4999-a999-999999999915";
const STAFF_SOLO_DECANT_EMAIL = "solo-decant@jodaparfums-c13.com";
const STAFF_OTHER_OWNER_ID = "99999999-9999-4999-a999-999999999916";
const STAFF_OTHER_OWNER_EMAIL = "owner@otro-c13.com";
const STAFF_PASSWORD = "correcta";
const MFA_ENCRYPTION_KEY = Buffer.from("3".repeat(64), "hex");
const PLACEHOLDER_MFA_SECRET = "placeholder-nunca-se-descifra-en-este-test";
const EXECUTED_AT = "2099-01-01T12:00:00.000Z";

function createManualClock(initial: Date): Clock {
  return { now: () => initial };
}

function toRequestCookie(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!raw) throw new Error("se esperaba un header Set-Cookie en la respuesta");
  const separator = raw.indexOf(";");
  return separator === -1 ? raw : raw.slice(0, separator);
}

interface Scenario {
  productId: string;
  bulkVariantId: string;
  decantVariantId: string;
  vialVariantId: string;
  atomizerVariantId: string;
  labelVariantId: string;
  labelSku: string;
  saleOrderId: string;
}

interface LotSeed {
  /** Para controlar el orden de `id` (la prueba del orden de bloqueo); si no, lo genera la base. */
  id?: string;
  qty: number;
  unitCostPyg: number;
  receivedAt?: string;
  openedAt?: string;
  status?: "available" | "open_for_decant" | "quarantine";
}

describe(
  "disponibilidad de una variante bajo pedido · WP-C13d (RF-FRA-08, RN-FRA-06)",
  { timeout: 30_000 },
  () => {
    let testDb: TestDb;
    let redisContainer: StartedRedisContainer;
    let db: PrismaClient;
    let redis: Redis;
    let app: FastifyInstance;
    let cookie: string;
    let channelId: string;
    let scenarioCounter = 0;

    async function call<T>(procedure: string, input: unknown): Promise<T> {
      const response = await app.inject({
        method: "GET",
        url: `/trpc/${procedure}?input=${encodeURIComponent(JSON.stringify(input))}`,
        headers: { cookie },
      });
      if (response.statusCode >= 400) {
        throw new Error(`${procedure} query → ${response.statusCode}: ${response.body}`);
      }
      return response.json().result.data as T;
    }

    async function mutate(
      procedure: string,
      payload: Record<string, unknown>,
      extraHeaders: Record<string, string> = {},
    ) {
      return app.inject({
        method: "POST",
        url: `/trpc/${procedure}`,
        headers: { cookie, ...extraHeaders },
        payload,
      });
    }

    function callAs(sessionCookie: string, procedure: string, input: unknown) {
      return app.inject({
        method: "GET",
        url: `/trpc/${procedure}?input=${encodeURIComponent(JSON.stringify(input))}`,
        headers: { cookie: sessionCookie },
      });
    }

    async function mutateOk<T>(procedure: string, payload: Record<string, unknown>): Promise<T> {
      const response = await mutate(procedure, payload);
      if (response.statusCode >= 400) {
        throw new Error(`${procedure} mutation → ${response.statusCode}: ${response.body}`);
      }
      return response.json().result.data as T;
    }

    beforeAll(async () => {
      testDb = await startTestDb();

      await testDb.superuserClient.query(
        `INSERT INTO app.tenants (id, slug, legal_name, trade_name)
       VALUES ($1, 'joda-c13', 'JODA Parfums SRL', 'JODA Parfums'),
              ($2, 'otro-c13', 'Otro SA', 'Otro')`,
        [TENANT_ID, OTHER_TENANT_ID],
      );
      await testDb.superuserClient.query(`SELECT app.seed_roles($1)`, [TENANT_ID]);
      await testDb.superuserClient.query(
        `INSERT INTO app.staff_users
         (id, tenant_id, auth_subject, email, full_name, is_active, mfa_enrolled, mfa_secret_encrypted)
       VALUES ($1, $2, 'auth|owner-c13', $3, 'Test Owner', true, true, $4)`,
        [STAFF_OWNER_ID, TENANT_ID, STAFF_OWNER_EMAIL, PLACEHOLDER_MFA_SECRET],
      );
      const ownerRole = await testDb.superuserClient.query(
        `SELECT id FROM app.roles WHERE tenant_id = $1 AND code = 'owner'`,
        [TENANT_ID],
      );
      await testDb.superuserClient.query(
        `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)`,
        [TENANT_ID, STAFF_OWNER_ID, ownerRole.rows[0].id],
      );
      async function seedStaffUser(id: string, tenantId: string, email: string, roleId: string) {
        await testDb.superuserClient.query(
          `INSERT INTO app.staff_users
           (id, tenant_id, auth_subject, email, full_name, is_active, mfa_enrolled, mfa_secret_encrypted)
         VALUES ($1, $2, $3, $4, $5, true, true, $6)`,
          // $4 y $5 llevan el mismo texto pero NO pueden ser el mismo parámetro:
          // `email` es citext y `full_name` es text, y `pg` no unifica el tipo de
          // un `$n` reusado en columnas distintas ("inconsistent types deduced").
          [id, tenantId, `auth|${id}`, email, `Test ${email}`, PLACEHOLDER_MFA_SECRET],
        );
        await testDb.superuserClient.query(
          `INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) VALUES ($1, $2, $3)`,
          [tenantId, id, roleId],
        );
      }
      const vendedorRole = await testDb.superuserClient.query(
        `SELECT id FROM app.roles WHERE tenant_id = $1 AND code = 'vendedor'`,
        [TENANT_ID],
      );
      await seedStaffUser(
        STAFF_VENDEDOR_ID,
        TENANT_ID,
        STAFF_VENDEDOR_EMAIL,
        vendedorRole.rows[0].id,
      );
      // El rol real que ejecuta fraccionamientos en el negocio: del seed, con
      // `inventory.stock:read` y `inventory.decant:execute` y sin ningún `sales.order:*`.
      const depositoRole = await testDb.superuserClient.query(
        `SELECT id FROM app.roles WHERE tenant_id = $1 AND code = 'deposito'`,
        [TENANT_ID],
      );
      await seedStaffUser(
        STAFF_DEPOSITO_ID,
        TENANT_ID,
        STAFF_DEPOSITO_EMAIL,
        depositoRole.rows[0].id,
      );
      const soloDecantRole = await testDb.superuserClient.query(
        `INSERT INTO app.roles (tenant_id, code, name) VALUES ($1, 'solo_decant', 'Solo fraccionamiento')
       RETURNING id`,
        [TENANT_ID],
      );
      await testDb.superuserClient.query(
        `INSERT INTO app.role_permissions (tenant_id, role_id, permission_code)
       VALUES ($1, $2, 'inventory.decant:execute')`,
        [TENANT_ID, soloDecantRole.rows[0].id],
      );
      await seedStaffUser(
        STAFF_SOLO_DECANT_ID,
        TENANT_ID,
        STAFF_SOLO_DECANT_EMAIL,
        soloDecantRole.rows[0].id,
      );
      await testDb.superuserClient.query(`SELECT app.seed_roles($1)`, [OTHER_TENANT_ID]);
      const otherOwnerRole = await testDb.superuserClient.query(
        `SELECT id FROM app.roles WHERE tenant_id = $1 AND code = 'owner'`,
        [OTHER_TENANT_ID],
      );
      await seedStaffUser(
        STAFF_OTHER_OWNER_ID,
        OTHER_TENANT_ID,
        STAFF_OTHER_OWNER_EMAIL,
        otherOwnerRole.rows[0].id,
      );

      // La API de ventas (WP-C19) todavía no existe: el canal y los pedidos se
      // siembran por SQL, como los lotes (la venta es lo que dispara la orden).
      const channel = await testDb.superuserClient.query(
        `INSERT INTO app.sales_channels (tenant_id, code, name)
       VALUES ($1, 'presencial', 'Presencial') RETURNING id`,
        [TENANT_ID],
      );
      channelId = channel.rows[0].id;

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
          new Map([
            [STAFF_OWNER_EMAIL, { password: STAFF_PASSWORD, authSubject: "auth|owner-c13" }],
            [
              STAFF_VENDEDOR_EMAIL,
              { password: STAFF_PASSWORD, authSubject: `auth|${STAFF_VENDEDOR_ID}` },
            ],
            [
              STAFF_DEPOSITO_EMAIL,
              { password: STAFF_PASSWORD, authSubject: `auth|${STAFF_DEPOSITO_ID}` },
            ],
            [
              STAFF_SOLO_DECANT_EMAIL,
              { password: STAFF_PASSWORD, authSubject: `auth|${STAFF_SOLO_DECANT_ID}` },
            ],
            [
              STAFF_OTHER_OWNER_EMAIL,
              { password: STAFF_PASSWORD, authSubject: `auth|${STAFF_OTHER_OWNER_ID}` },
            ],
          ]),
        ),
        // Fijo y FUTURO a propósito (WP-B13): la sesión nace con `expires_at` =
        // este reloj + 8 h y `app.has_permission()` la compara contra el `now()`
        // real de Postgres. También es el `executed_at` que estas pruebas esperan.
        clock: createManualClock(new Date(EXECUTED_AT)),
        mfaEncryptionKey: MFA_ENCRYPTION_KEY,
      };
      app = buildTestServer(authDeps, "0".repeat(32));

      cookie = await loginAs(STAFF_OWNER_EMAIL);
      await redis.flushall();
    });

    /** Inicia sesión como ese usuario (con el segundo factor ya verificado) y devuelve su cookie. */
    async function loginAs(email: string): Promise<string> {
      const loginResponse = await app.inject({
        method: "POST",
        url: "/trpc/auth.session.login",
        payload: { email, password: STAFF_PASSWORD },
      });
      const sessionCookie = toRequestCookie(loginResponse.headers["set-cookie"]);
      await testDb.superuserClient.query(
        `UPDATE app.staff_sessions SET mfa_verified_at = now()
       WHERE id = (
         SELECT s.id FROM app.staff_sessions s
         JOIN app.staff_users u ON u.id = s.staff_user_id
         WHERE u.email = $1 AND s.revoked_at IS NULL
         ORDER BY s.created_at DESC LIMIT 1
       )`,
        [email],
      );
      // La sesión ya quedó cacheada en Redis sin el segundo factor: sin vaciarlo,
      // la compuerta de MFA sigue viendo la versión anterior.
      await redis.flushall();
      return sessionCookie;
    }

    afterEach(async () => {
      await app.close();
      await redis.flushall();
      redis.disconnect();
    });

    // -------------------------------------------------------------------
    // Siembra. El producto y las variantes salen de la API real de catálogo
    // (WP-C08); lotes y ventas, por SQL (goods_receipt y las ventas son de
    // WP-C15 y WP-C19). Cada prueba arma su propio escenario con SKUs únicos.
    // -------------------------------------------------------------------
    async function createVariant(
      productId: string,
      sku: string,
      extra: Record<string, unknown>,
    ): Promise<string> {
      const variant = await mutateOk<{ id: string }>("catalog.variant.create", {
        productId,
        sku,
        pricePyg: "0",
        ...extra,
      });
      return variant.id;
    }

    /**
     * Un perfume con su granel, un decant de 10 ml bajo pedido y tres insumos en
     * el BOM: vial, atomizador (obligatorios) y etiqueta (opcional si se pide).
     */
    async function createScenario({ labelOptional = false } = {}): Promise<Scenario> {
      const suffix = String(++scenarioCounter);
      const category = await mutateOk<{ id: string }>("catalog.category.create", {
        slug: `fraccionamiento-${suffix}`,
        name: "Fraccionamiento",
      });
      const product = await mutateOk<{ id: string }>("catalog.product.create", {
        kind: "perfume",
        slug: `layton-fraccionamiento-${suffix}`,
        name: "Layton",
        categoryIds: [category.id],
        primaryCategoryId: category.id,
        perfumeDetails: {
          concentration: "edp",
          nominalVolumeMl: 100,
          olfactoryFamily: "amaderado",
          notesTop: [],
          notesHeart: [],
          notesBase: [],
          isDecantable: true,
          wasteFactor: 0.02,
          unusableResidueMl: 2,
          evaporationMlYear: 0.5,
        },
      });
      const bulkVariantId = await createVariant(product.id, `GRANEL-${suffix}`, {
        variantType: "bulk",
        uom: "ml",
        sizeMl: null,
      });
      const decantVariantId = await createVariant(product.id, `DECANT-10-${suffix}`, {
        variantType: "decant",
        uom: "ml",
        sizeMl: 10,
        productionMode: "made_to_order",
        sourceVariantId: bulkVariantId,
      });
      const vialVariantId = await createVariant(product.id, `VIAL-${suffix}`, {
        variantType: "supply",
        uom: "unit",
        sizeMl: null,
      });
      const atomizerVariantId = await createVariant(product.id, `ATOMIZADOR-${suffix}`, {
        variantType: "supply",
        uom: "unit",
        sizeMl: null,
      });
      const labelVariantId = await createVariant(product.id, `ETIQUETA-${suffix}`, {
        variantType: "supply",
        uom: "unit",
        sizeMl: null,
      });
      await mutateOk("catalog.bom.create", {
        parentVariantId: decantVariantId,
        componentVariantId: vialVariantId,
        qtyPerUnit: 1,
        uom: "unit",
      });
      await mutateOk("catalog.bom.create", {
        parentVariantId: decantVariantId,
        componentVariantId: atomizerVariantId,
        qtyPerUnit: 1,
        uom: "unit",
      });
      await mutateOk("catalog.bom.create", {
        parentVariantId: decantVariantId,
        componentVariantId: labelVariantId,
        qtyPerUnit: 1,
        uom: "unit",
        isOptional: labelOptional,
      });

      return {
        productId: product.id,
        bulkVariantId,
        decantVariantId,
        vialVariantId,
        atomizerVariantId,
        labelVariantId,
        labelSku: `ETIQUETA-${suffix}`,
        saleOrderId: await seedSaleOrder(TENANT_ID, channelId),
      };
    }

    // La venta en espera de pago: `plan` solo acepta `awaiting_payment` y `paid` (WP-C19).
    async function seedSaleOrder(
      tenantId: string,
      saleChannelId: string,
      status = "awaiting_payment",
    ): Promise<string> {
      const sale = await testDb.superuserClient.query(
        `INSERT INTO app.sale_orders (tenant_id, channel_id, code, status)
       VALUES ($1, $2, $3, $4::app.sale_order_status) RETURNING id`,
        [tenantId, saleChannelId, `VTA-C13-${++scenarioCounter}`, status],
      );
      return sale.rows[0].id;
    }

    /** Una línea de decant de la venta: `plan` recibe la línea y su variante y cantidad tienen que ser las de la orden. */
    async function seedSaleLine(
      tenantId: string,
      saleOrderId: string,
      variantId: string,
      qty: number,
    ): Promise<string> {
      const line = await testDb.superuserClient.query(
        `INSERT INTO app.sale_order_lines
           (tenant_id, sale_order_id, variant_id, qty, uom, unit_price_pyg, line_total_pyg)
         VALUES ($1, $2, $3, $4, 'ml', 245000, $5) RETURNING id`,
        [tenantId, saleOrderId, variantId, qty, 245_000 * qty],
      );
      return line.rows[0].id;
    }

    /** Un lote con su recepción inicial; el saldo lo proyecta el trigger a partir del movimiento. */
    async function seedLot(
      variantId: string,
      uom: "unit" | "ml",
      { id, qty, unitCostPyg, receivedAt, openedAt, status = "available" }: LotSeed,
    ): Promise<string> {
      const lot = await testDb.superuserClient.query(
        `INSERT INTO app.inventory_lots
         (id, tenant_id, variant_id, status, qty_initial, uom,
          unit_cost_minor, currency, fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg,
          received_at, opened_at)
       VALUES (COALESCE($11::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6, 'PYG', 1, $7, $8,
               COALESCE($9::timestamptz, now()), $10::timestamptz)
       RETURNING id`,
        [
          TENANT_ID,
          variantId,
          status,
          qty,
          uom,
          unitCostPyg,
          Math.round(qty * unitCostPyg),
          unitCostPyg,
          receivedAt ?? null,
          openedAt ?? null,
          id ?? null,
        ],
      );
      const lotId = lot.rows[0].id;
      await testDb.superuserClient.query(
        `INSERT INTO app.inventory_movements
         (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, created_by)
       VALUES ($1, $2, $3, $4, $5, 'purchase_receipt', $6, $7)`,
        [TENANT_ID, lotId, variantId, qty, uom, Math.round(qty * unitCostPyg), STAFF_OWNER_ID],
      );
      return lotId;
    }

    function seedBulkLot(variantId: string, seed: LotSeed): Promise<string> {
      return seedLot(variantId, "ml", {
        openedAt: "2026-03-01T10:00:00Z",
        status: "open_for_decant",
        ...seed,
      });
    }

    function seedSupplyLot(variantId: string, seed: LotSeed): Promise<string> {
      return seedLot(variantId, "unit", seed);
    }

    /** Los tres insumos del escenario con saldo y costo (vial 4.500, atomizador 2.500, etiqueta 300 Gs.). */
    async function seedSupplies(scenario: Scenario, qty = 100): Promise<void> {
      await seedSupplyLot(scenario.vialVariantId, { qty, unitCostPyg: 4_500 });
      await seedSupplyLot(scenario.atomizerVariantId, { qty, unitCostPyg: 2_500 });
      await seedSupplyLot(scenario.labelVariantId, { qty, unitCostPyg: 300 });
    }

    async function driftRows(): Promise<number> {
      const result = await testDb.superuserClient.query(
        `SELECT count(*)::int AS n FROM app.v_balance_drift WHERE tenant_id = $1`,
        [TENANT_ID],
      );
      return result.rows[0].n;
    }

    /**
     * Planifica una línea NUEVA de la venta del escenario por cada llamada (una orden
     * activa por línea, 0039), con la cantidad que pida la prueba. `saleOrderLineId`
     * en `extra` planifica esa línea en vez de crear otra.
     */
    async function plan(scenario: Scenario, extra: Record<string, unknown> = {}) {
      const qtyUnits = (extra.qtyUnits as number | undefined) ?? 1;
      const targetVariantId =
        (extra.targetVariantId as string | undefined) ?? scenario.decantVariantId;
      const saleOrderLineId =
        (extra.saleOrderLineId as string | undefined) ??
        (await seedSaleLine(TENANT_ID, scenario.saleOrderId, targetVariantId, qtyUnits));
      return mutate("inventory.decant.plan", {
        targetVariantId,
        qtyUnits,
        ...extra,
        saleOrderLineId,
      });
    }

    async function planOk(
      scenario: Scenario,
      extra: Record<string, unknown> = {},
    ): Promise<PlanDecantOutput> {
      const response = await plan(scenario, extra);
      if (response.statusCode >= 400) {
        throw new Error(`plan → ${response.statusCode}: ${response.body}`);
      }
      return response.json().result.data;
    }

    function errorCode(response: { json(): { error: { data: { appCode: string } } } }): string {
      return response.json().error.data.appCode;
    }

    const availability = (variantId: string) =>
      call<AdminDecantAvailability>("inventory.decant.availability", { variantId });

    /** Cuántas filas de escritura hay: la disponibilidad solo lee, así que no puede moverlas. */
    async function writeCounts(): Promise<Record<string, number>> {
      const result = await testDb.superuserClient.query(
        `SELECT (SELECT count(*) FROM app.stock_reservations)::int AS reservations,
                (SELECT count(*) FROM app.inventory_movements)::int AS movements,
                (SELECT count(*) FROM app.decant_work_orders)::int AS orders,
                (SELECT count(*) FROM app.audit_log)::int AS audit`,
      );
      return result.rows[0];
    }

    // -------------------------------------------------------------------
    describe("RN-FRA-06 · el ejemplo de la regla, por la API", () => {
      it("granel 114,65 ml, decant de 10 ml al 2 %, 99 viales, 99 atomizadores y 199 etiquetas dan 11", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplyLot(scenario.vialVariantId, { qty: 99, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 99, unitCostPyg: 2_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 199, unitCostPyg: 300 });

        const result = await availability(scenario.decantVariantId);

        expect(result).toEqual({
          variantId: scenario.decantVariantId,
          availableUnits: 11,
          state: "available",
          byLiquid: 11,
          bySupplies: 99,
          limitedBy: "liquid",
          bulkAvailableMl: 114.65,
        });
      });

      it("un insumo escaso es el que limita, y la respuesta lo dice", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplyLot(scenario.vialVariantId, { qty: 99, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 2, unitCostPyg: 2_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 199, unitCostPyg: 300 });

        const result = await availability(scenario.decantVariantId);

        expect(result).toMatchObject({
          availableUnits: 2,
          state: "last_units",
          byLiquid: 11,
          bySupplies: 2,
          limitedBy: "supplies",
        });
      });

      it("sin granel abierto o sin un insumo, cero y agotado: no es un error", async () => {
        const noBulk = await createScenario();
        await seedSupplies(noBulk);
        const noVials = await createScenario();
        await seedBulkLot(noVials.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplyLot(noVials.atomizerVariantId, { qty: 99, unitCostPyg: 2_500 });
        await seedSupplyLot(noVials.labelVariantId, { qty: 99, unitCostPyg: 300 });

        expect(await availability(noBulk.decantVariantId)).toMatchObject({
          availableUnits: 0,
          state: "out_of_stock",
          bulkAvailableMl: 0,
        });
        expect(await availability(noVials.decantVariantId)).toMatchObject({
          availableUnits: 0,
          state: "out_of_stock",
          bySupplies: 0,
          limitedBy: "supplies",
        });
      });

      it("de 1 a 3 unidades es «últimas unidades»; más de 3, disponible", async () => {
        const few = await createScenario();
        await seedBulkLot(few.bulkVariantId, { qty: 31, unitCostPyg: 11_972 });
        await seedSupplies(few);
        const many = await createScenario();
        await seedBulkLot(many.bulkVariantId, { qty: 41, unitCostPyg: 11_972 });
        await seedSupplies(many);

        expect(await availability(few.decantVariantId)).toMatchObject({
          availableUnits: 3,
          state: "last_units",
        });
        expect(await availability(many.decantVariantId)).toMatchObject({
          availableUnits: 4,
          state: "available",
        });
      });
    });

    describe("RN-FRA-06 · «granel disponible» es el frasco abierto con más libre, no la suma (decisión de WP-C13d)", () => {
      it("dos frascos de 6 ml no dan un decant de 10 ml: `plan` exige que UN frasco alcance, y la disponibilidad dice lo mismo", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 6, unitCostPyg: 11_972 });
        await seedBulkLot(scenario.bulkVariantId, { qty: 6, unitCostPyg: 11_972 });
        await seedSupplies(scenario);

        const result = await availability(scenario.decantVariantId);
        const planned = await plan(scenario);

        expect(result).toMatchObject({ availableUnits: 0, state: "out_of_stock" });
        expect(planned.statusCode).toBe(409);
        expect(errorCode(planned)).toBe("CONFLICT_NO_BULK_AVAILABLE");
      });

      it("con varios frascos cuenta el más grande, y lo que da es lo que `plan` acepta", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 40, unitCostPyg: 11_972 });
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedBulkLot(scenario.bulkVariantId, { qty: 70, unitCostPyg: 11_972 });
        await seedSupplies(scenario);

        const result = await availability(scenario.decantVariantId);

        expect(result).toMatchObject({ availableUnits: 11, bulkAvailableMl: 114.65 });
        expect((await plan(scenario, { qtyUnits: 11 })).statusCode).toBe(200);
      });

      it("un frasco en cuarentena o sin abrir no cuenta", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, {
          qty: 200,
          unitCostPyg: 11_972,
          status: "quarantine",
        });
        await seedLot(scenario.bulkVariantId, "ml", {
          qty: 200,
          unitCostPyg: 11_972,
          status: "available",
        });
        await seedSupplies(scenario);

        expect(await availability(scenario.decantVariantId)).toMatchObject({
          availableUnits: 0,
          bulkAvailableMl: 0,
        });
      });
    });

    describe("RN-FRA-06 · los insumos cuentan solo los lotes disponibles", () => {
      it("un lote de insumo en cuarentena no suma: 5 disponibles y 100 en cuarentena dan 5", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplyLot(scenario.vialVariantId, { qty: 5, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.vialVariantId, {
          qty: 100,
          unitCostPyg: 4_500,
          status: "quarantine",
        });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 99, unitCostPyg: 2_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 99, unitCostPyg: 300 });

        expect(await availability(scenario.decantVariantId)).toMatchObject({
          availableUnits: 5,
          bySupplies: 5,
          limitedBy: "supplies",
        });
      });

      it("los insumos de varios lotes disponibles se suman", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplyLot(scenario.vialVariantId, { qty: 3, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.vialVariantId, { qty: 4, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 99, unitCostPyg: 2_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 99, unitCostPyg: 300 });

        expect(await availability(scenario.decantVariantId)).toMatchObject({
          availableUnits: 7,
          bySupplies: 7,
        });
      });
    });

    describe("RN-FRA-02 / RN-RES-06 · lo que otra orden ya reservó no se vuelve a ofrecer", () => {
      it("planificar 3 unidades baja el granel libre del frasco y los insumos, y la disponibilidad lo ve", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario, 99);
        expect(await availability(scenario.decantVariantId)).toMatchObject({ availableUnits: 11 });

        expect((await plan(scenario, { qtyUnits: 3 })).statusCode).toBe(200);

        // 114,65 − 30,6 reservados = 84,05 libres → 8; y 99 − 3 = 96 de cada insumo.
        expect(await availability(scenario.decantVariantId)).toMatchObject({
          availableUnits: 8,
          bulkAvailableMl: 84.05,
          bySupplies: 96,
        });
      });

      it("cancelar la orden devuelve lo reservado a la disponibilidad", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const planned = await planOk(scenario, { qtyUnits: 3 });
        expect(await availability(scenario.decantVariantId)).toMatchObject({ availableUnits: 8 });

        await mutateOk("inventory.decant.cancel", {
          workOrderId: planned.order.id,
          reason: "el cliente desistió",
        });

        expect(await availability(scenario.decantVariantId)).toMatchObject({ availableUnits: 11 });
      });
    });

    describe("RF-FRA-08 · la disponibilidad solo lee", () => {
      it("no crea reservas, movimientos, órdenes ni auditoría, y el ledger no se desvía", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const before = await writeCounts();

        await availability(scenario.decantVariantId);
        await availability(scenario.decantVariantId);

        expect(await writeCounts()).toEqual(before);
        expect(await driftRows()).toBe(0);
      });

      it("la respuesta no trae costos, lotes ni proveedores: solo la cuenta", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);

        const result = await availability(scenario.decantVariantId);

        expect(Object.keys(result).sort()).toEqual([
          "availableUnits",
          "bulkAvailableMl",
          "byLiquid",
          "bySupplies",
          "limitedBy",
          "state",
          "variantId",
        ]);
        expect(JSON.stringify(result)).not.toMatch(/cost|landed|supplier|margin|11972/i);
      });
    });

    describe("docs/security-spec.md · quién la lee (inventory.decant:plan, sin inventory.stock:read)", () => {
      it("el vendedor, que planifica y no lee lotes, la lee; el depósito también", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const input = { variantId: scenario.decantVariantId };

        for (const email of [STAFF_VENDEDOR_EMAIL, STAFF_DEPOSITO_EMAIL]) {
          const response = await callAs(
            await loginAs(email),
            "inventory.decant.availability",
            input,
          );
          expect(response.statusCode).toBe(200);
          expect(response.json().result.data).toMatchObject({ availableUnits: 11 });
        }
      });

      it("un rol con solo decant:execute no tiene el permiso de planificar: 403 (tiene un permiso del módulo)", async () => {
        const scenario = await createScenario();
        const onlyExecute = await loginAs(STAFF_SOLO_DECANT_EMAIL);

        const response = await callAs(onlyExecute, "inventory.decant.availability", {
          variantId: scenario.decantVariantId,
        });

        expect(response.statusCode).toBe(403);
      });

      it("el dueño de otro tenant no ve la variante de este: 404", async () => {
        const scenario = await createScenario();
        const foreignOwner = await loginAs(STAFF_OTHER_OWNER_EMAIL);

        const response = await callAs(foreignOwner, "inventory.decant.availability", {
          variantId: scenario.decantVariantId,
        });

        expect(response.statusCode).toBe(404);
      });
    });

    describe("RN-FRA-06 · qué variantes tienen disponibilidad bajo pedido", () => {
      it("una variante que no existe da 404", async () => {
        const response = await callAs(cookie, "inventory.decant.availability", {
          variantId: "00000000-0000-4000-a000-000000000000",
        });

        expect(response.statusCode).toBe(404);
      });

      it.each([
        ["el granel", "bulkVariantId"],
        ["un insumo", "vialVariantId"],
      ] as const)("%s no es un decant: 409", async (_name, key) => {
        const scenario = await createScenario();

        const response = await callAs(cookie, "inventory.decant.availability", {
          variantId: scenario[key],
        });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_VARIANT_NOT_DECANT");
      });

      it("un decant que se produce para stock no tiene disponibilidad bajo pedido: 409", async () => {
        const scenario = await createScenario();
        const stockedId = await createVariant(
          scenario.productId,
          `DECANT-STOCK-${scenarioCounter}`,
          { variantType: "decant", uom: "ml", sizeMl: 5, productionMode: "stocked" },
        );

        const response = await callAs(cookie, "inventory.decant.availability", {
          variantId: stockedId,
        });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_VARIANT_NOT_MADE_TO_ORDER");
      });

      it("un origen que no es granel en ml (dato cargado por otro camino) no aporta líquido: cero, sin mezclar unidades", async () => {
        const scenario = await createScenario();
        await seedSupplies(scenario);
        await testDb.superuserClient.query(
          `UPDATE app.product_variants SET source_variant_id = $2 WHERE id = $1`,
          [scenario.decantVariantId, scenario.vialVariantId],
        );

        const result = await availability(scenario.decantVariantId);

        expect(result).toMatchObject({ availableUnits: 0, bulkAvailableMl: 0 });
      });
    });
  },
);

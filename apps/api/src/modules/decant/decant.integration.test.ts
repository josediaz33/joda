import { PrismaClient } from "@joda/db";
import type { AdminDecantWorkOrder, ExecuteDecantOutput, PlanDecantOutput } from "@joda/contracts";
import type { Clock } from "@joda/domain";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import type { FastifyInstance } from "fastify";
import { Redis } from "ioredis";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createFakeStaffAuthProvider } from "../../adapters/staffAuth/fakeStaffAuthProvider.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { buildServer } from "../../index.js";
import { withTenantTx } from "../../db/withTenantTx.js";
import type { AuthServiceDeps } from "../auth/service.js";
import { DECANT_WORK_ORDER_REFERENCE, releaseReservationsOf } from "../reservations/service.js";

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
  status?: "available" | "open_for_decant";
}

describe(
  "fraccionamiento · WP-C13 (RF-FRA-01…06, RN-FRA-01…07, RN-EST-03)",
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

    /** Una petición como otro usuario (otra cookie): para probar quién NO puede. */
    function mutateAs(sessionCookie: string, procedure: string, payload: Record<string, unknown>) {
      return app.inject({
        method: "POST",
        url: `/trpc/${procedure}`,
        headers: { cookie: sessionCookie },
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
      app = buildServer(authDeps, "0".repeat(32));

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

    // La venta cobrada: `plan` acepta `awaiting_payment` y `paid` (WP-C19), pero `execute` solo `paid`
    // (RN-FRA-03, WP-C19g), así que el escenario nace cobrado salvo que el test pida otro estado.
    async function seedSaleOrder(
      tenantId: string,
      saleChannelId: string,
      status = "paid",
    ): Promise<string> {
      const sale = await testDb.superuserClient.query(
        `INSERT INTO app.sale_orders (tenant_id, channel_id, code, status)
       VALUES ($1, $2, $3, $4::app.sale_order_status) RETURNING id`,
        [tenantId, saleChannelId, `VTA-C13-${++scenarioCounter}`, status],
      );
      return sale.rows[0].id;
    }

    /** Cambia el estado de una venta por SQL (el escenario de un test, no un camino de la API). */
    async function setSaleStatus(saleOrderId: string, status: string): Promise<void> {
      await testDb.superuserClient.query(
        `UPDATE app.sale_orders SET status = $2::app.sale_order_status WHERE id = $1`,
        [saleOrderId, status],
      );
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

    /** Vacía los lotes de una variante con una baja de ajuste, como lo haría un faltante real entre planificar y ejecutar. */
    async function drainSupply(variantId: string): Promise<void> {
      await testDb.superuserClient.query(
        `INSERT INTO app.inventory_movements
         (tenant_id, lot_id, variant_id, qty, uom, movement_type, created_by)
       SELECT b.tenant_id, b.lot_id, b.variant_id, -b.on_hand, 'unit', 'adjustment', $2
         FROM app.inventory_balances b
        WHERE b.variant_id = $1 AND b.on_hand > 0`,
        [variantId, STAFF_OWNER_ID],
      );
    }

    async function onHand(lotId: string): Promise<string> {
      const result = await testDb.superuserClient.query(
        `SELECT on_hand::text AS on_hand FROM app.inventory_balances WHERE lot_id = $1`,
        [lotId],
      );
      return result.rows[0].on_hand;
    }

    async function onHandOfVariant(variantId: string): Promise<string> {
      const result = await testDb.superuserClient.query(
        `SELECT COALESCE(sum(on_hand), 0)::text AS on_hand FROM app.inventory_balances WHERE variant_id = $1`,
        [variantId],
      );
      return result.rows[0].on_hand;
    }

    async function movementsOfOrder(orderId: string) {
      const result = await testDb.superuserClient.query(
        `SELECT movement_type, qty::text AS qty, total_cost_pyg::text AS total_cost_pyg,
              variant_id, reference_type, note
         FROM app.inventory_movements
        WHERE reference_id = $1
        ORDER BY id`,
        [orderId],
      );
      return result.rows;
    }

    async function countWorkOrders(): Promise<number> {
      const result = await testDb.superuserClient.query(
        `SELECT count(*)::int AS n FROM app.decant_work_orders WHERE tenant_id = $1`,
        [TENANT_ID],
      );
      return result.rows[0].n;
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

    function start(workOrderId: string) {
      return mutate("inventory.decant.start", { workOrderId });
    }

    async function startOk(workOrderId: string): Promise<AdminDecantWorkOrder> {
      return mutateOk("inventory.decant.start", { workOrderId });
    }

    function execute(workOrderId: string, wasteActual: number) {
      return mutate("inventory.decant.execute", { workOrderId, wasteActual });
    }

    /** Planifica un decant de 1 unidad con el granel dado y lo deja `in_progress`, listo para ejecutar. */
    async function plannedAndStarted(scenario: Scenario): Promise<string> {
      const planned = await planOk(scenario);
      await startOk(planned.order.id);
      return planned.order.id;
    }

    /**
     * Retiene el bloqueo del lote desde otra conexión, dispara la petición y
     * comprueba que NO termina mientras dure; al soltarlo, termina. Devuelve el
     * status con el que terminó. Es `NO KEY UPDATE` y no `UPDATE` a propósito:
     * el `INSERT` de un movimiento toma `FOR KEY SHARE` sobre el lote por la
     * FK, y `FOR UPDATE` lo haría esperar ahí aunque la petición no hubiera
     * tomado su propio bloqueo. Con `NO KEY UPDATE` la FK no espera, así que solo
     * una petición que bloquea el lote antes de leer queda detenida. Dos
     * peticiones simultáneas no alcanzan como prueba: se ordenan solas (y el
     * `CHECK` de saldo no negativo las haría fallar igual).
     */
    async function requestWaitsForLotLock(
      lotId: string,
      request: () => Promise<{ statusCode: number }>,
    ): Promise<number> {
      await testDb.superuserClient.query("BEGIN");
      let released = false;
      try {
        await testDb.superuserClient.query(
          "SELECT id FROM app.inventory_lots WHERE id = $1 FOR NO KEY UPDATE",
          [lotId],
        );
        let settled = false;
        const pending = request().then((response) => {
          settled = true;
          return response;
        });
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(settled).toBe(false);
        await testDb.superuserClient.query("COMMIT");
        released = true;
        return (await pending).statusCode;
      } finally {
        if (!released) await testDb.superuserClient.query("ROLLBACK");
      }
    }

    /** Espera a que una petición quede detenida en un bloqueo de fila: sin esto, sondear "antes de que llegue" daría un falso verde. */
    async function waitUntilABackendIsBlockedOnALock(): Promise<void> {
      for (let attempt = 0; attempt < 100; attempt++) {
        // Dentro de una transacción, pg_stat_activity devuelve la foto del primer
        // acceso (stats_fetch_consistency = cache): sin descartarla nunca se ve el cambio.
        await testDb.superuserClient.query("SELECT pg_stat_clear_snapshot()");
        const blocked = await testDb.superuserClient.query(
          `SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND pid <> pg_backend_pid()`,
        );
        if (blocked.rows[0].n > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error("la petición nunca quedó esperando un bloqueo");
    }

    /**
     * Fuerza para `joda_api` el recorrido del heap (sin índice) y lo devuelve a su
     * estado. Bajo RLS el plan normal recorre `inventory_lots_id_tenant_key` y ya
     * entrega las filas ordenadas por `id`, así que sin esto un `ORDER BY` de
     * menos no se nota. `ALTER ROLE ... SET` solo vale para conexiones nuevas: hay
     * que reconectar el pool, al entrar y al salir.
     */
    async function withHeapPlansForApiRole(body: () => Promise<void>): Promise<void> {
      const settings = ["enable_indexscan", "enable_bitmapscan", "enable_indexonlyscan"];
      try {
        for (const setting of settings) {
          await testDb.superuserClient.query(`ALTER ROLE joda_api SET ${setting} = off`);
        }
        await db.$disconnect();
        await body();
      } finally {
        for (const setting of settings) {
          await testDb.superuserClient.query(`ALTER ROLE joda_api RESET ${setting}`);
        }
        await db.$disconnect();
      }
    }

    function errorCode(response: { json(): { error: { data: { appCode: string } } } }): string {
      return response.json().error.data.appCode;
    }

    // -------------------------------------------------------------------
    describe("RN-FRA-01 / RN-FRA-02 · planificar es el compromiso: crea la orden y no consume (RF-FRA-01)", () => {
      it("crea una orden pendiente con los ml y la merma esperada, ligada a la venta y al granel", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);

        const planned = await planOk(scenario);

        expect(planned.order).toMatchObject({
          saleOrderId: scenario.saleOrderId,
          sourceLotId: bulkLotId,
          targetVariantId: scenario.decantVariantId,
          qtyUnits: 1,
          mlPerUnit: 10,
          mlExpected: 10,
          wasteExpected: 0.2,
          wasteActual: null,
          status: "pending",
          executedBy: null,
          executedAt: null,
          createdBy: STAFF_OWNER_ID,
        });
        expect(planned.mlToReserve).toBe(10.2);
        expect(planned.bom).toHaveLength(3);
      });

      it("escala con la cantidad: 3 decants de 10 ml comprometen 30 ml más 0,6 ml de merma", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);

        const planned = await planOk(scenario, { qtyUnits: 3 });

        expect(planned.order).toMatchObject({ qtyUnits: 3, mlExpected: 30, wasteExpected: 0.6 });
        expect(planned.mlToReserve).toBe(30.6);
      });

      it("no consume inventario: ni un movimiento nuevo, ni el saldo del granel ni el de los insumos cambian", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);

        const planned = await planOk(scenario);

        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await onHandOfVariant(scenario.vialVariantId)).toBe("100.000");
        expect(await movementsOfOrder(planned.order.id)).toEqual([]);
      });

      it("una línea de venta que no existe en el tenant se rechaza con 404 y no crea ninguna orden (§8.4)", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        await testDb.superuserClient.query(
          `INSERT INTO app.sales_channels (id, tenant_id, code, name)
         VALUES ('88888888-8888-4888-a888-8888888888c1', $1, 'presencial', 'Presencial')`,
          [OTHER_TENANT_ID],
        );
        const foreignSale = await seedSaleOrder(
          OTHER_TENANT_ID,
          "88888888-8888-4888-a888-8888888888c1",
        );
        const foreignProduct = await testDb.superuserClient.query(
          `INSERT INTO app.products (tenant_id, kind, slug, name)
         VALUES ($1, 'accessory', 'ajeno-c19', 'Ajeno') RETURNING id`,
          [OTHER_TENANT_ID],
        );
        const foreignVariant = await testDb.superuserClient.query(
          `INSERT INTO app.product_variants (tenant_id, product_id, sku, variant_type, uom, price_pyg)
         VALUES ($1, $2, 'AJENO-C19', 'unit', 'unit', 1000) RETURNING id`,
          [OTHER_TENANT_ID, foreignProduct.rows[0].id],
        );
        const foreignLine = await seedSaleLine(
          OTHER_TENANT_ID,
          foreignSale,
          foreignVariant.rows[0].id,
          1,
        );
        const before = await countWorkOrders();

        const response = await plan(scenario, { saleOrderLineId: foreignLine });

        expect(response.statusCode).toBe(404);
        expect(await countWorkOrders()).toBe(before);
      });

      it("una variante que no es un decant se rechaza", async () => {
        const scenario = await createScenario();

        const response = await plan(scenario, { targetVariantId: scenario.bulkVariantId });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_VARIANT_NOT_DECANT");
      });

      it("un decant que se produce para stock se rechaza: producir por anticipado es otro flujo (RF-FRA-10)", async () => {
        const scenario = await createScenario();
        const stockedDecant = await createVariant(
          scenario.productId,
          `DECANT-STOCK-${scenarioCounter}`,
          {
            variantType: "decant",
            uom: "ml",
            sizeMl: 5,
          },
        );

        const response = await plan(scenario, { targetVariantId: stockedDecant });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_VARIANT_NOT_MADE_TO_ORDER");
      });

      it("un insumo obligatorio sin stock rechaza la planificación entera, antes de crear nada", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplyLot(scenario.vialVariantId, { qty: 100, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 100, unitCostPyg: 300 });
        const before = await countWorkOrders();

        const response = await plan(scenario);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_INSUFFICIENT_BOM_COMPONENT");
        expect(response.json().error.data.details.componentVariantId).toBe(
          scenario.atomizerVariantId,
        );
        expect(await countWorkOrders()).toBe(before);
      });

      it("repetir la misma Idempotency-Key devuelve la misma orden y no crea otra", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const payload = {
          saleOrderLineId: await seedSaleLine(
            TENANT_ID,
            scenario.saleOrderId,
            scenario.decantVariantId,
            1,
          ),
          targetVariantId: scenario.decantVariantId,
          qtyUnits: 1,
        };
        const before = await countWorkOrders();

        const first = await mutate("inventory.decant.plan", payload, {
          "idempotency-key": "plan-1",
        });
        const second = await mutate("inventory.decant.plan", payload, {
          "idempotency-key": "plan-1",
        });

        expect(second.json().result.data.order.id).toBe(first.json().result.data.order.id);
        expect(await countWorkOrders()).toBe(before + 1);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-FRA-07 · el granel de origen lo elige el servidor: el abierto más antiguo que alcance", () => {
      it("elige el frasco de apertura más antigua (opened_at), no el recibido primero (received_at)", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
          receivedAt: "2026-01-01T10:00:00Z",
          openedAt: "2026-03-01T10:00:00Z",
        });
        const openedFirst = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
          receivedAt: "2026-02-01T10:00:00Z",
          openedAt: "2026-02-15T10:00:00Z",
        });
        await seedSupplies(scenario);

        const planned = await planOk(scenario);

        expect(planned.order.sourceLotId).toBe(openedFirst);
      });

      it("salta el frasco más antiguo si no alcanza para la orden completa y toma el siguiente que sí", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, {
          qty: 5,
          unitCostPyg: 11_972,
          openedAt: "2026-02-15T10:00:00Z",
        });
        const enough = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
          openedAt: "2026-03-01T10:00:00Z",
        });
        await seedSupplies(scenario);

        const planned = await planOk(scenario);

        expect(planned.order.sourceLotId).toBe(enough);
      });

      it("si ningún frasco abierto alcanza solo se rechaza y dice que hay que abrir uno: no abre ninguno (irreversible)", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 6, unitCostPyg: 11_972 });
        await seedBulkLot(scenario.bulkVariantId, { qty: 6, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const lotsBefore = await testDb.superuserClient.query(
          `SELECT count(*)::int AS n FROM app.inventory_lots WHERE tenant_id = $1`,
          [TENANT_ID],
        );
        const ordersBefore = await countWorkOrders();

        const response = await plan(scenario);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_NO_BULK_AVAILABLE");
        expect(response.json().error.message).toContain("Abrí un frasco");
        expect(response.json().error.data.details).toEqual({
          requiredMl: 10.2,
          largestAvailableMl: 6,
        });
        const lotsAfter = await testDb.superuserClient.query(
          `SELECT count(*)::int AS n FROM app.inventory_lots WHERE tenant_id = $1`,
          [TENANT_ID],
        );
        expect(lotsAfter.rows[0].n).toBe(lotsBefore.rows[0].n);
        expect(await countWorkOrders()).toBe(ordersBefore);
      });

      it("sin ningún granel abierto también se rechaza con el mismo mensaje", async () => {
        const scenario = await createScenario();
        await seedSupplies(scenario);

        const response = await plan(scenario);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_NO_BULK_AVAILABLE");
      });

      it("un lote de granel que todavía no se abrió (available) no es granel decantable", async () => {
        const scenario = await createScenario();
        const closed = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
          status: "available",
        });
        await seedSupplies(scenario);

        const response = await plan(scenario, { sourceLotId: closed });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_SOURCE_LOT_NOT_DECANTABLE");
      });

      it("con sourceLotId se usa ese frasco aunque haya otro de apertura más antigua", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
          openedAt: "2026-02-15T10:00:00Z",
        });
        const chosen = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
          openedAt: "2026-03-01T10:00:00Z",
        });
        await seedSupplies(scenario);

        const planned = await planOk(scenario, { sourceLotId: chosen });

        expect(planned.order.sourceLotId).toBe(chosen);
      });

      it("con sourceLotId que no alcanza se rechaza por granel insuficiente, sin saltar a otro frasco", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        const short = await seedBulkLot(scenario.bulkVariantId, { qty: 6, unitCostPyg: 11_972 });
        await seedSupplies(scenario);

        const response = await plan(scenario, { sourceLotId: short });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_INSUFFICIENT_BULK");
      });

      it("con sourceLotId de otro granel (otra variante) se rechaza", async () => {
        const scenario = await createScenario();
        const otherScenario = await createScenario();
        const foreignBulk = await seedBulkLot(otherScenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);

        const response = await plan(scenario, { sourceLotId: foreignBulk });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_SOURCE_LOT_VARIANT_MISMATCH");
      });

      it("un sellado abierto no es granel: aunque comparta el estado open_for_decant, se rechaza (RN-FRA-07)", async () => {
        const scenario = await createScenario();
        // Un decant mal configurado cuyo origen es una variante SELLADA: el único
        // camino por el que un lote sellado llega a ser candidato. Lo lleva a ese
        // estado un UPDATE directo (el ETL, una carga a mano): desde WP-C08m el catálogo
        // ya no deja fijar un origen que no sea el granel (RN-CAT-06). Lo que frena la
        // planificación es el tipo de variante del lote, no su estado.
        const sealedVariant = await createVariant(
          scenario.productId,
          `SELLADO-${scenarioCounter}`,
          {
            variantType: "sealed",
            uom: "unit",
            sizeMl: 100,
          },
        );
        const misconfiguredDecant = await createVariant(
          scenario.productId,
          `DECANT-SELLADO-${scenarioCounter}`,
          {
            variantType: "decant",
            uom: "ml",
            sizeMl: 5,
            productionMode: "made_to_order",
            sourceVariantId: scenario.bulkVariantId,
          },
        );
        await testDb.superuserClient.query(
          `UPDATE app.product_variants SET source_variant_id = $1 WHERE id = $2`,
          [sealedVariant, misconfiguredDecant],
        );
        // Un sellado abierto no admite movimientos (RN-LOT-03): se recibe y
        // recién después pasa a open_for_decant.
        const openedSealedLot = await seedLot(sealedVariant, "unit", {
          qty: 1,
          unitCostPyg: 1_496_500,
        });
        await testDb.superuserClient.query(
          `UPDATE app.inventory_lots SET status = 'open_for_decant', opened_at = '2026-03-01T10:00:00Z'
          WHERE id = $1`,
          [openedSealedLot],
        );

        const response = await plan(scenario, {
          targetVariantId: misconfiguredDecant,
          sourceLotId: openedSealedLot,
        });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_SOURCE_LOT_NOT_DECANTABLE");
      });

      it("con un sourceLotId que no existe se responde 404", async () => {
        const scenario = await createScenario();

        const response = await plan(scenario, {
          sourceLotId: "00000000-0000-4000-a000-000000000000",
        });

        expect(response.statusCode).toBe(404);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-EST-03 · iniciar la orden: pending → in_progress", () => {
      it("pasa la orden a en curso sin tocar el inventario", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const planned = await planOk(scenario);

        const started = await startOk(planned.order.id);

        expect(started).toMatchObject({ id: planned.order.id, status: "in_progress" });
        expect(await onHand(bulkLotId)).toBe("114.650");
      });

      it("iniciar una orden que ya está en curso se rechaza con un mensaje claro", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const response = await start(orderId);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_INVALID_TRANSITION");
        expect(response.json().error.message).toBe(
          "La orden está en curso y no admite esta acción.",
        );
      });

      it("una orden inexistente responde 404", async () => {
        const response = await start("00000000-0000-4000-a000-000000000000");

        expect(response.statusCode).toBe(404);
      });

      it("si otra transacción ya la está tomando, la segunda espera, relee y se rechaza: no la pisa", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const planned = await planOk(scenario);

        // Dos peticiones simultáneas no prueban el bloqueo (se ordenan solas, y
        // sin él pasan igual). Esto sí: otra transacción deja la orden en curso
        // SIN confirmar mientras la petición arranca. Con el bloqueo espera,
        // relee y responde 409; sin él lee `pending`, espera en el UPDATE y la
        // pisa con un 200.
        await testDb.superuserClient.query("BEGIN");
        let released = false;
        try {
          await testDb.superuserClient.query(
            `UPDATE app.decant_work_orders SET status = 'in_progress' WHERE id = $1`,
            [planned.order.id],
          );
          let settled = false;
          const pending = start(planned.order.id).then((response) => {
            settled = true;
            return response;
          });
          await new Promise((resolve) => setTimeout(resolve, 500));
          expect(settled).toBe(false);
          await testDb.superuserClient.query("COMMIT");
          released = true;

          const response = await pending;

          expect(response.statusCode).toBe(409);
          expect(errorCode(response)).toBe("CONFLICT_INVALID_TRANSITION");
        } finally {
          if (!released) await testDb.superuserClient.query("ROLLBACK");
        }
      });
    });

    // -------------------------------------------------------------------
    describe("RN-FRA-03 / RN-FRA-04 · ejecutar consume todo en una transacción, con la merma real", () => {
      it("el ejemplo verificado de Layton: COGS 131.210 = líquido 119.720 + merma 4.190 + insumos 7.300 (RF-FRA-04)", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        expect(executed.cogs).toBe("131210");
        expect(executed.costBreakdown).toEqual({
          liquid: "119720",
          waste: "4190",
          supplies: "7300",
        });
        expect(executed.skippedOptionalComponentIds).toEqual([]);
      });

      it("descuenta del granel el líquido y la merma real, y un insumo de cada uno, en el ledger (RF-FRA-03)", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        const movements = await movementsOfOrder(orderId);
        expect(movements).toHaveLength(5);
        expect(movements).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              movement_type: "decant_consumption",
              qty: "-10.000",
              total_cost_pyg: "119720",
              variant_id: scenario.bulkVariantId,
              reference_type: "decant_work_order",
            }),
            expect.objectContaining({
              movement_type: "waste",
              qty: "-0.350",
              total_cost_pyg: "4190",
              variant_id: scenario.bulkVariantId,
            }),
            expect.objectContaining({
              movement_type: "bom_consumption",
              qty: "-1.000",
              total_cost_pyg: "4500",
              variant_id: scenario.vialVariantId,
            }),
            expect.objectContaining({
              movement_type: "bom_consumption",
              qty: "-1.000",
              total_cost_pyg: "2500",
              variant_id: scenario.atomizerVariantId,
            }),
            expect.objectContaining({
              movement_type: "bom_consumption",
              qty: "-1.000",
              total_cost_pyg: "300",
              variant_id: scenario.labelVariantId,
            }),
          ]),
        );
        expect(await onHand(bulkLotId)).toBe("104.300");
        expect(await onHandOfVariant(scenario.vialVariantId)).toBe("99.000");
      });

      it("cada salida registra su capa de costo, y la suma de las capas es el COGS", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        const allocations = await testDb.superuserClient.query(
          `SELECT count(*)::int AS capas, sum(a.total_cost_pyg)::text AS total
           FROM app.movement_cost_allocations a
           JOIN app.inventory_movements m ON m.id = a.movement_id
          WHERE m.reference_id = $1`,
          [orderId],
        );
        expect(allocations.rows[0]).toEqual({ capas: 5, total: "131210" });
      });

      it("deja la orden ejecutada con la merma real, el ejecutor de la sesión y el momento del reloj (RF-FRA-02)", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        expect(executed.order).toMatchObject({
          id: orderId,
          status: "done",
          wasteExpected: 0.2,
          wasteActual: 0.35,
          executedBy: STAFF_OWNER_ID,
          executedAt: EXECUTED_AT,
        });
        expect(executed.movements).toHaveLength(5);
      });

      it("la proyección de saldos no deriva del ledger tras ejecutar (v_balance_drift vacía)", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        expect(await driftRows()).toBe(0);
      });

      it("deja el rastro en audit_log con el ejecutor y el COGS", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        const audit = await testDb.superuserClient.query(
          `SELECT actor_id, after->>'cogsPyg' AS cogs, after->>'wasteActual' AS waste
           FROM app.audit_log
          WHERE action = 'inventory.decant.execute' AND entity_id = $1`,
          [orderId],
        );
        expect(audit.rows).toEqual([{ actor_id: STAFF_OWNER_ID, cogs: "131210", waste: "0.35" }]);
      });

      it("WP-C19b · RN-FRA-04 · el depósito (stock:read + decant:execute, sin sales.order:*) ejecuta y el costo llega a la línea y al pedido: Σ líneas = pedido = Σ capas, sin deriva", async () => {
        const permissions = await testDb.superuserClient.query(
          `SELECT array_agg(rp.permission_code ORDER BY rp.permission_code) AS codes
             FROM app.role_permissions rp JOIN app.roles r ON r.id = rp.role_id
            WHERE r.tenant_id = $1 AND r.code = 'deposito'`,
          [TENANT_ID],
        );
        const codes = permissions.rows[0].codes as string[];
        expect(codes).toEqual(
          expect.arrayContaining(["inventory.stock:read", "inventory.decant:execute"]),
        );
        expect(codes.filter((code) => code.startsWith("sales.order"))).toEqual([]);
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        const deposito = await loginAs(STAFF_DEPOSITO_EMAIL);

        const response = await mutateAs(deposito, "inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        expect(response.statusCode).toBe(200);
        const totals = await testDb.superuserClient.query(
          `SELECT o.cogs_pyg::text AS order_cogs,
                  (SELECT sum(l.cogs_pyg)::text FROM app.sale_order_lines l WHERE l.sale_order_id = o.id) AS lines_cogs,
                  (SELECT sum(a.total_cost_pyg)::text
                     FROM app.movement_cost_allocations a
                     JOIN app.inventory_movements m ON m.id = a.movement_id
                    WHERE m.reference_id = $2) AS layers_cogs
             FROM app.sale_orders o WHERE o.id = $1`,
          [scenario.saleOrderId, orderId],
        );
        expect(totals.rows[0]).toEqual({
          order_cogs: "131210",
          lines_cogs: "131210",
          layers_cogs: "131210",
        });
        expect(await driftRows()).toBe(0);
      });

      it("WP-C19b · una orden sin línea de venta (la columna es nullable) se ejecuta igual y no toca ningún costo de venta", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        await testDb.superuserClient.query(
          "UPDATE app.decant_work_orders SET sale_order_line_id = NULL WHERE id = $1",
          [orderId],
        );

        const executed = await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        expect(executed.cogs).toBe("131210");
        const sale = await testDb.superuserClient.query(
          `SELECT o.cogs_pyg::text AS order_cogs,
                  (SELECT COALESCE(sum(cogs_pyg), 0)::text FROM app.sale_order_lines WHERE sale_order_id = o.id) AS lines_cogs
             FROM app.sale_orders o WHERE o.id = $1`,
          [scenario.saleOrderId],
        );
        expect(sale.rows[0]).toEqual({ order_cogs: "0", lines_cogs: "0" });
        expect(await driftRows()).toBe(0);
      });

      it("WP-C19b · una orden ligada a una línea de venta le suma su COGS (131.210) a la línea y al pedido, y el rastro de auditoría nombra la línea", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        const sale = await testDb.superuserClient.query(
          `SELECT o.cogs_pyg::text AS order_cogs, l.cogs_pyg::text AS line_cogs, l.id AS line_id
             FROM app.sale_orders o JOIN app.sale_order_lines l ON l.sale_order_id = o.id
            WHERE o.id = $1`,
          [scenario.saleOrderId],
        );
        expect(sale.rows).toHaveLength(1);
        expect(sale.rows[0]).toMatchObject({ order_cogs: "131210", line_cogs: "131210" });
        const audit = await testDb.superuserClient.query(
          "SELECT after FROM app.audit_log WHERE action = 'inventory.decant.execute' AND entity_id = $1",
          [orderId],
        );
        expect(audit.rows[0].after).toMatchObject({
          saleOrderId: scenario.saleOrderId,
          saleOrderLineId: sale.rows[0].line_id,
        });
        expect(await driftRows()).toBe(0);
      });

      it("ejecutar sin merma real se rechaza y no consume nada (RF-FRA-05)", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const response = await mutate("inventory.decant.execute", { workOrderId: orderId });

        expect(response.statusCode).toBe(400);
        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await movementsOfOrder(orderId)).toEqual([]);
      });

      it("una orden que todavía no se inició no se puede ejecutar: primero se toma", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const planned = await planOk(scenario);

        const response = await execute(planned.order.id, 0.35);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_ORDER_NOT_STARTED");
        expect(await onHand(bulkLotId)).toBe("114.650");
      });

      it("una orden ya ejecutada no se ejecuta dos veces: el saldo se descuenta una sola vez", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        const response = await execute(orderId, 0.35);

        expect(response.statusCode).toBe(409);
        expect(response.json().error.message).toBe(
          "La orden está ejecutada y no admite esta acción.",
        );
        expect(await onHand(bulkLotId)).toBe("104.300");
      });

      it("una merma real de 0 es una declaración válida: se ejecuta sin movimiento de merma", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0,
        });

        expect(executed.order.wasteActual).toBe(0);
        expect(executed.costBreakdown.waste).toBe("0");
        expect(executed.movements).toHaveLength(4);
      });

      it("cada insumo sale de su lote más antiguo (FIFO), no del último cargado", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        const newer = await seedSupplyLot(scenario.vialVariantId, {
          qty: 50,
          unitCostPyg: 5_000,
          receivedAt: "2026-02-01T10:00:00Z",
        });
        const older = await seedSupplyLot(scenario.vialVariantId, {
          qty: 50,
          unitCostPyg: 4_500,
          receivedAt: "2026-01-01T10:00:00Z",
        });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 100, unitCostPyg: 2_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 100, unitCostPyg: 300 });
        const orderId = await plannedAndStarted(scenario);

        const executed = await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        expect(await onHand(older)).toBe("49.000");
        expect(await onHand(newer)).toBe("50.000");
        expect(executed.costBreakdown.supplies).toBe("7300");
      });
    });

    // -------------------------------------------------------------------
    describe("Casos borde 2, 3 y 4 de docs/domain-rules.md · lo que falla en la ejecución", () => {
      it("caso 2 · una merma real mayor a la reservada se permite y se consume lo real", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 20,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.5,
        });

        expect(executed.order).toMatchObject({ wasteExpected: 0.2, wasteActual: 0.5 });
        expect(executed.costBreakdown.waste).toBe("5986");
        expect(await onHand(bulkLotId)).toBe("9.500");
      });

      it("caso 2 · si la merma real no cabe en el granel, no se ejecuta nada y la orden queda en curso", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 10.2,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const response = await execute(orderId, 0.5);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_INSUFFICIENT_BULK_FOR_ACTUAL");
        expect(response.json().error.data.details).toEqual({ required: 10.5, available: 10.2 });
        expect(await onHand(bulkLotId)).toBe("10.200");
        expect(await onHandOfVariant(scenario.vialVariantId)).toBe("100.000");
        expect(await movementsOfOrder(orderId)).toEqual([]);
        const order = await testDb.superuserClient.query(
          `SELECT status::text AS status FROM app.decant_work_orders WHERE id = $1`,
          [orderId],
        );
        expect(order.rows[0].status).toBe("in_progress");
      });

      it("caso 3 · si falta un insumo obligatorio se rechaza todo: no se consume ni el granel ni los otros insumos", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        await drainSupply(scenario.atomizerVariantId);

        const response = await execute(orderId, 0.35);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_MISSING_BOM_COMPONENT");
        expect(response.json().error.data.details.componentVariantId).toBe(
          scenario.atomizerVariantId,
        );
        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await onHandOfVariant(scenario.vialVariantId)).toBe("100.000");
        expect(await movementsOfOrder(orderId)).toEqual([]);
        const order = await testDb.superuserClient.query(
          `SELECT status::text AS status FROM app.decant_work_orders WHERE id = $1`,
          [orderId],
        );
        expect(order.rows[0].status).toBe("in_progress");
      });

      it("caso 4 · si falta un insumo opcional se ejecuta sin él y queda dicho en el movimiento del líquido", async () => {
        const scenario = await createScenario({ labelOptional: true });
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        await drainSupply(scenario.labelVariantId);

        const executed = await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        expect(executed.skippedOptionalComponentIds).toEqual([scenario.labelVariantId]);
        expect(executed.costBreakdown.supplies).toBe("7000");
        expect(executed.cogs).toBe("130910");
        const movements = await movementsOfOrder(orderId);
        expect(movements).toHaveLength(4);
        expect(movements).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              movement_type: "decant_consumption",
              note: `Ejecutada sin el insumo opcional faltante: ${scenario.labelSku}.`,
            }),
          ]),
        );
      });

      it("un insumo repartido entre lotes que ninguno cubre solo se rechaza con un mensaje que lo dice, y no se consume nada (WP-C13f lo resuelve)", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplyLot(scenario.vialVariantId, { qty: 2, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.vialVariantId, { qty: 2, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 100, unitCostPyg: 2_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 100, unitCostPyg: 300 });
        const planned = await planOk(scenario, { qtyUnits: 3 });
        await startOk(planned.order.id);

        const response = await execute(planned.order.id, 0.35);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_BOM_COMPONENT_SPLIT_ACROSS_LOTS");
        expect(response.json().error.message).toContain("repartido entre 2 lotes");
        expect(response.json().error.data.details).toEqual({
          componentVariantId: scenario.vialVariantId,
          required: 3,
          available: 4,
          lots: 2,
        });
        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await onHandOfVariant(scenario.vialVariantId)).toBe("4.000");
        expect(await movementsOfOrder(planned.order.id)).toEqual([]);
      });

      it("un insumo OPCIONAL repartido entre lotes tampoco se omite en silencio: hay stock y el COGS no puede quedar sin su costo", async () => {
        const scenario = await createScenario({ labelOptional: true });
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplyLot(scenario.vialVariantId, { qty: 100, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 100, unitCostPyg: 2_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 2, unitCostPyg: 300 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 2, unitCostPyg: 300 });
        const planned = await planOk(scenario, { qtyUnits: 3 });
        await startOk(planned.order.id);

        const response = await execute(planned.order.id, 0.35);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_BOM_COMPONENT_SPLIT_ACROSS_LOTS");
        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await onHandOfVariant(scenario.labelVariantId)).toBe("4.000");
        expect(await movementsOfOrder(planned.order.id)).toEqual([]);
      });

      // Revisión cruzada de WP-C13: 10 + 0.274 da 10.274000000000001 en punto
      // flotante y la comparación exacta rechazaba el último líquido de un frasco
      // (la orden quedaba en curso sin salida hasta WP-C13c). Se arregló en
      // `Quantity` (packages/domain).
      it("RN-FRA-03 · el granel que alcanza justo (10,274 ml para 10 ml y 0,274 ml de merma real) se ejecuta y queda en cero", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 10.274,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.274,
        });

        expect(executed.order.status).toBe("done");
        expect(await onHand(bulkLotId)).toBe("0.000");
        expect(await driftRows()).toBe(0);
      });

      it("ejecutar con la misma Idempotency-Key devuelve la misma respuesta y consume una sola vez", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        const payload = { workOrderId: orderId, wasteActual: 0.35 };

        const first = await mutate("inventory.decant.execute", payload, {
          "idempotency-key": "ejecutar-1",
        });
        const second = await mutate("inventory.decant.execute", payload, {
          "idempotency-key": "ejecutar-1",
        });

        expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
        expect(second.json().result.data.cogs).toBe(first.json().result.data.cogs);
        expect(await movementsOfOrder(orderId)).toHaveLength(5);
        expect(await onHand(bulkLotId)).toBe("104.300");
      });

      it("un granel que deja de ser decantable entre planificar y ejecutar se rechaza y no consume nada", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        await testDb.superuserClient.query(
          `UPDATE app.inventory_lots SET status = 'quarantine' WHERE id = $1`,
          [bulkLotId],
        );

        const response = await execute(orderId, 0.35);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_SOURCE_LOT_NOT_DECANTABLE");
        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await movementsOfOrder(orderId)).toEqual([]);
      });

      it("un insumo en cuarentena no se consume: cuenta como faltante y no se ejecuta nada", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        const vialLotId = await seedSupplyLot(scenario.vialVariantId, {
          qty: 100,
          unitCostPyg: 4_500,
        });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 100, unitCostPyg: 2_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 100, unitCostPyg: 300 });
        const orderId = await plannedAndStarted(scenario);
        await testDb.superuserClient.query(
          `UPDATE app.inventory_lots SET status = 'quarantine' WHERE id = $1`,
          [vialLotId],
        );

        const response = await execute(orderId, 0.35);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_MISSING_BOM_COMPONENT");
        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await onHand(vialLotId)).toBe("100.000");
        expect(await movementsOfOrder(orderId)).toEqual([]);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-LOT-05 · bloqueo de lotes: las ejecuciones simultáneas sobre el mismo granel se serializan", () => {
      it("con granel para una sola, la segunda ve el saldo real, falla y el saldo nunca queda negativo", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 25,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        // Planificar reserva (WP-C18b): con 10,5 ml la segunda orden ya no se
        // planifica. Las dos nacen con granel de sobra, y recién después un faltante
        // real (una baja de ajuste) deja 10,5 ml, justo para una: la carrera de
        // las dos ejecuciones sobre el mismo lote es la misma de siempre.
        const first = await plannedAndStarted(scenario);
        const second = await plannedAndStarted(scenario);
        await testDb.superuserClient.query(
          `INSERT INTO app.inventory_movements
             (tenant_id, lot_id, variant_id, qty, uom, movement_type, created_by)
           VALUES ($1, $2, $3, -14.5, 'ml', 'adjustment', $4)`,
          [TENANT_ID, bulkLotId, scenario.bulkVariantId, STAFF_OWNER_ID],
        );

        const responses = await Promise.all([execute(first, 0.35), execute(second, 0.35)]);

        expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
        expect(await onHand(bulkLotId)).toBe("0.150");
        expect(await driftRows()).toBe(0);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-LOT-05 · la ejecución bloquea el granel antes de leer su saldo", () => {
      it("si otra transacción tiene el lote, la ejecución espera y recién entonces consume", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const status = await requestWaitsForLotLock(bulkLotId, () => execute(orderId, 0.35));

        expect(status).toBe(200);
        expect(await onHand(bulkLotId)).toBe("104.300");
      });

      it("toma los lotes en orden ascendente de id aunque el plan no lo dé: con el heap forzado, el granel de id más alto no queda tomado mientras espera el de id más bajo", async () => {
        const scenario = await createScenario();
        // El granel lleva el id MÁS ALTO y se inserta PRIMERO: en un recorrido del
        // heap sale primero. Sin el `ORDER BY` la ejecución lo tomaría antes que
        // los insumos y, con otra ejecución en orden inverso, habría interbloqueo.
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          id: "ffffffff-0000-4000-8000-000000000001",
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        const lowestLotId = await seedSupplyLot(scenario.vialVariantId, {
          id: "00000000-0000-4000-8000-000000000001",
          qty: 100,
          unitCostPyg: 4_500,
        });
        await seedSupplyLot(scenario.atomizerVariantId, {
          id: "00000000-0000-4000-8000-000000000002",
          qty: 100,
          unitCostPyg: 2_500,
        });
        await seedSupplyLot(scenario.labelVariantId, {
          id: "00000000-0000-4000-8000-000000000003",
          qty: 100,
          unitCostPyg: 300,
        });
        const orderId = await plannedAndStarted(scenario);
        let status = 0;

        await withHeapPlansForApiRole(async () => {
          await testDb.superuserClient.query("BEGIN");
          let released = false;
          let pending: Promise<{ statusCode: number }> | undefined;
          try {
            // Otra transacción retiene el lote de id más bajo...
            await testDb.superuserClient.query(
              "SELECT id FROM app.inventory_lots WHERE id = $1 FOR NO KEY UPDATE",
              [lowestLotId],
            );
            pending = execute(orderId, 0.35);
            await waitUntilABackendIsBlockedOnALock();
            // ...y la ejecución, que espera por él, todavía no tiene el granel: NOWAIT
            // lo consigue. Con el orden del heap ya lo tendría tomado y esto falla (55P03).
            await testDb.superuserClient.query(
              "SELECT id FROM app.inventory_lots WHERE id = $1 FOR UPDATE NOWAIT",
              [bulkLotId],
            );
            await testDb.superuserClient.query("COMMIT");
            released = true;
            status = (await pending).statusCode;
          } finally {
            if (!released) {
              await testDb.superuserClient.query("ROLLBACK");
              await pending?.catch(() => undefined);
            }
          }
        });

        expect(status).toBe(200);
        expect(await onHand(bulkLotId)).toBe("104.300");
      });
    });

    // -------------------------------------------------------------------
    describe("RF-FRA-06 · la cola de órdenes pendientes, agrupada por frasco de origen", () => {
      async function clearQueue(): Promise<void> {
        await testDb.superuserClient.query(
          `UPDATE app.decant_work_orders SET status = 'cancelled'
          WHERE tenant_id = $1 AND status IN ('pending', 'in_progress')`,
          [TENANT_ID],
        );
      }

      it("agrupa por frasco, el de apertura más antigua primero, con su saldo y lo que compromete su cola", async () => {
        await clearQueue();
        const scenario = await createScenario();
        // Los ids se fijan al revés de la apertura: el frasco de apertura más
        // antigua lleva el id MÁS ALTO. Con ids aleatorios, un orden por id pasaba
        // esta prueba una de cada dos veces por pura suerte.
        const newerBottle = await seedBulkLot(scenario.bulkVariantId, {
          id: "00000000-0000-4000-8000-0000000000b1",
          qty: 114.65,
          unitCostPyg: 11_972,
          openedAt: "2026-03-01T10:00:00Z",
        });
        const olderBottle = await seedBulkLot(scenario.bulkVariantId, {
          id: "ffffffff-0000-4000-8000-0000000000b2",
          qty: 50,
          unitCostPyg: 11_972,
          openedAt: "2026-02-15T10:00:00Z",
        });
        await seedSupplies(scenario);
        await planOk(scenario, { sourceLotId: newerBottle });
        await planOk(scenario, { sourceLotId: newerBottle, qtyUnits: 2 });
        await planOk(scenario, { sourceLotId: olderBottle });

        const queue = await call<{
          groups: {
            sourceLotId: string;
            onHandMl: number;
            committedMl: number;
            orders: { qtyUnits: number }[];
          }[];
        }>("inventory.decant.list", {});

        expect(queue.groups.map((group) => group.sourceLotId)).toEqual([olderBottle, newerBottle]);
        expect(queue.groups[0]).toMatchObject({ onHandMl: 50, committedMl: 10.2 });
        expect(queue.groups[1]).toMatchObject({ onHandMl: 114.65, committedMl: 30.6 });
        expect(queue.groups[1]!.orders.map((order) => order.qtyUnits)).toEqual([1, 2]);
      });

      it("una orden ejecutada sale de la cola", async () => {
        await clearQueue();
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const done = await plannedAndStarted(scenario);
        await mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: done,
          wasteActual: 0.35,
        });
        const pending = await planOk(scenario);

        const queue = await call<{ groups: { orders: { id: string }[] }[] }>(
          "inventory.decant.list",
          {},
        );

        expect(queue.groups).toHaveLength(1);
        expect(queue.groups[0]!.orders.map((order) => order.id)).toEqual([pending.order.id]);
      });

      it("se puede filtrar por las que ya están en curso", async () => {
        await clearQueue();
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        await planOk(scenario);
        const inProgress = await plannedAndStarted(scenario);

        const queue = await call<{ groups: { orders: { id: string }[] }[] }>(
          "inventory.decant.list",
          { status: "in_progress" },
        );

        expect(queue.groups[0]!.orders.map((order) => order.id)).toEqual([inProgress]);
      });

      it("sin órdenes pendientes la cola está vacía", async () => {
        await clearQueue();

        const queue = await call<{ groups: unknown[] }>("inventory.decant.list", {});

        expect(queue.groups).toEqual([]);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-FRA-01 / RN-FRA-02 / RN-RES-06 · planificar reserva el granel (atado al lote) y los insumos (por variante); ejecutar los libera (WP-C18b)", () => {
      interface ReservationRow {
        variant_id: string;
        lot_id: string | null;
        qty: string;
        reason: string;
        reference_type: string;
        reference_id: string;
        expires_at: Date;
        released_at: Date | null;
        created_by: string;
      }

      async function reservationsOf(orderId: string): Promise<ReservationRow[]> {
        const result = await testDb.superuserClient.query(
          `SELECT variant_id, lot_id, qty::text, reason::text, reference_type, reference_id,
                  expires_at, released_at, created_by
             FROM app.stock_reservations WHERE reference_id = $1 ORDER BY created_at, id`,
          [orderId],
        );
        return result.rows;
      }

      async function stockOf(variantId: string) {
        const result = await testDb.superuserClient.query(
          `SELECT on_hand::float AS on_hand, reserved::float AS reserved, available::float AS available
             FROM app.v_stock_available WHERE variant_id = $1`,
          [variantId],
        );
        return result.rows[0];
      }

      it("el granel va atado al lote elegido y cada insumo del BOM a su variante, con el vencimiento de un plan (30 días)", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);

        const planned = await planOk(scenario);

        const rows = await reservationsOf(planned.order.id);
        expect(rows).toHaveLength(4);
        // Las cuatro nacen en la misma transacción (mismo created_at): el orden no es parte del contrato.
        expect(rows.map((row) => [row.variant_id, row.lot_id, row.qty])).toEqual(
          expect.arrayContaining([
            [scenario.bulkVariantId, bulkLotId, "10.200"],
            [scenario.vialVariantId, null, "1.000"],
            [scenario.atomizerVariantId, null, "1.000"],
            [scenario.labelVariantId, null, "1.000"],
          ]),
        );
        expect(
          rows.every(
            (row) =>
              row.reason === "decant_hold" &&
              row.reference_type === "decant_work_order" &&
              row.released_at === null &&
              row.created_by === STAFF_OWNER_ID &&
              row.expires_at.toISOString() === "2099-01-31T12:00:00.000Z",
          ),
        ).toBe(true);
        // Reservar no consume (RN-FRA-01): el saldo no se movió, el disponible sí.
        expect(await stockOf(scenario.bulkVariantId)).toEqual({
          on_hand: 114.65,
          reserved: 10.2,
          available: 104.45,
        });
        expect(await stockOf(scenario.vialVariantId)).toEqual({
          on_hand: 100,
          reserved: 1,
          available: 99,
        });
      });

      it("dos planes no comprometen el mismo granel: con 15 ml, el primero reserva 10,2 y el segundo ve 4,8 y se rechaza", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 15, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        await planOk(scenario);
        const ordersBefore = await countWorkOrders();

        const second = await plan(scenario);

        expect(second.statusCode).toBe(409);
        expect(errorCode(second)).toBe("CONFLICT_NO_BULK_AVAILABLE");
        expect(second.json().error.data.details).toEqual({
          requiredMl: 10.2,
          largestAvailableMl: 4.8,
        });
        expect(await countWorkOrders()).toBe(ordersBefore);
      });

      it("con el lote pedido a mano (sourceLotId) también cuenta lo reservado: CONFLICT_INSUFFICIENT_BULK con el disponible neto", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 15,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        await planOk(scenario, { sourceLotId: bulkLotId });

        const second = await plan(scenario, { sourceLotId: bulkLotId });

        expect(second.statusCode).toBe(409);
        expect(errorCode(second)).toBe("CONFLICT_INSUFFICIENT_BULK");
        expect(second.json().error.data.details).toEqual({ required: 10.2, available: 4.8 });
      });

      it("lo que no alcanza en un frasco se busca en el siguiente: el segundo plan va al otro lote abierto", async () => {
        const scenario = await createScenario();
        const older = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12,
          unitCostPyg: 11_972,
          openedAt: "2026-02-15T10:00:00Z",
        });
        const newer = await seedBulkLot(scenario.bulkVariantId, {
          qty: 50,
          unitCostPyg: 11_972,
          openedAt: "2026-03-01T10:00:00Z",
        });
        await seedSupplies(scenario);

        const first = await planOk(scenario);
        const second = await planOk(scenario);

        expect(first.order.sourceLotId).toBe(older);
        expect(second.order.sourceLotId).toBe(newer);
      });

      it("un insumo reservado tampoco se ofrece dos veces: con un solo vial, el primer plan lo reserva y el segundo se rechaza", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplyLot(scenario.vialVariantId, { qty: 1, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 100, unitCostPyg: 2_500 });
        await seedSupplyLot(scenario.labelVariantId, { qty: 100, unitCostPyg: 300 });
        await planOk(scenario);

        const second = await plan(scenario);

        expect(second.statusCode).toBe(409);
        expect(errorCode(second)).toBe("CONFLICT_INSUFFICIENT_BOM_COMPONENT");
        expect(second.json().error.data.details).toMatchObject({
          componentVariantId: scenario.vialVariantId,
          required: 1,
          available: 0,
        });
      });

      it("un plan rechazado no deja ninguna reserva a medias", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplyLot(scenario.vialVariantId, { qty: 100, unitCostPyg: 4_500 });
        await seedSupplyLot(scenario.atomizerVariantId, { qty: 100, unitCostPyg: 2_500 });
        // Sin etiquetas: el plan falla después de haber leído el granel.

        const response = await plan(scenario);

        expect(response.statusCode).toBe(409);
        const reserved = await testDb.superuserClient.query(
          `SELECT count(*)::int AS n FROM app.stock_reservations WHERE variant_id = ANY($1::uuid[])`,
          [[scenario.bulkVariantId, scenario.vialVariantId, scenario.atomizerVariantId]],
        );
        expect(reserved.rows[0].n).toBe(0);
      });

      it("ejecutar libera todo lo que la orden reservó (released_at del reloj) y el consumo sale del saldo", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const response = await execute(orderId, 0.35);

        expect(response.statusCode).toBe(200);
        const rows = await reservationsOf(orderId);
        expect(rows).toHaveLength(4);
        expect(rows.every((row) => row.released_at?.toISOString() === EXECUTED_AT)).toBe(true);
        expect(await onHand(bulkLotId)).toBe("104.300");
        expect(await stockOf(scenario.bulkVariantId)).toEqual({
          on_hand: 104.3,
          reserved: 0,
          available: 104.3,
        });
        const audit = await testDb.superuserClient.query(
          `SELECT after FROM app.audit_log WHERE entity_id = $1 AND action = 'inventory.decant.execute'`,
          [orderId],
        );
        expect(audit.rows[0].after.reservationsReleased).toBe(4);
        expect(await driftRows()).toBe(0);
      });

      it("si el BOM cambió entre planificar y ejecutar, se consume el de hoy y la diferencia se libera: el insumo que salió del BOM no queda reservado", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        await testDb.superuserClient.query(
          `DELETE FROM app.bom_components WHERE parent_variant_id = $1 AND component_variant_id = $2`,
          [scenario.decantVariantId, scenario.labelVariantId],
        );

        const response = await execute(orderId, 0.35);

        expect(response.statusCode).toBe(200);
        expect((await reservationsOf(orderId)).every((row) => row.released_at !== null)).toBe(true);
        // Las etiquetas no se consumieron (ya no están en el BOM) y tampoco quedan reservadas.
        expect(await stockOf(scenario.labelVariantId)).toEqual({
          on_hand: 100,
          reserved: 0,
          available: 100,
        });
        expect(await onHandOfVariant(scenario.vialVariantId)).toBe("99.000");
      });

      /** Dice si OTRA conexión tiene la fila tomada: `FOR UPDATE NOWAIT` desde una sonda propia. */
      async function isHeldByAnother(
        table: "product_variants" | "inventory_lots" | "decant_work_orders",
        id: string,
      ): Promise<boolean> {
        const probe = new Client({ connectionString: testDb.connectionUri });
        await probe.connect();
        try {
          await probe.query("BEGIN");
          try {
            await probe.query(`SELECT id FROM app.${table} WHERE id = $1 FOR UPDATE NOWAIT`, [id]);
            return false;
          } catch (error) {
            if ((error as { code?: string }).code === "55P03") return true;
            throw error;
          } finally {
            await probe.query("ROLLBACK");
          }
        } finally {
          await probe.end();
        }
      }

      it("RN-RES-07 · si el BOM cambió, el componente que salió del BOM entra en el mismo bloqueo y en orden: esperándolo, la ejecución no tiene tomado nada más", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        // Un componente con el id MÁS BAJO de todos: es el primero del orden ascendente.
        const retiredVariantId = "00000000-0000-4000-8000-00000000c18b";
        await testDb.superuserClient.query(
          `INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg)
           VALUES ($1, $2, $3, $4, 'supply', 'unit', 0)`,
          [retiredVariantId, TENANT_ID, scenario.productId, `RETIRADO-${scenarioCounter}`],
        );
        await seedSupplyLot(retiredVariantId, { qty: 100, unitCostPyg: 100 });
        await mutateOk("catalog.bom.create", {
          parentVariantId: scenario.decantVariantId,
          componentVariantId: retiredVariantId,
          qtyPerUnit: 1,
          uom: "unit",
        });
        const orderId = await plannedAndStarted(scenario);
        // El BOM de hoy ya no lo tiene, pero la orden lo tiene reservado: lo suelta
        // `releaseReservationsOf`, que lo pediría tarde si no entrara en el bloqueo de antes.
        await testDb.superuserClient.query(
          `DELETE FROM app.bom_components WHERE parent_variant_id = $1 AND component_variant_id = $2`,
          [scenario.decantVariantId, retiredVariantId],
        );
        let status = 0;

        await testDb.superuserClient.query("BEGIN");
        let released = false;
        let pending: Promise<{ statusCode: number }> | undefined;
        try {
          // Otra transacción retiene el componente retirado...
          await testDb.superuserClient.query(
            "SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE",
            [retiredVariantId],
          );
          pending = execute(orderId, 0.35);
          await waitUntilABackendIsBlockedOnALock();
          // ...y la ejecución, que lo espera, todavía no tiene el granel ni los insumos del
          // BOM de hoy. Con el componente retirado tomado AL FINAL ya los tendría (y quien
          // lo retiene y pida uno de ellos se interbloquearía con ella).
          expect(await isHeldByAnother("product_variants", scenario.bulkVariantId)).toBe(false);
          expect(await isHeldByAnother("product_variants", scenario.vialVariantId)).toBe(false);
          expect(await isHeldByAnother("inventory_lots", bulkLotId)).toBe(false);
          await testDb.superuserClient.query("COMMIT");
          released = true;
          status = (await pending).statusCode;
        } finally {
          if (!released) {
            await testDb.superuserClient.query("ROLLBACK");
            await pending?.catch(() => undefined);
          }
        }

        expect(status).toBe(200);
        expect((await reservationsOf(orderId)).every((row) => row.released_at !== null)).toBe(true);
        expect(await stockOf(retiredVariantId)).toEqual({
          on_hand: 100,
          reserved: 0,
          available: 100,
        });
      });

      it("una ejecución que se rechaza no libera nada: la reserva sigue ahí hasta que la orden se resuelva", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 10.5, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const response = await execute(orderId, 5);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_INSUFFICIENT_BULK_FOR_ACTUAL");
        expect((await reservationsOf(orderId)).every((row) => row.released_at === null)).toBe(true);
      });

      it("el gancho de cancelar (WP-C13c) libera las reservas de la orden, una sola vez, y devuelve el disponible", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const planned = await planOk(scenario);
        // Liberar exige la sesión viva de quien lo hace (la política de la tabla, 0041).
        const liveSession = await testDb.superuserClient.query(
          `SELECT id FROM app.staff_sessions WHERE staff_user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
          [STAFF_OWNER_ID],
        );
        const session = {
          userId: STAFF_OWNER_ID,
          tenantId: TENANT_ID,
          audience: "staff" as const,
          sessionId: liveSession.rows[0].id as string,
        };
        const release = () =>
          withTenantTx(db, session, (tx) =>
            releaseReservationsOf(tx, session, DECANT_WORK_ORDER_REFERENCE, planned.order.id, {
              clock: createManualClock(new Date(EXECUTED_AT)),
            }),
          );

        const first = await release();
        const second = await release();

        expect(first).toBe(4);
        expect(second).toBe(0);
        expect(await stockOf(scenario.bulkVariantId)).toEqual({
          on_hand: 114.65,
          reserved: 0,
          available: 114.65,
        });
      });

      // ---------------------------------------------------------------
      // WP-C13c · cancelar una orden de fraccionamiento (RN-EST-03, RN-FRA-03).
      // ---------------------------------------------------------------
      function cancelOrder(
        workOrderId: string,
        reason = "El granel no alcanza",
        headers: Record<string, string> = {},
      ) {
        return mutate("inventory.decant.cancel", { workOrderId, reason }, headers);
      }

      async function statusOf(orderId: string): Promise<string> {
        const result = await testDb.superuserClient.query(
          `SELECT status::text AS status FROM app.decant_work_orders WHERE id = $1`,
          [orderId],
        );
        return result.rows[0].status;
      }

      async function movementCount(): Promise<number> {
        const result = await testDb.superuserClient.query(
          `SELECT count(*)::int AS n FROM app.inventory_movements WHERE tenant_id = $1`,
          [TENANT_ID],
        );
        return result.rows[0].n;
      }

      /** Una orden planificada (y, si se pide, iniciada) con su granel y sus insumos sembrados. */
      async function plannedOrder(started: boolean, saleStatus = "paid") {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const planned = await planOk(scenario);
        if (started) await startOk(planned.order.id);
        if (saleStatus !== "paid") await setSaleStatus(scenario.saleOrderId, saleStatus);
        return {
          scenario,
          bulkLotId,
          orderId: planned.order.id,
          lineId: planned.order.saleOrderLineId,
        };
      }

      it.each([
        ["pendiente", false],
        ["en curso", true],
      ])(
        "una orden %s se cancela: suelta todo lo que reservó, no escribe un movimiento y deja el saldo y el costo intactos",
        async (_label, started) => {
          const { scenario, bulkLotId, orderId } = await plannedOrder(started);
          const movementsBefore = await movementCount();
          expect(
            (await reservationsOf(orderId)).filter((row) => row.released_at === null),
          ).toHaveLength(4);

          const response = await cancelOrder(orderId);

          expect(response.statusCode).toBe(200);
          const data = response.json().result.data;
          expect(data.order).toMatchObject({ id: orderId, status: "cancelled", wasteActual: null });
          expect(data.reservationsReleased).toBe(4);
          expect(JSON.stringify(data)).not.toMatch(/cogs|cost|landed|supplier|margin/i);
          // Las cuatro reservas (granel e insumos) se soltaron con el reloj; las filas siguen.
          const reservations = await reservationsOf(orderId);
          expect(reservations).toHaveLength(4);
          expect(reservations.every((row) => row.released_at?.toISOString() === EXECUTED_AT)).toBe(
            true,
          );
          // Cancelar no consume: ni un movimiento nuevo, el saldo del granel y el de los insumos igual.
          expect(await movementCount()).toBe(movementsBefore);
          expect(await onHand(bulkLotId)).toBe("114.650");
          expect(await stockOf(scenario.bulkVariantId)).toEqual({
            on_hand: 114.65,
            reserved: 0,
            available: 114.65,
          });
          expect(await stockOf(scenario.vialVariantId)).toEqual({
            on_hand: 100,
            reserved: 0,
            available: 100,
          });
          expect(await driftRows()).toBe(0);
          // Sale de la cola y el rastro dice quién, por qué y qué soltó.
          const queue = await call<{ groups: unknown[] }>("inventory.decant.list", {});
          expect(JSON.stringify(queue)).not.toContain(orderId);
          const audit = await testDb.superuserClient.query(
            `SELECT actor_id, before, after FROM app.audit_log
              WHERE action = 'inventory.decant.cancel' AND entity_id = $1`,
            [orderId],
          );
          expect(audit.rows).toHaveLength(1);
          expect(audit.rows[0].actor_id).toBe(STAFF_OWNER_ID);
          expect(audit.rows[0].before).toEqual({ status: started ? "in_progress" : "pending" });
          expect(audit.rows[0].after).toMatchObject({
            status: "cancelled",
            reason: "El granel no alcanza",
            cause: "manual",
            reservationsReleased: 4,
          });
        },
      );

      it("cancelar permite replanificar la línea (una orden activa por línea) y lo que se soltó vuelve a estar disponible para la nueva", async () => {
        const { scenario, orderId, lineId } = await plannedOrder(true);
        expect(lineId).not.toBeNull();

        expect((await cancelOrder(orderId)).statusCode).toBe(200);
        const replanned = await planOk(scenario, { saleOrderLineId: lineId as string });

        expect(replanned.order.id).not.toBe(orderId);
        expect(replanned.order.status).toBe("pending");
        expect(await stockOf(scenario.bulkVariantId)).toEqual({
          on_hand: 114.65,
          reserved: 10.2,
          available: 104.45,
        });
      });

      it("RN-EST-03 · una orden ejecutada (done) no se cancela: 409, y sus movimientos, su costo y su estado siguen como estaban", async () => {
        const { scenario, bulkLotId, orderId } = await plannedOrder(true);
        expect((await execute(orderId, 0.35)).statusCode).toBe(200);
        const movementsBefore = await movementCount();
        const lineCogs = await testDb.superuserClient.query(
          `SELECT cogs_pyg::text FROM app.sale_orders WHERE id = $1`,
          [scenario.saleOrderId],
        );

        const response = await cancelOrder(orderId);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_INVALID_TRANSITION");
        expect(response.json().error.message).toContain("no se cancela");
        expect(await statusOf(orderId)).toBe("done");
        expect(await movementCount()).toBe(movementsBefore);
        expect(await onHand(bulkLotId)).toBe("104.300");
        expect(await driftRows()).toBe(0);
        expect(
          (
            await testDb.superuserClient.query(
              `SELECT cogs_pyg::text FROM app.sale_orders WHERE id = $1`,
              [scenario.saleOrderId],
            )
          ).rows,
        ).toEqual(lineCogs.rows);
        expect(
          (
            await testDb.superuserClient.query(
              `SELECT count(*)::int AS n FROM app.audit_log WHERE action = 'inventory.decant.cancel' AND entity_id = $1`,
              [orderId],
            )
          ).rows[0].n,
        ).toBe(0);
      });

      it("una orden ya cancelada no se cancela otra vez (409) y no suelta nada de más", async () => {
        const { orderId } = await plannedOrder(false);
        expect((await cancelOrder(orderId)).statusCode).toBe(200);

        const second = await cancelOrder(orderId);

        expect(second.statusCode).toBe(409);
        expect(errorCode(second)).toBe("CONFLICT_INVALID_TRANSITION");
        expect(
          (
            await testDb.superuserClient.query(
              `SELECT count(*)::int AS n FROM app.audit_log WHERE action = 'inventory.decant.cancel' AND entity_id = $1`,
              [orderId],
            )
          ).rows[0].n,
        ).toBe(1);
      });

      it("con la misma Idempotency-Key devuelve la misma respuesta y cancela una sola vez", async () => {
        const { orderId } = await plannedOrder(false);

        const first = await cancelOrder(orderId, "Se cayó el frasco", {
          "idempotency-key": "cancel-1",
        });
        const second = await cancelOrder(orderId, "Se cayó el frasco", {
          "idempotency-key": "cancel-1",
        });

        expect(first.statusCode).toBe(200);
        expect(second.statusCode).toBe(200);
        expect(second.json().result.data).toEqual(first.json().result.data);
        expect(
          (
            await testDb.superuserClient.query(
              `SELECT count(*)::int AS n FROM app.audit_log WHERE action = 'inventory.decant.cancel' AND entity_id = $1`,
              [orderId],
            )
          ).rows[0].n,
        ).toBe(1);
      });

      it("el motivo es obligatorio: sin él, 400 y la orden sigue como estaba", async () => {
        const { orderId } = await plannedOrder(false);

        const response = await mutate("inventory.decant.cancel", { workOrderId: orderId });

        expect(response.statusCode).toBe(400);
        expect(await statusOf(orderId)).toBe("pending");
        expect((await reservationsOf(orderId)).every((row) => row.released_at === null)).toBe(true);
      });

      it("sin inventory.decant:plan, con un permiso del módulo, 403 y nada cambia; el vendedor (que planifica) sí cancela; el dueño de otro tenant recibe 404", async () => {
        const { orderId } = await plannedOrder(false);
        const onlyExecute = await loginAs(STAFF_SOLO_DECANT_EMAIL);
        const foreignOwner = await loginAs(STAFF_OTHER_OWNER_EMAIL);
        const vendedor = await loginAs(STAFF_VENDEDOR_EMAIL);
        const payload = { workOrderId: orderId, reason: "Prueba" };

        const forbidden = await mutateAs(onlyExecute, "inventory.decant.cancel", payload);
        const foreign = await mutateAs(foreignOwner, "inventory.decant.cancel", payload);

        expect(forbidden.statusCode).toBe(403);
        expect(foreign.statusCode).toBe(404);
        expect(await statusOf(orderId)).toBe("pending");
        expect((await reservationsOf(orderId)).every((row) => row.released_at === null)).toBe(true);

        // El vendedor tiene `plan` y NO tiene `inventory.stock:read`: cancela sin leer lotes.
        const cancelled = await mutateAs(vendedor, "inventory.decant.cancel", payload);
        expect(cancelled.statusCode).toBe(200);
        expect(cancelled.json().result.data.reservationsReleased).toBe(4);
        expect(await statusOf(orderId)).toBe("cancelled");
      });

      // WP-B18c (0046): la política de UPDATE de `decant_work_orders` deja a `plan` escribir solo órdenes
      // abiertas, y `FOR UPDATE` solo bloquea lo que se puede escribir. El vendedor (solo `plan`) no
      // tiene que ver cambiar ninguna de las respuestas de arriba.
      it("RN-EST-03 · el vendedor (solo plan) recibe 409, no 404, al cancelar una orden ya ejecutada o ya cancelada", async () => {
        const done = await plannedOrder(true);
        expect((await execute(done.orderId, 0.35)).statusCode).toBe(200);
        const cancelled = await plannedOrder(false);
        expect((await cancelOrder(cancelled.orderId)).statusCode).toBe(200);
        const vendedor = await loginAs(STAFF_VENDEDOR_EMAIL);

        const onDone = await mutateAs(vendedor, "inventory.decant.cancel", {
          workOrderId: done.orderId,
          reason: "Prueba",
        });
        const onCancelled = await mutateAs(vendedor, "inventory.decant.cancel", {
          workOrderId: cancelled.orderId,
          reason: "Prueba",
        });

        expect([onDone.statusCode, onCancelled.statusCode]).toEqual([409, 409]);
        expect(errorCode(onDone)).toBe("CONFLICT_INVALID_TRANSITION");
        expect(await statusOf(done.orderId)).toBe("done");
      });

      it("RN-EST-03 · el vendedor cancela la VENTA con órdenes abiertas (las cancela) y con una ejecutada recibe 409 sin tocar la abierta de al lado", async () => {
        const open = await plannedOrder(true, "awaiting_payment");
        const vendedor = await loginAs(STAFF_VENDEDOR_EMAIL);

        const cancelled = await mutateAs(vendedor, "sales.order.transition", {
          id: open.scenario.saleOrderId,
          toStatus: "cancelled",
        });

        expect(cancelled.statusCode).toBe(200);
        expect(await statusOf(open.orderId)).toBe("cancelled");

        const withDone = await plannedOrder(true);
        expect((await execute(withDone.orderId, 0.35)).statusCode).toBe(200);
        const alsoOpen = await planOk(withDone.scenario);
        // Una orden ejecutada con la venta sin cobrar solo puede venir de antes de la regla (WP-C19g).
        await setSaleStatus(withDone.scenario.saleOrderId, "awaiting_payment");

        const blocked = await mutateAs(vendedor, "sales.order.transition", {
          id: withDone.scenario.saleOrderId,
          toStatus: "cancelled",
        });

        expect(blocked.statusCode).toBe(409);
        expect(errorCode(blocked)).toBe("CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS");
        expect(await statusOf(withDone.orderId)).toBe("done");
        expect(await statusOf(alsoOpen.order.id)).toBe("pending");
      });

      it("una orden que no existe responde 404", async () => {
        const response = await cancelOrder("00000000-0000-4000-8000-000000000999");

        expect(response.statusCode).toBe(404);
      });

      it("RN-EST-03 · cancelar la VENTA cancela sus órdenes abiertas y suelta lo que reservaron: el granel y los insumos vuelven al disponible", async () => {
        const { scenario, orderId } = await plannedOrder(true, "awaiting_payment");

        const response = await mutate("sales.order.transition", {
          id: scenario.saleOrderId,
          toStatus: "cancelled",
          reason: "El cliente no pagó",
        });

        expect(response.statusCode).toBe(200);
        expect(await statusOf(orderId)).toBe("cancelled");
        const audit = await testDb.superuserClient.query(
          `SELECT after FROM app.audit_log WHERE action = 'inventory.decant.cancel' AND entity_id = $1`,
          [orderId],
        );
        expect(audit.rows[0].after).toMatchObject({
          cause: "sale_cancelled",
          reason: "El cliente no pagó",
        });
        expect((await reservationsOf(orderId)).every((row) => row.released_at !== null)).toBe(true);
        expect(await stockOf(scenario.bulkVariantId)).toEqual({
          on_hand: 114.65,
          reserved: 0,
          available: 114.65,
        });
        expect(await stockOf(scenario.labelVariantId)).toEqual({
          on_hand: 100,
          reserved: 0,
          available: 100,
        });
      });

      it("RN-EST-03 · cancelar la venta con DOS órdenes (dos líneas) las cancela a las dos con un solo bloqueo ordenado y suelta las ocho reservas", async () => {
        const { scenario, orderId } = await plannedOrder(false, "awaiting_payment");
        const second = await planOk(scenario);

        const response = await mutate("sales.order.transition", {
          id: scenario.saleOrderId,
          toStatus: "cancelled",
        });

        expect(response.statusCode).toBe(200);
        expect([await statusOf(orderId), await statusOf(second.order.id)]).toEqual([
          "cancelled",
          "cancelled",
        ]);
        expect(
          (await reservationsOf(orderId)).concat(await reservationsOf(second.order.id)),
        ).toHaveLength(8);
        expect(
          (await reservationsOf(orderId))
            .concat(await reservationsOf(second.order.id))
            .every((row) => row.released_at !== null),
        ).toBe(true);
        expect(await stockOf(scenario.bulkVariantId)).toEqual({
          on_hand: 114.65,
          reserved: 0,
          available: 114.65,
        });
      });

      it("cancelar la venta con una orden ya ejecutada (done, heredada de antes de WP-C19g) sigue en 409: no se destraba cancelando y la orden abierta de al lado tampoco se toca", async () => {
        const { scenario, orderId } = await plannedOrder(true);
        expect((await execute(orderId, 0.35)).statusCode).toBe(200);
        const open = await planOk(scenario);
        await setSaleStatus(scenario.saleOrderId, "awaiting_payment");

        const response = await mutate("sales.order.transition", {
          id: scenario.saleOrderId,
          toStatus: "cancelled",
        });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS");
        expect(await statusOf(orderId)).toBe("done");
        expect(await statusOf(open.order.id)).toBe("pending");
        expect((await reservationsOf(open.order.id)).every((row) => row.released_at === null)).toBe(
          true,
        );
      });

      it("RN-RES-07 · el orden de bloqueo es el pedido, después la orden, después las variantes: esperando el pedido, la cancelación no tiene tomada la orden ni ninguna variante", async () => {
        const { scenario, orderId } = await plannedOrder(true);
        let status = 0;

        await testDb.superuserClient.query("BEGIN");
        let released = false;
        let pending: Promise<{ statusCode: number }> | undefined;
        try {
          // Otra transacción tiene el pedido (confirmarlo, cancelarlo o anularlo arrancan por esa fila)...
          await testDb.superuserClient.query(
            "SELECT id FROM app.sale_orders WHERE id = $1 FOR UPDATE",
            [scenario.saleOrderId],
          );
          pending = cancelOrder(orderId);
          await waitUntilABackendIsBlockedOnALock();
          // ...y la cancelación, que lo espera, todavía no tiene la orden ni las variantes del granel
          // y los insumos. Con otro orden, quien tiene el pedido y pide la orden se interbloquea con ella.
          expect(await isHeldByAnother("decant_work_orders", orderId)).toBe(false);
          expect(await isHeldByAnother("product_variants", scenario.bulkVariantId)).toBe(false);
          expect(await isHeldByAnother("product_variants", scenario.vialVariantId)).toBe(false);
          await testDb.superuserClient.query("COMMIT");
          released = true;
          status = (await pending).statusCode;
        } finally {
          if (!released) {
            await testDb.superuserClient.query("ROLLBACK");
            await pending?.catch(() => undefined);
          }
        }

        expect(status).toBe(200);
        expect(await statusOf(orderId)).toBe("cancelled");
      });

      it("cancelar y ejecutar la MISMA orden a la vez: gana una sola y la otra recibe 409; el ledger y el estado quedan coherentes", async () => {
        const { orderId, bulkLotId } = await plannedOrder(true);

        const [executed, cancelled] = await Promise.all([
          execute(orderId, 0.35),
          cancelOrder(orderId),
        ]);

        expect([executed.statusCode, cancelled.statusCode].sort()).toEqual([200, 409]);
        const finalStatus = await statusOf(orderId);
        if (executed.statusCode === 200) {
          expect(finalStatus).toBe("done");
          expect((await movementsOfOrder(orderId)).length).toBeGreaterThan(0);
          expect(await onHand(bulkLotId)).toBe("104.300");
        } else {
          expect(finalStatus).toBe("cancelled");
          expect(await movementsOfOrder(orderId)).toEqual([]);
          expect(await onHand(bulkLotId)).toBe("114.650");
        }
        expect((await reservationsOf(orderId)).every((row) => row.released_at !== null)).toBe(true);
        expect(await driftRows()).toBe(0);
      });

      it("si la orden ya tiene movimientos en el ledger (por un camino que no es la ejecución) no se cancela: 409, la base lo impide, y nada se suelta", async () => {
        const { scenario, bulkLotId, orderId } = await plannedOrder(true);
        await testDb.superuserClient.query(
          `INSERT INTO app.inventory_movements
             (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reference_type, reference_id, created_by)
           VALUES ($1, $2, $3, 1, 'ml', 'adjustment', 0, 'decant_work_order', $4, $5)`,
          [TENANT_ID, bulkLotId, scenario.bulkVariantId, orderId, STAFF_OWNER_ID],
        );

        const response = await cancelOrder(orderId);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_DECANT_ORDER_HAS_MOVEMENTS");
        expect(await statusOf(orderId)).toBe("in_progress");
        // Todo o nada: la liberación de las reservas se revirtió con la transacción.
        expect((await reservationsOf(orderId)).every((row) => row.released_at === null)).toBe(true);
      });

      it("con las reservas ya soltadas (el job las liberó o vencieron) cancelar da reservationsReleased 0 y cancela igual", async () => {
        const { orderId } = await plannedOrder(false);
        await testDb.superuserClient.query(
          `UPDATE app.stock_reservations SET released_at = now() WHERE reference_id = $1`,
          [orderId],
        );

        const response = await cancelOrder(orderId);

        expect(response.statusCode).toBe(200);
        expect(response.json().result.data.reservationsReleased).toBe(0);
        expect(await statusOf(orderId)).toBe("cancelled");
      });

      it("el trigger de la base ve el ledger aunque quien cancela no pueda leerlo: el vendedor (sin inventory.stock:read) recibe 409 si la orden tiene movimientos, y nada se suelta", async () => {
        const { scenario, bulkLotId, orderId } = await plannedOrder(true);
        await testDb.superuserClient.query(
          `INSERT INTO app.inventory_movements
             (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, reference_type, reference_id, created_by)
           VALUES ($1, $2, $3, 1, 'ml', 'adjustment', 0, 'decant_work_order', $4, $5)`,
          [TENANT_ID, bulkLotId, scenario.bulkVariantId, orderId, STAFF_OWNER_ID],
        );
        const vendedor = await loginAs(STAFF_VENDEDOR_EMAIL);

        const response = await mutateAs(vendedor, "inventory.decant.cancel", {
          workOrderId: orderId,
          reason: "Prueba",
        });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_DECANT_ORDER_HAS_MOVEMENTS");
        expect(await statusOf(orderId)).toBe("in_progress");
        expect((await reservationsOf(orderId)).every((row) => row.released_at === null)).toBe(true);
      });

      it("RN-RES-07 · cancelar una venta bloquea en UNA llamada las variantes de sus órdenes y las de sus propias reservas: esperando la de id más bajo (la de la venta) no tiene tomada ninguna de las otras", async () => {
        const { scenario, orderId } = await plannedOrder(true, "awaiting_payment");
        // Una variante con el id MÁS BAJO de todas, reservada por el propio pedido: es la primera del
        // orden ascendente. Si la cancelación tomara primero las de las órdenes y después esta (dos
        // llamadas), tendría tomado el granel y los insumos mientras la espera, y otra cancelación que
        // cruce los conjuntos se interbloquearía con ella.
        const ownVariantId = "00000000-0000-4000-8000-00000000c13d";
        await testDb.superuserClient.query(
          `INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg)
           VALUES ($1, $2, $3, $4, 'supply', 'unit', 0)`,
          [ownVariantId, TENANT_ID, scenario.productId, `PROPIA-${scenarioCounter}`],
        );
        await testDb.superuserClient.query(
          `INSERT INTO app.stock_reservations
             (tenant_id, variant_id, qty, reason, reference_type, reference_id, expires_at)
           VALUES ($1, $2, 1, 'order_pending_payment', 'sale_order', $3, now() + interval '1 day')`,
          [TENANT_ID, ownVariantId, scenario.saleOrderId],
        );
        let status = 0;

        await testDb.superuserClient.query("BEGIN");
        let released = false;
        let pending: Promise<{ statusCode: number }> | undefined;
        try {
          await testDb.superuserClient.query(
            "SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE",
            [ownVariantId],
          );
          pending = mutate("sales.order.transition", {
            id: scenario.saleOrderId,
            toStatus: "cancelled",
          });
          await waitUntilABackendIsBlockedOnALock();
          expect(await isHeldByAnother("product_variants", scenario.bulkVariantId)).toBe(false);
          expect(await isHeldByAnother("product_variants", scenario.vialVariantId)).toBe(false);
          expect(await isHeldByAnother("product_variants", scenario.labelVariantId)).toBe(false);
          await testDb.superuserClient.query("COMMIT");
          released = true;
          status = (await pending).statusCode;
        } finally {
          if (!released) {
            await testDb.superuserClient.query("ROLLBACK");
            await pending?.catch(() => undefined);
          }
        }

        expect(status).toBe(200);
        expect(await statusOf(orderId)).toBe("cancelled");
        expect(
          (
            await testDb.superuserClient.query(
              `SELECT count(*)::int AS n FROM app.stock_reservations
                WHERE reference_id = $1 AND released_at IS NULL`,
              [scenario.saleOrderId],
            )
          ).rows[0].n,
        ).toBe(0);
      });

      it("B-9 de C19b · una orden con línea de venta cuyo pedido no se puede leer no se ejecuta ni se cancela en silencio: error, y nada cambia (la guarda de M-1)", async () => {
        const { scenario, orderId } = await plannedOrder(true);
        const movementsBefore = await movementCount();
        // Una política RESTRICTIVE de lectura que oculta las líneas a `joda_api`: lo que un dato roto
        // o una política mal puesta haría. La lectura del pedido de la orden da `null`.
        await testDb.superuserClient.query(
          `CREATE POLICY c13c_hide_lines ON app.sale_order_lines AS RESTRICTIVE FOR SELECT TO joda_api USING (false)`,
        );
        try {
          const executed = await execute(orderId, 0.35);
          const cancelled = await cancelOrder(orderId);

          expect(executed.statusCode).toBe(500);
          expect(cancelled.statusCode).toBe(500);
        } finally {
          await testDb.superuserClient.query(`DROP POLICY c13c_hide_lines ON app.sale_order_lines`);
        }

        expect(await statusOf(orderId)).toBe("in_progress");
        expect(await movementCount()).toBe(movementsBefore);
        expect((await reservationsOf(orderId)).every((row) => row.released_at === null)).toBe(true);
        // Sin la política, la misma orden se ejecuta normalmente y le suma su costo a la venta:
        // la guarda no es un rechazo general, es solo la del pedido ilegible.
        expect((await execute(orderId, 0.35)).statusCode).toBe(200);
        expect(
          (
            await testDb.superuserClient.query(
              `SELECT cogs_pyg::text AS cogs FROM app.sale_orders WHERE id = $1`,
              [scenario.saleOrderId],
            )
          ).rows[0].cogs,
        ).toBe("131210");
      });
    });

    // -------------------------------------------------------------------
    describe("docs/api-conventions.md §4.3 y §8.4 · sin permiso o de otro tenant se responde 404 (WP-C13)", () => {
      // Desde WP-B18 el vendedor tiene `inventory.decant:plan`, un permiso del
      // MISMO módulo (`inventory.decant`) que `execute`: con sesión y acceso al
      // módulo, la regla de api-conventions §4.3 manda 403 y no 404 (ya sabe que
      // el módulo existe) en `start` y `execute`. La cola exige `inventory.stock:read`,
      // un módulo del que no tiene nada, y sigue siendo 404. Desde WP-C19 `plan`
      // exige `inventory.decant:plan`: el vendedor planifica (bloque «planificar sin
      // leer lotes»).
      it("un vendedor, sin inventory.decant:execute ni inventory.stock:read, no puede iniciar ni ejecutar (403, tiene un permiso del módulo) ni ver la cola (404)", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        const vendedor = await loginAs(STAFF_VENDEDOR_EMAIL);

        const started = await mutateAs(vendedor, "inventory.decant.start", {
          workOrderId: orderId,
        });
        const executed = await mutateAs(vendedor, "inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });
        const queue = await callAs(vendedor, "inventory.decant.list", {});

        expect([started.statusCode, executed.statusCode, queue.statusCode]).toEqual([
          403, 403, 404,
        ]);
        expect(await movementsOfOrder(orderId)).toEqual([]);
      });

      it("el dueño de otro tenant no ve ni toca las órdenes de este: start, execute y plan dan 404 y la cola sale vacía", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const pendingOrder = (await planOk(scenario)).order.id;
        const inProgressOrder = await plannedAndStarted(scenario);
        const foreignOwner = await loginAs(STAFF_OTHER_OWNER_EMAIL);

        const started = await mutateAs(foreignOwner, "inventory.decant.start", {
          workOrderId: pendingOrder,
        });
        const executed = await mutateAs(foreignOwner, "inventory.decant.execute", {
          workOrderId: inProgressOrder,
          wasteActual: 0.35,
        });
        const planned = await mutateAs(foreignOwner, "inventory.decant.plan", {
          saleOrderLineId: await seedSaleLine(
            TENANT_ID,
            scenario.saleOrderId,
            scenario.decantVariantId,
            1,
          ),
          targetVariantId: scenario.decantVariantId,
          qtyUnits: 1,
        });
        const queue = await callAs(foreignOwner, "inventory.decant.list", {});

        expect([started.statusCode, executed.statusCode, planned.statusCode]).toEqual([
          404, 404, 404,
        ]);
        expect(queue.statusCode).toBe(200);
        expect(queue.json().result.data).toEqual({ groups: [] });
        expect(await movementsOfOrder(inProgressOrder)).toEqual([]);
      });

      it("un rol con solo decant:execute no puede leer el lote de origen (lots_read pide stock:read): ejecutar da 404 y no escribe nada, no un 500", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        const onlyDecant = await loginAs(STAFF_SOLO_DECANT_EMAIL);

        const response = await mutateAs(onlyDecant, "inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        expect(response.statusCode).toBe(404);
        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await movementsOfOrder(orderId)).toEqual([]);
        const order = await testDb.superuserClient.query(
          `SELECT status::text AS status FROM app.decant_work_orders WHERE id = $1`,
          [orderId],
        );
        expect(order.rows[0].status).toBe("in_progress");
      });
    });

    // -------------------------------------------------------------------
    describe("WP-C19 · planificar por línea de venta y sin leer lotes (decisión de José, 2026-10-07)", () => {
      function keysDeep(value: unknown): string[] {
        if (Array.isArray(value)) return value.flatMap(keysDeep);
        if (value !== null && typeof value === "object") {
          return Object.entries(value).flatMap(([key, inner]) => [key, ...keysDeep(inner)]);
        }
        return [];
      }

      async function liveReservedMl(lotId: string): Promise<number> {
        const result = await testDb.superuserClient.query(
          `SELECT COALESCE(sum(qty), 0)::float8 AS ml FROM app.stock_reservations
            WHERE lot_id = $1 AND released_at IS NULL`,
          [lotId],
        );
        return result.rows[0].ml;
      }

      it("el vendedor planifica sin inventory.stock:read: la orden nace, el granel y los insumos quedan reservados y la respuesta no trae ningún costo", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const vendedor = await loginAs(STAFF_VENDEDOR_EMAIL);
        const lineId = await seedSaleLine(
          TENANT_ID,
          scenario.saleOrderId,
          scenario.decantVariantId,
          1,
        );

        const response = await mutateAs(vendedor, "inventory.decant.plan", {
          saleOrderLineId: lineId,
          targetVariantId: scenario.decantVariantId,
          qtyUnits: 1,
        });

        expect(response.statusCode).toBe(200);
        const planned = response.json().result.data as PlanDecantOutput;
        expect(planned.order).toMatchObject({
          saleOrderId: scenario.saleOrderId,
          saleOrderLineId: lineId,
          sourceLotId: bulkLotId,
          status: "pending",
          createdBy: STAFF_VENDEDOR_ID,
        });
        expect(planned.mlToReserve).toBe(10.2);
        expect(await liveReservedMl(bulkLotId)).toBe(10.2);
        // Sin costos: ni una clave de costo ni el costo del lote en el cuerpo.
        const forbidden = ["cost", "cogs", "landed", "supplier", "margin"];
        expect(
          keysDeep(planned).filter((key) =>
            forbidden.some((word) => key.toLowerCase().includes(word)),
          ),
        ).toEqual([]);
        expect(response.body).not.toContain("11972");
      });

      it("el vendedor no elige el frasco: con sourceLotId responde 404, porque elegirlo exige leerlo y no lee lotes", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const vendedor = await loginAs(STAFF_VENDEDOR_EMAIL);
        const lineId = await seedSaleLine(
          TENANT_ID,
          scenario.saleOrderId,
          scenario.decantVariantId,
          1,
        );
        const before = await countWorkOrders();

        const response = await mutateAs(vendedor, "inventory.decant.plan", {
          saleOrderLineId: lineId,
          targetVariantId: scenario.decantVariantId,
          qtyUnits: 1,
          sourceLotId: bulkLotId,
        });

        expect(response.statusCode).toBe(404);
        expect(await countWorkOrders()).toBe(before);
      });

      it("sin granel que alcance, el vendedor recibe el 409 de siempre y ve lo que hay: lo que listó la función no es un vacío engañoso", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 5, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const vendedor = await loginAs(STAFF_VENDEDOR_EMAIL);
        const lineId = await seedSaleLine(
          TENANT_ID,
          scenario.saleOrderId,
          scenario.decantVariantId,
          1,
        );

        const response = await mutateAs(vendedor, "inventory.decant.plan", {
          saleOrderLineId: lineId,
          targetVariantId: scenario.decantVariantId,
          qtyUnits: 1,
        });

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_NO_BULK_AVAILABLE");
        expect(response.json().error.data.details).toEqual({
          requiredMl: 10.2,
          largestAvailableMl: 5,
        });
      });

      it("solo se planifica una venta en espera de pago o cobrada: un borrador, una cancelada y una entregada se rechazan con 409 y no crean orden", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const before = await countWorkOrders();
        const outcomes: string[] = [];
        for (const status of ["draft", "cancelled", "delivered"]) {
          const saleId = await seedSaleOrder(TENANT_ID, channelId, status);
          const lineId = await seedSaleLine(TENANT_ID, saleId, scenario.decantVariantId, 1);
          const response = await plan(scenario, { saleOrderLineId: lineId });
          outcomes.push(`${status}:${response.statusCode}:${errorCode(response)}`);
        }

        expect(outcomes).toEqual([
          "draft:409:CONFLICT_SALE_ORDER_NOT_PLANNABLE",
          "cancelled:409:CONFLICT_SALE_ORDER_NOT_PLANNABLE",
          "delivered:409:CONFLICT_SALE_ORDER_NOT_PLANNABLE",
        ]);
        expect(await countWorkOrders()).toBe(before);

        const paidSale = await seedSaleOrder(TENANT_ID, channelId, "paid");
        const paidLine = await seedSaleLine(TENANT_ID, paidSale, scenario.decantVariantId, 1);
        expect((await plan(scenario, { saleOrderLineId: paidLine })).statusCode).toBe(200);
      });

      it("una línea tiene una sola orden activa: planificarla otra vez, con otra clave o sin clave, responde 409 y no reserva dos veces; cancelada la primera, se puede replanificar", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const lineId = await seedSaleLine(
          TENANT_ID,
          scenario.saleOrderId,
          scenario.decantVariantId,
          1,
        );
        const payload = {
          saleOrderLineId: lineId,
          targetVariantId: scenario.decantVariantId,
          qtyUnits: 1,
        };

        const first = await mutate("inventory.decant.plan", payload, { "idempotency-key": "uno" });
        const second = await mutate("inventory.decant.plan", payload, { "idempotency-key": "dos" });
        const third = await mutate("inventory.decant.plan", payload);

        expect(first.statusCode).toBe(200);
        expect([second.statusCode, third.statusCode]).toEqual([409, 409]);
        expect(errorCode(second)).toBe("CONFLICT_DECANT_ORDER_ALREADY_PLANNED");
        expect(errorCode(third)).toBe("CONFLICT_DECANT_ORDER_ALREADY_PLANNED");
        const orders = await testDb.superuserClient.query(
          `SELECT count(*)::int AS n FROM app.decant_work_orders WHERE sale_order_line_id = $1`,
          [lineId],
        );
        expect(orders.rows[0].n).toBe(1);
        expect(await liveReservedMl(bulkLotId)).toBe(10.2);

        await testDb.superuserClient.query(
          `UPDATE app.decant_work_orders SET status = 'cancelled' WHERE sale_order_line_id = $1`,
          [lineId],
        );
        await testDb.superuserClient.query(
          `UPDATE app.stock_reservations SET released_at = now() WHERE lot_id = $1 AND released_at IS NULL`,
          [bulkLotId],
        );
        expect((await mutate("inventory.decant.plan", payload)).statusCode).toBe(200);
      });

      it("la variante y la cantidad de la orden son las de la línea: otra variante o otra cantidad se rechaza con 400", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const lineId = await seedSaleLine(
          TENANT_ID,
          scenario.saleOrderId,
          scenario.decantVariantId,
          2,
        );
        const before = await countWorkOrders();

        const otherQty = await plan(scenario, { saleOrderLineId: lineId, qtyUnits: 1 });
        const otherVariant = await plan(scenario, {
          saleOrderLineId: lineId,
          qtyUnits: 2,
          targetVariantId: scenario.bulkVariantId,
        });

        expect([otherQty.statusCode, otherVariant.statusCode]).toEqual([400, 400]);
        expect(errorCode(otherQty)).toBe("VALIDATION_DECANT_LINE_MISMATCH");
        expect(errorCode(otherVariant)).toBe("VALIDATION_DECANT_LINE_MISMATCH");
        expect(await countWorkOrders()).toBe(before);
      });

      it("planificar exige exactamente inventory.decant:plan: un rol con solo decant:execute recibe 403 (tiene un permiso del módulo) y no crea nada", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        const lineId = await seedSaleLine(
          TENANT_ID,
          scenario.saleOrderId,
          scenario.decantVariantId,
          1,
        );
        const onlyDecant = await loginAs(STAFF_SOLO_DECANT_EMAIL);
        const before = await countWorkOrders();

        const response = await mutateAs(onlyDecant, "inventory.decant.plan", {
          saleOrderLineId: lineId,
          targetVariantId: scenario.decantVariantId,
          qtyUnits: 1,
        });

        expect(response.statusCode).toBe(403);
        expect(await countWorkOrders()).toBe(before);
      });
    });

    // -------------------------------------------------------------------
    // WP-C19g · decisión de José (2026-12-02): un decant ligado a una línea de venta solo se
    // ejecuta con el pedido `paid`; el decant para stock (sin línea) no mira ninguna venta.
    // -------------------------------------------------------------------
    describe("RN-FRA-03 · un decant ligado a una venta solo se ejecuta con el pedido cobrado (WP-C19g)", () => {
      async function plannedScenario() {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        return { scenario, bulkLotId, orderId };
      }

      async function workOrderState(orderId: string) {
        const result = await testDb.superuserClient.query(
          `SELECT w.status::text AS status,
                  (SELECT count(*)::int FROM app.stock_reservations r
                    WHERE r.reference_id = w.id AND r.released_at IS NULL) AS live_reservations,
                  (SELECT count(*)::int FROM app.inventory_movements m WHERE m.reference_id = w.id) AS movements
             FROM app.decant_work_orders w WHERE w.id = $1`,
          [orderId],
        );
        return result.rows[0];
      }

      async function saleCogs(saleOrderId: string): Promise<string> {
        const result = await testDb.superuserClient.query(
          `SELECT cogs_pyg::text AS cogs FROM app.sale_orders WHERE id = $1`,
          [saleOrderId],
        );
        return result.rows[0].cogs;
      }

      /**
       * Ejecuta mientras OTRA transacción tiene el pedido tomado y, antes de soltarlo, le cambia el
       * estado: lo que la ejecución decide tiene que ser lo que lee DESPUÉS de tomar la fila, no antes.
       */
      async function executeWhileSaleBecomes(
        saleOrderId: string,
        orderId: string,
        newStatus: string,
      ): Promise<Awaited<ReturnType<typeof execute>>> {
        await testDb.superuserClient.query("BEGIN");
        let released = false;
        let pending: ReturnType<typeof execute> | undefined;
        try {
          await testDb.superuserClient.query(
            "SELECT id FROM app.sale_orders WHERE id = $1 FOR UPDATE",
            [saleOrderId],
          );
          pending = execute(orderId, 0.35);
          await waitUntilABackendIsBlockedOnALock();
          await setSaleStatus(saleOrderId, newStatus);
          await testDb.superuserClient.query("COMMIT");
          released = true;
          return await pending;
        } finally {
          if (!released) {
            await testDb.superuserClient.query("ROLLBACK");
            await pending?.catch(() => undefined);
          }
        }
      }

      it.each(["awaiting_payment", "cancelled", "refunded"])(
        "con el pedido en %s se rechaza con 409 CONFLICT_SALE_ORDER_NOT_PAID y no deja rastro: ni movimientos, ni costo, ni reservas soltadas, ni deriva",
        async (saleStatus) => {
          const { scenario, bulkLotId, orderId } = await plannedScenario();
          await setSaleStatus(scenario.saleOrderId, saleStatus);

          const response = await execute(orderId, 0.35);

          expect(response.statusCode).toBe(409);
          expect(errorCode(response)).toBe("CONFLICT_SALE_ORDER_NOT_PAID");
          expect(response.json().error.data.details).toEqual({ saleStatus });
          expect(await workOrderState(orderId)).toEqual({
            status: "in_progress",
            live_reservations: 4,
            movements: 0,
          });
          expect(await onHand(bulkLotId)).toBe("114.650");
          expect(await saleCogs(scenario.saleOrderId)).toBe("0");
          expect(await driftRows()).toBe(0);
        },
      );

      it("planificar e iniciar siguen funcionando con el pedido sin cobrar: lo único que espera al cobro es la ejecución, y cobrado el pedido la MISMA orden se ejecuta", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        await setSaleStatus(scenario.saleOrderId, "awaiting_payment");
        const orderId = await plannedAndStarted(scenario);

        expect((await execute(orderId, 0.35)).statusCode).toBe(409);
        await setSaleStatus(scenario.saleOrderId, "paid");
        const executed = await execute(orderId, 0.35);

        expect(executed.statusCode).toBe(200);
        expect(await workOrderState(orderId)).toMatchObject({
          status: "done",
          live_reservations: 0,
        });
        expect(await onHand(bulkLotId)).toBe("104.300");
        expect(await saleCogs(scenario.saleOrderId)).toBe("131210");
        expect(await driftRows()).toBe(0);
      });

      it("un decant para stock (sin línea de venta) se ejecuta sin pedido, aunque haya una venta sin cobrar de la que se desligó, y no toca ninguna venta", async () => {
        const { scenario, bulkLotId, orderId } = await plannedScenario();
        await setSaleStatus(scenario.saleOrderId, "awaiting_payment");
        await testDb.superuserClient.query(
          "UPDATE app.decant_work_orders SET sale_order_line_id = NULL, sale_order_id = NULL WHERE id = $1",
          [orderId],
        );

        const executed = await execute(orderId, 0.35);

        expect(executed.statusCode).toBe(200);
        expect(await workOrderState(orderId)).toMatchObject({ status: "done" });
        expect(await onHand(bulkLotId)).toBe("104.300");
        expect(await saleCogs(scenario.saleOrderId)).toBe("0");
        expect(await driftRows()).toBe(0);
      });

      it("quien puede ejecutar pero no leer lotes (sin inventory.stock:read) recibe 404 también con el pedido sin cobrar: el 409 no le revela el estado de la venta", async () => {
        const { scenario, orderId } = await plannedScenario();
        await setSaleStatus(scenario.saleOrderId, "awaiting_payment");
        const onlyExecute = await loginAs(STAFF_SOLO_DECANT_EMAIL);

        const response = await mutateAs(onlyExecute, "inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.35,
        });

        expect(response.statusCode).toBe(404);
        expect(response.body).not.toMatch(/saleStatus|awaiting_payment|NOT_PAID/);
        expect(await workOrderState(orderId)).toMatchObject({
          status: "in_progress",
          movements: 0,
        });
      });

      it("carrera: el pedido se cobra mientras la ejecución espera su fila → la ejecución lee el estado nuevo (paid) y se ejecuta", async () => {
        const { scenario, bulkLotId, orderId } = await plannedScenario();
        await setSaleStatus(scenario.saleOrderId, "awaiting_payment");

        const response = await executeWhileSaleBecomes(scenario.saleOrderId, orderId, "paid");

        expect(response.statusCode).toBe(200);
        expect(await workOrderState(orderId)).toMatchObject({ status: "done" });
        expect(await onHand(bulkLotId)).toBe("104.300");
        expect(await driftRows()).toBe(0);
      });

      it("carrera: el pedido deja de estar cobrado mientras la ejecución espera su fila → la ejecución lee el estado nuevo y se rechaza sin escribir", async () => {
        const { scenario, bulkLotId, orderId } = await plannedScenario();

        const response = await executeWhileSaleBecomes(scenario.saleOrderId, orderId, "refunded");

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_SALE_ORDER_NOT_PAID");
        expect(await workOrderState(orderId)).toMatchObject({
          status: "in_progress",
          movements: 0,
        });
        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await driftRows()).toBe(0);
      });

      it("carrera real: cancelar el pedido sin cobrar y ejecutar su decant a la vez → el pedido se cancela con su orden, la ejecución recibe 409 y el ledger no se mueve", async () => {
        const { scenario, bulkLotId, orderId } = await plannedScenario();
        await setSaleStatus(scenario.saleOrderId, "awaiting_payment");

        const [executed, cancelled] = await Promise.all([
          execute(orderId, 0.35),
          mutate("sales.order.transition", { id: scenario.saleOrderId, toStatus: "cancelled" }),
        ]);

        expect(executed.statusCode).toBe(409);
        expect(["CONFLICT_SALE_ORDER_NOT_PAID", "CONFLICT_INVALID_TRANSITION"]).toContain(
          errorCode(executed),
        );
        expect(cancelled.statusCode).toBe(200);
        expect(await workOrderState(orderId)).toEqual({
          status: "cancelled",
          live_reservations: 0,
          movements: 0,
        });
        expect(await onHand(bulkLotId)).toBe("114.650");
        expect(await driftRows()).toBe(0);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-EST-03 · cancelar la orden de una venta cobrada: se permite, y la venta aparece como «cobrada sin entrega» hasta replanificar o reembolsar (WP-C13i, decisión de José 2026-12-02)", () => {
      const UNDELIVERED = "inventory.decant.undeliveredSales";

      /** Una venta `paid` con su orden planificada (y iniciada) y el granel y los insumos sembrados. */
      async function paidSaleWithOrder(started = true) {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const planned = await planOk(scenario);
        if (started) await startOk(planned.order.id);
        return {
          scenario,
          bulkLotId,
          orderId: planned.order.id,
          lineId: planned.order.saleOrderLineId as string,
        };
      }

      function cancelPaidOrder(workOrderId: string, sessionCookie = cookie) {
        return mutateAs(sessionCookie, "inventory.decant.cancel", {
          workOrderId,
          reason: "El cliente cambió de variante",
        });
      }

      /** Las líneas de la vista de ESTA venta, leídas por la API con la cookie dada. */
      async function undeliveredOf(saleOrderId: string, sessionCookie = cookie) {
        const response = await callAs(sessionCookie, UNDELIVERED, {});
        expect(response.statusCode).toBe(200);
        const lines = response.json().result.data.lines as {
          saleOrderId: string;
          [key: string]: unknown;
        }[];
        return lines.filter((line) => line.saleOrderId === saleOrderId);
      }

      async function saleStatusOf(saleOrderId: string): Promise<string> {
        const result = await testDb.superuserClient.query(
          `SELECT status::text AS status FROM app.sale_orders WHERE id = $1`,
          [saleOrderId],
        );
        return result.rows[0].status;
      }

      async function orderStatusOf(orderId: string): Promise<string> {
        const result = await testDb.superuserClient.query(
          `SELECT status::text AS status FROM app.decant_work_orders WHERE id = $1`,
          [orderId],
        );
        return result.rows[0].status;
      }

      async function liveReservations(orderId: string): Promise<number> {
        const result = await testDb.superuserClient.query(
          `SELECT count(*)::int AS n FROM app.stock_reservations
            WHERE reference_id = $1 AND released_at IS NULL`,
          [orderId],
        );
        return result.rows[0].n;
      }

      it.each([
        ["pendiente", false],
        ["en curso", true],
      ])(
        "cancelar la orden %s de una venta paid es 200 con el mismo permiso: suelta las reservas, la venta sigue paid, no hay movimientos ni deriva, y el estado de la venta queda en la auditoría",
        async (_label, started) => {
          const { scenario, bulkLotId, orderId } = await paidSaleWithOrder(started);

          const response = await cancelPaidOrder(orderId);

          expect(response.statusCode).toBe(200);
          expect(response.json().result.data.order.status).toBe("cancelled");
          expect(response.json().result.data.reservationsReleased).toBe(4);
          expect(await orderStatusOf(orderId)).toBe("cancelled");
          expect(await saleStatusOf(scenario.saleOrderId)).toBe("paid");
          expect(await liveReservations(orderId)).toBe(0);
          expect(await movementsOfOrder(orderId)).toEqual([]);
          expect(await onHand(bulkLotId)).toBe("114.650");
          expect(await driftRows()).toBe(0);
          const audit = await testDb.superuserClient.query(
            `SELECT after FROM app.audit_log WHERE action = 'inventory.decant.cancel' AND entity_id = $1`,
            [orderId],
          );
          expect(audit.rows[0].after).toMatchObject({ cause: "manual", saleOrderStatus: "paid" });
        },
      );

      it("la venta cancelada aparece en la consulta con su línea, cuántas órdenes se cancelaron y cuál fue la última; y sin ninguna clave de costo", async () => {
        const { scenario, orderId, lineId } = await paidSaleWithOrder();
        expect(await undeliveredOf(scenario.saleOrderId)).toEqual([]);

        await cancelPaidOrder(orderId);

        const response = await callAs(cookie, UNDELIVERED, {});
        const lines = (response.json().result.data.lines as { saleOrderId: string }[]).filter(
          (line) => line.saleOrderId === scenario.saleOrderId,
        );
        expect(lines).toEqual([
          {
            saleOrderId: scenario.saleOrderId,
            saleCode: expect.stringMatching(/^VTA-C13-/),
            saleOrderLineId: lineId,
            variantId: scenario.decantVariantId,
            sku: expect.stringMatching(/^DECANT-10-/),
            productName: "Layton",
            qty: "1",
            uom: "ml",
            cancelledOrders: 1,
            lastCancelledWorkOrderId: orderId,
          },
        ]);
        // Ni costos ni datos de la venta que el depósito no ve (revisión de #137, M-1).
        expect(response.body.toLowerCase()).not.toMatch(
          /cogs|cost|landed|supplier|margin|customer|confirmed|total|price/,
        );
      });

      it("replanificar la línea (otra orden) la saca de la vista, y la MISMA línea se ejecuta con el pedido paid; con otra cancelación vuelve a aparecer (cuenta 2)", async () => {
        const { scenario, bulkLotId, orderId, lineId } = await paidSaleWithOrder();
        await cancelPaidOrder(orderId);
        expect(await undeliveredOf(scenario.saleOrderId)).toHaveLength(1);

        const replanned = await planOk(scenario, { saleOrderLineId: lineId });
        expect(replanned.order.id).not.toBe(orderId);
        expect(await undeliveredOf(scenario.saleOrderId)).toEqual([]);

        await cancelPaidOrder(replanned.order.id);
        const again = await undeliveredOf(scenario.saleOrderId);
        expect(again).toHaveLength(1);
        expect(again[0]).toMatchObject({
          cancelledOrders: 2,
          lastCancelledWorkOrderId: replanned.order.id,
        });

        const third = await planOk(scenario, { saleOrderLineId: lineId });
        await startOk(third.order.id);
        const executed = await execute(third.order.id, 0.35);
        expect(executed.statusCode).toBe(200);
        expect(await undeliveredOf(scenario.saleOrderId)).toEqual([]);
        expect(await onHand(bulkLotId)).toBe("104.300");
        expect(await driftRows()).toBe(0);
      });

      it("una orden `done` no se cancela aunque la venta esté paid (409) y su línea no aparece: está cumplida", async () => {
        const { scenario, orderId } = await paidSaleWithOrder();
        expect((await execute(orderId, 0.35)).statusCode).toBe(200);

        const response = await cancelPaidOrder(orderId);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_INVALID_TRANSITION");
        expect(await undeliveredOf(scenario.saleOrderId)).toEqual([]);
      });

      it("la salida por reembolso: cuando la venta deja de estar paid, su línea sale de la vista", async () => {
        const { scenario, orderId } = await paidSaleWithOrder();
        await cancelPaidOrder(orderId);
        expect(await undeliveredOf(scenario.saleOrderId)).toHaveLength(1);

        await setSaleStatus(scenario.saleOrderId, "refunded");

        expect(await undeliveredOf(scenario.saleOrderId)).toEqual([]);
      });

      it("una venta sin cobrar que cancela su orden NO aparece: la vista es de las cobradas", async () => {
        const scenario = await createScenario();
        await seedBulkLot(scenario.bulkVariantId, { qty: 114.65, unitCostPyg: 11_972 });
        await seedSupplies(scenario);
        await setSaleStatus(scenario.saleOrderId, "awaiting_payment");
        const planned = await planOk(scenario);

        expect((await cancelPaidOrder(planned.order.id)).statusCode).toBe(200);

        expect(await undeliveredOf(scenario.saleOrderId)).toEqual([]);
      });

      it("el vendedor (con inventory.decant:plan, sin inventory.stock:read) cancela y lee la vista; quien solo ejecuta recibe 403; el dueño de otro tenant no ve la venta", async () => {
        const { scenario, orderId } = await paidSaleWithOrder();
        const vendedor = await loginAs(STAFF_VENDEDOR_EMAIL);
        const onlyExecute = await loginAs(STAFF_SOLO_DECANT_EMAIL);
        const foreignOwner = await loginAs(STAFF_OTHER_OWNER_EMAIL);

        expect((await cancelPaidOrder(orderId, vendedor)).statusCode).toBe(200);

        expect(await undeliveredOf(scenario.saleOrderId, vendedor)).toHaveLength(1);
        expect((await callAs(onlyExecute, UNDELIVERED, {})).statusCode).toBe(403);
        expect(await undeliveredOf(scenario.saleOrderId, foreignOwner)).toEqual([]);
      });

      it("el depósito (inventory.decant:plan y NO sales.order:read) lee la vista: fija QUÉ permiso la pide, y no recibe cliente, fecha de cobro ni importes", async () => {
        const { scenario, orderId } = await paidSaleWithOrder();
        await cancelPaidOrder(orderId);
        const deposito = await loginAs(STAFF_DEPOSITO_EMAIL);

        const response = await callAs(deposito, UNDELIVERED, {});

        expect(response.statusCode).toBe(200);
        const mine = (response.json().result.data.lines as { saleOrderId: string }[]).filter(
          (line) => line.saleOrderId === scenario.saleOrderId,
        );
        expect(mine).toHaveLength(1);
        expect(Object.keys(mine[0] ?? {}).sort()).toEqual([
          "cancelledOrders",
          "lastCancelledWorkOrderId",
          "productName",
          "qty",
          "saleCode",
          "saleOrderId",
          "saleOrderLineId",
          "sku",
          "uom",
          "variantId",
        ]);
      });

      it("ordena la venta más antigua primero por su código (año y número ENTERO: 10000 va después de 9999) y la última orden cancelada es la de fecha de creación más reciente, no la de id mayor", async () => {
        const codes = ["VTA-2090-10000", "VTA-2089-0005", "VTA-2090-9999"];
        const sales: string[] = [];
        for (const code of codes) {
          const { scenario, orderId } = await paidSaleWithOrder();
          await testDb.superuserClient.query(`UPDATE app.sale_orders SET code = $2 WHERE id = $1`, [
            scenario.saleOrderId,
            code,
          ]);
          await cancelPaidOrder(orderId);
          sales.push(scenario.saleOrderId);
        }

        const response = await callAs(cookie, UNDELIVERED, {});
        const listed = (
          response.json().result.data.lines as { saleOrderId: string; saleCode: string }[]
        ).filter((line) => sales.includes(line.saleOrderId));
        expect(listed.map((line) => line.saleCode)).toEqual([
          "VTA-2089-0005",
          "VTA-2090-9999",
          "VTA-2090-10000",
        ]);

        // Dos canceladas de una línea: la última es la creada después, aunque el id no lo diga.
        const { scenario, orderId, lineId } = await paidSaleWithOrder();
        await cancelPaidOrder(orderId);
        const second = await planOk(scenario, { saleOrderLineId: lineId });
        await cancelPaidOrder(second.order.id);
        await testDb.superuserClient.query(
          `UPDATE app.decant_work_orders SET created_at = CASE id WHEN $1 THEN '2099-01-01T00:00:00Z'::timestamptz ELSE '2099-01-02T00:00:00Z'::timestamptz END
            WHERE id IN ($1, $2)`,
          [second.order.id, orderId],
        );
        const [line] = await undeliveredOf(scenario.saleOrderId);
        expect(line).toMatchObject({ cancelledOrders: 2, lastCancelledWorkOrderId: orderId });
      });

      it("la consulta es estricta: un campo de más es 400", async () => {
        const response = await callAs(cookie, UNDELIVERED, { tenantId: TENANT_ID });
        expect(response.statusCode).toBe(400);
      });

      it("carrera real: cancelar la orden de una venta paid y ejecutarla a la vez → gana una sola; el ledger, las reservas y la vista quedan coherentes", async () => {
        const { scenario, orderId, bulkLotId } = await paidSaleWithOrder();

        const [executed, cancelled] = await Promise.all([
          execute(orderId, 0.35),
          cancelPaidOrder(orderId),
        ]);

        expect([executed.statusCode, cancelled.statusCode].sort()).toEqual([200, 409]);
        const listed = await undeliveredOf(scenario.saleOrderId);
        if (executed.statusCode === 200) {
          expect(await orderStatusOf(orderId)).toBe("done");
          expect(listed).toEqual([]);
          expect(await onHand(bulkLotId)).toBe("104.300");
        } else {
          expect(await orderStatusOf(orderId)).toBe("cancelled");
          expect(listed).toHaveLength(1);
          expect(await movementsOfOrder(orderId)).toEqual([]);
          expect(await onHand(bulkLotId)).toBe("114.650");
        }
        expect(await liveReservations(orderId)).toBe(0);
        expect(await driftRows()).toBe(0);
      });
    });

    // -------------------------------------------------------------------
    describe("RN-LOT-04 / RF-FRA-09 · al agotar un frasco el fondo no recuperable se da de baja con su costo real (WP-C13e)", () => {
      /** El umbral de ml del producto del escenario (el escenario trae 2 ml). */
      async function setUnusableResidue(scenario: Scenario, ml: number): Promise<void> {
        await testDb.superuserClient.query(
          `UPDATE app.perfume_details SET unusable_residue_ml = $2 WHERE product_id = $1`,
          [scenario.productId, ml],
        );
      }

      async function lotStatus(lotId: string): Promise<string> {
        const result = await testDb.superuserClient.query(
          `SELECT status::text AS status FROM app.inventory_lots WHERE id = $1`,
          [lotId],
        );
        return result.rows[0].status;
      }

      /** Las mermas del fondo de un lote, con su capa de costo. */
      async function residueWriteOffsOf(lotId: string) {
        const result = await testDb.superuserClient.query(
          `SELECT m.id::text AS id, m.movement_type::text AS movement_type, m.qty::text AS qty,
                  m.total_cost_pyg::text AS total_cost_pyg, m.reference_type, m.reference_id,
                  (SELECT json_agg(json_build_object(
                            'qty', a.qty::text, 'unit', a.unit_cost_pyg::text,
                            'total', a.total_cost_pyg::text, 'lot', a.lot_id))
                     FROM app.movement_cost_allocations a WHERE a.movement_id = m.id) AS layers
             FROM app.inventory_movements m
            WHERE m.lot_id = $1 AND m.reference_type = 'lot_depletion'
            ORDER BY m.id`,
          [lotId],
        );
        return result.rows;
      }

      async function saleOrderCogs(saleOrderId: string): Promise<string> {
        const result = await testDb.superuserClient.query(
          `SELECT cogs_pyg::text AS cogs FROM app.sale_orders WHERE id = $1`,
          [saleOrderId],
        );
        return result.rows[0].cogs;
      }

      async function executeOk(orderId: string, wasteActual: number): Promise<ExecuteDecantOutput> {
        return mutateOk<ExecuteDecantOutput>("inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual,
        });
      }

      it("el ejemplo de RN-LOT-04: con umbral 2,5 el granel queda en 2,3 → waste −2,3 a 11.972 Gs./ml, capa de costo y el lote pasa a depleted", async () => {
        const scenario = await createScenario();
        await setUnusableResidue(scenario, 2.5);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.5,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await executeOk(orderId, 0.2);

        // 2,3 × 11.972 = 27.535,6 → 27.536 (el redondeo es el de money.ts).
        expect(executed.bulkLotDepleted).toBe(true);
        expect(executed.residueWriteOff).toMatchObject({
          lotId: bulkLotId,
          variantId: scenario.bulkVariantId,
          movementType: "waste",
          qty: -2.3,
          uom: "ml",
          totalCostPyg: "27536",
          referenceType: "lot_depletion",
          referenceId: bulkLotId,
        });
        expect(await lotStatus(bulkLotId)).toBe("depleted");
        expect(await onHand(bulkLotId)).toBe("0.000");
        const writeOffs = await residueWriteOffsOf(bulkLotId);
        expect(writeOffs).toHaveLength(1);
        expect(writeOffs[0]).toMatchObject({
          movement_type: "waste",
          qty: "-2.300",
          total_cost_pyg: "27536",
          layers: [{ qty: "2.300", unit: "11972", total: "27536", lot: bulkLotId }],
        });
        expect(await driftRows()).toBe(0);
      });

      it("la merma del fondo NO es del decant: el COGS de la orden y de la venta quedan en líquido + merma real + insumos, y la orden no la referencia", async () => {
        const scenario = await createScenario();
        await setUnusableResidue(scenario, 2.5);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.5,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await executeOk(orderId, 0.2);

        // 119.720 + (0,2 × 11.972 = 2.394) + 7.300 = 129.414. Sin los 27.536 del fondo.
        expect(executed.cogs).toBe("129414");
        expect(executed.movements).toHaveLength(5);
        expect(executed.movements.map((m) => m.id)).not.toContain(executed.residueWriteOff?.id);
        expect(await saleOrderCogs(scenario.saleOrderId)).toBe("129414");
        expect(await movementsOfOrder(orderId)).toHaveLength(5);
        // Todo lo que salió del granel (líquido + merma real + fondo = lo recibido): sus capas lo suman.
        const layers = await testDb.superuserClient.query(
          `SELECT sum(a.total_cost_pyg)::text AS total, sum(a.qty)::text AS ml
             FROM app.movement_cost_allocations a WHERE a.lot_id = $1`,
          [bulkLotId],
        );
        // 119.720 (líquido) + 2.394 (merma real) + 27.536 (fondo) = 149.650.
        expect(layers.rows[0]).toEqual({ total: "149650", ml: "12.500" });
      });

      it("deja el rastro: la ejecución lo dice y el cierre del lote tiene su propia entrada de auditoría", async () => {
        const scenario = await createScenario();
        await setUnusableResidue(scenario, 2.5);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.5,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await executeOk(orderId, 0.2);

        const executeAudit = await testDb.superuserClient.query(
          `SELECT after FROM app.audit_log WHERE action = 'inventory.decant.execute' AND entity_id = $1`,
          [orderId],
        );
        expect(executeAudit.rows[0].after).toMatchObject({
          bulkLotDepleted: true,
          residueWriteOffMovementId: executed.residueWriteOff?.id,
        });
        const depleteAudit = await testDb.superuserClient.query(
          `SELECT actor_id, before, after FROM app.audit_log
            WHERE action = 'inventory.lot.deplete' AND entity_id = $1`,
          [bulkLotId],
        );
        expect(depleteAudit.rows).toEqual([
          {
            actor_id: STAFF_OWNER_ID,
            before: { status: "open_for_decant" },
            after: {
              status: "depleted",
              cause: "unusable_residue",
              workOrderId: orderId,
              residueWriteOffMovementId: executed.residueWriteOff?.id,
            },
          },
        ]);
      });

      it("con más saldo que el umbral el frasco sigue abierto: ni merma del fondo ni cambio de estado", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 114.65,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await executeOk(orderId, 0.35);

        expect(executed.bulkLotDepleted).toBe(false);
        expect(executed.residueWriteOff).toBeNull();
        expect(await lotStatus(bulkLotId)).toBe("open_for_decant");
        expect(await residueWriteOffsOf(bulkLotId)).toEqual([]);
        const audits = await testDb.superuserClient.query(
          `SELECT count(*)::int AS n FROM app.audit_log WHERE action = 'inventory.lot.deplete' AND entity_id = $1`,
          [bulkLotId],
        );
        expect(audits.rows[0].n).toBe(0);
      });

      it("un saldo justo en el umbral también cierra el frasco (llega o baja)", async () => {
        const scenario = await createScenario();
        // El escenario trae umbral 2 ml: 12,2 − 10 − 0,2 = 2,0.
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.2,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await executeOk(orderId, 0.2);

        expect(executed.bulkLotDepleted).toBe(true);
        expect(executed.residueWriteOff).toMatchObject({ qty: -2, totalCostPyg: "23944" });
        expect(await lotStatus(bulkLotId)).toBe("depleted");
      });

      it("un frasco que queda en cero se cierra sin movimiento: el ledger no admite qty = 0", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 10.2,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);

        const executed = await executeOk(orderId, 0.2);

        expect(executed.bulkLotDepleted).toBe(true);
        expect(executed.residueWriteOff).toBeNull();
        expect(await lotStatus(bulkLotId)).toBe("depleted");
        expect(await residueWriteOffsOf(bulkLotId)).toEqual([]);
        expect(await driftRows()).toBe(0);
      });

      it("un frasco agotado ya no se ofrece: planificar otro decant no lo encuentra", async () => {
        const scenario = await createScenario();
        await setUnusableResidue(scenario, 2.5);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.5,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        await executeOk(await plannedAndStarted(scenario), 0.2);
        expect(await lotStatus(bulkLotId)).toBe("depleted");

        const response = await plan(scenario);

        expect(response.statusCode).toBe(409);
        expect(errorCode(response)).toBe("CONFLICT_NO_BULK_AVAILABLE");
      });

      it("con una reserva viva de OTRA orden atada al frasco no se cierra; al ejecutarse esa orden, sí, con el residuo completo", async () => {
        const scenario = await createScenario();
        // Umbral alto a propósito: solo así el granel de la primera ejecución ya está en el fondo
        // mientras la segunda orden mantiene su reserva (10,2 ml) sobre el mismo frasco.
        await setUnusableResidue(scenario, 20);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 25,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const first = await plannedAndStarted(scenario);
        const second = await plannedAndStarted(scenario);

        const executedFirst = await executeOk(first, 0.2);

        expect(executedFirst.bulkLotDepleted).toBe(false);
        expect(executedFirst.residueWriteOff).toBeNull();
        expect(await lotStatus(bulkLotId)).toBe("open_for_decant");
        expect(await onHand(bulkLotId)).toBe("14.800");

        const executedSecond = await executeOk(second, 0.2);

        // 25 − 10,2 − 10,2 = 4,6 ml, todos al fondo: 4,6 × 11.972 = 55.071,2 → 55.071.
        expect(executedSecond.bulkLotDepleted).toBe(true);
        expect(executedSecond.residueWriteOff).toMatchObject({ qty: -4.6, totalCostPyg: "55071" });
        expect(await lotStatus(bulkLotId)).toBe("depleted");
        expect(await onHand(bulkLotId)).toBe("0.000");
        expect(await driftRows()).toBe(0);
      });

      it("una reserva ya vencida no es una promesa: no impide cerrar el frasco", async () => {
        const scenario = await createScenario();
        await setUnusableResidue(scenario, 20);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 25,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const first = await plannedAndStarted(scenario);
        const second = await plannedAndStarted(scenario);
        await testDb.superuserClient.query(
          `UPDATE app.stock_reservations SET expires_at = now() - interval '1 hour'
            WHERE reference_id = $1 AND lot_id = $2`,
          [second, bulkLotId],
        );

        const executed = await executeOk(first, 0.2);

        expect(executed.bulkLotDepleted).toBe(true);
        expect(await lotStatus(bulkLotId)).toBe("depleted");
      });

      it("ejecutar con la misma Idempotency-Key no vuelve a dar de baja el fondo: una merma, la misma respuesta", async () => {
        const scenario = await createScenario();
        await setUnusableResidue(scenario, 2.5);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.5,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        const payload = { workOrderId: orderId, wasteActual: 0.2 };

        const first = await mutate("inventory.decant.execute", payload, {
          "idempotency-key": "residuo-1",
        });
        const second = await mutate("inventory.decant.execute", payload, {
          "idempotency-key": "residuo-1",
        });

        expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
        expect(second.json().result.data.residueWriteOff).toEqual(
          first.json().result.data.residueWriteOff,
        );
        expect(await residueWriteOffsOf(bulkLotId)).toHaveLength(1);
        expect(await onHand(bulkLotId)).toBe("0.000");
        expect(await lotStatus(bulkLotId)).toBe("depleted");
      });

      it("un producto sin perfume_details no tiene umbral: la ejecución sigue y el frasco no se cierra ni se da de baja nada", async () => {
        const scenario = await createScenario();
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.5,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        await testDb.superuserClient.query(
          `DELETE FROM app.perfume_details WHERE product_id = $1`,
          [scenario.productId],
        );

        const executed = await executeOk(orderId, 0.2);

        expect(executed.bulkLotDepleted).toBe(false);
        expect(executed.residueWriteOff).toBeNull();
        expect(await lotStatus(bulkLotId)).toBe("open_for_decant");
        expect(await residueWriteOffsOf(bulkLotId)).toEqual([]);
      });

      it("el depósito (decant:execute + stock:read, sin permisos de ajuste ni de venta) ejecuta y cierra el frasco: la base le permite el waste, su capa y el estado del lote", async () => {
        const scenario = await createScenario();
        await setUnusableResidue(scenario, 2.5);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.5,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        const deposito = await loginAs(STAFF_DEPOSITO_EMAIL);

        const response = await mutateAs(deposito, "inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.2,
        });

        expect(response.statusCode).toBe(200);
        expect(response.json().result.data.residueWriteOff).toMatchObject({
          totalCostPyg: "27536",
        });
        expect(await lotStatus(bulkLotId)).toBe("depleted");
        const audit = await testDb.superuserClient.query(
          `SELECT actor_id FROM app.audit_log WHERE action = 'inventory.lot.deplete' AND entity_id = $1`,
          [bulkLotId],
        );
        expect(audit.rows).toEqual([{ actor_id: STAFF_DEPOSITO_ID }]);
      });

      it("sin inventory.stock:read el lote es invisible (404) y el cierre no cambia eso: ni merma ni estado", async () => {
        const scenario = await createScenario();
        await setUnusableResidue(scenario, 2.5);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.5,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        const onlyDecant = await loginAs(STAFF_SOLO_DECANT_EMAIL);

        const response = await mutateAs(onlyDecant, "inventory.decant.execute", {
          workOrderId: orderId,
          wasteActual: 0.2,
        });

        expect(response.statusCode).toBe(404);
        expect(await lotStatus(bulkLotId)).toBe("open_for_decant");
        expect(await residueWriteOffsOf(bulkLotId)).toEqual([]);
      });

      it("todo o nada: si no se puede cerrar el lote, la ejecución entera se revierte (ni consumo, ni merma del fondo, ni estado)", async () => {
        const scenario = await createScenario();
        await setUnusableResidue(scenario, 2.5);
        const bulkLotId = await seedBulkLot(scenario.bulkVariantId, {
          qty: 12.5,
          unitCostPyg: 11_972,
        });
        await seedSupplies(scenario);
        const orderId = await plannedAndStarted(scenario);
        // Una política RESTRICTIVE que impide dejar un lote en `depleted`, como lo haría una
        // política mal puesta: el cierre falla DESPUÉS de escribir los movimientos.
        await testDb.superuserClient.query(
          `CREATE POLICY c13e_no_depleted ON app.inventory_lots AS RESTRICTIVE FOR UPDATE
             TO joda_api USING (true) WITH CHECK (status <> 'depleted')`,
        );
        try {
          const response = await execute(orderId, 0.2);

          expect(response.statusCode).toBe(500);
        } finally {
          await testDb.superuserClient.query(`DROP POLICY c13e_no_depleted ON app.inventory_lots`);
        }

        expect(await lotStatus(bulkLotId)).toBe("open_for_decant");
        expect(await onHand(bulkLotId)).toBe("12.500");
        expect(await movementsOfOrder(orderId)).toEqual([]);
        expect(await residueWriteOffsOf(bulkLotId)).toEqual([]);
        expect(await saleOrderCogs(scenario.saleOrderId)).toBe("0");
        // Sin la política, la misma orden se ejecuta y cierra el frasco: el rechazo era solo la política.
        expect((await execute(orderId, 0.2)).statusCode).toBe(200);
        expect(await lotStatus(bulkLotId)).toBe("depleted");
      });
    });
  },
);

import { randomUUID } from "node:crypto";
import { PrismaClient } from "@joda/db";
import type { Clock } from "@joda/domain";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import type { FastifyInstance } from "fastify";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { Redis } from "ioredis";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeStaffAuthProvider } from "../../adapters/staffAuth/fakeStaffAuthProvider.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { requestWaitsForRowLock, waitForBlockedBackends } from "../../db/testLocks.js";
import { buildTestServer } from "../../trpc/testCsrf.js";
import type { AuthServiceDeps } from "../auth/service.js";
import { router } from "../../trpc/trpc.js";
import * as catalogRepo from "../catalog/repository.js";
import * as inventoryRepo from "./repository.js";
import { createInventoryRouter } from "./router.js";

// Integración real contra Postgres (.claude/rules/testing.md: "nunca
// simulacros de Prisma"), mismo arnés que catalog.integration.test.ts
// (WP-C08). Cubre de punta a punta RF-INV-03…05 (WP-C10), RF-INV-08 (apertura
// de frasco, WP-C11) y RF-INV-10 (unidades serializadas, WP-C12), en
// docs/backlog.md — las validaciones de forma de los inputs (qty en cero,
// motivo vacío, precisión decimal, serial vacío) ya están cubiertas sin
// Postgres en packages/contracts/src/inventory.test.ts.
const TENANT_ID = "77777777-7777-4777-a777-777777777777";
const STAFF_OWNER_ID = "99999999-9999-4999-a999-999999999992";
const STAFF_OWNER_EMAIL = "owner@jodaparfums-c10.com";
const STAFF_PASSWORD = "correcta";
const MFA_ENCRYPTION_KEY = Buffer.from("2".repeat(64), "hex");
const PLACEHOLDER_MFA_SECRET = "placeholder-nunca-se-descifra-en-este-test";

function createManualClock(initial: Date): Clock {
  return { now: () => initial };
}

function toRequestCookie(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!raw) throw new Error("se esperaba un header Set-Cookie en la respuesta");
  const separator = raw.indexOf(";");
  return separator === -1 ? raw : raw.slice(0, separator);
}

describe("módulo inventario · WP-C10 (RF-INV-03…05), WP-C11 (RF-INV-08) y WP-C12 (RF-INV-10)", () => {
  let testDb: TestDb;
  let redisContainer: StartedRedisContainer;
  let db: PrismaClient;
  let redis: Redis;
  let app: FastifyInstance;
  let cookie: string;
  let authDeps: AuthServiceDeps;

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

  async function mutate(procedure: string, payload: Record<string, unknown>) {
    return app.inject({
      method: "POST",
      url: `/trpc/${procedure}`,
      headers: { cookie },
      payload,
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
       VALUES ($1, 'joda-c10', 'JODA Parfums SRL', 'JODA Parfums')`,
      [TENANT_ID],
    );
    await testDb.superuserClient.query(`SELECT app.seed_roles($1)`, [TENANT_ID]);
    await testDb.superuserClient.query(
      `INSERT INTO app.staff_users
         (id, tenant_id, auth_subject, email, full_name, is_active, mfa_enrolled, mfa_secret_encrypted)
       VALUES ($1, $2, 'auth|owner-c10', $3, 'Test Owner', true, true, $4)`,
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
    authDeps = {
      db,
      redis,
      authProvider: createFakeStaffAuthProvider(
        new Map([[STAFF_OWNER_EMAIL, { password: STAFF_PASSWORD, authSubject: "auth|owner-c10" }]]),
      ),
      // Fijo y FUTURO a propósito (WP-B13). La sesión nace con
      // `expires_at` = este reloj + 8 h, y `app.has_permission()` la compara
      // contra el `now()` real de Postgres, que no se inyecta. Con un reloj
      // en el pasado la sesión nace vencida para la base, y `inventory_lots`
      // (política `inventory.stock:read`) se vuelve invisible: 404.
      clock: createManualClock(new Date("2099-01-01T12:00:00.000Z")),
      mfaEncryptionKey: MFA_ENCRYPTION_KEY,
    };
    app = buildTestServer(authDeps, "0".repeat(32));

    const loginResponse = await app.inject({
      method: "POST",
      url: "/trpc/auth.session.login",
      payload: { email: STAFF_OWNER_EMAIL, password: STAFF_PASSWORD },
    });
    cookie = toRequestCookie(loginResponse.headers["set-cookie"]);

    await testDb.superuserClient.query(
      `UPDATE app.staff_sessions SET mfa_verified_at = now()
       WHERE id = (
         SELECT s.id FROM app.staff_sessions s
         JOIN app.staff_users u ON u.id = s.staff_user_id
         WHERE u.email = $1 AND s.revoked_at IS NULL
         ORDER BY s.created_at DESC LIMIT 1
       )`,
      [STAFF_OWNER_EMAIL],
    );
    await redis.flushall();
  });

  afterEach(async () => {
    await app.close();
    await redis.flushall();
    redis.disconnect();
  });

  // Ni goods_receipt (WP-C15) ni lot.open (WP-C11) existen todavía — el lote
  // y su recepción inicial se insertan directo por SQL, como hace
  // catalog.integration.test.ts con staff_users. El producto/variante sí
  // salen de la API real de catálogo (WP-C08), ya montada en el mismo router.
  async function seedSealedLot(
    variantId: string,
    { qtyInitial, unitCostPyg }: { qtyInitial: number; unitCostPyg: number },
  ): Promise<string> {
    // $4 y $6 llevan el mismo valor JS pero NO pueden ser el mismo parámetro:
    // unit_cost_minor es dominio `minor_amount` y unit_landed_cost_pyg es
    // dominio `pyg` (packages/db/migrations/0004_inventory.sql) — dos
    // dominios distintos sobre bigint. `pg` intenta unificar el tipo de un
    // mismo `$n` reusado en columnas de tipos distintos y falla con
    // "inconsistent types deduced for parameter $4" si se reusa acá.
    const lot = await testDb.superuserClient.query(
      `INSERT INTO app.inventory_lots
         (tenant_id, variant_id, status, qty_initial, uom,
          unit_cost_minor, currency, fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
       VALUES ($1, $2, 'available', $3, 'unit', $4, 'PYG', 1, $5, $6)
       RETURNING id`,
      [TENANT_ID, variantId, qtyInitial, unitCostPyg, qtyInitial * unitCostPyg, unitCostPyg],
    );
    const lotId = lot.rows[0].id;
    await testDb.superuserClient.query(
      `INSERT INTO app.inventory_movements
         (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, created_by)
       VALUES ($1, $2, $3, $4, 'unit', 'purchase_receipt', $5, $6)`,
      [TENANT_ID, lotId, variantId, qtyInitial, qtyInitial * unitCostPyg, STAFF_OWNER_ID],
    );
    return lotId;
  }

  async function seedBulkLot(
    variantId: string,
    { qtyInitial, unitCostPyg }: { qtyInitial: number; unitCostPyg: number },
  ): Promise<string> {
    const lot = await testDb.superuserClient.query(
      `INSERT INTO app.inventory_lots
         (tenant_id, variant_id, status, qty_initial, uom,
          unit_cost_minor, currency, fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
       VALUES ($1, $2, 'available', $3, 'ml', $4, 'PYG', 1, $5, $6)
       RETURNING id`,
      [
        TENANT_ID,
        variantId,
        qtyInitial,
        unitCostPyg,
        Math.round(qtyInitial * unitCostPyg),
        unitCostPyg,
      ],
    );
    const lotId = lot.rows[0].id;
    await testDb.superuserClient.query(
      `INSERT INTO app.inventory_movements
         (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, created_by)
       VALUES ($1, $2, $3, $4, 'ml', 'purchase_receipt', $5, $6)`,
      [
        TENANT_ID,
        lotId,
        variantId,
        qtyInitial,
        Math.round(qtyInitial * unitCostPyg),
        STAFF_OWNER_ID,
      ],
    );
    return lotId;
  }

  async function createSealedVariant(): Promise<string> {
    const category = await mutateOk<{ id: string }>("catalog.category.create", {
      slug: `perfumeria-${Date.now()}`,
      name: "Perfumería",
    });
    const product = await mutateOk<{ id: string }>("catalog.product.create", {
      kind: "perfume",
      slug: `layton-${Date.now()}`,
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
    const variant = await mutateOk<{ id: string }>("catalog.variant.create", {
      productId: product.id,
      sku: `SKU-SEALED-${Date.now()}`,
      variantType: "sealed",
      uom: "unit",
      sizeMl: 100,
      pricePyg: "500000",
    });
    return variant.id;
  }

  async function createBulkVariant(): Promise<string> {
    const category = await mutateOk<{ id: string }>("catalog.category.create", {
      slug: `granel-${Date.now()}`,
      name: "Granel",
    });
    const product = await mutateOk<{ id: string }>("catalog.product.create", {
      kind: "perfume",
      slug: `layton-granel-${Date.now()}`,
      name: "Layton granel",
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
    const variant = await mutateOk<{ id: string }>("catalog.variant.create", {
      productId: product.id,
      sku: `SKU-BULK-${Date.now()}`,
      variantType: "bulk",
      uom: "ml",
      sizeMl: null,
      pricePyg: "0",
    });
    return variant.id;
  }

  it("RF-INV-03 · una variante sin ningún lote todavía da saldo cero, no un error", async () => {
    const variantId = await createSealedVariant();

    const availability = await call<{
      variantId: string;
      onHand: number;
      reserved: number;
      held: number;
      available: number;
    }>("inventory.stock.available", { variantId });

    expect(availability).toEqual({ variantId, onHand: 0, reserved: 0, held: 0, available: 0 });
  });

  it("RF-INV-03 · una variante inexistente (o de otro tenant) da 404, no un saldo cero (revisión cruzada)", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/trpc/inventory.stock.available?input=${encodeURIComponent(
        JSON.stringify({ variantId: "00000000-0000-4000-a000-000000000000" }),
      )}`,
      headers: { cookie },
    });

    expect(response.statusCode).toBe(404);
  });

  it("RF-INV-03 · el saldo disponible refleja la recepción inicial del lote", async () => {
    const variantId = await createSealedVariant();
    await seedSealedLot(variantId, { qtyInitial: 100, unitCostPyg: 50_000 });

    const availability = await call<{
      variantId: string;
      onHand: number;
      reserved: number;
      held: number;
      available: number;
    }>("inventory.stock.available", { variantId });

    expect(availability).toEqual({
      variantId,
      onHand: 100,
      reserved: 0,
      held: 0,
      available: 100,
    });
  });

  it("RF-INV-04 · un ajuste positivo (recuento halló más stock) no registra ninguna capa de costo", async () => {
    const variantId = await createSealedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 100, unitCostPyg: 50_000 });

    const movement = await mutateOk<{ qty: number; totalCostPyg: string | null; note: string }>(
      "inventory.adjustment.create",
      { lotId, qty: 5, reason: "conteo físico halló 5 unidades más" },
    );

    expect(movement.qty).toBe(5);
    expect(movement.totalCostPyg).toBeNull();
    expect(movement.note).toBe("conteo físico halló 5 unidades más");

    const availability = await call<{ onHand: number }>("inventory.stock.available", { variantId });
    expect(availability.onHand).toBe(105);
  });

  it("RF-INV-04 · un ajuste negativo (salida) registra su capa de costo con el costo puesto del lote", async () => {
    const variantId = await createSealedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 100, unitCostPyg: 50_000 });

    const movement = await mutateOk<{ qty: number; totalCostPyg: string | null; note: string }>(
      "inventory.adjustment.create",
      { lotId, qty: -10, reason: "rotura en depósito" },
    );

    expect(movement.qty).toBe(-10);
    expect(movement.totalCostPyg).toBe("-500000");
    expect(movement.note).toBe("rotura en depósito");

    const availability = await call<{ onHand: number }>("inventory.stock.available", { variantId });
    expect(availability.onHand).toBe(90);
  });

  it("Caso borde #16 · un ajuste que dejaría el saldo negativo se rechaza y no cambia el saldo", async () => {
    const variantId = await createSealedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 100, unitCostPyg: 50_000 });

    const response = await mutate("inventory.adjustment.create", {
      lotId,
      qty: -150,
      reason: "recuento erróneo",
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_INSUFFICIENT_STOCK");

    const availability = await call<{ onHand: number }>("inventory.stock.available", { variantId });
    expect(availability.onHand).toBe(100);
  });

  it("un ajuste con decimales sobre un lote en unit se rechaza (RN-LOT-01: unit es siempre entero)", async () => {
    const variantId = await createSealedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 100, unitCostPyg: 50_000 });

    const response = await mutate("inventory.adjustment.create", {
      lotId,
      qty: 2.5,
      reason: "no debería aceptarse",
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error.data.appCode).toBe("VALIDATION_QTY_MUST_BE_INTEGER");
  });

  it("RF-INV-04 · un ajuste negativo con decimales sobre un lote en ml se acepta y valoriza a prorrata", async () => {
    const variantId = await createBulkVariant();
    const lotId = await seedBulkLot(variantId, { qtyInitial: 1000, unitCostPyg: 12_000 });

    const movement = await mutateOk<{ qty: number; totalCostPyg: string | null }>(
      "inventory.adjustment.create",
      { lotId, qty: -12.5, reason: "merma de trasvase" },
    );

    expect(movement.qty).toBe(-12.5);
    expect(movement.totalCostPyg).toBe("-150000");
  });

  it("RF-INV-05 · el historial del lote trae la recepción inicial y el ajuste posterior, con costo y motivo", async () => {
    const variantId = await createSealedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 100, unitCostPyg: 50_000 });
    await mutateOk("inventory.adjustment.create", {
      lotId,
      qty: -10,
      reason: "rotura en depósito",
    });

    const history = await call<{
      lot: { id: string; onHand: number; uom: string };
      movements: {
        movementType: string;
        qty: number;
        totalCostPyg: string | null;
        note: string | null;
      }[];
    }>("inventory.lot.history", { lotId });

    expect(history.lot.id).toBe(lotId);
    expect(history.lot.uom).toBe("unit");
    expect(history.lot.onHand).toBe(90);
    expect(history.movements).toHaveLength(2);
    expect(history.movements[0]).toMatchObject({
      movementType: "purchase_receipt",
      qty: 100,
      totalCostPyg: "5000000",
    });
    expect(history.movements[1]).toMatchObject({
      movementType: "adjustment",
      qty: -10,
      totalCostPyg: "-500000",
      note: "rotura en depósito",
    });
  });

  it("RF-INV-05 · un lote inexistente (o de otro tenant) da 404, no un error genérico", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/trpc/inventory.lot.history?input=${encodeURIComponent(
        JSON.stringify({ lotId: "00000000-0000-4000-a000-000000000000" }),
      )}`,
      headers: { cookie },
    });

    expect(response.statusCode).toBe(404);
  });

  // -------------------------------------------------------------------
  // WP-C11 — apertura de frasco (RF-INV-08, RN-LOT-02/03, ADR-009).
  // -------------------------------------------------------------------
  // Un producto con su variante sellada Y su granel — la apertura necesita
  // las dos en el MISMO producto (índice único parcial de 0028). El volumen
  // nominal es 100 ml (`createSealedVariant` de arriba usa el mismo).
  let productCounter = 0;
  async function createSealedAndBulkVariants(): Promise<{
    sealedVariantId: string;
    bulkVariantId: string;
    productId: string;
  }> {
    const suffix = `${Date.now()}-${++productCounter}`;
    const category = await mutateOk<{ id: string }>("catalog.category.create", {
      slug: `apertura-${suffix}`,
      name: "Apertura",
    });
    const product = await mutateOk<{ id: string }>("catalog.product.create", {
      kind: "perfume",
      slug: `layton-apertura-${suffix}`,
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
    const sealed = await mutateOk<{ id: string }>("catalog.variant.create", {
      productId: product.id,
      sku: `SKU-APERTURA-SEALED-${suffix}`,
      variantType: "sealed",
      uom: "unit",
      sizeMl: 100,
      pricePyg: "500000",
    });
    const bulk = await mutateOk<{ id: string }>("catalog.variant.create", {
      productId: product.id,
      sku: `SKU-APERTURA-BULK-${suffix}`,
      variantType: "bulk",
      uom: "ml",
      sizeMl: null,
      pricePyg: "0",
    });
    return { sealedVariantId: sealed.id, bulkVariantId: bulk.id, productId: product.id };
  }

  /** Una venta de `qty` frascos del lote, escrita como superusuario: la API de ventas (WP-C19) todavía no existe. */
  async function sellSealed(lotId: string, variantId: string, qty: number, unitCostPyg: number) {
    await testDb.superuserClient.query(
      `INSERT INTO app.inventory_movements
         (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, created_by)
       VALUES ($1, $2, $3, $4, 'unit', 'sale', $5, $6)`,
      [TENANT_ID, lotId, variantId, -qty, qty * unitCostPyg, STAFF_OWNER_ID],
    );
  }

  type OpenedLot = import("@joda/contracts").OpenLotOutput;

  it("RN-LOT-02 · un lote de una unidad se abre directo: el sellado queda abierto y nace el granel con el costo de un frasco, sin separar nada", async () => {
    const { sealedVariantId, bulkVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_496_500 });

    const opened = await mutateOk<OpenedLot>("inventory.lot.open", { lotId });

    expect(opened.sourceLot).toBeNull();
    expect(opened.openedSealedLot).toMatchObject({
      id: lotId,
      status: "open_for_decant",
      qtyInitial: 1,
      onHand: 0,
    });
    expect(opened.bulkLot).toMatchObject({
      variantId: bulkVariantId,
      parentLotId: lotId,
      status: "open_for_decant",
      uom: "ml",
      qtyInitial: 100,
      onHand: 100,
      landedCostPyg: "1496500",
      unitLandedCostPyg: "14965",
      // Por ml: 1.496.500 Gs. por frasco sobre 100 ml.
      unitCost: { minor: "14965", currency: "PYG" },
    });
    expect(opened.movements.map((m) => [m.movementType, m.qty, m.referenceType])).toEqual([
      ["transfer_out", -1, "lot_opening"],
      ["transfer_in", 100, "lot_opening"],
    ]);
  });

  it("RN-LOT-02 paso 3 · una compra en USD: el granel lleva el costo de compra por ml en USD, y el costo en guaraníes sigue saliendo de los campos en guaraníes", async () => {
    const { sealedVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_496_500 });
    // USD 190,00 el frasco (19.000 centavos), tipo de cambio 7.300.
    await testDb.superuserClient.query(
      `UPDATE app.inventory_lots
          SET currency = 'USD', unit_cost_minor = 19000, fx_rate_to_pyg = 7300
        WHERE id = $1`,
      [lotId],
    );

    const opened = await mutateOk<OpenedLot>("inventory.lot.open", { lotId });

    // 19.000 centavos sobre 100 ml: 190 centavos por ml, y por 100 vuelven a dar el frasco.
    expect(opened.bulkLot.unitCost).toEqual({ minor: "190", currency: "USD" });
    expect(opened.bulkLot.fxRateToPyg).toBe(7300);
    // El costo en guaraníes no depende de unit_cost_minor: es el del frasco sobre el volumen.
    expect(opened.bulkLot.landedCostPyg).toBe("1496500");
    expect(opened.bulkLot.unitLandedCostPyg).toBe("14965");
    expect(opened.openedSealedLot.unitCost).toEqual({ minor: "19000", currency: "USD" });
  });

  it("RN-LOT-02, caso borde 21 · un lote de tres frascos separa la unidad que se abre: el original sigue available con DOS frascos vendibles como sellados", async () => {
    const { sealedVariantId, bulkVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 3, unitCostPyg: 1_496_500 });

    const opened = await mutateOk<OpenedLot>("inventory.lot.open", { lotId });

    expect(opened.sourceLot).toMatchObject({
      id: lotId,
      status: "available",
      qtyInitial: 3,
      onHand: 2,
    });
    expect(opened.openedSealedLot).toMatchObject({
      status: "open_for_decant",
      qtyInitial: 1,
      onHand: 0,
      parentLotId: lotId,
      variantId: sealedVariantId,
      landedCostPyg: "1496500",
      unitCost: { minor: "1496500", currency: "PYG" },
    });
    expect(opened.sourceLot).toMatchObject({ unitCost: { minor: "1496500", currency: "PYG" } });
    expect(opened.bulkLot).toMatchObject({
      variantId: bulkVariantId,
      parentLotId: opened.openedSealedLot.id,
      qtyInitial: 100,
      landedCostPyg: "1496500",
      unitLandedCostPyg: "14965",
      unitCost: { minor: "14965", currency: "PYG" },
    });
    expect(opened.movements.map((m) => [m.movementType, m.qty, m.referenceType])).toEqual([
      ["transfer_out", -1, "lot_separation"],
      ["transfer_in", 1, "lot_separation"],
      ["transfer_out", -1, "lot_opening"],
      ["transfer_in", 100, "lot_opening"],
    ]);

    // Los dos frascos que quedan se siguen vendiendo como sellados: la base
    // no rechaza la venta (RN-LOT-03 solo alcanza al lote abierto).
    await expect(sellSealed(lotId, sealedVariantId, 2, 1_496_500)).resolves.toBeUndefined();
  });

  it("RN-LOT-02 · lote de 3, se venden 2, se abre el tercero: el granel cuesta lo de UN frasco (14.965 Gs./ml), no el del lote entero", async () => {
    const { sealedVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 3, unitCostPyg: 1_496_500 });
    await sellSealed(lotId, sealedVariantId, 2, 1_496_500);

    const opened = await mutateOk<OpenedLot>("inventory.lot.open", { lotId });

    // Sin la separación, el granel habría heredado los 4.489.500 del lote de
    // tres y costado 44.895 Gs./ml: el triple, sin que nada fallara.
    expect(opened.sourceLot).toMatchObject({ qtyInitial: 3, onHand: 0 });
    expect(opened.bulkLot.landedCostPyg).toBe("1496500");
    expect(opened.bulkLot.unitLandedCostPyg).toBe("14965");
  });

  it("ADR-008 · cada salida de la apertura registra su capa de costo, que cuadra con el movimiento, y el ledger no deriva de la proyección", async () => {
    const { sealedVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 3, unitCostPyg: 1_496_500 });
    await mutateOk<OpenedLot>("inventory.lot.open", { lotId });

    const layers = await testDb.superuserClient.query(
      `SELECT m.total_cost_pyg::text AS declared,
              COALESCE(sum(a.total_cost_pyg), 0)::text AS allocated
         FROM app.inventory_movements m
         LEFT JOIN app.movement_cost_allocations a ON a.movement_id = m.id
        WHERE m.movement_type = 'transfer_out'
          AND m.reference_type IN ('lot_separation', 'lot_opening')
          AND m.lot_id IN (SELECT id FROM app.inventory_lots
                            WHERE id = $1 OR parent_lot_id = $1)
        GROUP BY m.id ORDER BY m.id`,
      [lotId],
    );
    expect(layers.rows).toEqual([
      { declared: "1496500", allocated: "1496500" },
      { declared: "1496500", allocated: "1496500" },
    ]);

    const drift = await testDb.superuserClient.query(`SELECT * FROM app.v_balance_drift`);
    expect(drift.rows).toEqual([]);
  });

  it("caso borde 5 · abrir dos veces el mismo lote se rechaza, y no nace un segundo granel", async () => {
    const { sealedVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_496_500 });
    await mutateOk<OpenedLot>("inventory.lot.open", { lotId });

    const second = await mutate("inventory.lot.open", { lotId });

    expect(second.statusCode).toBe(409);
    expect(second.json().error.data.appCode).toBe("CONFLICT_LOT_NOT_OPENABLE");
    const bulkLots = await testDb.superuserClient.query(
      `SELECT count(*)::int AS n FROM app.inventory_lots WHERE parent_lot_id = $1`,
      [lotId],
    );
    expect(bulkLots.rows[0].n).toBe(1);
  });

  it("caso borde 5 · dos aperturas simultáneas del mismo lote: una gana, la otra se rechaza, y hay un solo granel", async () => {
    const { sealedVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_496_500 });

    const responses = await Promise.all([
      mutate("inventory.lot.open", { lotId }),
      mutate("inventory.lot.open", { lotId }),
    ]);

    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const bulkLots = await testDb.superuserClient.query(
      `SELECT count(*)::int AS n FROM app.inventory_lots WHERE parent_lot_id = $1`,
      [lotId],
    );
    expect(bulkLots.rows[0].n).toBe(1);
  });

  it("caso borde 5 · la apertura decide sobre el lote ya bloqueado: si otra transacción lo deja en cuarentena mientras espera, se rechaza", async () => {
    // Actualización perdida: otra transacción, sin confirmar todavía, deja el
    // lote en cuarentena. Sin el FOR UPDATE, la apertura leería el estado
    // viejo (`available`), abriría un lote en cuarentena y respondería 200
    // (verificado sacándolo). Con él, espera, relee y lo rechaza.
    const { sealedVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_496_500 });

    await testDb.superuserClient.query("BEGIN");
    let released = false;
    try {
      await testDb.superuserClient.query(
        "UPDATE app.inventory_lots SET status = 'quarantine' WHERE id = $1",
        [lotId],
      );
      let settled = false;
      const pending = mutate("inventory.lot.open", { lotId }).then((response) => {
        settled = true;
        return response;
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(settled).toBe(false);
      await testDb.superuserClient.query("COMMIT");
      released = true;

      const response = await pending;
      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_LOT_NOT_OPENABLE");
    } finally {
      if (!released) await testDb.superuserClient.query("ROLLBACK");
    }
    const children = await testDb.superuserClient.query(
      `SELECT count(*)::int AS n FROM app.inventory_lots WHERE parent_lot_id = $1`,
      [lotId],
    );
    expect(children.rows[0].n).toBe(0);
  });

  it("RN-LOT-02 · un lote sin frascos en saldo no se abre", async () => {
    const { sealedVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_496_500 });
    await sellSealed(lotId, sealedVariantId, 1, 1_496_500);

    const response = await mutate("inventory.lot.open", { lotId });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_INSUFFICIENT_STOCK");
  });

  it("RN-LOT-02 · el último frasco disponible de la variante, si está reservado, no se abre", async () => {
    const { sealedVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_496_500 });
    await testDb.superuserClient.query(
      `INSERT INTO app.stock_reservations
         (tenant_id, variant_id, qty, reason, expires_at, created_by)
       VALUES ($1, $2, 1, 'checkout', now() + interval '1 hour', $3)`,
      [TENANT_ID, sealedVariantId, STAFF_OWNER_ID],
    );

    const response = await mutate("inventory.lot.open", { lotId });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_INSUFFICIENT_STOCK");
    const lot = await call<{ lot: { status: string } }>("inventory.lot.history", { lotId });
    expect(lot.lot.status).toBe("available");
  });

  it("RN-LOT-02 · solo se abre un lote de una variante sellada: el granel se rechaza", async () => {
    const { bulkVariantId } = await createSealedAndBulkVariants();
    const bulkLotId = await seedBulkLot(bulkVariantId, { qtyInitial: 100, unitCostPyg: 14_965 });

    const response = await mutate("inventory.lot.open", { lotId: bulkLotId });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_LOT_NOT_SEALED");
  });

  it("ADR-009 · un producto sin variante de granel no se abre, y el error manda a crearla en el catálogo", async () => {
    const sealedVariantId = await createSealedVariant();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_496_500 });

    const response = await mutate("inventory.lot.open", { lotId });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_BULK_VARIANT_MISSING");
    expect(response.json().error.message).toContain("catálogo");
    const lot = await call<{ lot: { status: string } }>("inventory.lot.history", { lotId });
    expect(lot.lot.status).toBe("available");
  });

  it("RN-LOT-02 · un producto sin volumen nominal (no es un perfume) no se abre: no hay cuántos ml tiene el granel", async () => {
    // Sellado y granel del mismo producto, pero un accesorio: sin
    // `perfume_details.nominal_volume_ml` no se puede calcular el granel.
    const suffix = `${Date.now()}-${++productCounter}`;
    const category = await mutateOk<{ id: string }>("catalog.category.create", {
      slug: `sin-volumen-${suffix}`,
      name: "Sin volumen",
    });
    const product = await mutateOk<{ id: string }>("catalog.product.create", {
      kind: "accessory",
      slug: `accesorio-${suffix}`,
      name: "Accesorio",
      categoryIds: [category.id],
      primaryCategoryId: category.id,
      accessoryDetails: { material: null, color: null, sizeLabel: null },
    });
    const sealed = await mutateOk<{ id: string }>("catalog.variant.create", {
      productId: product.id,
      sku: `SKU-SIN-VOLUMEN-SEALED-${suffix}`,
      variantType: "sealed",
      uom: "unit",
      sizeMl: 100,
      pricePyg: "500000",
    });
    await mutateOk("catalog.variant.create", {
      productId: product.id,
      sku: `SKU-SIN-VOLUMEN-BULK-${suffix}`,
      variantType: "bulk",
      uom: "ml",
      sizeMl: null,
      pricePyg: "0",
    });
    const lotId = await seedSealedLot(sealed.id, { qtyInitial: 1, unitCostPyg: 1_496_500 });

    const response = await mutate("inventory.lot.open", { lotId });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_NOMINAL_VOLUME_MISSING");
    const lot = await call<{ lot: { status: string } }>("inventory.lot.history", { lotId });
    expect(lot.lot.status).toBe("available");
  });

  it("ADR-009 · un producto tiene una sola variante de granel: una segunda se rechaza (índice de 0028)", async () => {
    const { productId } = await createSealedAndBulkVariants();

    const response = await mutate("catalog.variant.create", {
      productId,
      sku: `SKU-SEGUNDO-GRANEL-${Date.now()}`,
      variantType: "bulk",
      uom: "ml",
      sizeMl: null,
      pricePyg: "0",
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_BULK_VARIANT_EXISTS");
  });

  it("RN-LOT-02 · un lote inexistente (o de otro tenant) da 404", async () => {
    const response = await mutate("inventory.lot.open", {
      lotId: "00000000-0000-4000-a000-000000000000",
    });

    expect(response.statusCode).toBe(404);
  });

  it("docs/api-conventions.md §5 · repetir la apertura con la misma Idempotency-Key devuelve la respuesta original y no abre otro frasco", async () => {
    const { sealedVariantId } = await createSealedAndBulkVariants();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 3, unitCostPyg: 1_496_500 });
    const send = () =>
      app.inject({
        method: "POST",
        url: "/trpc/inventory.lot.open",
        headers: { cookie, "idempotency-key": `apertura-${lotId}` },
        payload: { lotId },
      });

    const first = await send();
    const second = await send();

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.json().result.data.bulkLot.id).toBe(first.json().result.data.bulkLot.id);
    const children = await testDb.superuserClient.query(
      `SELECT count(*)::int AS n FROM app.inventory_lots WHERE parent_lot_id = $1`,
      [lotId],
    );
    expect(children.rows[0].n).toBe(1);
  });

  // -------------------------------------------------------------------
  // WP-C12 — unidades serializadas (RF-INV-10, RN-SER-01…04).
  // -------------------------------------------------------------------
  // Un reloj: producto `watch` con una variante `unit` serializada.
  let watchCounter = 0;
  async function createSerializedVariant(): Promise<string> {
    const suffix = `${Date.now()}-${++watchCounter}`;
    const category = await mutateOk<{ id: string }>("catalog.category.create", {
      slug: `relojes-${suffix}`,
      name: "Relojes",
    });
    const product = await mutateOk<{ id: string }>("catalog.product.create", {
      kind: "watch",
      slug: `reloj-${suffix}`,
      name: "Reloj automático",
      categoryIds: [category.id],
      primaryCategoryId: category.id,
      watchDetails: {
        movement: "automatic",
        caseMaterial: "acero",
        caseDiameterMm: 40,
        waterResistanceM: 100,
        strapMaterial: null,
        crystal: "zafiro",
        warrantyMonths: 24,
        requiresSerial: true,
      },
    });
    const variant = await mutateOk<{ id: string }>("catalog.variant.create", {
      productId: product.id,
      sku: `SKU-RELOJ-${suffix}`,
      variantType: "unit",
      uom: "unit",
      sizeMl: null,
      pricePyg: "3000000",
      isSerialized: true,
    });
    return variant.id;
  }

  type SerialUnit = import("@joda/contracts").AdminSerializedUnit;

  function createSerial(lotId: string, serialNumber: string, extra: Record<string, unknown> = {}) {
    return mutate("inventory.serial.create", { lotId, serialNumber, ...extra });
  }

  it("RF-INV-10 · el alta registra la unidad con la variante de su lote, la garantía y sin venta todavía", async () => {
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 1_500_000 });

    const response = await createSerial(lotId, "  SN-ALTA-001  ", { warrantyUntil: "2028-03-10" });

    expect(response.statusCode).toBe(200);
    expect(response.json().result.data).toMatchObject({
      variantId,
      lotId,
      serialNumber: "SN-ALTA-001",
      status: "available",
      warrantyUntil: "2028-03-10",
      soldOrderLineId: null,
      notes: null,
    });
  });

  it("RN-SER-01 · el número de serie es único por tenant: repetirlo en el mismo tenant se rechaza, aunque sea en otro lote", async () => {
    const variantId = await createSerializedVariant();
    const lotA = await seedSealedLot(variantId, { qtyInitial: 2, unitCostPyg: 1_500_000 });
    const lotB = await seedSealedLot(variantId, { qtyInitial: 2, unitCostPyg: 1_500_000 });
    expect((await createSerial(lotA, "SN-UNICO-001")).statusCode).toBe(200);

    const duplicate = await createSerial(lotB, "SN-UNICO-001");

    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.data.appCode).toBe("CONFLICT_SERIAL_DUPLICATE");
    const stored = await testDb.superuserClient.query(
      `SELECT count(*)::int AS n FROM app.serialized_units
        WHERE tenant_id = $1 AND serial_number = 'SN-UNICO-001'`,
      [TENANT_ID],
    );
    expect(stored.rows[0].n).toBe(1);
  });

  it("RN-SER-01 · el número de serie NO es único global: otro tenant con el mismo serial no choca con este", async () => {
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 1, unitCostPyg: 1_500_000 });
    const otherTenant = "88888888-8888-4888-a888-888888888812";
    await testDb.superuserClient.query(
      `INSERT INTO app.tenants (id, slug, legal_name, trade_name)
       VALUES ($1, 'otro-tenant-c12', 'Otro SA', 'Otro') ON CONFLICT DO NOTHING`,
      [otherTenant],
    );
    await testDb.superuserClient.query(
      `INSERT INTO app.products (id, tenant_id, kind, slug, name, status)
       VALUES ('88888888-8888-4888-a888-8888888888a1', $1, 'accessory', 'otro-c12', 'Otro', 'draft')
       ON CONFLICT DO NOTHING`,
      [otherTenant],
    );
    await testDb.superuserClient.query(
      `INSERT INTO app.product_variants
         (id, tenant_id, product_id, sku, variant_type, uom, price_pyg, is_serialized)
       VALUES ('88888888-8888-4888-a888-8888888888b1', $1, '88888888-8888-4888-a888-8888888888a1',
               'OTRO-C12', 'unit', 'unit', 0, true) ON CONFLICT DO NOTHING`,
      [otherTenant],
    );
    await testDb.superuserClient.query(
      `INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number)
       VALUES ($1, '88888888-8888-4888-a888-8888888888b1', 'SN-COMPARTIDO-001')`,
      [otherTenant],
    );

    const response = await createSerial(lotId, "SN-COMPARTIDO-001");

    expect(response.statusCode).toBe(200);
  });

  it("RN-SER-02 · un lote de una variante que no es serializada se rechaza", async () => {
    const sealedVariantId = await createSealedVariant();
    const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 3, unitCostPyg: 500_000 });

    const response = await createSerial(lotId, "SN-NO-SERIALIZADA");

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_VARIANT_NOT_SERIALIZED");
  });

  it("RN-SER-02 · un lote de granel en ml también se rechaza como no serializado, sin error interno", async () => {
    const { bulkVariantId } = await createSealedAndBulkVariants();
    const bulkLotId = await seedBulkLot(bulkVariantId, { qtyInitial: 100.5, unitCostPyg: 14_965 });

    const response = await createSerial(bulkLotId, "SN-GRANEL");

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_VARIANT_NOT_SERIALIZED");
  });

  it("RN-SER-03 · un lote de tres acepta tres unidades y rechaza la cuarta", async () => {
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 1_500_000 });
    for (const serial of ["SN-CAP-1", "SN-CAP-2", "SN-CAP-3"]) {
      expect((await createSerial(lotId, serial)).statusCode).toBe(200);
    }

    const fourth = await createSerial(lotId, "SN-CAP-4");

    expect(fourth.statusCode).toBe(409);
    expect(fourth.json().error.data.appCode).toBe("CONFLICT_LOT_SERIAL_CAPACITY");
    expect(fourth.json().error.data.details).toEqual({ capacity: 3, registered: 3 });
  });

  it("RN-SER-03 · cuentan TODAS las unidades del lote, las vendidas también: con una vendida, el cupo sigue lleno", async () => {
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 2, unitCostPyg: 1_500_000 });
    const first = await createSerial(lotId, "SN-VEND-1");
    await createSerial(lotId, "SN-VEND-2");
    await testDb.superuserClient.query(
      `UPDATE app.serialized_units SET status = 'sold' WHERE id = $1`,
      [first.json().result.data.id],
    );

    const third = await createSerial(lotId, "SN-VEND-3");

    expect(third.statusCode).toBe(409);
    expect(third.json().error.data.appCode).toBe("CONFLICT_LOT_SERIAL_CAPACITY");
  });

  it("RN-SER-03 · dos altas simultáneas sobre el último cupo: una gana, la otra se rechaza, y el lote no pasa de tres", async () => {
    // El resultado de punta a punta con dos altas a la vez. Ojo: por sí solo
    // NO prueba el bloqueo, porque las dos peticiones se ordenan solas y este
    // test pasa igual sin el FOR UPDATE (verificado sacándolo). Lo prueba el
    // test de abajo, que retiene el lote desde otra transacción.
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 1_500_000 });
    await createSerial(lotId, "SN-RACE-1");
    await createSerial(lotId, "SN-RACE-2");

    const responses = await Promise.all([
      createSerial(lotId, "SN-RACE-3"),
      createSerial(lotId, "SN-RACE-4"),
    ]);

    expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const stored = await testDb.superuserClient.query(
      `SELECT count(*)::int AS n FROM app.serialized_units WHERE lot_id = $1`,
      [lotId],
    );
    expect(stored.rows[0].n).toBe(3);
  });

  it("RN-SER-03 · el alta toma el bloqueo del lote ANTES de contar: con el lote tomado por otra transacción, espera", async () => {
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 1_500_000 });
    await createSerial(lotId, "SN-LOCK-1");
    await createSerial(lotId, "SN-LOCK-2");

    const statusCode = await requestWaitsForRowLock(
      testDb.superuserClient,
      "inventory_lots",
      lotId,
      () => createSerial(lotId, "SN-LOCK-3"),
    );

    expect(statusCode).toBe(200);
  });

  it("RF-INV-10 · un lote inexistente (o de otro tenant) da 404", async () => {
    const response = await createSerial("00000000-0000-4000-a000-000000000000", "SN-FANTASMA");

    expect(response.statusCode).toBe(404);
  });

  it("RF-INV-10 · el alta rechaza que el cliente declare la variante (.strict()): la deriva el lote", async () => {
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 1, unitCostPyg: 1_500_000 });

    const response = await createSerial(lotId, "SN-VARIANTE", { variantId });

    expect(response.statusCode).toBe(400);
  });

  it("RF-INV-10 · se consulta por número de serie exacto y por lote", async () => {
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 1_500_000 });
    await createSerial(lotId, "SN-QRY-1");
    await createSerial(lotId, "SN-QRY-2");

    const bySerial = await call<{ items: SerialUnit[] }>("inventory.serial.list", {
      serialNumber: "SN-QRY-2",
    });
    const byLot = await call<{ items: SerialUnit[]; nextCursor: string | null }>(
      "inventory.serial.list",
      { lotId },
    );

    expect(bySerial.items.map((u) => u.serialNumber)).toEqual(["SN-QRY-2"]);
    expect(byLot.items.map((u) => u.serialNumber).sort()).toEqual(["SN-QRY-1", "SN-QRY-2"]);
    expect(byLot.nextCursor).toBeNull();
  });

  it("RF-INV-10 · se consulta por variante con paginación por cursor, sin repetir ni saltear unidades", async () => {
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 1_500_000 });
    for (const serial of ["SN-PAG-1", "SN-PAG-2", "SN-PAG-3"]) await createSerial(lotId, serial);

    const first = await call<{ items: SerialUnit[]; nextCursor: string | null }>(
      "inventory.serial.list",
      { variantId, limit: 2 },
    );
    const second = await call<{ items: SerialUnit[]; nextCursor: string | null }>(
      "inventory.serial.list",
      { variantId, limit: 2, cursor: first.nextCursor },
    );

    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect([...first.items, ...second.items].map((u) => u.serialNumber).sort()).toEqual([
      "SN-PAG-1",
      "SN-PAG-2",
      "SN-PAG-3",
    ]);
  });

  it("RF-INV-10 · la consulta sin ningún criterio, o con un cursor corrupto, se rechaza con 400", async () => {
    const sinCriterio = await app.inject({
      method: "GET",
      url: `/trpc/inventory.serial.list?input=${encodeURIComponent(JSON.stringify({}))}`,
      headers: { cookie },
    });
    const cursorRoto = await app.inject({
      method: "GET",
      url: `/trpc/inventory.serial.list?input=${encodeURIComponent(
        JSON.stringify({ serialNumber: "X", cursor: "no-es-un-cursor" }),
      )}`,
      headers: { cookie },
    });

    expect(sinCriterio.statusCode).toBe(400);
    expect(cursorRoto.statusCode).toBe(400);
    expect(cursorRoto.json().error.data.appCode).toBe("VALIDATION_INVALID_CURSOR");
  });

  it("RF-INV-10 · la trazabilidad trae la unidad y los movimientos que la mencionan, con su costo", async () => {
    const variantId = await createSerializedVariant();
    const lotId = await seedSealedLot(variantId, { qtyInitial: 1, unitCostPyg: 1_500_000 });
    const created = await createSerial(lotId, "SN-TRAZA-1");
    const unitId = created.json().result.data.id as string;
    // La venta (WP-C19) todavía no existe: el movimiento se escribe directo.
    await testDb.superuserClient.query(
      `INSERT INTO app.inventory_movements
         (tenant_id, lot_id, variant_id, serial_unit_id, qty, uom, movement_type,
          total_cost_pyg, created_by)
       VALUES ($1, $2, $3, $4, -1, 'unit', 'sale', 1500000, $5)`,
      [TENANT_ID, lotId, variantId, unitId, STAFF_OWNER_ID],
    );

    const history = await call<{
      unit: SerialUnit;
      movements: {
        movementType: string;
        qty: number;
        serialUnitId: string;
        totalCostPyg: string;
      }[];
    }>("inventory.serial.history", { serialUnitId: unitId });

    expect(history.unit.serialNumber).toBe("SN-TRAZA-1");
    expect(history.movements).toEqual([
      expect.objectContaining({
        movementType: "sale",
        qty: -1,
        serialUnitId: unitId,
        totalCostPyg: "1500000",
      }),
    ]);
  });

  it("RF-INV-10 · una unidad inexistente (o de otro tenant) da 404 en la trazabilidad", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/trpc/inventory.serial.history?input=${encodeURIComponent(
        JSON.stringify({ serialUnitId: "00000000-0000-4000-a000-000000000000" }),
      )}`,
      headers: { cookie },
    });

    expect(response.statusCode).toBe(404);
  });

  // -------------------------------------------------------------------
  // WP-C08d · RN-SER-02. Apagar `is_serialized` de una variante con unidades
  // registradas dejaría unidades colgando de una variante que ya no las admite.
  // `catalog.variant.update` lo rechaza. Los relojes con `requiresSerial` no
  // llegan a la guarda (WP-C08f ya rechaza apagarlo, porque contradice al
  // producto): se prueba con un accesorio, que no hereda nada, y con un reloj
  // anterior a E05c cuya variante quedó serializada sin que el producto lo pida.
  // -------------------------------------------------------------------
  let accessoryCounter = 0;
  async function createSerializedAccessoryVariant(): Promise<{ productId: string; id: string }> {
    const suffix = `${Date.now()}-${++accessoryCounter}`;
    const category = await mutateOk<{ id: string }>("catalog.category.create", {
      slug: `accesorios-c08d-${suffix}`,
      name: "Accesorios",
    });
    const product = await mutateOk<{ id: string }>("catalog.product.create", {
      kind: "accessory",
      slug: `estuche-c08d-${suffix}`,
      name: "Estuche numerado",
      categoryIds: [category.id],
      primaryCategoryId: category.id,
      accessoryDetails: { material: null, color: null, sizeLabel: null },
    });
    const variant = await mutateOk<{ id: string }>("catalog.variant.create", {
      productId: product.id,
      sku: `SKU-ESTUCHE-C08D-${suffix}`,
      variantType: "unit",
      uom: "unit",
      sizeMl: null,
      pricePyg: "150000",
      isSerialized: true,
    });
    return { productId: product.id, id: variant.id };
  }

  async function variantIsSerialized(variantId: string): Promise<boolean> {
    const row = await testDb.superuserClient.query(
      `SELECT is_serialized FROM app.product_variants WHERE id = $1`,
      [variantId],
    );
    return row.rows[0].is_serialized;
  }

  it("RN-SER-02 · apagar is_serialized con unidades registradas se rechaza con un error en español y la variante sigue serializada", async () => {
    const variant = await createSerializedAccessoryVariant();
    const lotId = await seedSealedLot(variant.id, { qtyInitial: 3, unitCostPyg: 100_000 });
    expect((await createSerial(lotId, "SN-C08D-1")).statusCode).toBe(200);

    const response = await mutate("catalog.variant.update", {
      id: variant.id,
      isSerialized: false,
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_VARIANT_HAS_SERIAL_UNITS");
    expect(response.json().error.message).toBe(
      "Esta variante ya tiene unidades con número de serie registradas: no se puede dejar de serializar.",
    );
    expect(response.json().error.data.details).toEqual({ registered: 1 });
    expect(await variantIsSerialized(variant.id)).toBe(true);
  });

  it("RN-SER-02 · una unidad vendida también cuenta: el lote la trajo igual", async () => {
    const variant = await createSerializedAccessoryVariant();
    const lotId = await seedSealedLot(variant.id, { qtyInitial: 3, unitCostPyg: 100_000 });
    const created = await createSerial(lotId, "SN-C08D-VENDIDA");
    await testDb.superuserClient.query(
      `UPDATE app.serialized_units SET status = 'sold' WHERE id = $1`,
      [created.json().result.data.id],
    );

    const response = await mutate("catalog.variant.update", {
      id: variant.id,
      isSerialized: false,
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_VARIANT_HAS_SERIAL_UNITS");
  });

  it("RN-SER-02 · sin unidades registradas se puede apagar y volver a encender", async () => {
    const variant = await createSerializedAccessoryVariant();
    await seedSealedLot(variant.id, { qtyInitial: 3, unitCostPyg: 100_000 });

    const off = await mutateOk<{ isSerialized: boolean }>("catalog.variant.update", {
      id: variant.id,
      isSerialized: false,
    });
    const on = await mutateOk<{ isSerialized: boolean }>("catalog.variant.update", {
      id: variant.id,
      isSerialized: true,
    });

    expect(off.isSerialized).toBe(false);
    expect(on.isSerialized).toBe(true);
  });

  it("RN-SER-02 · con unidades registradas se sigue editando todo lo demás, y mandar isSerialized: true no cambia nada", async () => {
    const variant = await createSerializedAccessoryVariant();
    const lotId = await seedSealedLot(variant.id, { qtyInitial: 3, unitCostPyg: 100_000 });
    await createSerial(lotId, "SN-C08D-EDITA");

    const edited = await mutateOk<{ pricePyg: string; isSerialized: boolean }>(
      "catalog.variant.update",
      { id: variant.id, pricePyg: "175000", isSerialized: true },
    );

    expect(edited.pricePyg).toBe("175000");
    expect(edited.isSerialized).toBe(true);
  });

  it("RN-SER-02 · la guarda rige también cuando WP-C08f no interviene: una variante de reloj que no hereda serie pero tiene unidades", async () => {
    const suffix = `${Date.now()}-${++accessoryCounter}`;
    const category = await mutateOk<{ id: string }>("catalog.category.create", {
      slug: `relojes-c08d-${suffix}`,
      name: "Relojes",
    });
    const product = await mutateOk<{ id: string }>("catalog.product.create", {
      kind: "watch",
      slug: `reloj-sin-serie-c08d-${suffix}`,
      name: "Reloj de cuarzo",
      categoryIds: [category.id],
      primaryCategoryId: category.id,
      watchDetails: {
        movement: "quartz",
        caseMaterial: "acero",
        caseDiameterMm: 38,
        waterResistanceM: 50,
        strapMaterial: null,
        crystal: "mineral",
        warrantyMonths: 12,
        requiresSerial: false,
      },
    });
    const variant = await mutateOk<{ id: string; isSerialized: boolean }>(
      "catalog.variant.create",
      {
        productId: product.id,
        sku: `SKU-CUARZO-C08D-${suffix}`,
        variantType: "unit",
        uom: "unit",
        sizeMl: null,
        pricePyg: "900000",
      },
    );
    expect(variant.isSerialized).toBe(false);
    // Una variante anterior a E05c: serializada aunque el producto no lo pida.
    await testDb.superuserClient.query(
      `UPDATE app.product_variants SET is_serialized = true WHERE id = $1`,
      [variant.id],
    );
    const lotId = await seedSealedLot(variant.id, { qtyInitial: 2, unitCostPyg: 600_000 });
    await createSerial(lotId, "SN-C08D-CUARZO");

    // Coincide con `requires_serial = false`: C08f lo acepta; lo frena la guarda de las unidades.
    const response = await mutate("catalog.variant.update", {
      id: variant.id,
      isSerialized: false,
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().error.data.appCode).toBe("CONFLICT_VARIANT_HAS_SERIAL_UNITS");
  });

  it("RN-SER-02 · apagar espera a un alta de unidad en curso, la ve al terminar y se rechaza", async () => {
    const variant = await createSerializedAccessoryVariant();
    const lotId = await seedSealedLot(variant.id, { qtyInitial: 3, unitCostPyg: 100_000 });

    // Un alta de unidad en vuelo: tiene el lote tomado y la unidad insertada, sin confirmar.
    // Una petición que contara las unidades antes de tomar los lotes vería cero, apagaría la
    // variante, y al confirmarse el alta quedaría una unidad en una variante no serializada.
    await testDb.superuserClient.query("BEGIN");
    let released = false;
    let pending: ReturnType<typeof mutate> | undefined;
    try {
      await testDb.superuserClient.query(
        "SELECT id FROM app.inventory_lots WHERE id = $1 FOR UPDATE",
        [lotId],
      );
      await testDb.superuserClient.query(
        `INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number)
         VALUES ($1, $2, $3, 'SN-C08D-EN-VUELO')`,
        [TENANT_ID, variant.id, lotId],
      );
      pending = mutate("catalog.variant.update", { id: variant.id, isSerialized: false });
      await waitForBlockedBackends(testDb.superuserClient);
      await testDb.superuserClient.query("COMMIT");
      released = true;
      const response = await pending;

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_VARIANT_HAS_SERIAL_UNITS");
    } finally {
      if (!released) {
        await testDb.superuserClient.query("ROLLBACK");
        await pending?.catch(() => undefined);
      }
    }
    expect(await variantIsSerialized(variant.id)).toBe(true);
  });

  it("RN-SER-02 · pasar el reloj a «no» espera a un alta de unidad en curso, la ve al terminar y se rechaza (WP-C08h)", async () => {
    const variantId = await createSerializedVariant();
    const product = await testDb.superuserClient.query(
      `SELECT product_id FROM app.product_variants WHERE id = $1`,
      [variantId],
    );
    const productId: string = product.rows[0].product_id;
    const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 100_000 });

    // Un alta de unidad en vuelo, como en la prueba de C08d: tiene el lote tomado y la unidad
    // insertada, sin confirmar. Si la propagación contara las unidades antes de tomar los lotes
    // vería cero, apagaría la variante, y al confirmarse el alta quedaría una unidad en una
    // variante que ya no las admite.
    await testDb.superuserClient.query("BEGIN");
    let released = false;
    let pending: ReturnType<typeof mutate> | undefined;
    try {
      await testDb.superuserClient.query(
        "SELECT id FROM app.inventory_lots WHERE id = $1 FOR UPDATE",
        [lotId],
      );
      await testDb.superuserClient.query(
        `INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number)
         VALUES ($1, $2, $3, 'SN-C08H-EN-VUELO')`,
        [TENANT_ID, variantId, lotId],
      );
      pending = mutate("catalog.product.update", {
        id: productId,
        watchDetails: { requiresSerial: false },
      });
      await waitForBlockedBackends(testDb.superuserClient);
      await testDb.superuserClient.query("COMMIT");
      released = true;
      const response = await pending;

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_REQUIRES_SERIAL_UNITS_REGISTERED");
    } finally {
      if (!released) {
        await testDb.superuserClient.query("ROLLBACK");
        await pending?.catch(() => undefined);
      }
    }
    expect(await variantIsSerialized(variantId)).toBe(true);
    const details = await testDb.superuserClient.query(
      `SELECT requires_serial FROM app.watch_details WHERE product_id = $1`,
      [productId],
    );
    expect(details.rows[0].requires_serial).toBe(true);
  });

  // WP-B20 (0047). La guarda del servicio no es la última barrera: la base rechaza con SQLSTATE
  // 23514 y el servicio lo traduce al MISMO 409 que su propia guarda (antes llegaba como 500). Para
  // llegar a ella hay que hacer que la guarda del servicio no vea lo que la base sí: es el hueco
  // que el invariante cierra (un rol sin permisos de inventario sobre los lotes, una variante que
  // se enciende y carga una unidad entre la lectura y el bloqueo, una carga por fuera de la API).
  // Se fuerza con un doble sobre la lectura de la que depende la guarda.
  describe("WP-B20 · la base es la última barrera de RN-SER-02 y la API la traduce a su 409", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("apagar is_serialized cuando el conteo del servicio no ve la unidad: 409 CONFLICT_VARIANT_HAS_SERIAL_UNITS, no 500", async () => {
      const variant = await createSerializedAccessoryVariant();
      const lotId = await seedSealedLot(variant.id, { qtyInitial: 3, unitCostPyg: 100_000 });
      expect((await createSerial(lotId, "SN-B20-CIEGA")).statusCode).toBe(200);
      vi.spyOn(inventoryRepo, "countSerializedUnitsOfVariant").mockResolvedValueOnce(0);

      const response = await mutate("catalog.variant.update", {
        id: variant.id,
        isSerialized: false,
      });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_VARIANT_HAS_SERIAL_UNITS");
      expect(await variantIsSerialized(variant.id)).toBe(true);
    });

    it("pasar el reloj a «no» cuando el conteo del servicio no ve la unidad: 409 CONFLICT_REQUIRES_SERIAL_UNITS_REGISTERED, no 500", async () => {
      const variantId = await createSerializedVariant();
      const product = await testDb.superuserClient.query(
        `SELECT product_id FROM app.product_variants WHERE id = $1`,
        [variantId],
      );
      const productId: string = product.rows[0].product_id;
      const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 100_000 });
      expect((await createSerial(lotId, "SN-B20-CIEGA-RELOJ")).statusCode).toBe(200);
      vi.spyOn(catalogRepo, "countSerializedUnitsOfVariants").mockResolvedValueOnce(0);

      const response = await mutate("catalog.product.update", {
        id: productId,
        watchDetails: { requiresSerial: false },
      });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_REQUIRES_SERIAL_UNITS_REGISTERED");
      expect(await variantIsSerialized(variantId)).toBe(true);
    });

    it("dar de alta una unidad cuando la variante dejó de ser serializada después de leerla: 409 CONFLICT_VARIANT_NOT_SERIALIZED, no 500, y no queda la unidad", async () => {
      const variant = await createSerializedAccessoryVariant();
      const lotId = await seedSealedLot(variant.id, { qtyInitial: 3, unitCostPyg: 100_000 });
      await testDb.superuserClient.query(
        `UPDATE app.product_variants SET is_serialized = false WHERE id = $1`,
        [variant.id],
      );
      // El servicio lee la variante como serializada (la lectura previa al apagado).
      const original = inventoryRepo.findLotForSerialRegistration;
      vi.spyOn(inventoryRepo, "findLotForSerialRegistration").mockImplementationOnce(
        async (...args) => {
          const lot = await original(...args);
          return (
            lot && { ...lot, product_variants: { ...lot.product_variants, is_serialized: true } }
          );
        },
      );

      const response = await createSerial(lotId, "SN-B20-OBSOLETA");

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_VARIANT_NOT_SERIALIZED");
      const units = await testDb.superuserClient.query(
        `SELECT count(*)::int AS n FROM app.serialized_units WHERE serial_number = 'SN-B20-OBSOLETA'`,
      );
      expect(units.rows[0].n).toBe(0);
    });
  });

  // -------------------------------------------------------------------
  // WP-C21d · la inspección de una unidad devuelta (caso borde 14, RN-SER-05)
  // -------------------------------------------------------------------
  describe("WP-C21d · RN-SER-05 · inventory.serial.release: una unidad devuelta no es stock vendible hasta que la inspección la libera", () => {
    function release(serialUnitId: string, destination: string, reason = "Revisada en el taller") {
      return mutate("inventory.serial.release", { serialUnitId, destination, reason });
    }

    /** Un lote de tres relojes y UNA unidad devuelta (vendida y anulada: el saldo del lote sigue en 3). */
    async function returnedUnit(): Promise<{
      variantId: string;
      lotId: string;
      unitId: string;
      serial: string;
    }> {
      const variantId = await createSerializedVariant();
      const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 1_500_000 });
      const serial = `SN-C21D-${Date.now()}-${++watchCounter}`;
      const created = await createSerial(lotId, serial);
      const unitId = created.json().result.data.id as string;
      await setUnitStatus(unitId, "sold");
      await setUnitStatus(unitId, "returned");
      return { variantId, lotId, unitId, serial };
    }

    async function setUnitStatus(unitId: string, status: string): Promise<void> {
      await testDb.superuserClient.query(
        "UPDATE app.serialized_units SET status = $2::app.serial_status WHERE id = $1",
        [unitId, status],
      );
    }

    async function unitStatus(unitId: string): Promise<string> {
      const row = await testDb.superuserClient.query(
        "SELECT status::text AS status FROM app.serialized_units WHERE id = $1",
        [unitId],
      );
      return row.rows[0].status;
    }

    async function stockOf(variantId: string) {
      const row = await testDb.superuserClient.query(
        "SELECT on_hand::text, held::text, available::text FROM app.v_stock_available WHERE variant_id = $1",
        [variantId],
      );
      return {
        onHand: Number(row.rows[0].on_hand),
        held: Number(row.rows[0].held),
        available: Number(row.rows[0].available),
      };
    }

    async function movementsOfLot(lotId: string): Promise<number> {
      const row = await testDb.superuserClient.query(
        "SELECT count(*)::int AS n FROM app.inventory_movements WHERE lot_id = $1",
        [lotId],
      );
      return row.rows[0].n;
    }

    async function driftRows(): Promise<number> {
      const row = await testDb.superuserClient.query(
        "SELECT count(*)::int AS n FROM app.v_balance_drift WHERE tenant_id = $1",
        [TENANT_ID],
      );
      return row.rows[0].n;
    }

    async function releaseAudits(unitId: string) {
      const rows = await testDb.superuserClient.query(
        "SELECT before, after, actor_id FROM app.audit_log WHERE action = 'inventory.serial.release' AND entity_id = $1",
        [unitId],
      );
      return rows.rows;
    }

    it("una unidad devuelta no suma al disponible de su variante: el saldo del lote la cuenta, la vista no", async () => {
      const { variantId } = await returnedUnit();

      expect(await stockOf(variantId)).toEqual({ onHand: 3, held: 1, available: 2 });
      // Y la API lo dice: el saldo físico, lo retenido y lo disponible.
      expect(await call("inventory.stock.available", { variantId })).toEqual({
        variantId,
        onHand: 3,
        reserved: 0,
        held: 1,
        available: 2,
      });
    });

    it.each(["available", "quarantine", "damaged", "refurbished"] as const)(
      "libera a %s con su motivo: cambia solo el estado de la unidad, el ledger y el costo no se tocan, y queda en la auditoría",
      async (destination) => {
        const { variantId, lotId, unitId, serial } = await returnedUnit();
        const movementsBefore = await movementsOfLot(lotId);

        const response = await release(unitId, destination, "  Cristal intacto, sin rayas  ");

        expect(response.statusCode).toBe(200);
        expect(response.json().result.data).toMatchObject({
          id: unitId,
          serialNumber: serial,
          status: destination,
          soldOrderLineId: null,
        });
        expect(await unitStatus(unitId)).toBe(destination);
        // Ni un movimiento, ni una capa de costo: es un cambio de estado.
        expect(await movementsOfLot(lotId)).toBe(movementsBefore);
        expect(await driftRows()).toBe(0);
        // Solo «available» vuelve a sumar al disponible; los otros tres siguen retenidos.
        expect(await stockOf(variantId)).toEqual(
          destination === "available"
            ? { onHand: 3, held: 0, available: 3 }
            : { onHand: 3, held: 1, available: 2 },
        );
        const audits = await releaseAudits(unitId);
        expect(audits).toHaveLength(1);
        expect(audits[0].actor_id).toBe(STAFF_OWNER_ID);
        expect(audits[0].before).toEqual({ status: "returned" });
        expect(audits[0].after).toMatchObject({
          status: destination,
          reason: "Cristal intacto, sin rayas",
          lotId,
          variantId,
          sellable: destination === "available",
        });
      },
    );

    it.each(["available", "sold"] as const)(
      "una unidad %s no está esperando la inspección: 409 y no cambia nada",
      async (status) => {
        const variantId = await createSerializedVariant();
        const lotId = await seedSealedLot(variantId, { qtyInitial: 3, unitCostPyg: 1_500_000 });
        const created = await createSerial(lotId, `SN-C21D-NR-${++watchCounter}`);
        const unitId = created.json().result.data.id as string;
        if (status === "sold") await setUnitStatus(unitId, "sold");
        const stockBefore = await stockOf(variantId);

        const response = await release(unitId, "quarantine");

        expect(response.statusCode).toBe(409);
        expect(response.json().error.data.appCode).toBe("CONFLICT_SERIAL_UNIT_NOT_RETURNED");
        expect(await unitStatus(unitId)).toBe(status);
        expect(await stockOf(variantId)).toEqual(stockBefore);
        expect(await releaseAudits(unitId)).toHaveLength(0);
      },
    );

    it("liberar dos veces la misma unidad: la segunda recibe 409 y la auditoría tiene una sola fila", async () => {
      const { unitId } = await returnedUnit();
      expect((await release(unitId, "damaged")).statusCode).toBe(200);

      const again = await release(unitId, "available");

      expect(again.statusCode).toBe(409);
      expect(again.json().error.data.appCode).toBe("CONFLICT_SERIAL_UNIT_NOT_RETURNED");
      expect(await unitStatus(unitId)).toBe("damaged");
      expect(await releaseAudits(unitId)).toHaveLength(1);
    });

    it("dos inspectores a la vez sobre la misma unidad: gana uno, el otro recibe 409 y el destino es el del ganador", async () => {
      const { unitId } = await returnedUnit();

      const responses = await Promise.all([
        release(unitId, "available", "Inspector A"),
        release(unitId, "quarantine", "Inspector B"),
      ]);

      expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      const winner = responses.find((r) => r.statusCode === 200)!;
      expect(await unitStatus(unitId)).toBe(winner.json().result.data.status);
      expect(await releaseAudits(unitId)).toHaveLength(1);
    });

    it("RN-RES-07 · la liberación toma la variante ANTES que el lote y la unidad: con el lote tomado por otra transacción, espera", async () => {
      const { lotId, unitId } = await returnedUnit();

      const statusCode = await requestWaitsForRowLock(
        testDb.superuserClient,
        "inventory_lots",
        lotId,
        () => release(unitId, "available"),
      );

      expect(statusCode).toBe(200);
    });

    /** ¿Está libre la fila? `FOR UPDATE NOWAIT` desde otra conexión: `false` si alguien la tiene tomada. */
    async function rowIsFree(
      table: "product_variants" | "inventory_lots" | "serialized_units",
      id: string,
    ): Promise<boolean> {
      const probe = new Client({ connectionString: testDb.connectionUri });
      await probe.connect();
      try {
        await probe.query("BEGIN");
        await probe.query(`SELECT id FROM app.${table} WHERE id = $1 FOR UPDATE NOWAIT`, [id]);
        return true;
      } catch (error) {
        if ((error as { code?: string }).code === "55P03") return false;
        throw error;
      } finally {
        await probe.query("ROLLBACK").catch(() => undefined);
        await probe.end();
      }
    }

    /** Retiene `table`/`id` desde la conexión del superusuario, lanza la liberación y la deja esperando. */
    async function releaseWaitingOn(
      table: "product_variants" | "inventory_lots" | "serialized_units",
      id: string,
      unitId: string,
      whileWaiting: () => Promise<void>,
    ): Promise<number> {
      await testDb.superuserClient.query("BEGIN");
      let committed = false;
      try {
        await testDb.superuserClient.query(`SELECT id FROM app.${table} WHERE id = $1 FOR UPDATE`, [
          id,
        ]);
        let settled = false;
        const pending = release(unitId, "available").then((response) => {
          settled = true;
          return response;
        });
        await waitForBlockedBackends(testDb.superuserClient);
        expect(settled).toBe(false);
        await whileWaiting();
        await testDb.superuserClient.query("COMMIT");
        committed = true;
        return (await pending).statusCode;
      } finally {
        if (!committed) await testDb.superuserClient.query("ROLLBACK");
      }
    }

    it("RN-RES-07 · el orden de bloqueo es variante, lote, unidad: esperando la VARIANTE, la liberación todavía no tomó ni el lote ni la unidad", async () => {
      const { variantId, lotId, unitId } = await returnedUnit();

      const statusCode = await releaseWaitingOn("product_variants", variantId, unitId, async () => {
        expect(await rowIsFree("inventory_lots", lotId)).toBe(true);
        expect(await rowIsFree("serialized_units", unitId)).toBe(true);
      });

      expect(statusCode).toBe(200);
    });

    it("RN-RES-07 · esperando la UNIDAD, la liberación ya tiene tomadas la variante y el lote: la unidad va al final", async () => {
      const { variantId, lotId, unitId } = await returnedUnit();

      const statusCode = await releaseWaitingOn("serialized_units", unitId, unitId, async () => {
        expect(await rowIsFree("product_variants", variantId)).toBe(false);
        expect(await rowIsFree("inventory_lots", lotId)).toBe(false);
      });

      expect(statusCode).toBe(200);
      expect(await unitStatus(unitId)).toBe("available");
    });

    describe("defensas del servicio ante lo que la API no hace pero la base o un SQL directo sí", () => {
      it("la unidad cambió de lote mientras la liberación esperaba la variante: se rechaza sin tocarla (500, un bug o SQL directo, no un caso de negocio)", async () => {
        const { variantId, lotId, unitId } = await returnedUnit();
        const otherLot = await seedSealedLot(variantId, { qtyInitial: 1, unitCostPyg: 1_500_000 });

        const statusCode = await releaseWaitingOn(
          "product_variants",
          variantId,
          unitId,
          async () => {
            // Desde la misma transacción que retiene la variante: al soltarla, la unidad ya es de otro lote.
            await testDb.superuserClient.query(
              "UPDATE app.serialized_units SET lot_id = $2 WHERE id = $1",
              [unitId, otherLot],
            );
          },
        );

        expect(statusCode).toBe(500);
        expect(lotId).not.toBe(otherLot);
        expect(await unitStatus(unitId)).toBe("returned");
        expect(await releaseAudits(unitId)).toHaveLength(0);
      });

      it("el UPDATE no toma la fila (la unidad dejó de estar devuelta después de leerla): 409 y sin auditoría", async () => {
        const { unitId } = await returnedUnit();
        await setUnitStatus(unitId, "quarantine");
        // El servicio lee la unidad como devuelta (la lectura bajo bloqueo); la fila ya no lo es.
        const original = inventoryRepo.lockSerializedUnit;
        vi.spyOn(inventoryRepo, "lockSerializedUnit").mockImplementationOnce(async (...args) => {
          const row = await original(...args);
          return row && { ...row, status: "returned" as const };
        });

        const response = await release(unitId, "available");

        expect(response.statusCode).toBe(409);
        expect(response.json().error.data.appCode).toBe("CONFLICT_SERIAL_UNIT_NOT_RETURNED");
        expect(await unitStatus(unitId)).toBe("quarantine");
        expect(await releaseAudits(unitId)).toHaveLength(0);
      });

      it("la base rechaza el cambio de estado con 23514 (el disparador de 0049): 409, no 500", async () => {
        const { unitId } = await returnedUnit();
        vi.spyOn(inventoryRepo, "releaseReturnedSerializedUnit").mockRejectedValueOnce(
          Object.assign(new Error("check_violation"), { code: "23514" }),
        );

        const response = await release(unitId, "available");

        expect(response.statusCode).toBe(409);
        expect(response.json().error.data.appCode).toBe("CONFLICT_SERIAL_UNIT_NOT_RETURNED");
        expect(await unitStatus(unitId)).toBe("returned");
        expect(await releaseAudits(unitId)).toHaveLength(0);
      });
    });

    it("un lote que ya no se vende (cuarentena, dañado, agotado) no recibe la unidad de vuelta: a available, 409; a un destino que no la vende, sí", async () => {
      for (const lotStatus of ["quarantine", "damaged", "depleted"] as const) {
        const { lotId, unitId, variantId } = await returnedUnit();
        await testDb.superuserClient.query(
          "UPDATE app.inventory_lots SET status = $2::app.lot_status WHERE id = $1",
          [lotId, lotStatus],
        );

        const toAvailable = await release(unitId, "available");

        expect(toAvailable.statusCode).toBe(409);
        expect(toAvailable.json().error.data.appCode).toBe("CONFLICT_SERIAL_LOT_NOT_AVAILABLE");
        expect(await unitStatus(unitId)).toBe("returned");
        expect(await stockOf(variantId)).toEqual({ onHand: 3, held: 1, available: 2 });

        const toDamaged = await release(unitId, "damaged");

        expect(toDamaged.statusCode).toBe(200);
        expect(await unitStatus(unitId)).toBe("damaged");
      }
    });

    it("una unidad inexistente da 404, y la validación de forma rechaza motivo vacío, destino que no es de inspección y claves de más", async () => {
      const { unitId } = await returnedUnit();

      expect((await release("00000000-0000-4000-8000-000000000999", "available")).statusCode).toBe(
        404,
      );
      expect((await release(unitId, "available", "   ")).statusCode).toBe(400);
      expect((await release(unitId, "sold")).statusCode).toBe(400);
      expect((await release(unitId, "returned")).statusCode).toBe(400);
      expect(
        (
          await mutate("inventory.serial.release", {
            serialUnitId: unitId,
            destination: "available",
            reason: "ok",
            lotId: "00000000-0000-4000-8000-000000000999",
          })
        ).statusCode,
      ).toBe(400);
      expect(await unitStatus(unitId)).toBe("returned");
    });

    it("sin inventory.stock:adjust no se inspecciona: 403 para quien solo ve inventario, 404 para el vendedor (nada del módulo de inventario) y para quien no tiene nada", async () => {
      const { unitId } = await returnedUnit();
      const appFor = (granted: string[]) => {
        const instance = Fastify();
        instance.register(fastifyTRPCPlugin, {
          prefix: "/trpc",
          trpcOptions: {
            router: router({ inventory: createInventoryRouter(db, null) }),
            createContext: ({ req, res }: CreateFastifyContextOptions) => ({
              requestId: req.id,
              userId: STAFF_OWNER_ID,
              tenantId: TENANT_ID,
              audience: "staff" as const,
              sessionId: "00000000-0000-4000-8000-00000000c21d",
              mfaStatus: "satisfied" as const,
              grantedPermissions: new Set(granted),
              req,
              res,
            }),
          },
        });
        return instance;
      };
      const seller = appFor(["catalog.product:read", "sales.order:write", "inventory.decant:plan"]);
      const reader = appFor(["inventory.stock:read"]);
      const nobody = appFor([]);
      try {
        const payload = { serialUnitId: unitId, destination: "available", reason: "x" };
        const asSeller = await seller.inject({
          method: "POST",
          url: "/trpc/inventory.serial.release",
          payload,
        });
        const asReader = await reader.inject({
          method: "POST",
          url: "/trpc/inventory.serial.release",
          payload,
        });
        const asNobody = await nobody.inject({
          method: "POST",
          url: "/trpc/inventory.serial.release",
          payload,
        });

        expect(asSeller.statusCode).toBe(404);
        expect(asReader.statusCode).toBe(403);
        expect(asNobody.statusCode).toBe(404);
        expect(await unitStatus(unitId)).toBe("returned");
      } finally {
        await seller.close();
        await reader.close();
        await nobody.close();
      }
    });

    it("docs/api-conventions.md §5 · repetir la liberación con la misma Idempotency-Key devuelve la respuesta original y no escribe otra auditoría", async () => {
      const { unitId } = await returnedUnit();
      const headers = { cookie, "idempotency-key": "c21d-release-1" };
      const payload = { serialUnitId: unitId, destination: "quarantine", reason: "Rayón" };

      const first = await app.inject({
        method: "POST",
        url: "/trpc/inventory.serial.release",
        headers,
        payload,
      });
      const second = await app.inject({
        method: "POST",
        url: "/trpc/inventory.serial.release",
        headers,
        payload,
      });

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      expect(second.json().result.data).toEqual(first.json().result.data);
      expect(await releaseAudits(unitId)).toHaveLength(1);
    });

    // WP-E08b: la cola de inspección que lee la pantalla del admin. El pedido anulado lo cubre
    // apps/api/src/modules/sales/refund.integration.test.ts, con la venta y la anulación reales.
    describe("WP-E08b · inventory.serial.returned: la cola global de unidades devueltas", () => {
      async function listReturned(input: Record<string, unknown> = { limit: 100 }) {
        return call<{ items: Array<Record<string, unknown>>; nextCursor: string | null }>(
          "inventory.serial.returned",
          input,
        );
      }

      it("lista las unidades returned del tenant sin pedir serie, lote ni variante; solo las returned y sin claves de costo", async () => {
        const { variantId, lotId, unitId, serial } = await returnedUnit();
        const lotRow = await testDb.superuserClient.query(
          "SELECT lot_code FROM app.inventory_lots WHERE id = $1",
          [lotId],
        );
        const other = await createSerial(lotId, `${serial}-DISPONIBLE`);
        const availableId = other.json().result.data.id as string;

        const { items } = await listReturned();
        const ids = items.map((item) => item.id);

        expect(ids).toContain(unitId);
        expect(ids).not.toContain(availableId);
        expect(items.find((item) => item.id === unitId)).toEqual({
          id: unitId,
          serialNumber: serial,
          variantId,
          sku: expect.any(String),
          productName: expect.any(String),
          lotId,
          lotCode: lotRow.rows[0].lot_code,
          // Esta unidad llegó a `returned` por SQL directo: sin `return_in` no hay pedido que mostrar.
          returnedOrderId: null,
          returnedOrderCode: null,
          returnedAt: null,
        });
      });

      it("pagina con el cursor y rechaza un cursor ajeno y una clave de más (.strict())", async () => {
        await returnedUnit();
        await returnedUnit();

        const first = await listReturned({ limit: 1 });
        expect(first.items).toHaveLength(1);
        expect(first.nextCursor).not.toBeNull();
        const second = await listReturned({ limit: 1, cursor: first.nextCursor });
        expect(second.items).toHaveLength(1);
        expect(second.items[0]!.id).not.toBe(first.items[0]!.id);

        const badCursor = await app.inject({
          method: "GET",
          url: `/trpc/inventory.serial.returned?input=${encodeURIComponent(JSON.stringify({ cursor: "no-es-un-cursor" }))}`,
          headers: { cookie },
        });
        expect(badCursor.statusCode).toBe(400);
        const extraKey = await app.inject({
          method: "GET",
          url: `/trpc/inventory.serial.returned?input=${encodeURIComponent(JSON.stringify({ status: "sold" }))}`,
          headers: { cookie },
        });
        expect(extraKey.statusCode).toBe(400);
      });

      it("sin inventory.stock:adjust no se ve la cola: 403 para quien solo ve inventario, 404 para el vendedor y para quien no tiene nada", async () => {
        await returnedUnit();
        const appFor = (granted: string[]) => {
          const instance = Fastify();
          instance.register(fastifyTRPCPlugin, {
            prefix: "/trpc",
            trpcOptions: {
              router: router({ inventory: createInventoryRouter(db, null) }),
              createContext: ({ req, res }: CreateFastifyContextOptions) => ({
                requestId: req.id,
                userId: STAFF_OWNER_ID,
                tenantId: TENANT_ID,
                audience: "staff" as const,
                sessionId: "00000000-0000-4000-8000-00000000e08b",
                mfaStatus: "satisfied" as const,
                grantedPermissions: new Set(granted),
                req,
                res,
              }),
            },
          });
          return instance;
        };
        const seller = appFor([
          "catalog.product:read",
          "sales.order:write",
          "inventory.decant:plan",
        ]);
        const reader = appFor(["inventory.stock:read"]);
        const nobody = appFor([]);
        const url = `/trpc/inventory.serial.returned?input=${encodeURIComponent(JSON.stringify({}))}`;
        try {
          expect((await seller.inject({ method: "GET", url })).statusCode).toBe(404);
          expect((await reader.inject({ method: "GET", url })).statusCode).toBe(403);
          expect((await nobody.inject({ method: "GET", url })).statusCode).toBe(404);
        } finally {
          await seller.close();
          await reader.close();
          await nobody.close();
        }
      });
    });
  });

  // -------------------------------------------------------------------
  // WP-C11b — alta de un lote sellado por ajuste (caso borde 22, RN-LOT-03).
  // -------------------------------------------------------------------
  describe("WP-C11b · alta de un lote sellado por ajuste (caso borde 22)", () => {
    type Restored = import("@joda/contracts").CreateSealedLotOutput;
    type OpenedBottle = {
      sealedVariantId: string;
      bulkVariantId: string;
      lotId: string;
      bulkLotId: string;
    };

    /** Un frasco abierto: lote sellado de una unidad, abierto, con su granel de 100 ml. */
    async function openedBottle(unitCostPyg = 1_496_500): Promise<OpenedBottle> {
      const { sealedVariantId, bulkVariantId } = await createSealedAndBulkVariants();
      const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg });
      const opened = await mutateOk<OpenedLot>("inventory.lot.open", { lotId });
      return { sealedVariantId, bulkVariantId, lotId, bulkLotId: opened.bulkLot.id };
    }

    async function writeOffBulk(bulkLotId: string, ml = 100) {
      return mutate("inventory.adjustment.create", {
        lotId: bulkLotId,
        qty: -ml,
        reason: "La apertura fue un error",
      });
    }

    function restore(
      openedLotId: string,
      qty = 1,
      reason = "El frasco nunca se abrió",
      headers: Record<string, string> = {},
    ) {
      return app.inject({
        method: "POST",
        url: "/trpc/inventory.lot.create",
        headers: { cookie, ...headers },
        payload: { openedLotId, qty, reason },
      });
    }

    async function lotCount(variantId: string): Promise<number> {
      const rows = await testDb.superuserClient.query(
        "SELECT count(*)::int AS n FROM app.inventory_lots WHERE variant_id = $1",
        [variantId],
      );
      return rows.rows[0].n;
    }

    async function driftRows(): Promise<number> {
      const rows = await testDb.superuserClient.query(
        "SELECT count(*)::int AS n FROM app.v_balance_drift WHERE tenant_id = $1",
        [TENANT_ID],
      );
      return rows.rows[0].n;
    }

    it("caso borde 22 · una apertura errónea se corrige con dos ajustes: baja del granel y alta de un lote sellado nuevo con el costo del frasco", async () => {
      const bottle = await openedBottle();

      const writeOff = await writeOffBulk(bottle.bulkLotId);
      expect(writeOff.statusCode).toBe(200);
      const response = await restore(bottle.lotId);

      expect(response.statusCode).toBe(200);
      const restored = response.json().result.data as Restored;
      expect(restored.lot).toMatchObject({
        variantId: bottle.sealedVariantId,
        parentLotId: null,
        status: "available",
        uom: "unit",
        qtyInitial: 1,
        onHand: 1,
        unitCost: { minor: "1496500", currency: "PYG" },
        landedCostPyg: "1496500",
        unitLandedCostPyg: "1496500",
      });
      expect(restored.lot.id).not.toBe(bottle.lotId);
      expect(restored.movement).toMatchObject({
        lotId: restored.lot.id,
        variantId: bottle.sealedVariantId,
        qty: 1,
        uom: "unit",
        movementType: "adjustment",
        totalCostPyg: "1496500",
        referenceType: "lot_restoration",
        referenceId: bottle.lotId,
        note: "El frasco nunca se abrió",
        createdBy: STAFF_OWNER_ID,
      });

      // El lote que se abrió queda como estaba: terminal, sin tocar (RN-LOT-03).
      const history = await call<{ lot: { status: string; onHand: number } }>(
        "inventory.lot.history",
        { lotId: bottle.lotId },
      );
      expect(history.lot).toMatchObject({ status: "open_for_decant", onHand: 0 });
      // El frasco vuelve a ser vendible como sellado y el granel quedó en cero.
      expect(
        await call("inventory.stock.available", { variantId: bottle.sealedVariantId }),
      ).toEqual({
        variantId: bottle.sealedVariantId,
        onHand: 1,
        reserved: 0,
        held: 0,
        available: 1,
      });
      expect(
        await call("inventory.stock.available", { variantId: bottle.bulkVariantId }),
      ).toMatchObject({ onHand: 0, available: 0 });
      // La entrada no consume capas de costo y el ledger sigue cuadrando con los saldos.
      const layers = await testDb.superuserClient.query(
        "SELECT count(*)::int AS n FROM app.movement_cost_allocations WHERE movement_id = $1",
        [restored.movement.id],
      );
      expect(layers.rows[0].n).toBe(0);
      expect(await driftRows()).toBe(0);
    });

    it("RN-COS-01 · una compra en USD: el lote nuevo copia monto, moneda, tipo de cambio y guaraníes del frasco abierto, sin recalcular", async () => {
      const bottle = await openedBottle();
      await testDb.superuserClient.query(
        "UPDATE app.inventory_lots SET currency = 'USD', unit_cost_minor = 19000, fx_rate_to_pyg = 7300 WHERE id = $1",
        [bottle.lotId],
      );
      await writeOffBulk(bottle.bulkLotId);

      const response = await restore(bottle.lotId);

      expect(response.statusCode).toBe(200);
      const { lot } = response.json().result.data as Restored;
      expect(lot.unitCost).toEqual({ minor: "19000", currency: "USD" });
      expect(lot.fxRateToPyg).toBe(7300);
      expect(lot.unitLandedCostPyg).toBe("1496500");
      expect(lot.landedCostPyg).toBe("1496500");
    });

    it("conserva la antigüedad del lote que se abrió: FIFO no lo trata como más nuevo", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);

      const response = await restore(bottle.lotId);

      const { lot } = response.json().result.data as Restored;
      const original = await testDb.superuserClient.query(
        "SELECT received_at FROM app.inventory_lots WHERE id = $1",
        [bottle.lotId],
      );
      expect(new Date(lot.receivedAt).getTime()).toBe(original.rows[0].received_at.getTime());
    });

    it("el granel todavía con saldo se rechaza (el frasco existiría dos veces): 409, sin lote ni movimiento", async () => {
      const bottle = await openedBottle();

      const response = await restore(bottle.lotId);

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_BULK_NOT_WRITTEN_OFF");
      expect(await lotCount(bottle.sealedVariantId)).toBe(1);
      expect(await driftRows()).toBe(0);
    });

    it("un granel que se usó de verdad (merma) no es una apertura errónea: se rechaza aunque el saldo se lleve a cero", async () => {
      const bottle = await openedBottle();
      await testDb.superuserClient.query(
        `INSERT INTO app.inventory_movements
           (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg, created_by)
         VALUES ($1, $2, $3, -10, 'ml', 'waste', 149650, $4)`,
        [TENANT_ID, bottle.bulkLotId, bottle.bulkVariantId, STAFF_OWNER_ID],
      );
      expect((await writeOffBulk(bottle.bulkLotId, 90)).statusCode).toBe(200);

      const response = await restore(bottle.lotId);

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_BULK_USED");
      expect(await lotCount(bottle.sealedVariantId)).toBe(1);
    });

    it("la misma apertura no se repone dos veces: la segunda alta se rechaza y hay un solo lote nuevo", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);
      expect((await restore(bottle.lotId)).statusCode).toBe(200);

      const second = await restore(bottle.lotId);

      expect(second.statusCode).toBe(409);
      expect(second.json().error.data.appCode).toBe("CONFLICT_RESTORATION_EXCEEDS_OPENED");
      expect(await lotCount(bottle.sealedVariantId)).toBe(2);
    });

    it("no se reponen más frascos que los abiertos: pedir dos de un lote abierto de una unidad da 409", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);

      const response = await restore(bottle.lotId, 2);

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_RESTORATION_EXCEEDS_OPENED");
    });

    it("un lote que no está abierto no se repone (409), ni tampoco un granel (ml), y uno inexistente da 404", async () => {
      const bottle = await openedBottle();
      const { sealedVariantId } = await createSealedAndBulkVariants();
      const closedLot = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_000 });
      await writeOffBulk(bottle.bulkLotId);

      const closed = await restore(closedLot);
      const bulk = await restore(bottle.bulkLotId);
      const missing = await restore("00000000-0000-4000-a000-000000000000");

      expect(closed.statusCode).toBe(409);
      expect(closed.json().error.data.appCode).toBe("CONFLICT_LOT_NOT_OPEN");
      expect(bulk.statusCode).toBe(409);
      expect(bulk.json().error.data.appCode).toBe("CONFLICT_LOT_NOT_OPEN");
      expect(missing.statusCode).toBe(404);
      expect(await lotCount(sealedVariantId)).toBe(1);
    });

    it("RN-SER-02 · el lote de una variante serializada no se repone: se rechaza con su propio código", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);
      await testDb.superuserClient.query(
        "UPDATE app.product_variants SET is_serialized = true WHERE id = $1",
        [bottle.sealedVariantId],
      );

      const response = await restore(bottle.lotId);

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_VARIANT_SERIALIZED");
    });

    it("el motivo es obligatorio y el cliente no declara costo ni variante (.strict()): 400", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);

      const noReason = await restore(bottle.lotId, 1, "   ");
      const withCost = await mutate("inventory.lot.create", {
        openedLotId: bottle.lotId,
        qty: 1,
        reason: "x",
        unitLandedCostPyg: "1",
      });

      expect(noReason.statusCode).toBe(400);
      expect(withCost.statusCode).toBe(400);
      expect(await lotCount(bottle.sealedVariantId)).toBe(1);
    });

    it("deja una auditoría con el actor, el lote nuevo y el motivo", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);
      const { lot } = (await restore(bottle.lotId)).json().result.data as Restored;

      const audits = await testDb.superuserClient.query(
        "SELECT before, after, actor_id FROM app.audit_log WHERE action = 'inventory.lot.create' AND entity_id = $1",
        [lot.id],
      );

      expect(audits.rows).toHaveLength(1);
      expect(audits.rows[0].actor_id).toBe(STAFF_OWNER_ID);
      expect(audits.rows[0].before).toEqual({
        openedLotId: bottle.lotId,
        status: "open_for_decant",
      });
      expect(audits.rows[0].after).toMatchObject({
        lotId: lot.id,
        qty: "1",
        unitLandedCostPyg: "1496500",
        reason: "El frasco nunca se abrió",
      });
    });

    it("docs/api-conventions.md §5 · repetir el alta con la misma Idempotency-Key devuelve la respuesta original y no crea otro lote", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);
      const headers = { "idempotency-key": "c11b-restore-1" };

      const first = await restore(bottle.lotId, 1, "El frasco nunca se abrió", headers);
      const second = await restore(bottle.lotId, 1, "El frasco nunca se abrió", headers);

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      expect(second.json().result.data).toEqual(first.json().result.data);
      expect(await lotCount(bottle.sealedVariantId)).toBe(2);
    });

    it("RN-RES-07 · el alta toma el bloqueo del lote abierto ANTES de decidir: con el lote tomado por otra transacción, espera", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);

      const statusCode = await requestWaitsForRowLock(
        testDb.superuserClient,
        "inventory_lots",
        bottle.lotId,
        () => restore(bottle.lotId),
      );

      expect(statusCode).toBe(200);
    });

    it("RN-RES-07 · el alta toma el bloqueo del granel hijo: un ajuste del granel que está en vuelo se serializa con ella", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);

      const statusCode = await requestWaitsForRowLock(
        testDb.superuserClient,
        "inventory_lots",
        bottle.bulkLotId,
        () => restore(bottle.lotId),
      );

      expect(statusCode).toBe(200);
    });

    it("dos altas simultáneas del mismo frasco, con varias conexiones: una gana, la otra se rechaza, y hay un solo lote nuevo", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);
      // Con la conexión única de las demás pruebas las dos peticiones se ordenan solas y esto
      // pasaría igual sin el bloqueo: acá cada una tiene la suya.
      const pooled = new PrismaClient({
        datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "8" }),
      });
      const pooledApp = buildTestServer({ ...authDeps, db: pooled }, "0".repeat(32));
      try {
        const attempt = () =>
          pooledApp.inject({
            method: "POST",
            url: "/trpc/inventory.lot.create",
            headers: { cookie },
            payload: { openedLotId: bottle.lotId, qty: 1, reason: "El frasco nunca se abrió" },
          });

        const responses = await Promise.all([attempt(), attempt(), attempt(), attempt()]);

        expect(responses.map((r) => r.statusCode).sort()).toEqual([200, 409, 409, 409]);
        expect(await lotCount(bottle.sealedVariantId)).toBe(2);
        expect(await driftRows()).toBe(0);
      } finally {
        await pooledApp.close();
        await pooled.$disconnect();
      }
    });

    it("dos altas independientes (variantes y lotes distintos) en paralelo, con varias conexiones: las dos terminan y el ledger cuadra", async () => {
      const first = await openedBottle();
      const second = await openedBottle(2_000_000);
      await writeOffBulk(first.bulkLotId);
      await writeOffBulk(second.bulkLotId);
      const pooled = new PrismaClient({
        datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "8" }),
      });
      const pooledApp = buildTestServer({ ...authDeps, db: pooled }, "0".repeat(32));
      try {
        const attempt = (openedLotId: string) =>
          pooledApp.inject({
            method: "POST",
            url: "/trpc/inventory.lot.create",
            headers: { cookie },
            payload: { openedLotId, qty: 1, reason: "El frasco nunca se abrió" },
          });

        const responses = await Promise.all([attempt(first.lotId), attempt(second.lotId)]);

        expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
        expect(await driftRows()).toBe(0);
      } finally {
        await pooledApp.close();
        await pooled.$disconnect();
      }
    });

    it("RN-RES-07 · el alta bloquea la variante del sellado: con ella tomada por otra transacción, espera", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);

      const statusCode = await requestWaitsForRowLock(
        testDb.superuserClient,
        "product_variants",
        bottle.sealedVariantId,
        () => restore(bottle.lotId),
      );

      expect(statusCode).toBe(200);
    });

    it("RN-RES-07 · el alta bloquea también la variante del granel: con ella tomada por otra transacción, espera", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);

      const statusCode = await requestWaitsForRowLock(
        testDb.superuserClient,
        "product_variants",
        bottle.bulkVariantId,
        () => restore(bottle.lotId),
      );

      expect(statusCode).toBe(200);
    });

    it("RN-RES-07 · el orden es variantes ANTES que lotes: quien tiene la variante y pide después los lotes (el orden de los demás caminos) no se interbloquea con el alta", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);
      // Otro camino (un ajuste del granel, una apertura, una venta) toma la variante primero.
      await testDb.superuserClient.query("BEGIN");
      let released = false;
      try {
        await testDb.superuserClient.query(
          "SELECT id FROM app.product_variants WHERE id = $1 FOR NO KEY UPDATE",
          [bottle.sealedVariantId],
        );
        const pending = restore(bottle.lotId);
        await waitForBlockedBackends(testDb.superuserClient);
        // Si el alta ya tuviera los lotes mientras espera la variante, esto es un interbloqueo
        // (40P01): Postgres lo detecta y aborta a uno de los dos.
        await testDb.superuserClient.query(
          "SELECT id FROM app.inventory_lots WHERE id = ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE",
          [[bottle.lotId, bottle.bulkLotId]],
        );
        await testDb.superuserClient.query("COMMIT");
        released = true;
        expect((await pending).statusCode).toBe(200);
      } finally {
        if (!released) await testDb.superuserClient.query("ROLLBACK");
      }
    });

    it("RN-RES-07 · el alta contra la apertura de OTRO frasco de la misma variante, con varias conexiones: las dos terminan sin error ni deriva (humo, no detector del orden)", async () => {
      // Sin sincronización entre las dos peticiones: puede que no se crucen nunca, así que esta
      // prueba no detecta un orden de bloqueo equivocado. Eso lo prueban las tres de arriba.
      const pooled = new PrismaClient({
        datasourceUrl: jodaApiConnectionUrl(testDb.container, { connection_limit: "8" }),
      });
      const pooledApp = buildTestServer({ ...authDeps, db: pooled }, "0".repeat(32));
      try {
        for (let round = 0; round < 3; round++) {
          const bottle = await openedBottle();
          await writeOffBulk(bottle.bulkLotId);
          const toOpen = await seedSealedLot(bottle.sealedVariantId, {
            qtyInitial: 1,
            unitCostPyg: 1_400_000,
          });

          const responses = await Promise.all([
            pooledApp.inject({
              method: "POST",
              url: "/trpc/inventory.lot.create",
              headers: { cookie },
              payload: { openedLotId: bottle.lotId, qty: 1, reason: "El frasco nunca se abrió" },
            }),
            pooledApp.inject({
              method: "POST",
              url: "/trpc/inventory.lot.open",
              headers: { cookie },
              payload: { lotId: toOpen },
            }),
          ]);

          expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
          expect(await driftRows()).toBe(0);
        }
      } finally {
        await pooledApp.close();
        await pooled.$disconnect();
      }
    });

    it("caso borde 22 con separación (caso borde 21): de un lote de tres se repone el frasco abierto por el id de su lote de una unidad; el lote original no es una apertura", async () => {
      const { sealedVariantId } = await createSealedAndBulkVariants();
      const originalId = await seedSealedLot(sealedVariantId, {
        qtyInitial: 3,
        unitCostPyg: 1_496_500,
      });
      const opened = await mutateOk<OpenedLot>("inventory.lot.open", { lotId: originalId });
      expect((await writeOffBulk(opened.bulkLot.id)).statusCode).toBe(200);

      const byOriginal = await restore(originalId);
      const byUnit = await restore(opened.openedSealedLot.id);

      expect(byOriginal.statusCode).toBe(409);
      expect(byOriginal.json().error.data.appCode).toBe("CONFLICT_LOT_NOT_OPEN");
      expect(byUnit.statusCode).toBe(200);
      expect((byUnit.json().result.data as Restored).lot).toMatchObject({
        variantId: sealedVariantId,
        qtyInitial: 1,
        onHand: 1,
        unitLandedCostPyg: "1496500",
      });
      expect(await call("inventory.stock.available", { variantId: sealedVariantId })).toMatchObject(
        {
          onHand: 3,
          available: 3,
        },
      );
      expect(await driftRows()).toBe(0);
    });

    it("una apertura siempre deja un granel: un lote sin granel hijo (ni saldo) no es una apertura que corregir, 409", async () => {
      const { sealedVariantId } = await createSealedAndBulkVariants();
      const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_000_000 });
      await sellSealed(lotId, sealedVariantId, 1, 1_000_000);
      await testDb.superuserClient.query(
        "UPDATE app.inventory_lots SET status = 'open_for_decant' WHERE id = $1",
        [lotId],
      );

      const response = await restore(lotId);

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_BULK_MISSING");
      expect(await lotCount(sealedVariantId)).toBe(1);
    });

    it("una apertura deja el lote sin frascos: un abierto con saldo se rechaza, 409", async () => {
      const { sealedVariantId } = await createSealedAndBulkVariants();
      const lotId = await seedSealedLot(sealedVariantId, { qtyInitial: 1, unitCostPyg: 1_000_000 });
      await testDb.superuserClient.query(
        "UPDATE app.inventory_lots SET status = 'open_for_decant' WHERE id = $1",
        [lotId],
      );

      const response = await restore(lotId);

      expect(response.statusCode).toBe(409);
      expect(response.json().error.data.appCode).toBe("CONFLICT_LOT_NOT_OPEN");
      expect(await lotCount(sealedVariantId)).toBe(1);
    });

    it("RN-COS-02 · con un costo que no divide al volumen, el ciclo baja el granel a su costo por ml y repone el frasco por su costo entero: el residuo queda fijado", async () => {
      // 1.496.501 Gs. sobre 100 ml: el costo por ml se redondea a 14.965 y el frasco repuesto
      // vuelve con los 1.496.501 enteros. La baja del granel valuó 1.496.500: 1 Gs. de diferencia
      // por ciclo (a lo sumo la mitad de los ml, para un frasco de cualquier tamaño).
      const bottle = await openedBottle(1_496_501);
      const writeOff = (await writeOffBulk(bottle.bulkLotId)).json().result.data;

      const { lot, movement } = (await restore(bottle.lotId)).json().result.data as Restored;

      expect(writeOff.totalCostPyg).toBe("-1496500");
      expect(lot.landedCostPyg).toBe("1496501");
      expect(lot.unitLandedCostPyg).toBe("1496501");
      expect(movement.totalCostPyg).toBe("1496501");
    });

    it("docs/api-conventions.md §5 · la misma Idempotency-Key con OTRO cuerpo es un 409 y no repone nada", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);
      const headers = { "idempotency-key": "c11b-restore-reuse" };
      expect((await restore(bottle.lotId, 1, "Primer motivo", headers)).statusCode).toBe(200);

      const reuse = await restore(bottle.lotId, 1, "Otro motivo", headers);

      expect(reuse.statusCode).toBe(409);
      expect(reuse.json().error.data.appCode).toBe("CONFLICT_IDEMPOTENCY_KEY_REUSE");
      expect(await lotCount(bottle.sealedVariantId)).toBe(2);
    });

    it("docs/api-conventions.md §5 · un alta rechazada no quema la clave: tras dar de baja el granel, el mismo pedido con la misma clave se repone", async () => {
      const bottle = await openedBottle();
      const headers = { "idempotency-key": "c11b-restore-retry" };
      const rejected = await restore(bottle.lotId, 1, "El frasco nunca se abrió", headers);
      expect(rejected.statusCode).toBe(409);
      expect(rejected.json().error.data.appCode).toBe("CONFLICT_BULK_NOT_WRITTEN_OFF");
      await writeOffBulk(bottle.bulkLotId);

      const retried = await restore(bottle.lotId, 1, "El frasco nunca se abrió", headers);

      expect(retried.statusCode).toBe(200);
      expect(await lotCount(bottle.sealedVariantId)).toBe(2);
    });

    it("sin inventory.stock:adjust no se repone: 403 para quien solo ve inventario, 404 para el vendedor y para quien no tiene nada; y sin stock:read tampoco (403)", async () => {
      const bottle = await openedBottle();
      await writeOffBulk(bottle.bulkLotId);
      const restorationDeps = {
        clock: createManualClock(new Date("2099-01-01T12:00:00.000Z")),
        idGenerator: { next: () => randomUUID() },
      };
      const appFor = (granted: string[]) => {
        const instance = Fastify();
        instance.register(fastifyTRPCPlugin, {
          prefix: "/trpc",
          trpcOptions: {
            router: router({ inventory: createInventoryRouter(db, restorationDeps) }),
            createContext: ({ req, res }: CreateFastifyContextOptions) => ({
              requestId: req.id,
              userId: STAFF_OWNER_ID,
              tenantId: TENANT_ID,
              audience: "staff" as const,
              sessionId: "00000000-0000-4000-8000-00000000c11b",
              mfaStatus: "satisfied" as const,
              grantedPermissions: new Set(granted),
              req,
              res,
            }),
          },
        });
        return instance;
      };
      const seller = appFor(["catalog.product:read", "sales.order:write", "inventory.decant:plan"]);
      const reader = appFor(["inventory.stock:read"]);
      const nobody = appFor([]);
      // Ajusta pero no ve costos: la respuesta los lleva, así que no opera.
      const adjusterOnly = appFor(["inventory.stock:adjust"]);
      try {
        const payload = { openedLotId: bottle.lotId, qty: 1, reason: "x" };
        const asAdjusterOnly = await adjusterOnly.inject({
          method: "POST",
          url: "/trpc/inventory.lot.create",
          payload,
        });
        const asSeller = await seller.inject({
          method: "POST",
          url: "/trpc/inventory.lot.create",
          payload,
        });
        const asReader = await reader.inject({
          method: "POST",
          url: "/trpc/inventory.lot.create",
          payload,
        });
        const asNobody = await nobody.inject({
          method: "POST",
          url: "/trpc/inventory.lot.create",
          payload,
        });

        expect(asSeller.statusCode).toBe(404);
        expect(asReader.statusCode).toBe(403);
        expect(asNobody.statusCode).toBe(404);
        expect(asAdjusterOnly.statusCode).toBe(403);
        expect(asAdjusterOnly.json().error.data.appCode).toBe("FORBIDDEN_INSUFFICIENT_PERMISSION");
        expect(await lotCount(bottle.sealedVariantId)).toBe(1);
      } finally {
        await seller.close();
        await reader.close();
        await nobody.close();
        await adjusterOnly.close();
      }
    });
  });
});

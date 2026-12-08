import { PrismaClient } from "@joda/db";
import { fastifyTRPCPlugin, type CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeCursor } from "../../db/cursor.js";
import { jodaApiConnectionUrl, startTestDb, type TestDb } from "../../db/testDb.js";
import { router } from "../../trpc/trpc.js";
import * as pickers from "./pickerService.js";
import { createSalesRouter } from "./router.js";
import * as sales from "./service.js";

// WP-E08c: lo que elige quien arma el pedido. El vendedor (`sales.order:write`, sin
// `inventory.stock:read`) busca el cliente y elige el reloj de una lista sin lote ni costo.
const TENANT = "91919191-9191-4191-a191-919191919191";
const OTHER_TENANT = "91919191-9191-4191-a191-919191919192";
const OWNER = "92929292-9292-4292-a292-929292929291";
const SELLER = "92929292-9292-4292-a292-929292929292";
const OTHER_OWNER = "92929292-9292-4292-a292-929292929293";
const OWNER_SESSION = "93939393-9393-4393-a393-939393939391";
const SELLER_SESSION = "93939393-9393-4393-a393-939393939392";
const OTHER_SESSION = "93939393-9393-4393-a393-939393939393";
const CHANNEL = "94949494-9494-4494-a494-949494949491";
const OTHER_CHANNEL = "94949494-9494-4494-a494-949494949492";

const ANA = "95959595-9595-4595-a595-959595959591";
const ANA_MARIA = "95959595-9595-4595-a595-959595959592";
const ANABEL_INACTIVE = "95959595-9595-4595-a595-959595959593";
const ANA_FOREIGN = "95959595-9595-4595-a595-959595959594";
const PERCENT = "95959595-9595-4595-a595-959595959595";
const THOUSAND = "95959595-9595-4595-a595-959595959596";

const V_WATCH = "96969696-9696-4696-a696-969696969691";
const V_WATCH_2 = "96969696-9696-4696-a696-969696969692";
const V_PLAIN = "96969696-9696-4696-a696-969696969693";
const V_FOREIGN_WATCH = "96969696-9696-4696-a696-969696969694";

const U_FREE = "97979797-9797-4797-a797-979797979701";
const U_EXPIRED_HOLD = "97979797-9797-4797-a797-979797979702";
const U_RELEASED_HOLD = "97979797-9797-4797-a797-979797979703";
const U_LIVE_HOLD = "97979797-9797-4797-a797-979797979704";
const U_SOLD = "97979797-9797-4797-a797-979797979705";
const U_RETURNED = "97979797-9797-4797-a797-979797979706";
const U_OTHER_VARIANT = "97979797-9797-4797-a797-979797979707";
const U_FOREIGN = "97979797-9797-4797-a797-979797979708";

const clock = { now: () => new Date("2026-12-08T15:00:00.000Z") };
const deps: sales.SalesServiceDeps = { clock };
const auditMeta = { ip: "127.0.0.1", userAgent: "pickers-test", requestId: "req-pickers-test" };
const sellerCtx: sales.SalesContext = {
  tenantId: TENANT,
  userId: SELLER,
  audience: "staff",
  sessionId: SELLER_SESSION,
  auditMeta,
};
const otherCtx: sales.SalesContext = {
  tenantId: OTHER_TENANT,
  userId: OTHER_OWNER,
  audience: "staff",
  sessionId: OTHER_SESSION,
  auditMeta,
};

describe(
  "WP-E08c · el cliente y el reloj del pedido, sin costos (RF-VTA-01, RN-VTA-04, docs/api-conventions.md §7 y §9)",
  {
    timeout: 30_000,
  },
  () => {
    let testDb: TestDb;
    let db: PrismaClient;

    const q = (text: string, values: unknown[] = []) => testDb.superuserClient.query(text, values);

    async function seedTenant(tenantId: string, slug: string, staffId: string, sessionId: string) {
      await q(
        "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, $2, 'JODA', 'JODA')",
        [tenantId, slug],
      );
      await q("SELECT app.seed_roles($1)", [tenantId]);
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, $3, $4, 'Dueño')",
        [staffId, tenantId, `pickers-${slug}`, `pickers-${slug}@test.local`],
      );
      await q(
        "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = 'owner'",
        [tenantId, staffId],
      );
      await q(
        "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
        [sessionId, tenantId, staffId],
      );
    }

    async function seedVariant(tenantId: string, id: string, sku: string, serialized: boolean) {
      const product = await q(
        "INSERT INTO app.products (tenant_id, kind, slug, name) VALUES ($1, $2::app.product_kind, $3, $4) RETURNING id",
        [tenantId, serialized ? "watch" : "accessory", `pickers-${sku}`, `Producto ${sku}`],
      );
      await q(
        "INSERT INTO app.product_variants (id, tenant_id, product_id, sku, variant_type, uom, price_pyg, vat_rate, is_serialized) VALUES ($1, $2, $3, $4, 'unit', 'unit', 100000, 'iva_10', $5)",
        [id, tenantId, product.rows[0].id, sku, serialized],
      );
      const lot = await q(
        "INSERT INTO app.inventory_lots (tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency, fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg) VALUES ($1, $2, 10, 'unit', 0, 'PYG', 1, 0, 0) RETURNING id",
        [tenantId, id],
      );
      await q(
        "INSERT INTO app.inventory_movements (tenant_id, lot_id, variant_id, qty, uom, movement_type, total_cost_pyg) VALUES ($1, $2, $3, 10, 'unit', 'purchase_receipt', 0)",
        [tenantId, lot.rows[0].id, id],
      );
    }

    async function seedUnit(
      tenantId: string,
      id: string,
      variantId: string,
      serialNumber: string,
      status = "available",
    ) {
      await q(
        "INSERT INTO app.serialized_units (id, tenant_id, variant_id, serial_number, status, warranty_until) VALUES ($1, $2, $3, $4, $5::app.serial_status, '2027-12-31')",
        [id, tenantId, variantId, serialNumber, status],
      );
    }

    async function seedHold(unitId: string, expiresIn: string, released: boolean) {
      await q(
        `INSERT INTO app.stock_reservations
         (tenant_id, variant_id, serial_unit_id, qty, reason, expires_at, released_at, created_at)
       VALUES ($1, $2, $3, 1, 'manual_hold', now() + $4::interval,
               CASE WHEN $5 THEN now() END, now() - interval '2 hours')`,
        [TENANT, V_WATCH, unitId, expiresIn, released],
      );
    }

    beforeAll(async () => {
      testDb = await startTestDb();
      await seedTenant(TENANT, "pickers-a", OWNER, OWNER_SESSION);
      await seedTenant(OTHER_TENANT, "pickers-b", OTHER_OWNER, OTHER_SESSION);
      await q(
        "INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name) VALUES ($1, $2, 'pickers-seller', 'pickers-seller@test.local', 'Vendedor')",
        [SELLER, TENANT],
      );
      await q(
        "INSERT INTO app.staff_user_roles (tenant_id, staff_user_id, role_id) SELECT $1, $2, id FROM app.roles WHERE tenant_id = $1 AND code = 'vendedor'",
        [TENANT, SELLER],
      );
      await q(
        "INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
        [SELLER_SESSION, TENANT, SELLER],
      );
      await q(
        "INSERT INTO app.sales_channels (id, tenant_id, code, name) VALUES ($1, $2, 'presencial', 'Mostrador'), ($3, $4, 'presencial', 'Mostrador')",
        [CHANNEL, TENANT, OTHER_CHANNEL, OTHER_TENANT],
      );
      await q(
        `INSERT INTO app.customers (id, tenant_id, full_name, doc_type, doc_number, email, phone, is_active) VALUES
         ($1, $5, 'Ana Benítez', 'CI', '1234567', 'ana@test.local', '0985000001', true),
         ($2, $5, 'Ana María López', 'RUC', '80012345-6', NULL, NULL, true),
         ($3, $5, 'Anabel Baja', 'CI', '7654321', NULL, NULL, false),
         ($4, $6, 'Ana Ajena', 'CI', '1234568', NULL, NULL, true),
         ($7, $5, 'Casa 100% Natural', NULL, NULL, NULL, NULL, true),
         ($8, $5, 'Tienda 1000 Aromas', NULL, NULL, NULL, NULL, true)`,
        [ANA, ANA_MARIA, ANABEL_INACTIVE, ANA_FOREIGN, TENANT, OTHER_TENANT, PERCENT, THOUSAND],
      );

      await seedVariant(TENANT, V_WATCH, "P-WATCH", true);
      await seedVariant(TENANT, V_WATCH_2, "P-WATCH-2", true);
      await seedVariant(TENANT, V_PLAIN, "P-PLAIN", false);
      await seedVariant(OTHER_TENANT, V_FOREIGN_WATCH, "P-FOREIGN", true);
      await seedUnit(TENANT, U_FREE, V_WATCH, "SN-A");
      await seedUnit(TENANT, U_EXPIRED_HOLD, V_WATCH, "SN-B");
      await seedUnit(TENANT, U_RELEASED_HOLD, V_WATCH, "SN-C");
      await seedUnit(TENANT, U_LIVE_HOLD, V_WATCH, "SN-D");
      await seedUnit(TENANT, U_SOLD, V_WATCH, "SN-E", "sold");
      await seedUnit(TENANT, U_RETURNED, V_WATCH, "SN-F", "returned");
      await seedUnit(TENANT, U_OTHER_VARIANT, V_WATCH_2, "SN-G");
      await seedUnit(OTHER_TENANT, U_FOREIGN, V_FOREIGN_WATCH, "SN-H");
      await seedHold(U_EXPIRED_HOLD, "-1 hour", false);
      await seedHold(U_RELEASED_HOLD, "1 hour", true);
      await seedHold(U_LIVE_HOLD, "1 hour", false);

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

    const get = (path: string, input: unknown) =>
      `/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input))}`;

    it("el vendedor busca clientes activos de su tenant por nombre o documento, sin distinguir mayúsculas", async () => {
      const byName = await pickers.searchCustomers(db, sellerCtx, { query: "ANA" });
      const byDoc = await pickers.searchCustomers(db, sellerCtx, { query: "80012345" });

      expect(byName.items).toEqual([
        { id: ANA, fullName: "Ana Benítez", docType: "CI", docNumber: "1234567" },
        { id: ANA_MARIA, fullName: "Ana María López", docType: "RUC", docNumber: "80012345-6" },
      ]);
      expect(byDoc.items.map((customer) => customer.id)).toEqual([ANA_MARIA]);
    });

    it("los comodines de LIKE que escribe el usuario son literales, y el límite se respeta", async () => {
      expect((await pickers.searchCustomers(db, sellerCtx, { query: "n_" })).items).toEqual([]);
      expect((await pickers.searchCustomers(db, sellerCtx, { query: "%a" })).items).toEqual([]);
      expect((await pickers.searchCustomers(db, sellerCtx, { query: "a!" })).items).toEqual([]);
      // Con el `%` como comodín, «100%» encontraría también «Tienda 1000 Aromas»; escapado, solo el literal.
      const percent = await pickers.searchCustomers(db, sellerCtx, { query: "100%" });
      expect(percent.items.map((customer) => customer.id)).toEqual([PERCENT]);
      const one = await pickers.searchCustomers(db, sellerCtx, { query: "ana", limit: 1 });
      expect(one.items.map((customer) => customer.id)).toEqual([ANA]);
    });

    it("el otro tenant no ve los clientes de este ni este los suyos", async () => {
      const foreign = await pickers.searchCustomers(db, otherCtx, { query: "ana" });
      expect(foreign.items.map((customer) => customer.id)).toEqual([ANA_FOREIGN]);
    });

    it("RN-VTA-04, RN-RES-03, RN-SER-05 · las unidades vendibles son las `available` de la variante sin una reserva viva de nadie", async () => {
      const page = await pickers.listAvailableSerialUnits(db, sellerCtx, { variantId: V_WATCH });

      expect(page.items).toEqual([
        { id: U_FREE, serialNumber: "SN-A", warrantyUntil: "2027-12-31" },
        { id: U_EXPIRED_HOLD, serialNumber: "SN-B", warrantyUntil: "2027-12-31" },
        { id: U_RELEASED_HOLD, serialNumber: "SN-C", warrantyUntil: "2027-12-31" },
      ]);
      expect(page.nextCursor).toBeNull();
    });

    it("pagina por número de serie con un cursor opaco", async () => {
      const first = await pickers.listAvailableSerialUnits(db, sellerCtx, {
        variantId: V_WATCH,
        limit: 2,
      });
      expect(first.items.map((unit) => unit.serialNumber)).toEqual(["SN-A", "SN-B"]);
      expect(first.nextCursor).not.toBeNull();

      const second = await pickers.listAvailableSerialUnits(db, sellerCtx, {
        variantId: V_WATCH,
        limit: 2,
        cursor: first.nextCursor!,
      });
      expect(second.items.map((unit) => unit.serialNumber)).toEqual(["SN-C"]);
      expect(second.nextCursor).toBeNull();
      await expect(
        pickers.listAvailableSerialUnits(db, sellerCtx, { variantId: V_WATCH, cursor: "x" }),
      ).rejects.toThrow("El cursor de paginación no es válido.");
    });

    it("un cursor de otra variante o de otro tenant se rechaza como cursor inválido, no como página vacía", async () => {
      for (const unitId of [U_OTHER_VARIANT, U_FOREIGN]) {
        await expect(
          pickers.listAvailableSerialUnits(db, sellerCtx, {
            variantId: V_WATCH,
            cursor: encodeCursor(unitId),
          }),
        ).rejects.toThrow("El cursor de paginación no es válido.");
      }
    });

    it("una variante de otro tenant o sin seriales devuelve la lista vacía", async () => {
      for (const variantId of [V_FOREIGN_WATCH, V_PLAIN]) {
        const page = await pickers.listAvailableSerialUnits(db, sellerCtx, { variantId });
        expect(page.items).toEqual([]);
      }
    });

    it("docs/api-conventions.md §9 · por HTTP: el vendedor lee sin lote ni costo; sin ningún permiso de pedidos, 404; con solo leer pedidos, 403", async () => {
      const seller = appFor({
        userId: SELLER,
        sessionId: SELLER_SESSION,
        granted: ["sales.order:read", "sales.order:write", "catalog.product:read"],
      });
      // El de depósito no tiene ningún permiso de `sales.order`: el módulo no existe para él.
      const deposito = appFor({
        userId: OWNER,
        sessionId: OWNER_SESSION,
        granted: ["inventory.stock:read", "inventory.decant:plan"],
      });
      const reader = appFor({
        userId: OWNER,
        sessionId: OWNER_SESSION,
        granted: ["sales.order:read"],
      });
      const customerInput = { query: "ana" };
      const serialInput = { variantId: V_WATCH };
      try {
        const units = await seller.inject({
          method: "GET",
          url: get("sales.serial.available", serialInput),
        });
        expect(units.statusCode).toBe(200);
        const unitItems = units.json().result.data.items as Record<string, unknown>[];
        expect(unitItems).toHaveLength(3);
        for (const unit of unitItems) {
          expect(Object.keys(unit).sort()).toEqual(["id", "serialNumber", "warrantyUntil"]);
        }
        const customers = await seller.inject({
          method: "GET",
          url: get("sales.customer.search", customerInput),
        });
        expect(customers.statusCode).toBe(200);
        for (const customer of customers.json().result.data.items as Record<string, unknown>[]) {
          expect(Object.keys(customer).sort()).toEqual(["docNumber", "docType", "fullName", "id"]);
        }

        for (const [path, input] of [
          ["sales.serial.available", serialInput],
          ["sales.customer.search", customerInput],
        ] as const) {
          expect((await deposito.inject({ method: "GET", url: get(path, input) })).statusCode).toBe(
            404,
          );
          expect((await reader.inject({ method: "GET", url: get(path, input) })).statusCode).toBe(
            403,
          );
        }
      } finally {
        await seller.close();
        await deposito.close();
        await reader.close();
      }
    });

    it("RF-VTA-01 · la lista de pedidos trae el nombre del cliente y filtra por ids en una sola consulta", async () => {
      const withCustomer = await sales.createOrder(
        db,
        sellerCtx,
        {
          channelId: CHANNEL,
          customerId: ANA,
          lines: [{ variantId: V_WATCH, qty: "1", serialUnitId: U_FREE }],
        },
        deps,
      );
      const counter = await sales.createOrder(
        db,
        sellerCtx,
        { channelId: CHANNEL, lines: [{ variantId: V_PLAIN, qty: "1" }] },
        deps,
      );
      await sales.createOrder(
        db,
        sellerCtx,
        { channelId: CHANNEL, lines: [{ variantId: V_PLAIN, qty: "1" }] },
        deps,
      );

      const listed = await sales.listOrders(db, sellerCtx, { ids: [withCustomer.id, counter.id] });

      expect(withCustomer.customerName).toBe("Ana Benítez");
      expect(counter.customerName).toBeNull();
      expect(listed.items.map((order) => [order.id, order.customerName]).sort()).toEqual(
        [
          [withCustomer.id, "Ana Benítez"],
          [counter.id, null],
        ].sort(),
      );
      expect((await sales.getOrder(db, sellerCtx, withCustomer.id)).customerName).toBe(
        "Ana Benítez",
      );
    });
  },
);

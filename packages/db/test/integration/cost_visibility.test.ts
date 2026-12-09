import { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startTestDb, type TestDb } from "../setup/db.js";
import { runSmokeBusinessFlow } from "../../scripts/lib/smoke.mjs";

// WP-B11g (packages/db/migrations/0053_sale_cogs_read_permission.sql). Reglas que verifica:
// RN-VTA-13 (quién lee el COGS de la venta) y docs/security-spec.md §3.1 (capa 1, ADR-016).
//
// El criterio del WP: una prueba como `joda_api` con el vendedor que lea cada columna y tabla que
// guardaba un costo y no obtenga ninguno. Y el pedido de José para el depósito: que no lea los
// precios de una recepción contabilizada ni las mismas vías (auditoría, idempotencia, bandeja
// contable). Todo conectado como `joda_api` con la sesión del rol sembrado: el superusuario del
// contenedor elude RLS y la prueba pasaría en falso.
//
// Además del recorrido tabla por tabla, un barrido: el vendedor lee CADA tabla y vista de `app` y
// `public` y en ninguna fila aparece uno de los costos sembrados (marcadores 98700xx, el COGS del
// decant del smoke, 131.210, y el costo de la recepción del smoke, 1.496.500). Así una tabla nueva
// que copie un costo a una columna legible lo hace fallar sin que nadie se acuerde de agregarla.
//
// El mismo barrido con el depósito NO da vacío: con `inventory.stock:read` lee el lote que nace de
// la recepción contabilizada (costo unitario, moneda, tipo de cambio, costo puesto y la línea de
// recepción que lo cruza), el movimiento `purchase_receipt` con su costo total y las capas de
// costo. Es el residual que cierra WP-B11k (decisión de José): la lista de excepciones de abajo lo
// fija tabla por tabla, para que una fuga nueva falle y para que cerrar B11k obligue a vaciarla.
const REAL_TENANT_ID = "11111111-1111-1111-1111-111111111111";
const JODA_API_TEST_PASSWORD = "cost-visibility-test-only";

// Sembrados por smoke_business_flow.sql.
const REAL_OWNER_ID = "22222222-2222-2222-2222-222222222222";
const SMOKE_ORDER_ID = "cccccccc-0000-0000-0000-000000000001";
const SMOKE_LINE_ID = "cccccccc-0000-0000-0000-00000000000a";
const SMOKE_PO_ID = "77777777-7777-7777-7777-777777777777";
const SMOKE_PO_LINE_ID = "77777777-0000-0000-0000-000000000001";
const SEALED_VARIANT_ID = "55555555-0000-0000-0000-000000000001";
const SMOKE_RECEIPT_ID = "88888888-8888-8888-8888-888888888888";

// Sembrados por este archivo, con la superconexión.
const DRAFT_RECEIPT_ID = "b11a0000-0000-0000-0000-0000000000d1";
const COST_PATTERN = "(^|[^0-9a-z])(98700[0-9]{2}|131210|1496500)([^0-9a-z]|$)";

// Las tablas y vistas donde el depósito sí encuentra un costo sembrado, todas por
// `inventory.stock:read`. Cerrarlas es WP-B11k; mientras tanto, solo estas. Las capas de
// `movement_cost_allocations` también las lee con ese permiso, pero la capa que siembra este
// archivo no lleva un monto marcador: la cuenta aparte una prueba del residual.
const WAREHOUSE_KNOWN_LEAKS: Record<string, string> = {
  "app.inventory_lots": "WP-B11k: costo unitario, tipo de cambio y costo puesto del lote recibido",
  "app.inventory_movements": "WP-B11k: total_cost_pyg del purchase_receipt y de las salidas",
};

interface Actor {
  userId: string;
  sessionId: string;
}

describe("RN-VTA-13 y docs/security-spec.md §3.1 · el vendedor no obtiene un costo y el depósito no lee recepciones contabilizadas, como joda_api (WP-B11g)", () => {
  let db: TestDb;
  let api: Client;
  let owner: Actor;
  let manager: Actor;
  let seller: Actor;
  let warehouse: Actor;

  async function actAs(actor: Actor): Promise<void> {
    await api.query(
      `SELECT set_config('app.user_id', $1, true),
              set_config('app.tenant_id', $2, true),
              set_config('app.audience', 'staff', true),
              set_config('app.session_id', $3, true)`,
      [actor.userId, REAL_TENANT_ID, actor.sessionId],
    );
  }

  // Abre la transacción, fija el contexto y ejecuta. El ROLLBACK lo hace el afterEach.
  async function as(actor: Actor, sql: string) {
    await api.query("BEGIN");
    await actAs(actor);
    return api.query(sql);
  }

  async function countAs(actor: Actor, sql: string): Promise<number> {
    const { rows } = await as(actor, sql);
    await api.query("ROLLBACK");
    return Number(rows[0].n);
  }

  // Lee CADA tabla y vista de `app` y `public` con la sesión del actor y devuelve las que tienen
  // una fila con uno de los costos sembrados. Sin privilegio de lectura (42501) no es una fuga.
  async function sweepLeaks(actor: Actor): Promise<{ relations: number; leaks: string[] }> {
    const { rows: relations } = await db.client.query<{ name: string }>(
      `SELECT n.nspname || '.' || c.relname AS name
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('app', 'public') AND c.relkind IN ('r', 'v')
        ORDER BY 1`,
    );
    const leaks: string[] = [];
    for (const { name } of relations) {
      await api.query("BEGIN");
      await actAs(actor);
      try {
        const { rows } = await api.query(
          `SELECT count(*) AS n FROM ${name} t WHERE to_jsonb(t)::text ~ $1`,
          [COST_PATTERN],
        );
        if (Number(rows[0].n) > 0) leaks.push(name);
      } catch (error) {
        if ((error as { code?: string }).code !== "42501") throw error;
      }
      await api.query("ROLLBACK");
    }
    return { relations: relations.length, leaks };
  }

  async function seedRoleActor(n: string, code: string): Promise<Actor> {
    const actor = {
      userId: `b11a0000-0000-0000-0000-00000000a${n}`,
      sessionId: `b11a5000-0000-0000-0000-00000000a${n}`,
    };
    await db.client.query(
      `INSERT INTO app.staff_users (id, tenant_id, auth_subject, email, full_name)
       VALUES ($1, $2, $3, $4, $5)`,
      [actor.userId, REAL_TENANT_ID, `sub-b11g-${n}`, `b11g-${n}@joda.test`, `Actor ${n}`],
    );
    await db.client.query(
      `INSERT INTO app.staff_user_roles (staff_user_id, role_id, tenant_id)
       SELECT $1, id, tenant_id FROM app.roles WHERE tenant_id = $2 AND code = $3`,
      [actor.userId, REAL_TENANT_ID, code],
    );
    await db.client.query(
      `INSERT INTO app.staff_sessions (id, tenant_id, staff_user_id, expires_at)
       VALUES ($1, $2, $3, now() + interval '8 hours')`,
      [actor.sessionId, REAL_TENANT_ID, actor.userId],
    );
    return actor;
  }

  beforeAll(async () => {
    db = await startTestDb();
    await runSmokeBusinessFlow(db.client);

    owner = await seedRoleActor("001", "owner");
    manager = await seedRoleActor("002", "manager");
    seller = await seedRoleActor("003", "vendedor");
    warehouse = await seedRoleActor("004", "deposito");

    // Los snapshots de costo que la API deja en las tres tablas (los montos son marcadores) y un
    // borrador de recepción, sin precios, para el control positivo del depósito.
    await db.client.query(`
      INSERT INTO app.audit_log (tenant_id, actor_id, audience, action, entity, entity_id, after)
      VALUES ('${REAL_TENANT_ID}', '${REAL_OWNER_ID}', 'staff', 'inventory.lot.open', 'inventory_lot',
              NULL, '{"unitLandedCostPyg": "9870001"}'),
             ('${REAL_TENANT_ID}', '${REAL_OWNER_ID}', 'staff', 'market.receipt.post', 'goods_receipt',
              '${SMOKE_RECEIPT_ID}', '{"landedCostPyg": "9870002"}');
      INSERT INTO app.idempotency_keys (tenant_id, scope, key, request_hash, response, created_by)
      VALUES ('${REAL_TENANT_ID}', 'api', 'b11g-ajuste', 'hash', '{"totalCostPyg": "9870003"}',
              '${owner.userId}');
      INSERT INTO app.unposted_events (tenant_id, event_code, source_type, source_id, payload, reason)
      VALUES ('${REAL_TENANT_ID}', 'receipt.posted', 'goods_receipt', '${SMOKE_RECEIPT_ID}',
              '{"landed_cost_pyg": "9870004", "supplier_payable_pyg": "9870005"}', 'rule_disabled');
      INSERT INTO app.goods_receipts (id, tenant_id, purchase_order_id, code, received_by)
      VALUES ('${DRAFT_RECEIPT_ID}', '${REAL_TENANT_ID}', '${SMOKE_PO_ID}', 'REC-B11G-BORRADOR',
              '${REAL_OWNER_ID}');
      INSERT INTO app.goods_receipt_lines (tenant_id, goods_receipt_id, purchase_order_line_id,
                                           variant_id, qty_received, uom, unit_price_minor)
      VALUES ('${REAL_TENANT_ID}', '${DRAFT_RECEIPT_ID}', '${SMOKE_PO_LINE_ID}',
              '${SEALED_VARIANT_ID}', 1, 'unit', 0);
    `);
    // El smoke no deja capas de costo: una, la del consumo del insumo a1 del decant (4.500), para
    // que el residual de las capas que lee el depósito tenga qué contar.
    await db.client.query(`
      INSERT INTO app.movement_cost_allocations (movement_id, lot_id, qty, unit_cost_pyg, total_cost_pyg, tenant_id)
      SELECT m.id, m.lot_id, abs(m.qty), abs(m.total_cost_pyg), abs(m.total_cost_pyg), m.tenant_id
        FROM app.inventory_movements m
       WHERE m.movement_type = 'bom_consumption'
         AND m.lot_id = '99999999-0000-0000-0000-0000000000a1';
    `);

    await db.client.query(`ALTER ROLE joda_api PASSWORD '${JODA_API_TEST_PASSWORD}'`);
    api = new Client({
      host: db.container.getHost(),
      port: db.container.getPort(),
      database: db.container.getDatabase(),
      user: "joda_api",
      password: JODA_API_TEST_PASSWORD,
    });
    await api.connect();
  }, 60_000);

  afterEach(async () => {
    await api.query("ROLLBACK");
  });

  afterAll(async () => {
    await api.end();
    await db.stop();
  });

  describe("el vendedor sembrado", () => {
    it.each([
      ["sale_cogs_entries", "SELECT count(*) AS n FROM app.sale_cogs_entries"],
      ["sale_orders.cogs_pyg", "SELECT COALESCE(sum(abs(cogs_pyg)), 0) AS n FROM app.sale_orders"],
      [
        "sale_order_lines.cogs_pyg",
        "SELECT COALESCE(sum(abs(cogs_pyg)), 0) AS n FROM app.sale_order_lines",
      ],
      ["audit_log", "SELECT count(*) AS n FROM app.audit_log"],
      ["idempotency_keys", "SELECT count(*) AS n FROM app.idempotency_keys"],
      ["unposted_events", "SELECT count(*) AS n FROM app.unposted_events"],
      ["goods_receipts", "SELECT count(*) AS n FROM app.goods_receipts"],
      ["goods_receipt_lines", "SELECT count(*) AS n FROM app.goods_receipt_lines"],
      ["purchase_order_lines", "SELECT count(*) AS n FROM app.purchase_order_lines"],
      ["inventory_lots", "SELECT count(*) AS n FROM app.inventory_lots"],
      ["inventory_movements", "SELECT count(*) AS n FROM app.inventory_movements"],
      ["movement_cost_allocations", "SELECT count(*) AS n FROM app.movement_cost_allocations"],
    ])("no obtiene un costo de %s: cero", async (_what, sql) => {
      expect(await countAs(seller, sql)).toBe(0);
    });

    it("no encuentra ninguno de los costos sembrados en ninguna tabla ni vista legible de app y public", async () => {
      const { relations, leaks } = await sweepLeaks(seller);

      expect({ relations: relations > 60, leaks }).toEqual({ relations: true, leaks: [] });
    });

    it("el dueño sí ve los marcadores en las mismas tablas (control positivo del barrido)", async () => {
      expect(
        await countAs(
          owner,
          `SELECT (SELECT count(*) FROM app.audit_log t WHERE to_jsonb(t)::text ~ '${COST_PATTERN}')
                + (SELECT count(*) FROM app.idempotency_keys t WHERE to_jsonb(t)::text ~ '${COST_PATTERN}')
                + (SELECT count(*) FROM app.unposted_events t WHERE to_jsonb(t)::text ~ '${COST_PATTERN}')
                + (SELECT count(*) FROM app.sale_cogs_entries t WHERE to_jsonb(t)::text ~ '${COST_PATTERN}') AS n`,
        ),
      ).toBe(5);
    });

    it("registra el COGS de su venta sin RETURNING, y no lo lee después", async () => {
      const inserted = await as(
        seller,
        `INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
         VALUES ('${REAL_TENANT_ID}', '${SMOKE_ORDER_ID}', '${SMOKE_LINE_ID}', 1000, 'confirm')`,
      );
      const { rows } = await api.query("SELECT count(*)::int AS n FROM app.sale_cogs_entries");

      expect({ inserted: inserted.rowCount, visible: rows[0].n }).toEqual({
        inserted: 1,
        visible: 0,
      });
    });

    it("el mismo INSERT con el RETURNING de Prisma se rechaza (42501): no puede leer lo que escribe", async () => {
      await expect(
        as(
          seller,
          `INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
           VALUES ('${REAL_TENANT_ID}', '${SMOKE_ORDER_ID}', '${SMOKE_LINE_ID}', 1000, 'confirm')
           RETURNING cogs_pyg`,
        ),
      ).rejects.toMatchObject({ code: "42501" });
    });

    it.each([
      ["refund", -1000],
      ["decant", 1000],
    ])("no registra una fila %s: es de otro permiso (42501)", async (source, amount) => {
      await expect(
        as(
          seller,
          `INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
             VALUES ('${REAL_TENANT_ID}', '${SMOKE_ORDER_ID}', '${SMOKE_LINE_ID}', ${amount}, '${source}')`,
        ),
      ).rejects.toMatchObject({ code: "42501" });
    });

    it("audita y deja un hecho contable sin RETURNING (lo que emite la API desde 0053)", async () => {
      const audited = await as(
        seller,
        `INSERT INTO app.audit_log (tenant_id, actor_id, audience, action, entity)
         VALUES ('${REAL_TENANT_ID}', '${seller.userId}', 'staff', 'sales.order.confirm', 'sale_order')`,
      );
      const event = await api.query(
        `INSERT INTO app.unposted_events (tenant_id, event_code, source_type, source_id, payload, reason)
         VALUES ('${REAL_TENANT_ID}', 'deposit.received', 'customer_deposit', gen_random_uuid(),
                 '{}', 'rule_disabled')`,
      );

      expect([audited.rowCount, event.rowCount]).toEqual([1, 1]);
    });

    it("lee su propia clave de idempotencia (la que repite la API) y no la del dueño", async () => {
      await as(
        seller,
        `INSERT INTO app.idempotency_keys (tenant_id, scope, key, request_hash, response)
         VALUES ('${REAL_TENANT_ID}', 'api', 'b11g-propia', 'hash', '{"id": "x"}') RETURNING id`,
      );
      const { rows } = await api.query("SELECT key FROM app.idempotency_keys ORDER BY key");

      expect(rows).toEqual([{ key: "b11g-propia" }]);
    });
  });

  describe("el depósito sembrado (:receive sin :read)", () => {
    it.each([
      ["goods_receipts", "SELECT count(*) AS n FROM app.goods_receipts", 1],
      ["goods_receipt_lines", "SELECT count(*) AS n FROM app.goods_receipt_lines", 1],
      [
        "precios de recepción",
        "SELECT COALESCE(sum(unit_price_minor + allocated_freight_pyg), 0) AS n FROM app.goods_receipt_lines",
        0,
      ],
      [
        "gastos y tipo de cambio de recepción",
        "SELECT COALESCE(sum(freight_minor + customs_minor + other_costs_minor + COALESCE(fx_rate_to_pyg, 0)), 0) AS n FROM app.goods_receipts",
        0,
      ],
      ["purchase_order_lines", "SELECT count(*) AS n FROM app.purchase_order_lines", 0],
      ["purchase_orders", "SELECT count(*) AS n FROM app.purchase_orders", 0],
      ["sale_cogs_entries", "SELECT count(*) AS n FROM app.sale_cogs_entries", 0],
      ["audit_log", "SELECT count(*) AS n FROM app.audit_log", 0],
      ["idempotency_keys", "SELECT count(*) AS n FROM app.idempotency_keys", 0],
      ["unposted_events", "SELECT count(*) AS n FROM app.unposted_events", 0],
    ])("%s: ve solo lo que no lleva precios (%d)", async (_what, sql, expected) => {
      expect(await countAs(warehouse, sql)).toBe(expected);
    });

    it("el borrador que ve es el suyo, no la recepción contabilizada del smoke", async () => {
      const { rows } = await as(
        warehouse,
        "SELECT id, status::text AS status FROM app.goods_receipts",
      );

      expect(rows).toEqual([{ id: DRAFT_RECEIPT_ID, status: "draft" }]);
    });

    it("cancela su borrador con el UPDATE ... WHERE de la API: la fila cancelada sigue siendo legible", async () => {
      const { rowCount } = await as(
        warehouse,
        `UPDATE app.goods_receipts SET status = 'cancelled'
          WHERE id = '${DRAFT_RECEIPT_ID}' AND status = 'draft'`,
      );

      expect(rowCount).toBe(1);
    });

    it("el barrido encuentra costos solo en las excepciones conocidas de WP-B11k", async () => {
      const { relations, leaks } = await sweepLeaks(warehouse);

      expect({ relations: relations > 60, leaks }).toEqual({
        relations: true,
        leaks: Object.keys(WAREHOUSE_KNOWN_LEAKS).sort(),
      });
    });

    it.each([
      [
        "lotes con costo puesto",
        "SELECT count(*) AS n FROM app.inventory_lots WHERE unit_landed_cost_pyg > 0",
        5,
      ],
      [
        "lotes cruzados con su línea de recepción contabilizada",
        "SELECT count(*) AS n FROM app.inventory_lots WHERE goods_receipt_line_id IS NOT NULL",
        1,
      ],
      [
        "entradas purchase_receipt con costo total",
        "SELECT count(*) AS n FROM app.inventory_movements WHERE movement_type = 'purchase_receipt' AND total_cost_pyg > 0",
        4,
      ],
      [
        "capas de costo (movement_cost_allocations; cero al cerrar B11k)",
        "SELECT count(*) AS n FROM app.movement_cost_allocations WHERE total_cost_pyg > 0",
        1,
      ],
    ])("residual de WP-B11k, por inventory.stock:read: %s (%d)", async (_what, sql, expected) => {
      expect(await countAs(warehouse, sql)).toBe(expected);
    });

    it("no registra una fila confirm: es de sales.order:write (42501)", async () => {
      await expect(
        as(
          warehouse,
          `INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
           VALUES ('${REAL_TENANT_ID}', '${SMOKE_ORDER_ID}', '${SMOKE_LINE_ID}', 1000, 'confirm')`,
        ),
      ).rejects.toMatchObject({ code: "42501" });
    });

    it("registra el COGS de un decant ejecutado sin RETURNING, y no lo lee", async () => {
      const inserted = await as(
        warehouse,
        `INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
         VALUES ('${REAL_TENANT_ID}', '${SMOKE_ORDER_ID}', '${SMOKE_LINE_ID}', 500, 'decant')`,
      );
      const { rows } = await api.query("SELECT count(*)::int AS n FROM app.sale_cogs_entries");

      expect({ inserted: inserted.rowCount, visible: rows[0].n }).toEqual({
        inserted: 1,
        visible: 0,
      });
    });
  });

  describe("la fila backfill es solo de la migración 0053", () => {
    it.each([
      ["el dueño", () => owner],
      ["el encargado", () => manager],
      ["el vendedor", () => seller],
      ["el depósito", () => warehouse],
    ])("%s no la inserta (42501)", async (_who, actor) => {
      await expect(
        as(
          actor(),
          `INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
           VALUES ('${REAL_TENANT_ID}', '${SMOKE_ORDER_ID}', '${SMOKE_LINE_ID}', 1000, 'backfill')`,
        ),
      ).rejects.toMatchObject({ code: "42501" });
    });
  });

  describe("el dueño y el encargado (controles positivos)", () => {
    it("los dos leen el COGS del decant del smoke (131.210)", async () => {
      const sql = `SELECT COALESCE(sum(cogs_pyg), 0) AS n FROM app.sale_cogs_entries
                    WHERE sale_order_line_id = '${SMOKE_LINE_ID}'`;

      expect([await countAs(owner, sql), await countAs(manager, sql)]).toEqual([131210, 131210]);
    });

    it("el encargado registra una anulación con el RETURNING de Prisma", async () => {
      const { rows } = await as(
        manager,
        `INSERT INTO app.sale_cogs_entries (tenant_id, sale_order_id, sale_order_line_id, cogs_pyg, source)
         VALUES ('${REAL_TENANT_ID}', '${SMOKE_ORDER_ID}', '${SMOKE_LINE_ID}', -131210, 'refund')
         RETURNING cogs_pyg::text`,
      );

      expect(rows).toEqual([{ cogs_pyg: "-131210" }]);
    });

    it("el encargado lee la bandeja contable y las recepciones contabilizadas, pero no la auditoría (solo el dueño)", async () => {
      expect({
        unposted: await countAs(manager, "SELECT count(*) AS n FROM app.unposted_events"),
        posted: await countAs(
          manager,
          "SELECT count(*) AS n FROM app.goods_receipts WHERE status = 'posted'",
        ),
        audit: await countAs(manager, "SELECT count(*) AS n FROM app.audit_log"),
        ownerAudit: (await countAs(owner, "SELECT count(*) AS n FROM app.audit_log")) > 0,
      }).toEqual({ unposted: 1, posted: 1, audit: 0, ownerAudit: true });
    });
  });
});

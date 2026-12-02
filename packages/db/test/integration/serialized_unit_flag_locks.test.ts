import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startTestDb, type TestDb } from "../setup/db.js";
import { runSmokeBusinessFlow } from "../../scripts/lib/smoke.mjs";

// WP-B20 (packages/db/migrations/0047_serialized_unit_variant_flag.sql). Regla que
// verifica: RN-SER-02 (una unidad con número de serie solo existe en una variante
// serializada) y su orden de bloqueo, RN-RES-07 (la variante antes que los lotes).
//
// Las dos mitades del invariante (el alta de una unidad y el apagado de
// `is_serialized`) corren en CONEXIONES DISTINTAS, con transacciones abiertas a la
// vez: lo que `invariants.sql`, que corre en una sola sesión, no puede ejercitar. Lo
// que se prueba es que se serializan por la fila de la variante y que, sea cual sea la
// que llegue primero, la segunda ve a la primera y la base rechaza el estado incoherente.
//
// Superusuario a propósito: el interés es el bloqueo entre transacciones, no RLS (las
// funciones son SECURITY DEFINER y la visibilidad la prueba el invariante 238).
const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const PRODUCT_ID = "44444444-0000-0000-0000-00000000aaaa";

const WAIT_MS = 10_000;
const CHECK_SCRIPT = new URL("../../scripts/check-serials.mjs", import.meta.url);
const COHERENCE_QUERY = readFileSync(
  new URL("../../checks/serialized_units_variant_coherence.sql", import.meta.url),
  "utf8",
);

interface Settled {
  ok: boolean;
  error?: { code?: string; message: string };
}

describe("una unidad serializada y su variante se serializan por la fila de la variante (WP-B20, RN-SER-02, RN-RES-07)", () => {
  let db: TestDb;
  let a: Client;
  let b: Client;
  let pidB = 0;
  let pidA = 0;
  let seq = 0;

  // Una variante serializada propia, con un lote de unidades, para que ninguna prueba
  // dependa de lo que dejó otra.
  async function newVariant(isSerialized = true): Promise<{ variantId: string; lotId: string }> {
    seq += 1;
    const n = String(seq).padStart(4, "0");
    const variantId = `b2000000-0000-0000-0000-00000000${n}`;
    const lotId = `b2000000-0000-0000-0000-0000000a${n}`;
    await db.client.query(
      `INSERT INTO app.product_variants
         (id, tenant_id, product_id, sku, variant_type, uom, price_pyg, is_serialized)
       VALUES ($1, $2, $3, $4, 'unit', 'unit', 0, $5)`,
      [variantId, TENANT_ID, PRODUCT_ID, `B20-${n}`, isSerialized],
    );
    await db.client.query(
      `INSERT INTO app.inventory_lots
         (id, tenant_id, variant_id, qty_initial, uom, unit_cost_minor, currency,
          fx_rate_to_pyg, landed_cost_pyg, unit_landed_cost_pyg)
       VALUES ($1, $2, $3, 1, 'unit', 0, 'PYG', 1, 0, 0)`,
      [lotId, TENANT_ID, variantId],
    );
    return { variantId, lotId };
  }

  const insertUnit = (client: Client, variantId: string, lotId: string, serial: string) =>
    client.query(
      `INSERT INTO app.serialized_units (tenant_id, variant_id, lot_id, serial_number)
       VALUES ($1, $2, $3, $4)`,
      [TENANT_ID, variantId, lotId, serial],
    );

  const turnOff = (client: Client, variantId: string) =>
    client.query("UPDATE app.product_variants SET is_serialized = false WHERE id = $1", [
      variantId,
    ]);

  // Lanza la sentencia SIN esperarla y devuelve cómo terminó: un rechazo no revienta la
  // prueba por una promesa sin atender.
  function settle(promise: Promise<unknown>): Promise<Settled> {
    return promise.then(
      () => ({ ok: true }),
      (error: { code?: string; message: string }) => ({ ok: false, error }),
    );
  }

  // La conexión `pid` está esperando un bloqueo de fila. Sin esta espera, "todavía no
  // terminó" podría ser solo que no empezó.
  async function waitUntilBlocked(pid: number): Promise<void> {
    const deadline = Date.now() + WAIT_MS;
    for (;;) {
      const { rowCount } = await db.client.query(
        `SELECT 1 FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock'`,
        [pid],
      );
      if (rowCount === 1) return;
      if (Date.now() > deadline)
        throw new Error(`la conexión ${pid} no quedó esperando un bloqueo`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  async function unitsOf(variantId: string): Promise<number> {
    const { rows } = await db.client.query(
      "SELECT count(*)::int AS n FROM app.serialized_units WHERE variant_id = $1",
      [variantId],
    );
    return rows[0].n as number;
  }

  async function isSerializedNow(variantId: string): Promise<boolean> {
    const { rows } = await db.client.query(
      "SELECT is_serialized FROM app.product_variants WHERE id = $1",
      [variantId],
    );
    return rows[0].is_serialized as boolean;
  }

  beforeAll(async () => {
    db = await startTestDb();
    await runSmokeBusinessFlow(db.client);
    const uri = db.container.getConnectionUri();
    a = new Client({ connectionString: uri });
    b = new Client({ connectionString: uri });
    await a.connect();
    await b.connect();
    pidA = (await a.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    pidB = (await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
  }, 180_000);

  afterEach(async () => {
    await a.query("ROLLBACK").catch(() => undefined);
    await b.query("ROLLBACK").catch(() => undefined);
  });

  afterAll(async () => {
    await a?.end().catch(() => undefined);
    await b?.end().catch(() => undefined);
    await db?.stop();
  });

  it("si quien apaga is_serialized llega primero, el alta espera y al confirmarse se rechaza", async () => {
    const { variantId, lotId } = await newVariant();
    await a.query("BEGIN");
    await turnOff(a, variantId); // sin unidades: permitido, todavía sin confirmar
    await b.query("BEGIN");
    const alta = settle(insertUnit(b, variantId, lotId, "SN-B20-LOCK-1"));
    await waitUntilBlocked(pidB);
    await a.query("COMMIT");

    const result = await alta;
    expect(result.ok).toBe(false);
    expect(result.error?.message).toMatch(/no es serializada/);
    await b.query("ROLLBACK");
    expect(await unitsOf(variantId)).toBe(0);
  });

  it("si el alta llega primero, quien apaga is_serialized espera y al confirmarse se rechaza", async () => {
    const { variantId, lotId } = await newVariant();
    await b.query("BEGIN");
    await insertUnit(b, variantId, lotId, "SN-B20-LOCK-2"); // sin confirmar
    await a.query("BEGIN");
    const apagado = settle(turnOff(a, variantId));
    await waitUntilBlocked(pidA);
    await b.query("COMMIT");

    const result = await apagado;
    expect(result.ok).toBe(false);
    expect(result.error?.message).toMatch(/tiene unidades con número de serie registradas/);
    await a.query("ROLLBACK");
    expect(await isSerializedNow(variantId)).toBe(true);
    expect(await unitsOf(variantId)).toBe(1);
  });

  it("control positivo: si quien apaga se arrepiente (ROLLBACK), el alta que esperaba se acepta", async () => {
    const { variantId, lotId } = await newVariant();
    await a.query("BEGIN");
    await turnOff(a, variantId);
    await b.query("BEGIN");
    const alta = settle(insertUnit(b, variantId, lotId, "SN-B20-LOCK-3"));
    await waitUntilBlocked(pidB);
    await a.query("ROLLBACK");

    expect((await alta).ok).toBe(true);
    await b.query("COMMIT");
    expect(await unitsOf(variantId)).toBe(1);
    expect(await isSerializedNow(variantId)).toBe(true);
  });

  it("dos altas de unidades de la misma variante no se bloquean entre sí (FOR SHARE es compartido)", async () => {
    const { variantId, lotId } = await newVariant();
    await a.query("BEGIN");
    await insertUnit(a, variantId, lotId, "SN-B20-LOCK-4A");
    await b.query("BEGIN");
    // Si el trigger bloqueara en exclusiva, esta sentencia esperaría a `a` y la prueba
    // se colgaría hasta el tiempo máximo.
    await insertUnit(b, variantId, lotId, "SN-B20-LOCK-4B");
    await a.query("COMMIT");
    await b.query("COMMIT");
    expect(await unitsOf(variantId)).toBe(2);
  });

  it("con el orden de RN-RES-07 (variante, después lotes) no hay interbloqueo: el alta que llega durante el apagado espera la variante y se rechaza", async () => {
    const { variantId, lotId } = await newVariant();
    // `updateVariant` (WP-C08d): variante y lotes en FOR UPDATE, cuenta, apaga.
    await a.query("BEGIN");
    await a.query("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [variantId]);
    await a.query("SELECT id FROM app.inventory_lots WHERE variant_id = $1 FOR UPDATE", [
      variantId,
    ]);
    // El alta (lockVariantsThenLots): primero la variante, que espera a `a`.
    await b.query("BEGIN");
    const bloqueoDeB = settle(
      b.query("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [variantId]),
    );
    await waitUntilBlocked(pidB);
    await turnOff(a, variantId);
    await a.query("COMMIT");
    expect((await bloqueoDeB).ok).toBe(true);

    // `b` ya tiene la variante y ve el flag apagado: lo que sigue lo rechaza la base.
    await b.query("SELECT id FROM app.inventory_lots WHERE id = $1 FOR UPDATE", [lotId]);
    const alta = await settle(insertUnit(b, variantId, lotId, "SN-B20-LOCK-5"));
    expect(alta.ok).toBe(false);
    expect(alta.error?.message).toMatch(/no es serializada/);
    await b.query("ROLLBACK");
    expect(await unitsOf(variantId)).toBe(0);
  });

  it("el FOR SHARE del trigger no estorba a quien ya tiene la variante en FOR UPDATE (el camino de la API)", async () => {
    const { variantId, lotId } = await newVariant();
    await a.query("BEGIN");
    await a.query("SELECT id FROM app.product_variants WHERE id = $1 FOR UPDATE", [variantId]);
    await a.query("SELECT id FROM app.inventory_lots WHERE id = $1 FOR UPDATE", [lotId]);
    // Misma transacción: pedir FOR SHARE sobre una fila que ya tiene en FOR UPDATE no espera.
    await insertUnit(a, variantId, lotId, "SN-B20-LOCK-6");
    await a.query("COMMIT");
    expect(await unitsOf(variantId)).toBe(1);
  });
});

// La consulta que se corre antes del corte (WP-F02) para hallar lo que ya estaba cargado
// cuando llegó el invariante. Los triggers solo vigilan lo nuevo: para fabricar el estado
// incoherente se apagan un momento, como lo habría dejado una carga directa anterior.
describe("la consulta de coherencia encuentra lo ya incoherente (WP-B20, checks/serialized_units_variant_coherence.sql)", () => {
  let db: TestDb;

  async function incoherences(): Promise<Array<Record<string, unknown>>> {
    return (await db.client.query(COHERENCE_QUERY)).rows;
  }

  beforeAll(async () => {
    db = await startTestDb();
    await runSmokeBusinessFlow(db.client);
  }, 180_000);

  afterAll(async () => {
    await db?.stop();
  });

  it("sobre una base coherente devuelve cero filas", async () => {
    expect(await incoherences()).toEqual([]);
  });

  it("encuentra una variante apagada con unidades, con su cantidad y sus estados", async () => {
    await db.client.query(
      "ALTER TABLE app.serialized_units DISABLE TRIGGER trg_serial_unit_variant_flag",
    );
    try {
      await db.client.query(
        `INSERT INTO app.serialized_units (tenant_id, variant_id, serial_number, status)
         VALUES ($1, '55555555-0000-0000-0000-00000000a003', 'SN-B20-DRIFT-1', 'available'),
                ($1, '55555555-0000-0000-0000-00000000a003', 'SN-B20-DRIFT-2', 'sold')`,
        [TENANT_ID],
      );
    } finally {
      await db.client.query(
        "ALTER TABLE app.serialized_units ENABLE TRIGGER trg_serial_unit_variant_flag",
      );
    }

    expect(await incoherences()).toEqual([
      {
        problema: "variante_apagada_con_unidades",
        tenant_id: TENANT_ID,
        variant_id: "55555555-0000-0000-0000-00000000a003",
        sku: "SUP-ETIQ",
        unidades: 2,
        estados: "available, sold",
      },
    ]);
    await db.client.query(
      "DELETE FROM app.serialized_units WHERE serial_number LIKE 'SN-B20-DRIFT-%'",
    );
    expect(await incoherences()).toEqual([]);
  });

  // El script falla CERRADO: con un rol que no elude RLS (joda_api) la consulta vería solo
  // su tenant, o ninguno, y daría «OK» sin haber mirado nada.
  function runCheckScript(connectionString: string) {
    return spawnSync(process.execPath, [fileURLToPath(CHECK_SCRIPT)], {
      env: { ...process.env, DATABASE_URL: connectionString },
      encoding: "utf8",
    });
  }

  it("el script db:check:serials sale en 0 con el dueño y aborta con joda_api, que no ve todo (falla cerrado)", () => {
    const owner = new URL(db.container.getConnectionUri());
    const asOwner = runCheckScript(owner.toString());
    expect(asOwner.status).toBe(0);
    expect(asOwner.stdout).toMatch(/OK/);

    const api = new URL(owner.toString());
    api.username = "joda_api";
    api.password = "joda_api";
    const asApi = runCheckScript(api.toString());
    expect(asApi.status).not.toBe(0);
    expect(asApi.stderr).toMatch(/no es superusuario ni tiene BYPASSRLS/);
    expect(asApi.stdout).not.toMatch(/OK/);
  });

  it("las funciones de los triggers no son ejecutables por PUBLIC ni por joda_api (REVOKE de 0047)", async () => {
    const { rows } = await db.client.query(
      `SELECT p.proname,
              has_function_privilege('joda_api', p.oid, 'EXECUTE') AS joda_api,
              has_function_privilege('public', p.oid, 'EXECUTE')   AS public
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'app'
        WHERE p.proname IN ('assert_serial_unit_variant_serialized', 'guard_variant_serialized_unregistered')
        ORDER BY p.proname`,
    );
    expect(rows).toEqual([
      { proname: "assert_serial_unit_variant_serialized", joda_api: false, public: false },
      { proname: "guard_variant_serialized_unregistered", joda_api: false, public: false },
    ]);
  });
});

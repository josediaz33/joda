import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestDb, type TestDb } from "./testDb.js";

// RF-CAT-03 (docs/data-model.md §3.1) · el árbol de categorías lo cuida la base (WP-B19, 0051):
// sin ciclos, también cuando dos transacciones lo cierran entre las dos. El humo SQL
// (invariantes 255 a 260) prueba cada guarda en una sola conexión; acá, la concurrencia de verdad,
// con dos conexiones y el segundo movimiento esperando al primero.
const TENANT = "ca7e0000-0000-4000-a000-000000000001";

describe("RF-CAT-03 · categories sin ciclos aunque dos movimientos concurrentes los cierren", () => {
  let testDb: TestDb;
  let first: Client;
  let second: Client;

  let secondPid: number;

  const q = (text: string, values: unknown[] = []) => testDb.superuserClient.query(text, values);

  async function seedPair(a: string, b: string) {
    await q(
      "INSERT INTO app.categories (id, tenant_id, slug, name, path) VALUES ($1, $3, $4::citext, $4::text, $4::text), ($2, $3, $5::citext, $5::text, $5::text)",
      [a, b, TENANT, `s-${a.slice(-4)}`, `s-${b.slice(-4)}`],
    );
  }

  // Espera a que la segunda conexión esté bloqueada por un lock (no por un tiempo fijo).
  async function waitUntilSecondIsBlockedOnALock(): Promise<void> {
    for (let attempt = 0; attempt < 100; attempt++) {
      // Dentro de una transacción pg_stat_activity devuelve la foto del primer acceso.
      await q("SELECT pg_stat_clear_snapshot()");
      const blocked = await q(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid = $1 AND wait_event_type = 'Lock'",
        [secondPid],
      );
      if (blocked.rows[0].n > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("la segunda conexión nunca quedó esperando un bloqueo");
  }

  beforeAll(async () => {
    testDb = await startTestDb();
    await q(
      "INSERT INTO app.tenants (id, slug, legal_name, trade_name) VALUES ($1, 'cat-tree', 'JODA', 'JODA')",
      [TENANT],
    );
    first = new Client({ connectionString: testDb.connectionUri });
    second = new Client({ connectionString: testDb.connectionUri });
    await first.connect();
    await second.connect();
    secondPid = (await second.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
  }, 120_000);

  afterAll(async () => {
    await first?.end().catch(() => {});
    await second?.end().catch(() => {});
    await testDb?.stop();
  });

  it("el segundo movimiento espera al primero y, ya con el árbol movido, se rechaza", async () => {
    const a = "ca7e0000-0000-4000-a000-0000000000a1";
    const b = "ca7e0000-0000-4000-a000-0000000000b1";
    await seedPair(a, b);
    const pathA = `s-${a.slice(-4)}`;
    const pathB = `s-${b.slice(-4)}`;

    // Una carga por fuera de la API cambia el padre y recompone el path después, en la misma
    // transacción. Cada una comprueba contra el árbol que ve: sin el bloqueo del trigger, la
    // segunda no esperaría a la primera y no vería el cambio sin confirmar.
    await first.query("BEGIN");
    await second.query("BEGIN");
    await first.query("UPDATE app.categories SET parent_id = $2 WHERE id = $1", [a, b]);
    await first.query("UPDATE app.categories SET path = $2 WHERE id = $1", [
      a,
      `${pathB}/${pathA}`,
    ]);

    let secondSettled = false;
    const secondMove = second
      .query("UPDATE app.categories SET parent_id = $2 WHERE id = $1", [b, a])
      .then(
        () => ({ ok: true as const }),
        (error: { code?: string; message: string }) => ({ ok: false as const, error }),
      )
      .finally(() => {
        secondSettled = true;
      });

    await waitUntilSecondIsBlockedOnALock();
    expect(secondSettled).toBe(false);

    await first.query("COMMIT");
    const outcome = await secondMove;
    await second.query("ROLLBACK");

    expect(outcome).toMatchObject({
      ok: false,
      error: { code: "23514", message: expect.stringContaining("dentro de sí misma") },
    });

    const tree = await q("SELECT id, parent_id, path FROM app.categories WHERE id IN ($1, $2)", [
      a,
      b,
    ]);
    const byId = Object.fromEntries(tree.rows.map((row) => [row.id, row]));
    expect(byId[a]).toMatchObject({ parent_id: b, path: `${pathB}/${pathA}` });
    expect(byId[b]).toMatchObject({ parent_id: null, path: pathB });
  }, 30_000);

  it("dos movimientos que no se cruzan se aceptan los dos, uno detrás del otro", async () => {
    const x = "ca7e0000-0000-4000-a000-0000000000a2";
    const y = "ca7e0000-0000-4000-a000-0000000000b2";
    const z = "ca7e0000-0000-4000-a000-0000000000c2";
    await seedPair(x, y);
    await q(
      "INSERT INTO app.categories (id, tenant_id, slug, name, path) VALUES ($1, $2, 's-z2', 'z', 's-z2')",
      [z, TENANT],
    );

    await first.query("BEGIN");
    await second.query("BEGIN");
    await first.query("UPDATE app.categories SET parent_id = $2, path = $3 WHERE id = $1", [
      x,
      z,
      `s-z2/s-${x.slice(-4)}`,
    ]);
    const secondMove = second.query(
      "UPDATE app.categories SET parent_id = $2, path = $3 WHERE id = $1",
      [y, z, `s-z2/s-${y.slice(-4)}`],
    );
    await waitUntilSecondIsBlockedOnALock();
    await first.query("COMMIT");
    await secondMove;
    await second.query("COMMIT");

    const moved = await q("SELECT count(*)::int AS n FROM app.categories WHERE parent_id = $1", [
      z,
    ]);
    expect(moved.rows[0].n).toBe(2);
  }, 30_000);

  it("un UPDATE que repite el mismo parent_id no toma el bloqueo del árbol", async () => {
    const parent = "ca7e0000-0000-4000-a000-0000000000a3";
    const child = "ca7e0000-0000-4000-a000-0000000000b3";
    await q(
      "INSERT INTO app.categories (id, tenant_id, slug, name, path) VALUES ($1, $2, 's-p3', 'p', 's-p3')",
      [parent, TENANT],
    );
    await q(
      "INSERT INTO app.categories (id, tenant_id, parent_id, slug, name, path) VALUES ($1, $2, $3, 's-c3', 'c', 's-p3/s-c3')",
      [child, TENANT, parent],
    );

    // La primera conexión tiene el bloqueo del tenant (como lo toma quien carga por fuera de la API).
    await first.query("BEGIN");
    await first.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('app.categories:' || $1::text, 0))",
      [TENANT],
    );
    // El UPDATE del subárbol de moveCategorySubtree escribe parent_id en todas las filas: si no
    // cortocircuitara cuando no cambia, cada una esperaría acá.
    const repeated = second
      .query("UPDATE app.categories SET parent_id = $2 WHERE id = $1", [child, parent])
      .then(() => "listo");
    const outcome = await Promise.race([
      repeated,
      new Promise((resolve) => setTimeout(() => resolve("bloqueado"), 3_000)),
    ]);
    await first.query("ROLLBACK");
    await repeated.catch(() => undefined);

    expect(outcome).toBe("listo");
  }, 30_000);
});

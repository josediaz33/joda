import type { PrismaClient } from "@joda/db";
import type { Client } from "pg";

// Auxiliares de las pruebas de concurrencia de apps/api (WP-M15). Antes cada
// archivo de integración tenía su copia, con distinto número de intentos y
// algunas contando cualquier backend en `Lock`. Acá se cuentan solo los de
// `joda_api` (el rol con el que corre la API bajo prueba): un bloqueo del
// superusuario de la prueba no es la petición que se espera ver detenida.

// Unos 4 s de sondeo (160 × 25 ms): a propósito MENOS que el `testTimeout` por defecto de
// vitest (5 s), para que una espera que nunca llega falle con el mensaje de abajo y no con un
// «Test timed out» que no dice qué faltó. Si se sube, hay que subir también el límite de las
// pruebas que lo usan.
const POLL_ATTEMPTS = 160;
const POLL_INTERVAL_MS = 25;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface WaitForBlockedOptions {
  /** Cuántas conexiones tienen que estar esperando. Por defecto, una. */
  count?: number;
  /** Mirar solo esta conexión, sea del rol que sea, en vez de las de `joda_api`. */
  pid?: number;
}

/**
 * Espera, mirando `pg_stat_activity`, a que haya `count` conexiones de
 * `joda_api` detenidas en un bloqueo (o la conexión `pid`, si se da). Sin esta
 * espera, comprobar «todavía no terminó» daría falso verde en una máquina lenta.
 * Si no ocurre en unos 4 s (antes del límite de 5 s de la prueba), falla con un mensaje claro.
 */
export async function waitForBlockedBackends(
  client: Client,
  { count = 1, pid }: WaitForBlockedOptions = {},
): Promise<void> {
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt++) {
    // Dentro de una transacción, pg_stat_activity devuelve la foto del primer
    // acceso (stats_fetch_consistency = cache): sin descartarla nunca se ve el cambio.
    await client.query("SELECT pg_stat_clear_snapshot()");
    const blocked = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE wait_event_type = 'Lock'
         AND CASE WHEN $1::int IS NULL THEN usename = 'joda_api' ELSE pid = $1::int END`,
      [pid ?? null],
    );
    if (blocked.rows[0]!.n >= count) return;
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`nunca hubo ${count} conexión(es) esperando un bloqueo`);
}

/**
 * Fuerza para `joda_api` el recorrido del heap (sin índice) y lo devuelve a su
 * estado. Bajo RLS el plan normal recorre el índice de la clave primaria y ya
 * entrega las filas ordenadas por `id`, así que sin esto un `ORDER BY` de
 * menos no se nota. `ALTER ROLE ... SET` solo vale para conexiones nuevas: hay
 * que reconectar el pool, al entrar y al salir.
 */
export async function withHeapPlansForApiRole(
  superuser: Client,
  db: PrismaClient,
  body: () => Promise<void>,
): Promise<void> {
  const settings = ["enable_indexscan", "enable_bitmapscan", "enable_indexonlyscan"];
  try {
    for (const setting of settings)
      await superuser.query(`ALTER ROLE joda_api SET ${setting} = off`);
    await db.$disconnect();
    await body();
  } finally {
    for (const setting of settings) await superuser.query(`ALTER ROLE joda_api RESET ${setting}`);
    await db.$disconnect();
  }
}

/**
 * Retiene una fila con `FOR NO KEY UPDATE` desde la conexión del superusuario,
 * espera a que la petición quede detenida en un bloqueo, la suelta y devuelve
 * el status con el que terminó la petición. Es `NO KEY UPDATE` y no `UPDATE` a
 * propósito: el `INSERT` de un movimiento toma `FOR KEY SHARE` sobre el lote
 * por la FK, y `FOR UPDATE` lo haría esperar ahí aunque la petición no hubiera
 * tomado su propio bloqueo. Con `NO KEY UPDATE` la FK no espera, así que solo
 * una petición que bloquea la fila antes de leer queda detenida. Dos peticiones
 * simultáneas no alcanzan como prueba: se ordenan solas.
 */
export async function requestWaitsForRowLock(
  superuser: Client,
  table: "inventory_lots" | "product_variants",
  id: string,
  request: () => Promise<{ statusCode: number }>,
): Promise<number> {
  await superuser.query("BEGIN");
  let released = false;
  try {
    await superuser.query(`SELECT id FROM app.${table} WHERE id = $1 FOR NO KEY UPDATE`, [id]);
    let settled = false;
    const pending = request().then((response) => {
      settled = true;
      return response;
    });
    await waitForBlockedBackends(superuser);
    if (settled) throw new Error("la petición terminó sin esperar el bloqueo de la fila");
    await superuser.query("COMMIT");
    released = true;
    return (await pending).statusCode;
  } finally {
    if (!released) await superuser.query("ROLLBACK");
  }
}

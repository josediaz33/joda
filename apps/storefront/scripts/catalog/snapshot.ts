// Lectura del snapshot del v2. El archivo contiene clientes, costos y
// proveedores: se lee desde donde esté, NUNCA se copia al repo, y de él solo
// se extraen las tablas que el catálogo necesita (de las ventas, solo lo que ordena).
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Último recurso: la copia local de José (fuera del repo). */
export function defaultSnapshotPath(): string {
  return join(homedir(), "Desktop", "joda-datos", "snapshot-20261217.json");
}

/** `--snapshot <ruta>`/`--snapshot=<ruta>`, luego `LEGACY_SNAPSHOT_PATH`, luego la ruta local. */
export function resolveSnapshotPath(
  args: readonly string[],
  env: Record<string, string | undefined>,
): string {
  const index = args.findIndex((arg) => arg === "--snapshot" || arg.startsWith("--snapshot="));
  if (index >= 0) {
    const arg = args[index] as string;
    const value = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : args[index + 1];
    if (!value) throw new Error("Falta la ruta después de --snapshot.");
    return value;
  }
  return env.LEGACY_SNAPSHOT_PATH?.trim() || defaultSnapshotPath();
}

export type SnapshotImage = { id: string; bytes: Buffer };

export type LoadedSnapshot = {
  products: unknown[];
  images: Map<string, Buffer>;
  /** Solo `saleId`, `productId`, `type` y `quantity`: ni precios, ni costos, ni clientes. */
  saleItems: unknown[];
  /** Solo el `id` de cada venta vigente. */
  sales: unknown[];
};

/** Copia solo los campos indicados de cada fila: el resto no sale de esta función. */
function pick(rows: unknown, keys: readonly string[]): Record<string, unknown>[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) =>
    row && typeof row === "object"
      ? [Object.fromEntries(keys.map((key) => [key, (row as Record<string, unknown>)[key]]))]
      : [],
  );
}

/** Extrae lo necesario de un snapshot ya parseado y valida su forma mínima. */
export function extractSnapshot(parsed: unknown): LoadedSnapshot {
  const tables = (parsed as { tables?: Record<string, unknown> } | null)?.tables;
  if (!tables || !Array.isArray(tables.products)) {
    throw new Error("El archivo no parece un snapshot del v2: falta tables.products.");
  }
  const images = new Map<string, Buffer>();
  for (const raw of Array.isArray(tables.images) ? tables.images : []) {
    const image = raw as { id?: unknown; blob?: { base64?: unknown } } | null;
    if (typeof image?.id === "string" && typeof image.blob?.base64 === "string") {
      images.set(image.id, Buffer.from(image.blob.base64, "base64"));
    }
  }
  return {
    products: tables.products,
    images,
    saleItems: pick(tables.saleItems, ["saleId", "productId", "type", "quantity"]),
    sales: pick(tables.sales, ["id"]),
  };
}

export async function loadSnapshot(path: string): Promise<LoadedSnapshot> {
  return extractSnapshot(JSON.parse(await readFile(path, "utf8")));
}

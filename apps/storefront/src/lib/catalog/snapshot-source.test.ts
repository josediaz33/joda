import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SnapshotSource } from "./snapshot-source";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "joda-s01-src-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("WP-S01 · SnapshotSource implementa CatalogSource con lo generado", () => {
  it("lee productos y categorías de catalog.json", async () => {
    const file = join(dir, "catalog.json");
    await writeFile(
      file,
      JSON.stringify({
        categories: [{ id: "masculino", name: "Masculino", group: "gender" }],
        products: [],
      }),
    );
    const source = new SnapshotSource(file, false);
    expect(await source.listProducts()).toEqual([]);
    expect((await source.listCategories()).map((c) => c.id)).toEqual(["masculino"]);
  });

  it("sin el archivo devuelve un catálogo vacío para que el build de CI funcione", async () => {
    const source = new SnapshotSource(join(dir, "no-existe.json"), false);
    expect(await source.listProducts()).toEqual([]);
  });

  it("con CATALOG_REQUIRED, la falta del archivo corta el build", async () => {
    const source = new SnapshotSource(join(dir, "no-existe.json"), true);
    await expect(source.listProducts()).rejects.toThrow(/storefront:catalog/);
  });

  it("con CATALOG_REQUIRED, un catálogo de muestra (CI) no se publica", async () => {
    const file = join(dir, "catalog.json");
    await writeFile(
      file,
      JSON.stringify({ categories: [], products: [{ id: "muestra-perfume-01" }] }),
    );
    await expect(new SnapshotSource(file, true).listProducts()).rejects.toThrow(/muestra/);
    expect(await new SnapshotSource(file, false).listProducts()).toHaveLength(1);
  });

  it("el build de publicación (STOREFRONT_ENFORCE_BUSINESS=1) exige el catálogo real aunque no esté CATALOG_REQUIRED", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STOREFRONT_ENFORCE_BUSINESS", "1");
    vi.stubEnv("CATALOG_REQUIRED", "");
    try {
      const file = join(dir, "catalog.json");
      await writeFile(
        file,
        JSON.stringify({ categories: [], products: [{ id: "muestra-reloj-01" }] }),
      );
      await expect(new SnapshotSource(file).listProducts()).rejects.toThrow(/muestra/);
      await expect(new SnapshotSource(join(dir, "no-existe.json")).listProducts()).rejects.toThrow(
        /storefront:catalog/,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("sin la variable de publicación el catálogo de muestra sigue sirviendo para el CI", async () => {
    vi.stubEnv("CATALOG_REQUIRED", "");
    try {
      const file = join(dir, "catalog.json");
      await writeFile(file, JSON.stringify({ categories: [], products: [{ id: "muestra-x" }] }));
      expect(await new SnapshotSource(file).listProducts()).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("un JSON corrupto nunca se toma por «catálogo vacío»", async () => {
    const file = join(dir, "catalog.json");
    await writeFile(file, "{no es json");
    await expect(new SnapshotSource(file, false).listProducts()).rejects.toThrow();
  });
});

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CatalogSource } from "./source";
import type { Catalog, Category, Product } from "./types";

const EMPTY: Catalog = { categories: [], products: [] };

/**
 * Lee `.generated/catalog.json` (lo escribe `pnpm storefront:catalog`; fuera de
 * git). Solo corre en el build del export estático (componentes de servidor):
 * el archivo no llega al navegador, solo lo que las páginas renderizan de él.
 *
 * Sin el archivo la tienda se construye vacía («Estamos preparando la
 * colección»), para que `next build` funcione en CI. La publicación exige el
 * catálogo: con `CATALOG_REQUIRED=1` su ausencia corta el build.
 */
export class SnapshotSource implements CatalogSource {
  private catalog: Promise<Catalog> | undefined;

  constructor(
    private readonly file = join(process.cwd(), ".generated", "catalog.json"),
    private readonly required = process.env.CATALOG_REQUIRED === "1",
  ) {}

  private load(): Promise<Catalog> {
    this.catalog ??= readFile(this.file, "utf8").then(
      (json) => JSON.parse(json) as Catalog,
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT" || this.required) {
          throw new Error(
            `No se pudo leer el catálogo generado (${this.file}). Corré \`pnpm storefront:catalog\`.`,
            { cause: error },
          );
        }
        return EMPTY;
      },
    );
    return this.catalog;
  }

  async listProducts(): Promise<Product[]> {
    return (await this.load()).products;
  }

  async listCategories(): Promise<Category[]> {
    return (await this.load()).categories;
  }
}

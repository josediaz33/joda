import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isEnforced } from "../../config/enforce";
import type { CatalogSource } from "./source";
import type { BestSellers, Catalog, Product } from "./types";

/** Prefijo de los ids del catálogo sintético de muestra (`scripts/sample/`): jamás se publica. */
export const SAMPLE_ID_PREFIX = "muestra-";

const NO_BEST_SELLERS: BestSellers = { perfumes: [], decants: [], watches: [] };
const EMPTY: Catalog = { products: [], bestSellers: NO_BEST_SELLERS };

/**
 * Lee `.generated/catalog.json` (lo escribe `pnpm storefront:catalog`; fuera de
 * git). Solo corre en el build del export estático (componentes de servidor):
 * el archivo no llega al navegador, solo lo que las páginas renderizan de él.
 *
 * Sin el archivo la tienda se construye vacía («Estamos preparando la
 * colección»), para que `next build` funcione en CI. La publicación exige el
 * catálogo: con `CATALOG_REQUIRED=1` o con el build de publicación (`STOREFRONT_ENFORCE_BUSINESS=1`) su ausencia, o que sea el de muestra, corta el build.
 */
export class SnapshotSource implements CatalogSource {
  private catalog: Promise<Catalog> | undefined;

  constructor(
    private readonly file = join(process.cwd(), ".generated", "catalog.json"),
    // La publicación (STOREFRONT_ENFORCE_BUSINESS) implica el catálogo real: sin él o con el de muestra, corta.
    private readonly required = process.env.CATALOG_REQUIRED === "1" || isEnforced(process.env),
  ) {}

  private load(): Promise<Catalog> {
    this.catalog ??= readFile(this.file, "utf8").then(
      (json) => {
        const catalog = JSON.parse(json) as Catalog;
        if (this.required && catalog.products.some((p) => p.id.startsWith(SAMPLE_ID_PREFIX))) {
          throw new Error(
            "El catálogo generado es el de muestra (CI): no se publica. Corré `pnpm storefront:catalog` con el snapshot real.",
          );
        }
        return catalog;
      },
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

  async listBestSellers(): Promise<BestSellers> {
    // Un catálogo generado antes de WP-S11 no lo trae: la sección no se muestra.
    return (await this.load()).bestSellers ?? NO_BEST_SELLERS;
  }
}

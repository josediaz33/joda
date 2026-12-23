// El índice y el motor se piden juntos la primera vez que se enfoca el buscador (WP-S13).
import type { Product } from "@/lib/catalog/types";
import { SEARCH_INDEX_PATH, parseSearchIndex } from "./index-data";

export type SearchData = {
  products: Product[];
  suggested: Product[];
  search: (query: string) => Product[];
};

let cached: Promise<SearchData> | null = null;

async function fetchSearch(): Promise<SearchData> {
  const [response, { createEngine }] = await Promise.all([
    fetch(SEARCH_INDEX_PATH),
    import("./engine"),
  ]);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const index = parseSearchIndex(await response.json());
  if (!index) throw new Error("Índice de búsqueda inválido");
  const bySlug = new Map(index.products.map((product) => [product.slug, product]));
  return {
    products: index.products,
    suggested: index.suggested.flatMap((slug) => bySlug.get(slug) ?? []),
    search: createEngine(index.products),
  };
}

/** Un solo pedido por visita; si falla, el próximo foco lo reintenta. */
export function loadSearch(): Promise<SearchData> {
  cached ??= fetchSearch().catch((error: unknown) => {
    cached = null;
    throw error;
  });
  return cached;
}

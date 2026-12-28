// Motor del buscador (WP-S13): MiniSearch sobre el índice público, en el navegador. Ignora tildes y
// mayúsculas, busca por el comienzo de cada palabra y tolera errores de tipeo. Nada de lo escrito
// sale del navegador ni se guarda. Este módulo se carga en diferido (arrastra MiniSearch).
import MiniSearch from "minisearch";
import { GENDER_LABEL, SEGMENT_LABEL, normalizeText, searchText } from "@/lib/catalog/filters";
import type { Product } from "@/lib/catalog/types";

const key = (product: Product) => `${product.kind}:${product.slug}`;

function words(product: Product): string {
  if (product.kind === "watch") return searchText(product);
  const gender = product.gender ? GENDER_LABEL[product.gender] : "";
  const segment = product.segment ? SEGMENT_LABEL[product.segment] : "";
  return `${searchText(product)} ${gender} ${segment}`;
}

/** «9pm» también se encuentra escribiendo «9 pm». */
function indexTerm(term: string): string | string[] | null {
  const normalized = normalizeText(term);
  const parts = normalized.match(/\d+|[a-z]+/g) ?? [];
  return parts.length > 1 ? [normalized, ...parts] : normalized || null;
}

/** Devuelve los productos que responden a la consulta, del más al menos relevante. */
export function createEngine(products: readonly Product[]): (query: string) => Product[] {
  const byKey = new Map(products.map((product) => [key(product), product]));
  const index = new MiniSearch<Product>({
    fields: ["name", "brand", "words"],
    extractField: (product, field) =>
      field === "id"
        ? key(product)
        : field === "words"
          ? words(product)
          : product[field as "name" | "brand"],
    processTerm: indexTerm,
    searchOptions: {
      processTerm: (term) => normalizeText(term) || null,
      prefix: true,
      // Con menos de 4 letras o con números («100ml»), un error tolerado trae cualquier cosa.
      fuzzy: (term) => (term.length > 3 && !/\d/.test(term) ? 0.2 : false),
      combineWith: "AND",
      boost: { name: 3, brand: 2 },
    },
  });
  index.addAll([...byKey.values()]);
  return (query) =>
    index.search(query).flatMap((result) => {
      const product = byKey.get(result.id as string);
      return product ? [product] : [];
    });
}

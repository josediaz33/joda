import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "../../api";

/** La clave del catálogo que se ofrece al vender: invalidarla relee los precios (WP-E08d, WP-E16). */
export const SALE_CATALOG_KEY = ["sale-new-products"] as const;

/** El catálogo por páginas, compartido por «Nuevo pedido» y «Venta rápida». */
export function useSaleCatalog() {
  return useInfiniteQuery({
    queryKey: SALE_CATALOG_KEY,
    queryFn: ({ pageParam }) => api.listProducts({ limit: 100, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
}

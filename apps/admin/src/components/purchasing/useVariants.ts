import { useQueries } from "@tanstack/react-query";
import { api } from "../../api";
import { useSession } from "../../session";

type AdminVariant = Awaited<ReturnType<typeof api.variantById>>;

/**
 * Las variantes de las líneas de una compra, para mostrar su SKU (y, a quien contabiliza, el precio de
 * venta vigente con el que se proyecta el margen). Solo con `catalog.product:read`; sin él, el mapa
 * queda vacío y la pantalla muestra una referencia corta.
 */
export function useVariants(variantIds: readonly string[]): ReadonlyMap<string, AdminVariant> {
  const session = useSession();
  const canSeeCatalog = session.data?.permissions.includes("catalog.product:read") === true;
  const unique = [...new Set(variantIds)];
  const results = useQueries({
    queries: unique.map((variantId) => ({
      queryKey: ["purchasing-variant", variantId],
      queryFn: () => api.variantById(variantId),
      enabled: canSeeCatalog,
      retry: false,
      staleTime: 5 * 60_000,
    })),
  });
  return new Map(
    results.flatMap((query) => (query.data ? [[query.data.id, query.data] as const] : [])),
  );
}

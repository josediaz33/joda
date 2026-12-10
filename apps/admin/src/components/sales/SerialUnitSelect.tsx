import { useInfiniteQuery } from "@tanstack/react-query";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../../api";
import { saleReadErrorMessage } from "./salesErrors";
import { calendarDateOrDash } from "./salesView";

/** Unidades vendibles por página: una variante rara vez tiene más, y si tiene se cargan las siguientes. */
const SERIAL_PAGE_SIZE = 200;

// RN-VTA-04, WP-E08c. La unidad de un reloj serializado se elige de la lista de unidades vendibles
// (`sales.serial.available`: sin lote ni costo), nunca pegando un identificador. La usan «Nuevo
// pedido» y «Venta rápida».
export function SerialUnitSelect({
  variantId,
  id,
  label,
  loadMoreLabel,
  value,
  error,
  className,
  excludedIds = [],
  onChange,
}: {
  variantId: string;
  id: string;
  label: string;
  loadMoreLabel: string;
  value: string;
  error?: string;
  className: string;
  /** Unidades ya elegidas en otras líneas: una unidad no se vende dos veces. */
  excludedIds?: readonly string[];
  onChange: (serialUnitId: string) => void;
}) {
  // Las unidades vendibles, por páginas: si hay más, el botón pide la siguiente.
  const serials = useInfiniteQuery({
    queryKey: ["sale-new-serials", variantId],
    queryFn: ({ pageParam }) =>
      api.listAvailableSerialUnits({
        variantId,
        limit: SERIAL_PAGE_SIZE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
  const units = (serials.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (unit) => !excludedIds.includes(unit.id),
  );

  return (
    <div>
      <label htmlFor={id} className="mb-1 block">
        {label}
      </label>
      <select
        id={id}
        className={className}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">
          {serials.isPending
            ? "Cargando unidades…"
            : units.length === 0
              ? "No hay unidades disponibles"
              : "Elegí una unidad disponible"}
        </option>
        {units.map((unit) => (
          <option key={unit.id} value={unit.id}>
            {unit.warrantyUntil
              ? `${unit.serialNumber} · garantía hasta el ${calendarDateOrDash(unit.warrantyUntil)}`
              : unit.serialNumber}
          </option>
        ))}
      </select>
      {serials.hasNextPage && (
        <Button
          className="mt-2"
          type="button"
          variant="outline"
          size="sm"
          disabled={serials.isFetchingNextPage}
          onClick={() => void serials.fetchNextPage()}
        >
          {serials.isFetchingNextPage ? "Cargando…" : loadMoreLabel}
        </Button>
      )}
      {serials.isError && (
        <p role="alert" className="mt-1 text-sm text-error">
          {saleReadErrorMessage(serials.error, "las unidades disponibles")}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}

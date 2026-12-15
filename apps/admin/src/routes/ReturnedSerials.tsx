import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminReturnedSerializedUnit } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { inventoryReadErrorMessage } from "../components/inventory/inventoryErrors";
import { dateOrDash } from "../components/inventory/inventoryView";
import { ReleaseSerialDialog } from "../components/inventory/ReleaseSerialDialog";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { TOUCH_LINK } from "../components/layout/touch";
import { useSession } from "../session";

const QUERY_KEY = ["returned-serials"] as const;

function lotText(unit: AdminReturnedSerializedUnit): string {
  if (unit.lotCode) return unit.lotCode;
  return unit.lotId ? `#${unit.lotId.slice(0, 8)}` : "—";
}

// Inspección de relojes devueltos (WP-E08b, caso borde 14, RN-SER-05). Anular una venta deja el reloj
// en `returned`: no se vende hasta que quien inspecciona lo libera a su destino con el motivo. La
// lista es global (`inventory.serial.returned`) y la ve quien puede liberar (`inventory.stock:adjust`).
// Nada de costos: la API no los trae. El pedido anulado se enlaza solo con `sales.order:read`.
export default function ReturnedSerials() {
  const queryClient = useQueryClient();
  const session = useSession();
  const canReadOrders = session.data?.permissions.includes("sales.order:read") ?? false;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [inspecting, setInspecting] = useState<AdminReturnedSerializedUnit | null>(null);

  const units = useInfiniteQuery({
    queryKey: QUERY_KEY,
    queryFn: ({ pageParam }) => api.listReturnedSerials({ limit: 50, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
  const items = units.data?.pages.flatMap((page) => page.items) ?? [];
  const refresh = () => void queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <p className="text-sm">
        <Link to="/inventario" className={TOUCH_LINK}>
          Inventario
        </Link>
      </p>
      <h1 ref={headingRef} tabIndex={-1} className="mt-2 font-display text-heading-lg outline-none">
        Relojes devueltos
      </h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        Relojes que volvieron por la anulación de una venta. No cuentan como disponibles hasta que
        alguien los inspecciona y decide su destino: vuelven a la venta, o quedan en cuarentena,
        dañados o reacondicionados.
      </p>

      <section aria-labelledby="returned-title" className="mt-6">
        <h2 id="returned-title" className="sr-only">
          Relojes pendientes de inspección
        </h2>
        {units.isPending && <p className="text-text-secondary">Cargando relojes…</p>}
        {units.isError && (
          <div>
            <p role="alert" className="text-error">
              {inventoryReadErrorMessage(units.error, "los relojes devueltos")}
            </p>
            <Button className="mt-3" variant="outline" onClick={() => void units.refetch()}>
              Reintentar
            </Button>
          </div>
        )}
        {units.data && items.length === 0 && (
          <p className="text-text-secondary">No hay relojes devueltos pendientes de inspección.</p>
        )}
        {items.length > 0 && (
          <div className="md:overflow-x-auto">
            <CardTable>
              <caption className="sr-only">Relojes pendientes de inspección</caption>
              <CardTableHead>
                <CardTableColumn>Serie</CardTableColumn>
                <CardTableColumn>Reloj</CardTableColumn>
                <CardTableColumn>Lote</CardTableColumn>
                <CardTableColumn>Pedido anulado</CardTableColumn>
                <CardTableColumn>Devuelto el</CardTableColumn>
                <CardTableColumn>Acciones</CardTableColumn>
              </CardTableHead>
              <CardTableBody>
                {items.map((unit) => (
                  <CardTableRow key={unit.id}>
                    <CardTableCell rowHeader>{unit.serialNumber}</CardTableCell>
                    <CardTableCell label="Reloj">
                      {unit.productName} · {unit.sku}
                    </CardTableCell>
                    <CardTableCell label="Lote">
                      {unit.lotId ? (
                        <Link to={`/inventario/lotes/${unit.lotId}`} className={TOUCH_LINK}>
                          {lotText(unit)}
                        </Link>
                      ) : (
                        lotText(unit)
                      )}
                    </CardTableCell>
                    <CardTableCell label="Pedido anulado">
                      {unit.returnedOrderCode === null ? (
                        "—"
                      ) : canReadOrders && unit.returnedOrderId ? (
                        <Link to={`/ventas/${unit.returnedOrderId}`} className={TOUCH_LINK}>
                          {unit.returnedOrderCode}
                        </Link>
                      ) : (
                        unit.returnedOrderCode
                      )}
                    </CardTableCell>
                    <CardTableCell label="Devuelto el">{dateOrDash(unit.returnedAt)}</CardTableCell>
                    <CardTableCell>
                      <Button
                        type="button"
                        size="sm"
                        className="max-md:w-full"
                        aria-label={`Inspeccionar ${unit.serialNumber}`}
                        onClick={() => setInspecting(unit)}
                      >
                        Inspeccionar
                      </Button>
                    </CardTableCell>
                  </CardTableRow>
                ))}
              </CardTableBody>
            </CardTable>
          </div>
        )}
        {units.hasNextPage && (
          <Button
            className="mt-4"
            variant="outline"
            disabled={units.isFetchingNextPage}
            onClick={() => void units.fetchNextPage()}
          >
            {units.isFetchingNextPage ? "Cargando…" : "Cargar más relojes"}
          </Button>
        )}
      </section>

      {inspecting && (
        <ReleaseSerialDialog
          unit={inspecting}
          onClose={() => setInspecting(null)}
          onReleased={refresh}
          onStale={refresh}
          onCloseFocus={() => headingRef.current?.focus()}
        />
      )}
    </main>
  );
}

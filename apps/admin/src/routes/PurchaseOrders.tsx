import { useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { PurchaseOrderDto } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { useSession } from "../session";
import { purchasingReadErrorMessage } from "../components/purchasing/purchasingErrors";
import { PO_STATUS_LABEL } from "../components/purchasing/purchasingView";
import { dateOrDash } from "../components/sales/salesView";

const selectClass =
  "rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus";

type PoStatus = PurchaseOrderDto["status"];
const STATUS_OPTIONS = Object.entries(PO_STATUS_LABEL) as Array<[PoStatus, string]>;

// RF-MKT-01…03, WP-E09. Las órdenes de compra: se filtran por estado y se abre una para moverla por
// la máquina de estados y ver sus recepciones. Exige `market.purchase_order:read` (trae precios de
// proveedor). El nombre del proveedor sale de `market.supplier.list` si la sesión puede leerlo.
export default function PurchaseOrders() {
  const session = useSession();
  const canReadSuppliers = session.data?.permissions.includes("market.supplier:read") === true;
  const [status, setStatus] = useState<PoStatus | "">("");
  const orders = useInfiniteQuery({
    queryKey: ["purchase-orders", status],
    queryFn: ({ pageParam }) =>
      api.listPurchaseOrders({ limit: 50, ...(status ? { status } : {}), cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
  const suppliers = useQuery({
    queryKey: ["suppliers"],
    queryFn: () => api.listSuppliers(),
    enabled: canReadSuppliers,
    retry: false,
  });
  const supplierName = new Map(suppliers.data?.items.map((s) => [s.id, s.name]) ?? []);
  const items = orders.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="font-display text-heading-lg">Compras</h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        Órdenes de compra a proveedores: se arman en borrador, se aprueban, se envían y se reciben
        en una o varias recepciones. Una orden nueva nace de un escenario de sourcing.
      </p>

      <div className="mt-8">
        <label htmlFor="po-status" className="mb-1 block font-semibold">
          Estado
        </label>
        <select
          id="po-status"
          className={selectClass}
          value={status}
          onChange={(event) => setStatus(event.target.value as PoStatus | "")}
        >
          <option value="">Todos</option>
          {STATUS_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <section aria-labelledby="po-list-title" className="mt-6">
        <h2 id="po-list-title" className="sr-only">
          Órdenes
        </h2>
        {orders.isPending && <p className="text-text-secondary">Cargando órdenes…</p>}
        {orders.isError && (
          <div>
            <p role="alert" className="text-error">
              {purchasingReadErrorMessage(orders.error, "las órdenes de compra")}
            </p>
            <Button className="mt-3" variant="outline" onClick={() => void orders.refetch()}>
              Reintentar
            </Button>
          </div>
        )}
        {orders.data && items.length === 0 && (
          <p className="text-text-secondary">No hay órdenes con este filtro.</p>
        )}
        {items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Órdenes de compra</caption>
              <thead>
                <tr className="border-b border-border-strong">
                  <th scope="col" className="py-2 pr-4">
                    Orden
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Estado
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Proveedor
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Moneda
                  </th>
                  <th scope="col" className="py-2">
                    Creada
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((order) => (
                  <tr key={order.id} className="border-b border-border-subtle">
                    <th scope="row" className="py-2 pr-4 font-semibold">
                      <Link to={`/compras/${order.id}`} className="underline">
                        {order.code}
                      </Link>
                    </th>
                    <td className="py-2 pr-4">{PO_STATUS_LABEL[order.status]}</td>
                    <td className="py-2 pr-4">{supplierName.get(order.supplierId) ?? "—"}</td>
                    <td className="py-2 pr-4">{order.currency}</td>
                    <td className="py-2">{dateOrDash(order.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {orders.hasNextPage && (
          <Button
            className="mt-4"
            type="button"
            variant="outline"
            disabled={orders.isFetchingNextPage}
            onClick={() => void orders.fetchNextPage()}
          >
            {orders.isFetchingNextPage ? "Cargando…" : "Cargar más órdenes"}
          </Button>
        )}
      </section>
    </main>
  );
}

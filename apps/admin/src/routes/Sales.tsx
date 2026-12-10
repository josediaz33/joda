import { Link, useSearchParams } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { Can } from "../Can";
import { saleReadErrorMessage } from "../components/sales/salesErrors";
import { customerText, dateOrDash, pygOrDash, STATUS_LABEL } from "../components/sales/salesView";

const selectClass =
  "rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus";

const STATUS_OPTIONS = Object.entries(STATUS_LABEL) as Array<[keyof typeof STATUS_LABEL, string]>;

// RF-VTA-01…03, WP-E08. La lista de pedidos del mostrador: se filtra por estado y se abre uno para
// reservar, cobrar, registrar señas o anular. Ver pedidos exige `sales.order:read`; crear, `sales.order:write`.
// La lista no muestra el costo de lo vendido (WP-B11g): la API no lo trae.
export default function Sales() {
  // El filtro vive en la URL: el inicio enlaza a los que esperan el pago (WP-E15).
  const [params, setParams] = useSearchParams();
  const status = STATUS_OPTIONS.find(([value]) => value === params.get("estado"))?.[0] ?? "";
  const orders = useInfiniteQuery({
    queryKey: ["sale-orders", status],
    queryFn: ({ pageParam }) =>
      api.listSaleOrders({ limit: 50, ...(status ? { status } : {}), cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
  const items = orders.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-heading-lg">Ventas</h1>
          <p className="mt-2 max-w-2xl text-text-secondary">
            Pedidos del mostrador: se arman en borrador, se reservan al esperar el pago y se cobran
            para descontar el inventario. Una venta cobrada se anula devolviendo la mercadería.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Can perform="inventory.decant:plan">
            <Button asChild variant="outline">
              <Link to="/ventas/sin-entrega">Cobradas sin entrega</Link>
            </Button>
          </Can>
          <Can perform="sales.order:write">
            <Button asChild>
              <Link to="/ventas/nueva">Nuevo pedido</Link>
            </Button>
          </Can>
        </div>
      </div>

      <div className="mt-8">
        <label htmlFor="sales-status" className="mb-1 block font-semibold">
          Estado
        </label>
        <select
          id="sales-status"
          className={selectClass}
          value={status}
          onChange={(event) =>
            setParams(event.target.value ? { estado: event.target.value } : {}, { replace: true })
          }
        >
          <option value="">Todos</option>
          {STATUS_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <section aria-labelledby="sales-list-title" className="mt-6">
        <h2 id="sales-list-title" className="sr-only">
          Pedidos
        </h2>
        {orders.isPending && <p className="text-text-secondary">Cargando pedidos…</p>}
        {orders.isError && (
          <div>
            <p role="alert" className="text-error">
              {saleReadErrorMessage(orders.error, "los pedidos")}
            </p>
            <Button className="mt-3" variant="outline" onClick={() => void orders.refetch()}>
              Reintentar
            </Button>
          </div>
        )}
        {orders.data && items.length === 0 && (
          <p className="text-text-secondary">No hay pedidos con este filtro.</p>
        )}
        {items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Pedidos de venta</caption>
              <thead>
                <tr className="border-b border-border-strong">
                  <th scope="col" className="py-2 pr-4">
                    Pedido
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Estado
                  </th>
                  <th scope="col" className="py-2 pr-4">
                    Cliente
                  </th>
                  <th scope="col" className="py-2 pr-4 text-right">
                    Total
                  </th>
                  <th scope="col" className="py-2">
                    Creado
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((order) => (
                  <tr key={order.id} className="border-b border-border-subtle">
                    <th scope="row" className="py-2 pr-4 font-semibold">
                      <Link to={`/ventas/${order.id}`} className="underline">
                        {order.code}
                      </Link>
                    </th>
                    <td className="py-2 pr-4">{STATUS_LABEL[order.status]}</td>
                    <td className="py-2 pr-4">{customerText(order)}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {pygOrDash(order.totalPyg)}
                    </td>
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
            {orders.isFetchingNextPage ? "Cargando…" : "Cargar más pedidos"}
          </Button>
        )}
      </section>
    </main>
  );
}

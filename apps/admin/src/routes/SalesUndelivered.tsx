import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MAX_PAGE_SIZE } from "@joda/contracts";
import type { AdminUndeliveredDecantSale } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { formatQuantity } from "@joda/ui/format/quantity";
import { api } from "../api";
import { ReplanDialog } from "../components/sales/ReplanDialog";
import { saleReadErrorMessage } from "../components/sales/salesErrors";
import {
  customerText,
  dateOrDash,
  missingRefundPermissions,
  pygOrDash,
} from "../components/sales/salesView";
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

function qtyText(line: AdminUndeliveredDecantSale): string {
  try {
    return formatQuantity(Number(line.qty), line.uom);
  } catch {
    return line.qty;
  }
}

// RN-EST-03, RN-FRA-03, WP-C13i, WP-E08 y WP-E08c. Las ventas COBRADAS cuya línea de decant quedó sin orden activa
// (se canceló y no se replanificó): lo que hay que atender. Cada una se replanifica
// (`inventory.decant:plan`) o se reembolsa (`sales.order:refund` más tres permisos de lectura). La API no
// trae cliente, fecha de cobro ni importes: se unen desde los pedidos SOLO si quien mira tiene
// `sales.order:read` (el depósito no lo tiene y ve la fila igual), en UNA consulta por ids
// (`sales.order.list`, WP-E08c), no una por venta. Nada de costos.
export default function SalesUndelivered() {
  const queryClient = useQueryClient();
  const session = useSession();
  const permissions = session.data?.permissions ?? [];
  const canReadOrders = permissions.includes("sales.order:read");
  // Reembolsar se hace desde el pedido: hay que poder abrirlo (`sales.order:read`) y reunir los cuatro permisos.
  const canRefund = missingRefundPermissions(permissions).length === 0 && canReadOrders;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [replan, setReplan] = useState<AdminUndeliveredDecantSale | null>(null);

  const undelivered = useQuery({
    queryKey: ["undelivered-sales"],
    queryFn: api.listUndeliveredSales,
    retry: false,
  });
  const lines = undelivered.data?.lines ?? [];
  // Una página de la API admite hasta MAX_PAGE_SIZE ids: más ventas sin entrega que eso no se
  // esperan (es una cola de excepciones); las que sobren se ven sin cliente ni importes.
  const distinctSaleIds = canReadOrders ? [...new Set(lines.map((line) => line.saleOrderId))] : [];
  const saleIds = distinctSaleIds.slice(0, MAX_PAGE_SIZE);
  const overCap = distinctSaleIds.length > MAX_PAGE_SIZE;
  const orders = useQuery({
    queryKey: ["sale-orders", "by-ids", saleIds],
    queryFn: () => api.listSaleOrders({ ids: saleIds, limit: saleIds.length }),
    enabled: saleIds.length > 0,
    retry: false,
  });
  const orderById = new Map((orders.data?.items ?? []).map((order) => [order.id, order] as const));

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <p className="text-sm">
        {canReadOrders ? (
          <Link to="/ventas" className={TOUCH_LINK}>
            Ventas
          </Link>
        ) : (
          <Link to="/" className={TOUCH_LINK}>
            Inicio
          </Link>
        )}
      </p>
      <h1 ref={headingRef} tabIndex={-1} className="mt-2 font-display text-heading-lg outline-none">
        Cobradas sin entrega
      </h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        Ventas ya cobradas cuyo decant quedó sin orden de fraccionamiento activa porque se canceló.
        Hay que volver a planificarlo o reembolsar la venta.
      </p>
      {!canRefund && (
        <p id="undelivered-refund-denied" className="mt-3 max-w-2xl text-text-secondary">
          Tu rol puede replanificar pero no reembolsar: si hay que devolver la venta, avisale al
          dueño o a un encargado.
        </p>
      )}

      <section aria-labelledby="undelivered-title" className="mt-6">
        <h2 id="undelivered-title" className="sr-only">
          Ventas cobradas sin entrega
        </h2>
        {undelivered.isPending && <p className="text-text-secondary">Cargando ventas…</p>}
        {undelivered.isError && (
          <div>
            <p role="alert" className="text-error">
              {saleReadErrorMessage(undelivered.error, "las ventas sin entrega")}
            </p>
            <Button className="mt-3" variant="outline" onClick={() => void undelivered.refetch()}>
              Reintentar
            </Button>
          </div>
        )}
        {undelivered.data && lines.length === 0 && (
          <p className="text-text-secondary">No hay ventas cobradas sin entrega.</p>
        )}
        {overCap && (
          <p className="mb-3 text-text-secondary">
            Hay más de {MAX_PAGE_SIZE} ventas sin entrega: de las que pasan ese tope se muestran el
            código y el decant, sin cliente, fecha de cobro ni total.
          </p>
        )}
        {lines.length > 0 && (
          <div className="md:overflow-x-auto">
            <CardTable>
              <caption className="sr-only">Ventas cobradas sin entrega</caption>
              <CardTableHead>
                <CardTableColumn>Venta</CardTableColumn>
                <CardTableColumn>Decant</CardTableColumn>
                <CardTableColumn className="text-right">Cantidad</CardTableColumn>
                <CardTableColumn className="text-right">Órdenes canceladas</CardTableColumn>
                {canReadOrders && (
                  <>
                    <CardTableColumn>Cliente</CardTableColumn>
                    <CardTableColumn>Cobrada el</CardTableColumn>
                    <CardTableColumn className="text-right">Total</CardTableColumn>
                  </>
                )}
                <CardTableColumn>Acciones</CardTableColumn>
              </CardTableHead>
              <CardTableBody>
                {lines.map((line) => {
                  const order = orderById.get(line.saleOrderId);
                  return (
                    <CardTableRow key={line.saleOrderLineId}>
                      <CardTableCell rowHeader>
                        {canReadOrders ? (
                          <Link to={`/ventas/${line.saleOrderId}`} className={TOUCH_LINK}>
                            {line.saleCode}
                          </Link>
                        ) : (
                          line.saleCode
                        )}
                      </CardTableCell>
                      <CardTableCell label="Decant">
                        {line.productName ? `${line.productName} · ` : ""}
                        {line.sku}
                      </CardTableCell>
                      <CardTableCell label="Cantidad" className="text-right tabular-nums">
                        {qtyText(line)}
                      </CardTableCell>
                      <CardTableCell label="Órdenes canceladas" className="text-right tabular-nums">
                        {line.cancelledOrders}
                      </CardTableCell>
                      {canReadOrders && (
                        <>
                          <CardTableCell label="Cliente">
                            {order ? customerText(order) : "—"}
                          </CardTableCell>
                          <CardTableCell label="Cobrada el">
                            {order ? dateOrDash(order.confirmedAt) : "—"}
                          </CardTableCell>
                          <CardTableCell label="Total" className="text-right tabular-nums">
                            {order ? pygOrDash(order.totalPyg) : "—"}
                          </CardTableCell>
                        </>
                      )}
                      <CardTableCell>
                        <div className="flex flex-wrap gap-2 max-md:flex-col">
                          <Button
                            type="button"
                            size="sm"
                            aria-label={`Replanificar ${line.saleCode}`}
                            onClick={() => setReplan(line)}
                          >
                            Replanificar
                          </Button>
                          {canRefund ? (
                            <Button asChild size="sm" variant="outline">
                              <Link
                                to={`/ventas/${line.saleOrderId}`}
                                aria-label={`Ir a reembolsar ${line.saleCode}`}
                              >
                                Ir a reembolsar
                              </Link>
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled
                              aria-label={`Reembolsar ${line.saleCode}`}
                              aria-describedby="undelivered-refund-denied"
                            >
                              Reembolsar
                            </Button>
                          )}
                        </div>
                      </CardTableCell>
                    </CardTableRow>
                  );
                })}
              </CardTableBody>
            </CardTable>
          </div>
        )}
      </section>

      {replan && (
        <ReplanDialog
          line={replan}
          onClose={() => setReplan(null)}
          onDone={() => {
            void queryClient.invalidateQueries({ queryKey: ["undelivered-sales"] });
            void queryClient.invalidateQueries({ queryKey: ["decant-queue"] });
          }}
          onCloseFocus={() => headingRef.current?.focus()}
        />
      )}
    </main>
  );
}

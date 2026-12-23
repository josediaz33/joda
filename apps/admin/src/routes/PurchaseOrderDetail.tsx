import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { transitionPurchaseOrderInput } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { useSession } from "../session";
import { ActionDialog } from "../components/purchasing/ActionDialog";
import { OrderPayments } from "../components/purchasing/OrderPayments";
import { TREASURY_KEY } from "../components/treasury/data";
import { purchasingReadErrorMessage } from "../components/purchasing/purchasingErrors";
import {
  FREIGHT_METHOD_LABEL,
  PO_STATUS_LABEL,
  fxOrDash,
  RECEIPT_STATUS_LABEL,
  moneyOrDash,
  purchaseOrderActions,
  quantityOrDash,
  type PoAction,
} from "../components/purchasing/purchasingView";
import { useVariants } from "../components/purchasing/useVariants";
import {
  calendarDateOrDash,
  dateOrDash,
  dateTimeOrDash,
  shortId,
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
import { ErrorNotice, PageLoading, QueryStatus } from "../components/feedback/QueryStatus";

const DESCRIPTIONS: Record<PoAction["to"], string> = {
  pending_approval: "La orden queda esperando que alguien con permiso de aprobación la revise.",
  approved: "La orden queda aprobada y lista para enviarse al proveedor.",
  draft: "La orden vuelve a borrador para corregirla. El motivo queda en su historial.",
  sent: "La orden queda enviada al proveedor: desde ahora el depósito puede recibirla.",
  cancelled:
    "La orden se cancela y no se puede reabrir. Si ya entró mercadería, no se cancela: es una devolución.",
};

// RF-MKT-01…03, WP-E09. Una orden de compra con sus líneas (precio de proveedor: exige
// `market.purchase_order:read`), su historial de estados, las transiciones que la máquina del dominio
// admite según los permisos de la sesión, y sus recepciones. La API vuelve a validar cada transición.
export default function PurchaseOrderDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const session = useSession();
  const permissions = session.data?.permissions ?? [];
  const [action, setAction] = useState<PoAction | null>(null);

  const order = useQuery({
    queryKey: ["purchase-order", id],
    queryFn: () => api.purchaseOrderById(id),
    retry: false,
  });
  const receipts = useQuery({
    queryKey: ["goods-receipts", id],
    queryFn: () => api.listGoodsReceipts(id),
    retry: false,
  });
  const data = order.data;
  const variants = useVariants(data?.lines.map((line) => line.variantId) ?? []);

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["purchase-order", id] }),
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] }),
      // Aprobar o cancelar cambia si la orden admite pagos.
      queryClient.invalidateQueries({ queryKey: [...TREASURY_KEY, "order-payments", id] }),
    ]);
  }

  if (order.isPending) {
    return <PageLoading what="la orden de compra" />;
  }
  if (order.isError || !data) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-10">
        <ErrorNotice
          message={purchasingReadErrorMessage(order.error, "la orden de compra")}
          error={order.error}
          onRetry={() => void order.refetch()}
        />
        <Link to="/compras" className={`mt-4 inline-block ${TOUCH_LINK}`}>
          Volver a compras
        </Link>
      </main>
    );
  }

  const actions = purchaseOrderActions(data.status, permissions);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <Link to="/compras" className={`text-sm ${TOUCH_LINK}`}>
        Compras
      </Link>
      <h1 tabIndex={-1} className="mt-2 break-words font-display text-heading-lg outline-none">
        Orden {data.code}
      </h1>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 break-words sm:gap-x-8 lg:grid-cols-4">
        <div>
          <dt className="text-sm text-text-secondary">Estado</dt>
          <dd className="font-semibold">{PO_STATUS_LABEL[data.status]}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Moneda</dt>
          <dd>{data.currency}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Tipo de cambio estimado</dt>
          <dd className="tabular-nums">{fxOrDash(data.fxRateToPyg)}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Llegada esperada</dt>
          <dd>{calendarDateOrDash(data.expectedAt)}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Flete estimado</dt>
          <dd className="tabular-nums">{moneyOrDash(data.freightMinor, data.currency)}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Despacho estimado</dt>
          <dd className="tabular-nums">{moneyOrDash(data.customsMinor, data.currency)}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Otros gastos estimados</dt>
          <dd className="tabular-nums">{moneyOrDash(data.otherCostsMinor, data.currency)}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Prorrateo</dt>
          <dd>{FREIGHT_METHOD_LABEL[data.freightMethod]}</dd>
        </div>
      </dl>
      {data.notes && <p className="mt-4 max-w-3xl text-text-secondary">{data.notes}</p>}

      {actions.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-3 max-sm:flex-col max-sm:*:w-full">
          {actions.map((item) => (
            <Button
              key={item.to}
              type="button"
              variant={item.to === "cancelled" || item.to === "draft" ? "outline" : "default"}
              onClick={() => setAction(item)}
            >
              {item.label}
            </Button>
          ))}
        </div>
      )}

      <section aria-labelledby="po-lines-title" className="mt-10">
        <h2 id="po-lines-title" className="font-display text-heading-sm">
          Líneas
        </h2>
        <div className="mt-3">
          <CardTable>
            <caption className="sr-only">Líneas de la orden</caption>
            <CardTableHead>
              <CardTableColumn>Variante</CardTableColumn>
              <CardTableColumn className="text-right">Pedido</CardTableColumn>
              <CardTableColumn className="text-right">Recibido</CardTableColumn>
              <CardTableColumn className="text-right">Precio unitario</CardTableColumn>
            </CardTableHead>
            <CardTableBody>
              {data.lines.map((line) => (
                <CardTableRow key={line.id}>
                  <CardTableCell rowHeader>
                    {variants.get(line.variantId)?.sku ?? shortId(line.variantId)}
                  </CardTableCell>
                  <CardTableCell label="Pedido" className="text-right tabular-nums">
                    {quantityOrDash(line.qtyOrdered, line.uom)}
                  </CardTableCell>
                  <CardTableCell label="Recibido" className="text-right tabular-nums">
                    {quantityOrDash(line.qtyReceived, line.uom)}
                  </CardTableCell>
                  <CardTableCell label="Precio unitario" className="text-right tabular-nums">
                    {moneyOrDash(line.unitPriceMinor, data.currency)}
                  </CardTableCell>
                </CardTableRow>
              ))}
            </CardTableBody>
          </CardTable>
        </div>
      </section>

      {permissions.includes("accounting.account:read" as const) && (
        <OrderPayments orderId={data.id} status={data.status} />
      )}

      <section aria-labelledby="po-receipts-title" className="mt-10">
        <h2 id="po-receipts-title" className="font-display text-heading-sm">
          Recepciones
        </h2>
        <QueryStatus
          className="mt-3"
          query={receipts}
          loading="recepciones"
          message={(error) => purchasingReadErrorMessage(error, "las recepciones")}
        />
        {receipts.data && receipts.data.items.length === 0 && (
          <p className="mt-3 text-text-secondary">
            Todavía no hay recepciones. El depósito las carga desde «Recepción» con el código de la
            orden.
          </p>
        )}
        {receipts.data && receipts.data.items.length > 0 && (
          <ul className="mt-3 space-y-2">
            {receipts.data.items.map((receipt) => (
              <li key={receipt.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link
                  to={`/compras/recepciones/${receipt.id}`}
                  className={`font-semibold ${TOUCH_LINK}`}
                >
                  {receipt.code}
                </Link>
                <span>{RECEIPT_STATUS_LABEL[receipt.status]}</span>
                <span className="text-text-secondary">{dateOrDash(receipt.receivedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="po-history-title" className="mt-10">
        <h2 id="po-history-title" className="font-display text-heading-sm">
          Historial
        </h2>
        <ol className="mt-3 space-y-1">
          {data.transitions.map((transition) => (
            <li key={transition.id} className="text-sm">
              <span className="tabular-nums text-text-secondary">
                {dateTimeOrDash(transition.occurredAt)}
              </span>{" "}
              · {PO_STATUS_LABEL[transition.toStatus]}
              {transition.reason ? ` — ${transition.reason}` : ""}
            </li>
          ))}
        </ol>
      </section>

      {action && (
        <ActionDialog
          title={`${action.label}: ${data.code}`}
          description={DESCRIPTIONS[action.to]}
          {...(action.needsReason && {
            reasonLabel: "Motivo",
            reasonSchema: transitionPurchaseOrderInput.shape.reason,
          })}
          confirmLabel={action.label}
          pendingLabel="Guardando…"
          errorFallback="No se pudo cambiar el estado de la orden."
          onConfirm={async (reason) => {
            if (action.to === "approved") {
              await api.approvePurchaseOrder({ id: data.id });
            } else {
              await api.transitionPurchaseOrder({
                id: data.id,
                toStatus: action.to,
                ...(reason !== null && { reason }),
              });
            }
            await refresh();
          }}
          onClose={() => setAction(null)}
          onStale={() => void refresh()}
        />
      )}
    </main>
  );
}

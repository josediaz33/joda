import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  transitionSaleOrderInput,
  type CustomerDepositDto,
  type SaleOrderDto,
} from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { formatQuantity } from "@joda/ui/format/quantity";
import { api } from "../api";
import { Can } from "../Can";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { TOUCH_LINK } from "../components/layout/touch";
import {
  ConfirmPaymentDialog,
  RefundSaleDialog,
  type AmountDue,
} from "../components/sales/CollectionDialogs";
import { ConfirmDialog } from "../components/sales/ConfirmDialog";
import { DepositDialog, type DepositDialogMode } from "../components/sales/DepositDialog";
import { ReasonDialog } from "../components/sales/ReasonDialog";
import {
  isStaleSaleError,
  saleErrorMessage,
  saleReadErrorMessage,
} from "../components/sales/salesErrors";
import {
  calendarDateOrDash,
  customerText,
  dateOrDash,
  dateTimeOrDash,
  missingRefundPermissions,
  orderActions,
  pygOrDash,
  RESERVATION_REASON_LABEL,
  shortId,
  STATUS_LABEL,
} from "../components/sales/salesView";
import { useSession } from "../session";
import {
  EmptyNotice,
  ErrorNotice,
  LoadingNotice,
  QueryStatus,
} from "../components/feedback/QueryStatus";

type OpenDialog =
  | { kind: "confirm" }
  | { kind: "cancel" }
  | { kind: "refund" }
  | { kind: "remove" }
  | { kind: "deposit"; mode: DepositDialogMode };

function qtyText(qty: string, uom: "unit" | "ml"): string {
  try {
    return formatQuantity(Number(qty), uom);
  } catch {
    return qty;
  }
}

function hasBalance(deposit: CustomerDepositDto): boolean {
  return BigInt(deposit.availablePyg) > 0n;
}

// RF-VTA-02…09, WP-E08. Un pedido: sus líneas, reservas, señas y el historial, y las acciones que
// admite según su estado (reservar, cobrar, cancelar, borrar el borrador, anular una venta cobrada).
// Ver exige `sales.order:read`; actuar, `sales.order:write`; anular, los cuatro permisos de
// `REFUND_PERMISSIONS`. La API vuelve a resolver todo: `Can` solo decide qué se muestra. El costo de
// lo vendido (COGS) NO se muestra: la API no lo trae (WP-B11g).
export default function SaleDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const session = useSession();
  const permissions = session.data?.permissions ?? [];
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const order = useQuery({
    queryKey: ["sale-order", id],
    queryFn: () => api.saleOrderById(id),
    retry: false,
  });
  const data = order.data;
  const canSeeCatalog = permissions.includes("catalog.product:read");
  const variantIds = data ? [...new Set(data.lines.map((line) => line.variantId))] : [];
  const variants = useQueries({
    queries: variantIds.map((variantId) => ({
      queryKey: ["sale-variant", variantId],
      queryFn: () => api.variantById(variantId),
      enabled: canSeeCatalog,
      retry: false,
      staleTime: 5 * 60_000,
    })),
  });
  const skuOf = new Map(
    variants.flatMap((query) => (query.data ? [[query.data.id, query.data.sku] as const] : [])),
  );
  const canSeeDeposits = permissions.includes("accounting.deposit:read");
  const customerId = data?.customerId ?? null;
  const deposits = useQuery({
    queryKey: ["sale-deposits", customerId],
    queryFn: () => api.listDeposits(customerId!),
    enabled: canSeeDeposits && customerId !== null,
    retry: false,
  });

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["sale-order", id] }),
      queryClient.invalidateQueries({ queryKey: ["sale-orders"] }),
      queryClient.invalidateQueries({ queryKey: ["sale-deposits"] }),
      queryClient.invalidateQueries({ queryKey: ["undelivered-sales"] }),
    ]);
  }

  function closeDialog() {
    setDialog(null);
  }
  const focusHeading = () => headingRef.current?.focus();

  async function reserve() {
    if (busy) return;
    setActionError("");
    setBusy(true);
    try {
      await api.transitionSaleOrder(
        transitionSaleOrderInput.parse({ id, toStatus: "awaiting_payment" }),
      );
      await refresh();
    } catch (cause) {
      setActionError(saleErrorMessage(cause, "No se pudo reservar el pedido."));
      if (isStaleSaleError(cause)) await refresh();
    } finally {
      setBusy(false);
    }
  }

  if (order.isPending) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-10">
        <LoadingNotice what="el pedido" />
      </main>
    );
  }
  if (order.isError || !data) {
    return (
      <main className="mx-auto max-w-5xl px-6 py-10">
        <ErrorNotice
          message={saleReadErrorMessage(order.error, "el pedido")}
          error={order.error}
          onRetry={() => void order.refetch()}
        />
        <p className="mt-4">
          <Link to="/ventas" className={TOUCH_LINK}>
            Volver a Ventas
          </Link>
        </p>
      </main>
    );
  }

  const actions = orderActions(data.status);
  const due = amountDue(data, canSeeDeposits, deposits);
  const canSeeMoney = permissions.includes("accounting.account:read");
  // Un pedido que ya se cobró (o se anuló después) puede tener dinero en el extracto.
  const collected = !["draft", "awaiting_payment", "cancelled"].includes(data.status);
  const missing = missingRefundPermissions(permissions);
  const canRefund = missing.length === 0;
  const canWriteDeposits = permissions.includes("accounting.deposit:write");
  const canRefundDeposits = permissions.includes("sales.order:refund") && canWriteDeposits;
  const depositOpen = data.status === "draft" || data.status === "awaiting_payment";

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <p className="text-sm">
        <Link to="/ventas" className={TOUCH_LINK}>
          Ventas
        </Link>
      </p>
      <h1 ref={headingRef} tabIndex={-1} className="mt-2 font-display text-heading-lg outline-none">
        Pedido {data.code}
      </h1>
      <p className="mt-2 text-text-secondary">
        Estado: <strong className="text-text">{STATUS_LABEL[data.status]}</strong> · Creado el{" "}
        {dateOrDash(data.createdAt)}
        {data.confirmedAt ? ` · Cobrado el ${dateOrDash(data.confirmedAt)}` : ""}
        {data.cancelledAt ? ` · Cancelado el ${dateOrDash(data.cancelledAt)}` : ""}
      </p>
      <p className="mt-2">Cliente: {customerText(data)}</p>
      {data.notes && <p className="mt-2">Notas: {data.notes}</p>}
      {canSeeMoney && collected && (
        <p className="mt-2">
          <Link to={`/cuentas/movimientos?pedido=${data.id}`} className={TOUCH_LINK}>
            Ver el cobro en Tesorería
          </Link>
        </p>
      )}

      <Can perform="sales.order:write">
        {(actions.reserve || actions.confirm || actions.cancel || actions.remove) && (
          <section aria-labelledby="sale-actions-title" className="mt-6 space-y-3">
            <h2 id="sale-actions-title" className="font-display text-heading-sm">
              Acciones
            </h2>
            <div className="flex flex-wrap gap-3">
              {actions.reserve && (
                <Button type="button" disabled={busy} onClick={() => void reserve()}>
                  {busy ? "Reservando…" : "Reservar y esperar el pago"}
                </Button>
              )}
              {actions.confirm && (
                <Button type="button" onClick={() => setDialog({ kind: "confirm" })}>
                  Confirmar el pago
                </Button>
              )}
              {actions.cancel && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialog({ kind: "cancel" })}
                >
                  Cancelar el pedido
                </Button>
              )}
              {actions.remove && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialog({ kind: "remove" })}
                >
                  Borrar el borrador
                </Button>
              )}
            </div>
            {actionError && (
              <p role="alert" className="text-error">
                {actionError}
              </p>
            )}
          </section>
        )}
      </Can>

      {actions.refund && (
        <section aria-labelledby="sale-refund-title" className="mt-6 space-y-2">
          <h2 id="sale-refund-title" className="font-display text-heading-sm">
            Anular la venta
          </h2>
          <p id="sale-refund-help" className="max-w-2xl text-text-secondary">
            Anular devuelve la mercadería al inventario por reversión y deja el pedido «Anulada». Lo
            cobrado a una cuenta se devuelve desde la cuenta que elijas.
          </p>
          <Button
            type="button"
            variant="destructive"
            disabled={!canRefund}
            aria-describedby={
              canRefund ? "sale-refund-help" : "sale-refund-help sale-refund-denied"
            }
            onClick={() => setDialog({ kind: "refund" })}
          >
            Anular la venta
          </Button>
          {!canRefund && (
            <p id="sale-refund-denied" className="text-sm text-text-secondary">
              Tu rol no puede anular ventas: pedile al dueño o a un encargado. Anular exige poder
              reembolsar, leer el inventario, la contabilidad y las señas.
            </p>
          )}
        </section>
      )}

      <section aria-labelledby="sale-totals-title" className="mt-8">
        <h2 id="sale-totals-title" className="font-display text-heading-sm">
          Totales
        </h2>
        <dl className="mt-2 grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1">
          <dt className="text-text-secondary">Subtotal</dt>
          <dd className="text-right tabular-nums">{pygOrDash(data.subtotalPyg)}</dd>
          <dt className="text-text-secondary">Descuento</dt>
          <dd className="text-right tabular-nums">{pygOrDash(data.discountPyg)}</dd>
          <dt className="text-text-secondary">Envío</dt>
          <dd className="text-right tabular-nums">{pygOrDash(data.shippingPyg)}</dd>
          <dt className="font-semibold">Total</dt>
          <dd className="text-right font-semibold tabular-nums">{pygOrDash(data.totalPyg)}</dd>
          <dt className="text-text-secondary">IVA 10% incluido</dt>
          <dd className="text-right tabular-nums">{pygOrDash(data.vat10Pyg)}</dd>
          <dt className="text-text-secondary">IVA 5% incluido</dt>
          <dd className="text-right tabular-nums">{pygOrDash(data.vat5Pyg)}</dd>
          <dt className="text-text-secondary">Exento</dt>
          <dd className="text-right tabular-nums">{pygOrDash(data.exemptPyg)}</dd>
        </dl>
      </section>

      <section aria-labelledby="sale-lines-title" className="mt-8">
        <h2 id="sale-lines-title" className="font-display text-heading-sm">
          Líneas
        </h2>
        <div className="mt-2 md:overflow-x-auto">
          <CardTable>
            <caption className="sr-only">Líneas del pedido</caption>
            <CardTableHead>
              <CardTableColumn>Variante</CardTableColumn>
              <CardTableColumn className="text-right">Cantidad</CardTableColumn>
              <CardTableColumn className="text-right">Precio</CardTableColumn>
              <CardTableColumn className="text-right">Descuento</CardTableColumn>
              <CardTableColumn className="text-right">Total</CardTableColumn>
            </CardTableHead>
            <CardTableBody>
              {data.lines.map((line) => (
                <CardTableRow key={line.id}>
                  <CardTableCell rowHeader className="font-normal">
                    {skuOf.get(line.variantId) ?? shortId(line.variantId)}
                    {line.serialUnitId && (
                      <span className="block text-sm text-text-secondary">
                        Unidad {shortId(line.serialUnitId)}
                      </span>
                    )}
                  </CardTableCell>
                  <CardTableCell label="Cantidad" className="text-right tabular-nums">
                    {qtyText(line.qty, line.uom)}
                  </CardTableCell>
                  <CardTableCell label="Precio" className="text-right tabular-nums">
                    {pygOrDash(line.unitPricePyg)}
                  </CardTableCell>
                  <CardTableCell label="Descuento" className="text-right tabular-nums">
                    {pygOrDash(line.discountPyg)}
                  </CardTableCell>
                  <CardTableCell label="Total" className="text-right tabular-nums">
                    {pygOrDash(line.lineTotalPyg)}
                  </CardTableCell>
                </CardTableRow>
              ))}
            </CardTableBody>
          </CardTable>
        </div>
      </section>

      {data.reservations.length > 0 && (
        <section aria-labelledby="sale-reservations-title" className="mt-8">
          <h2 id="sale-reservations-title" className="font-display text-heading-sm">
            Reservas
          </h2>
          <ul className="mt-2 space-y-1">
            {data.reservations.map((reservation) => (
              <li key={reservation.id}>
                {skuOf.get(reservation.variantId) ?? shortId(reservation.variantId)} ·{" "}
                {RESERVATION_REASON_LABEL[reservation.reason]} ·{" "}
                {reservation.releasedAt
                  ? `liberada el ${dateTimeOrDash(reservation.releasedAt)}`
                  : `vigente hasta el ${dateTimeOrDash(reservation.expiresAt)}`}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Can perform="accounting.deposit:read">
        <section aria-labelledby="sale-deposits-title" className="mt-8">
          <h2 id="sale-deposits-title" className="font-display text-heading-sm">
            Señas del cliente
          </h2>
          {customerId === null ? (
            <p className="mt-2 text-text-secondary">
              Este pedido no tiene cliente: una seña necesita saber de quién es.
            </p>
          ) : (
            <>
              <QueryStatus
                className="mt-2"
                query={deposits}
                loading="señas"
                message={(error) => saleReadErrorMessage(error, "las señas")}
              />
              {deposits.data && deposits.data.items.length === 0 && (
                <EmptyNotice className="mt-2">El cliente no tiene señas registradas.</EmptyNotice>
              )}
              {deposits.data && deposits.data.items.length > 0 && (
                <ul className="mt-2 space-y-3">
                  {deposits.data.items.map((deposit) => (
                    <DepositItem
                      key={deposit.id}
                      deposit={deposit}
                      order={data}
                      canWrite={canWriteDeposits}
                      canRefundDeposit={canRefundDeposits}
                      canSeeMoney={canSeeMoney}
                      onDialog={(mode) => setDialog({ kind: "deposit", mode })}
                      onUnlink={async () => {
                        setActionError("");
                        try {
                          await api.unlinkDeposit(deposit.id);
                          await refresh();
                        } catch (cause) {
                          setActionError(
                            saleErrorMessage(cause, "No se pudo desvincular la seña."),
                          );
                        }
                      }}
                    />
                  ))}
                </ul>
              )}
              <Can perform="accounting.deposit:write">
                <Button
                  className="mt-3"
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setDialog({
                      kind: "deposit",
                      mode: { kind: "create", order: data, canLink: depositOpen },
                    })
                  }
                >
                  Registrar seña
                </Button>
              </Can>
              {actionError && !actions.reserve && !actions.confirm && !actions.cancel && (
                <p role="alert" className="mt-2 text-error">
                  {actionError}
                </p>
              )}
            </>
          )}
        </section>
      </Can>

      <section aria-labelledby="sale-history-title" className="mt-8">
        <h2 id="sale-history-title" className="font-display text-heading-sm">
          Historial
        </h2>
        <ol className="mt-2 space-y-1">
          {data.transitions.map((transition) => (
            <li key={transition.id}>
              {dateTimeOrDash(transition.occurredAt)} ·{" "}
              {transition.fromStatus ? `${STATUS_LABEL[transition.fromStatus]} → ` : ""}
              {STATUS_LABEL[transition.toStatus]}
              {transition.reason ? ` · ${transition.reason}` : ""}
            </li>
          ))}
        </ol>
      </section>

      {dialog?.kind === "confirm" && (
        <ConfirmPaymentDialog
          order={data}
          due={due}
          onDone={refresh}
          onClose={closeDialog}
          onCloseFocus={focusHeading}
        />
      )}
      {dialog?.kind === "cancel" && (
        <ReasonDialog
          title="Cancelar el pedido"
          description="Se liberan las reservas del pedido. Un pedido cancelado no se vuelve a abrir."
          reasonLabel="Motivo (opcional)"
          confirmLabel="Cancelar el pedido"
          pendingLabel="Cancelando…"
          errorFallback="No se pudo cancelar el pedido."
          idempotent={false}
          validate={(reason) =>
            transitionSaleOrderInput.safeParse({
              id,
              toStatus: "cancelled",
              reason: reason.trim() === "" ? null : reason,
            }).success
              ? ""
              : "El motivo no puede pasar de 500 caracteres."
          }
          onConfirm={async (reason) => {
            await api.transitionSaleOrder(
              transitionSaleOrderInput.parse({
                id,
                toStatus: "cancelled",
                reason: reason.trim() === "" ? null : reason,
              }),
            );
            await refresh();
          }}
          onClose={closeDialog}
          onStale={() => void refresh()}
          onCloseFocus={focusHeading}
        />
      )}
      {dialog?.kind === "refund" && (
        <RefundSaleDialog
          order={data}
          onDone={refresh}
          onClose={closeDialog}
          onCloseFocus={focusHeading}
        />
      )}
      {dialog?.kind === "remove" && (
        <RemoveDialog
          id={id}
          onDone={async () => {
            queryClient.removeQueries({ queryKey: ["sale-order", id] });
            await queryClient.invalidateQueries({ queryKey: ["sale-orders"] });
          }}
          onStale={() => void refresh()}
          onClose={closeDialog}
          onCloseFocus={focusHeading}
        />
      )}
      {dialog?.kind === "deposit" && (
        <DepositDialog
          mode={dialog.mode}
          onClose={closeDialog}
          onDone={() => void refresh()}
          onStale={() => void refresh()}
          onCloseFocus={focusHeading}
        />
      )}
    </main>
  );
}

/** El total menos las señas ya aplicadas a este pedido (RN-SEN-03); el servidor calcula el mismo. */
function amountDue(
  order: SaleOrderDto,
  canSeeDeposits: boolean,
  deposits: {
    data: { items: CustomerDepositDto[]; nextCursor?: string | null } | undefined;
    isPending: boolean;
  },
): AmountDue {
  let applied = 0n;
  if (order.customerId !== null) {
    if (!canSeeDeposits) return { kind: "unknown" };
    if (deposits.isPending) return { kind: "loading" };
    // Con más señas de las que entran en una página no se suma a medias.
    if (!deposits.data || deposits.data.nextCursor) return { kind: "unknown" };
    applied = deposits.data.items
      .flatMap((deposit) => deposit.applications)
      .filter((application) => application.saleOrderId === order.id)
      .reduce((sum, application) => sum + BigInt(application.amountPyg), 0n);
  }
  const due = BigInt(order.totalPyg) - applied;
  return due > 0n
    ? { kind: "known", pyg: due.toString(), appliedPyg: applied.toString() }
    : { kind: "covered" };
}

function RemoveDialog({
  id,
  onDone,
  onStale,
  onClose,
  onCloseFocus,
}: {
  id: string;
  onDone: () => Promise<void>;
  onStale: () => void;
  onClose: () => void;
  onCloseFocus: () => void;
}) {
  const navigate = useNavigate();
  return (
    <ConfirmDialog
      title="Borrar el borrador"
      description="El borrador se borra del todo. Un pedido que ya avanzó no se borra: se cancela."
      confirmLabel="Borrar el borrador"
      pendingLabel="Borrando…"
      errorFallback="No se pudo borrar el borrador."
      onConfirm={async () => {
        await api.removeSaleOrder(id);
        await onDone();
        void navigate("/ventas");
      }}
      onClose={onClose}
      onStale={onStale}
      onCloseFocus={onCloseFocus}
    />
  );
}

function DepositItem({
  deposit,
  order,
  canWrite,
  canRefundDeposit,
  canSeeMoney,
  onDialog,
  onUnlink,
}: {
  deposit: CustomerDepositDto;
  order: SaleOrderDto;
  canWrite: boolean;
  canRefundDeposit: boolean;
  canSeeMoney: boolean;
  onDialog: (mode: DepositDialogMode) => void;
  onUnlink: () => Promise<void>;
}) {
  const [unlinking, setUnlinking] = useState(false);
  const linked = deposit.saleOrderId === order.id;
  const appliedHere = deposit.applications.some(
    (application) => application.saleOrderId === order.id,
  );
  const ref = shortId(deposit.id);
  const state = linked
    ? "enganchada a este pedido"
    : appliedHere
      ? "aplicada a este pedido"
      : deposit.saleOrderId
        ? "enganchada a otro pedido"
        : "libre";
  return (
    <li className="border border-border-subtle p-3">
      <p className="font-semibold">
        Seña {ref} · {pygOrDash(deposit.amountPyg)} · {state}
      </p>
      <p className="text-sm text-text-secondary">
        Aplicado {pygOrDash(deposit.appliedPyg)} · devuelto {pygOrDash(deposit.refundedPyg)} ·
        disponible {pygOrDash(deposit.availablePyg)}
        {deposit.expiresAt ? ` · vence el ${calendarDateOrDash(deposit.expiresAt)}` : ""}
      </p>
      {canSeeMoney && (
        <p className="text-sm">
          <Link to={`/cuentas/movimientos?sena=${deposit.id}`} className={TOUCH_LINK}>
            Ver el dinero de la seña {ref}
          </Link>
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {canWrite && order.status === "awaiting_payment" && hasBalance(deposit) && (
          <Button
            type="button"
            size="sm"
            onClick={() => onDialog({ kind: "apply", order, deposit })}
            aria-label={`Aplicar al pedido la seña ${ref}`}
          >
            Aplicar al pedido
          </Button>
        )}
        {canWrite && linked && order.status === "draft" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={unlinking}
            aria-label={`Desvincular la seña ${ref}`}
            onClick={() => {
              setUnlinking(true);
              void onUnlink().finally(() => setUnlinking(false));
            }}
          >
            {unlinking ? "Desvinculando…" : "Desvincular"}
          </Button>
        )}
        {canRefundDeposit && hasBalance(deposit) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-label={`Devolver parte de la seña ${ref}`}
            onClick={() => onDialog({ kind: "refund", deposit })}
          >
            Devolver
          </Button>
        )}
      </div>
    </li>
  );
}

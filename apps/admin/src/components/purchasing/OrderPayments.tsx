import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupplierPaymentDto } from "@joda/contracts";
import { formatInstantDate } from "@joda/ui/format/date";
import { formatMoneyMinor } from "@joda/ui/format/money";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../../api";
import { useSession } from "../../session";
import { EmptyNotice, QueryStatus } from "../feedback/QueryStatus";
import { TOUCH_LINK } from "../layout/touch";
import { TREASURY_KEY, useAccounts } from "../treasury/data";
import { referenceHref, treasuryReadErrorMessage } from "../treasury/treasuryView";
import { PayOrderDialog, ReversePaymentDialog } from "./OrderPaymentDialogs";
import { purchaseOrderActions, type PoStatus } from "./purchasingView";
import { PAYMENT_STATUS_LABEL } from "./supplierPaymentsView";

// Cuánto se debe de la orden, cuánto se pagó y cuánto falta, con sus pagos (WP-T06b; RN-TES-11). La
// ve quien lee las cuentas (`accounting.account:read`: dueño y encargado); pagar es de
// `accounting.entry:write` y anular, del dueño (`accounting.account:write`). La API y la base vuelven
// a comprobarlo.

type Dialog =
  | { kind: "pay"; approve: boolean }
  | { kind: "reverse"; payment: SupplierPaymentDto; what: string };

function Reference({ reference }: { reference: string }) {
  const href = referenceHref(reference);
  return href ? (
    <a className={`${TOUCH_LINK} break-all`} href={href} target="_blank" rel="noopener noreferrer">
      {reference}
    </a>
  ) : (
    <span className="break-all">{reference}</span>
  );
}

export function OrderPayments({ orderId, status }: { orderId: string; status: PoStatus }) {
  const queryClient = useQueryClient();
  const session = useSession();
  const permissions: readonly string[] = session.data?.permissions ?? [];
  const canPay = permissions.includes("accounting.entry:write");
  const canReverse = permissions.includes("accounting.account:write");
  const canUseCashbox = permissions.includes("accounting.cashbox:write");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const query = useQuery({
    queryKey: [...TREASURY_KEY, "order-payments", orderId],
    queryFn: () => api.orderPayments(orderId),
    retry: false,
  });
  const accounts = useAccounts();
  const names = new Map((accounts.data ?? []).map((account) => [account.id, account.name]));
  const data = query.data;

  async function settled() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["purchase-order", orderId] }),
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] }),
      queryClient.invalidateQueries({ queryKey: [...TREASURY_KEY, "order-payments", orderId] }),
    ]);
  }

  const owes = data !== undefined && BigInt(data.remainingMinor) > 0n;
  const approvable = purchaseOrderActions(status, permissions).some(
    (action) => action.to === "approved",
  );
  const canPayNow = canPay && owes && accounts.data !== undefined;

  return (
    <section aria-labelledby="po-payments-title" className="mt-10">
      <h2 id="po-payments-title" className="font-display text-heading-sm">
        Pagos al proveedor
      </h2>
      <QueryStatus
        className="mt-3"
        query={query}
        loading="los pagos"
        message={(error) => treasuryReadErrorMessage(error, "los pagos")}
      />
      <QueryStatus
        className="mt-3"
        query={accounts}
        loading="las cuentas"
        message={(error) => treasuryReadErrorMessage(error, "las cuentas")}
      />
      {data && (
        <>
          <dl
            aria-label="Resumen de pagos"
            className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 break-words sm:gap-x-8 lg:grid-cols-4"
          >
            {[
              ["Debido", formatMoneyMinor(data.dueMinor, data.currency)],
              ["Pagado", formatMoneyMinor(data.paidMinor, data.currency)],
              ["Falta", formatMoneyMinor(data.remainingMinor, data.currency)],
              ["Situación", PAYMENT_STATUS_LABEL[data.status]],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-text-secondary">{label}</dt>
                <dd className="font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-3 max-sm:flex-col max-sm:*:w-full">
            {canPayNow && data.payable && (
              <Button type="button" onClick={() => setDialog({ kind: "pay", approve: false })}>
                Pagar
              </Button>
            )}
            {canPayNow && !data.payable && approvable && (
              <Button type="button" onClick={() => setDialog({ kind: "pay", approve: true })}>
                Aprobar y pagar
              </Button>
            )}
          </div>
          {canPay && owes && !data.payable && !approvable && (
            <p className="mt-2 text-sm text-text-secondary">
              La orden todavía no admite pagos: tiene que estar aprobada.
            </p>
          )}
          {data.payments.length === 0 ? (
            <EmptyNotice className="mt-3">Todavía no hay pagos de esta orden.</EmptyNotice>
          ) : (
            <ul aria-label="Pagos de la orden" className="mt-4 space-y-3">
              {data.payments.map((payment) => {
                const account = names.get(payment.accountId) ?? "Cuenta";
                const amount = formatMoneyMinor(payment.amountMinor, payment.currency);
                const date = formatInstantDate(payment.occurredAt);
                const reversal = payment.kind === "reversal";
                const voidable = canReverse && !reversal && payment.reversedByPaymentId === null;
                const cashLocked = payment.cashSessionId !== null && !canUseCashbox;
                return (
                  <li key={payment.id} className="border border-border-subtle p-3 break-words">
                    <p className="font-semibold">
                      {reversal ? "Anulación" : "Pago"} · {date} · {amount}
                    </p>
                    <p className="text-sm text-text-secondary">
                      {account}
                      {payment.currency === "USD" &&
                        ` · ${formatMoneyMinor(payment.amountPyg, "PYG")}`}
                      {payment.reversedByPaymentId !== null && " · anulado"}
                      {payment.reason ? ` · ${payment.reason}` : ""}
                    </p>
                    {payment.reference && (
                      <p className="text-sm">
                        Comprobante: <Reference reference={payment.reference} />
                      </p>
                    )}
                    <p className="text-sm">
                      <Link
                        className={TOUCH_LINK}
                        to={`/cuentas/movimientos?orden=${orderId}&cuenta=${payment.accountId}`}
                      >
                        Ver el movimiento<span className="sr-only"> de {amount}</span>
                      </Link>
                    </p>
                    {voidable && !cashLocked && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="mt-2"
                        onClick={() =>
                          setDialog({
                            kind: "reverse",
                            payment,
                            what: `Pago del ${date} por ${amount} desde ${account}`,
                          })
                        }
                      >
                        Anular<span className="sr-only"> el pago de {amount}</span>
                      </Button>
                    )}
                    {voidable && cashLocked && (
                      <p className="text-sm text-text-secondary">
                        Fue en efectivo: anularlo pide permiso de caja.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {dialog?.kind === "pay" && data && (
        <PayOrderDialog
          payments={data}
          accounts={accounts.data ?? []}
          approve={dialog.approve}
          onSettled={settled}
          onClose={close}
        />
      )}
      {dialog?.kind === "reverse" && (
        <ReversePaymentDialog
          paymentId={dialog.payment.id}
          what={dialog.what}
          onSettled={settled}
          onClose={close}
        />
      )}
    </section>
  );
}

import { useState } from "react";
import { confirmSaleOrderInput, refundSaleOrderInput, type SaleOrderDto } from "@joda/contracts";
import { api } from "../../api";
import { useKeyedAction, useRefreshTreasury } from "../treasury/data";
import { FormDialog, TextField } from "../treasury/forms";
import { PaymentFields, RefundAccountField, usePaymentFields } from "./PaymentFields";
import { saleErrorMessage } from "./salesErrors";
import { pygOrDash } from "./salesView";

// Confirmar el pago y anular una venta cobrada (WP-T06b; RN-COB-01, 02 y 07). Las dos llevan
// `Idempotency-Key`: nace con el primer envío y se reutiliza mientras el cuerpo no cambie.

const idempotentMessage = (cause: unknown, fallback: string) =>
  saleErrorMessage(cause, fallback, true);

/**
 * Lo que falta cobrar tras las señas aplicadas. `covered`: no queda nada (no se manda `payment`);
 * `unknown`: no se puede saber desde acá (lo calcula el servidor).
 */
export type AmountDue =
  | { kind: "known"; pyg: string; appliedPyg: string }
  | { kind: "covered" }
  | { kind: "loading" }
  | { kind: "unknown" };

function useSaleAction(onDone: () => Promise<void>) {
  const refreshTreasury = useRefreshTreasury();
  return useKeyedAction(idempotentMessage, async () => {
    refreshTreasury();
    await onDone();
  });
}

export function ConfirmPaymentDialog({
  order,
  due,
  onDone,
  onClose,
  onCloseFocus,
}: {
  order: SaleOrderDto;
  due: AmountDue;
  /** Relee el pedido y las señas. */
  onDone: () => Promise<void>;
  onClose: () => void;
  onCloseFocus: () => void;
}) {
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const covered = due.kind === "covered";
  const fields = usePaymentFields(!covered);
  const action = useSaleAction(onDone);

  async function submit() {
    const payment = covered ? null : fields.build();
    const parsed = confirmSaleOrderInput.safeParse({
      id: order.id,
      reason: note.trim() === "" ? null : note,
      ...(payment && { payment }),
    });
    setNoteError(parsed.success ? "" : "La nota no puede pasar de 500 caracteres.");
    if (!parsed.success || (!covered && !payment)) return false;
    return action.run(
      parsed.data,
      (key) => api.confirmSaleOrder(parsed.data, key),
      "No se pudo confirmar el pago.",
    );
  }

  return (
    <FormDialog
      title="Confirmar el pago"
      description="Confirmar el pago descuenta el inventario del pedido y registra el cobro en la cuenta elegida. No se puede deshacer desde acá: una venta cobrada se anula, no se edita."
      submitLabel="Confirmar el pago"
      pendingLabel="Confirmando…"
      action={action}
      blocked={due.kind === "loading"}
      onSubmit={submit}
      onClose={onClose}
      onCloseFocus={onCloseFocus}
    >
      {due.kind === "known" && (
        <p>
          A cobrar: <strong className="tabular-nums">{pygOrDash(due.pyg)}</strong>
          {due.appliedPyg !== "0" && ` (ya hay ${pygOrDash(due.appliedPyg)} de señas aplicadas)`}
        </p>
      )}
      {due.kind === "loading" && <p role="status">Calculando lo que falta cobrar…</p>}
      {covered ? (
        <p>No queda nada por cobrar (las señas aplicadas lo cubren): no se registra otro cobro.</p>
      ) : (
        <PaymentFields fields={fields} amountPyg={due.kind === "known" ? due.pyg : null} />
      )}
      <TextField
        id="payment-note"
        label="Nota del cobro (opcional)"
        value={note}
        onChange={(value) => {
          setNote(value);
          setNoteError("");
        }}
        error={noteError || undefined}
      />
    </FormDialog>
  );
}

export function RefundSaleDialog({
  order,
  onDone,
  onClose,
  onCloseFocus,
}: {
  order: SaleOrderDto;
  onDone: () => Promise<void>;
  onClose: () => void;
  onCloseFocus: () => void;
}) {
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [accountId, setAccountId] = useState("");
  const action = useSaleAction(onDone);

  async function submit() {
    const parsed = refundSaleOrderInput.safeParse({
      id: order.id,
      reason,
      ...(accountId !== "" && { accountId }),
    });
    setReasonError(
      parsed.success ? "" : "Escribí el motivo de la anulación: es obligatorio y queda registrado.",
    );
    if (!parsed.success) return false;
    return action.run(
      parsed.data,
      (key) => api.refundSaleOrder(parsed.data, key),
      "No se pudo anular la venta.",
    );
  }

  return (
    <FormDialog
      title="Anular la venta"
      description="La mercadería vuelve al inventario por reversión y el pedido queda «Anulada». Lo cobrado a una cuenta se devuelve. El motivo es obligatorio y queda registrado."
      submitLabel="Anular la venta"
      pendingLabel="Anulando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
      onCloseFocus={onCloseFocus}
    >
      <TextField
        id="refund-reason"
        label="Motivo de la anulación"
        value={reason}
        onChange={(value) => {
          setReason(value);
          setReasonError("");
        }}
        error={reasonError || undefined}
      />
      <RefundAccountField value={accountId} onChange={setAccountId} />
    </FormDialog>
  );
}

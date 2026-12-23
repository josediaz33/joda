import { useRef, useState } from "react";
import {
  createSupplierPaymentInput,
  MAX_ENTRY_REFERENCE_LENGTH,
  reverseSupplierPaymentInput,
  type AccountDto,
  type OrderPaymentsDto,
} from "@joda/contracts";
import { formatMoneyMinor } from "@joda/ui/format/money";
import { api } from "../../api";
import { parseCashAmount, parseCashFxRate } from "../cashbox/cashboxView";
import { useKeyedAction, useRefreshTreasury } from "../treasury/data";
import { AMOUNT_HINT, FormDialog, SelectField, TextField } from "../treasury/forms";
import { occurredAtFor, todayInAsuncion, treasuryErrorMessage } from "../treasury/treasuryView";
import { amountText } from "./supplierPaymentsView";

// Pagar una orden de compra y anular un pago (WP-T06b; RN-TES-11). La API solo paga una orden
// APROBADA: «Aprobar y pagar» aprueba y después paga; si el pago falla, la orden queda aprobada y el
// diálogo lo dice. Las dos operaciones de dinero llevan `Idempotency-Key`.

/** Las cuentas desde las que se puede pagar: una orden en guaraníes no se paga desde dólares. */
function payingAccounts(accounts: readonly AccountDto[], currency: OrderPaymentsDto["currency"]) {
  return accounts.filter(
    (account) => account.archivedAt === null && (currency === "USD" || account.currency === "PYG"),
  );
}

export function PayOrderDialog({
  payments,
  accounts,
  approve,
  onSettled,
  onClose,
}: {
  payments: OrderPaymentsDto;
  accounts: readonly AccountDto[];
  /** La orden todavía no está aprobada: se aprueba antes de pagar. */
  approve: boolean;
  /** Relee la orden y sus pagos. */
  onSettled: () => Promise<void>;
  onClose: () => void;
}) {
  const orderId = payments.purchaseOrderId;
  const currency = payments.currency;
  const [today] = useState(() => todayInAsuncion());
  // Si la orden ya quedó aprobada en este diálogo, reintentar solo paga.
  const [mustApprove] = useState(approve);
  const approved = useRef(false);
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState(() => amountText(payments.remainingMinor, currency));
  const [fx, setFx] = useState("");
  const [reference, setReference] = useState("");
  const [day, setDay] = useState(today);
  const [errors, setErrors] = useState<{
    account?: string;
    amount?: string;
    fx?: string;
    day?: string;
  }>({});
  const refreshTreasury = useRefreshTreasury();
  const action = useKeyedAction(
    (cause, fallback) => {
      if (!mustApprove) return treasuryErrorMessage(cause, fallback);
      return approved.current
        ? `La orden quedó aprobada, pero el pago no se registró. ${treasuryErrorMessage(cause, fallback)}`
        : treasuryErrorMessage(cause, "No se pudo aprobar la orden.");
    },
    async () => {
      refreshTreasury();
      await onSettled();
    },
  );
  const options = payingAccounts(accounts, currency);
  const account = options.find((candidate) => candidate.id === accountId);

  async function approveOrder() {
    if (!mustApprove || approved.current) return;
    try {
      await api.approvePurchaseOrder({ id: orderId });
    } catch (cause) {
      // Pudo haberse aprobado igual (respuesta perdida, u otra persona): se pregunta antes de fallar.
      const current = await api.purchaseOrderById(orderId).catch(() => null);
      if (current?.status !== "approved") throw cause;
    }
    approved.current = true;
  }

  async function submit() {
    const found: typeof errors = {};
    const amountMinor = parseCashAmount(amount, currency);
    const fxRate = currency === "USD" ? parseCashFxRate(fx) : null;
    if (!account) found.account = "Elegí la cuenta de la que sale.";
    if (currency === "USD" && fxRate === null) {
      found.fx = "Escribí el tipo de cambio del día (por ejemplo, 7.300).";
    }
    if (amountMinor === null || BigInt(amountMinor) <= 0n) {
      found.amount = "Escribí un importe mayor a cero, por ejemplo 150.000.";
    } else if (BigInt(amountMinor) > BigInt(payments.remainingMinor)) {
      found.amount = `Falta pagar ${formatMoneyMinor(payments.remainingMinor, currency)}: no se paga de más.`;
    }
    if (account && !account.isCashbox && day > today) found.day = "La fecha no puede ser futura.";
    const occurredAt = !account || account.isCashbox ? undefined : occurredAtFor(day, today);
    const parsed = createSupplierPaymentInput.safeParse({
      purchaseOrderId: orderId,
      accountId,
      amountMinor: amountMinor ?? "",
      ...(fxRate !== null && { fxRateToPyg: fxRate }),
      ...(reference.trim() !== "" && { reference }),
      ...(occurredAt !== undefined && { occurredAt }),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "fxRateToPyg") found.fx = "Revisá el tipo de cambio.";
      }
    }
    setErrors(found);
    if (!parsed.success || Object.keys(found).length > 0) return false;
    return action.run(
      parsed.data,
      async (key) => {
        await approveOrder();
        await api.createSupplierPayment(parsed.data, key);
      },
      "No se pudo registrar el pago.",
    );
  }

  const label = mustApprove ? "Aprobar y pagar" : "Pagar";
  return (
    <FormDialog
      title={label}
      description={
        mustApprove
          ? `Primero se aprueba la orden y después se registra el pago. Falta pagar ${formatMoneyMinor(payments.remainingMinor, currency)}.`
          : `Falta pagar ${formatMoneyMinor(payments.remainingMinor, currency)}. El importe es en la moneda de la orden.`
      }
      submitLabel={label}
      pendingLabel="Registrando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <SelectField
        id="pay-account"
        label="Desde la cuenta"
        value={accountId}
        onChange={setAccountId}
        options={[
          { value: "", label: "Elegí una cuenta" },
          ...options.map((candidate) => ({
            value: candidate.id,
            label: `${candidate.name} (${formatMoneyMinor(candidate.balanceMinor, candidate.currency)})`,
          })),
        ]}
        error={errors.account}
      />
      <TextField
        id="pay-amount"
        label={currency === "PYG" ? "Importe (Gs.)" : "Importe (USD)"}
        value={amount}
        onChange={setAmount}
        error={errors.amount}
        hint={currency === "USD" ? AMOUNT_HINT : undefined}
        inputMode="decimal"
      />
      {currency === "USD" && (
        <TextField
          id="pay-fx"
          label="Tipo de cambio (Gs. por dólar)"
          value={fx}
          onChange={setFx}
          error={errors.fx}
          hint={
            account?.currency === "PYG"
              ? "De la cuenta en guaraníes sale el valor a este cambio."
              : undefined
          }
          inputMode="decimal"
        />
      )}
      <TextField
        id="pay-reference"
        label="Comprobante (opcional)"
        value={reference}
        onChange={setReference}
        hint="Número de factura o recibo, o un enlace."
        maxLength={MAX_ENTRY_REFERENCE_LENGTH}
      />
      {account?.isCashbox ? (
        <p className="text-sm text-text-secondary">
          Desde la caja el pago es de ahora y pide la caja abierta.
        </p>
      ) : (
        <TextField
          id="pay-date"
          label="Fecha"
          type="date"
          value={day}
          max={today}
          onChange={setDay}
          error={errors.day}
        />
      )}
    </FormDialog>
  );
}

export function ReversePaymentDialog({
  paymentId,
  what,
  onSettled,
  onClose,
}: {
  paymentId: string;
  /** Qué se anula, para que se lea en el diálogo. */
  what: string;
  onSettled: () => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const refreshTreasury = useRefreshTreasury();
  const action = useKeyedAction(treasuryErrorMessage, async () => {
    refreshTreasury();
    await onSettled();
  });

  async function submit() {
    const parsed = reverseSupplierPaymentInput.safeParse({ paymentId, reason });
    setError(parsed.success ? "" : "Escribí el motivo: queda registrado.");
    if (!parsed.success) return false;
    return action.run(
      parsed.data,
      (key) => api.reverseSupplierPayment(parsed.data, key),
      "No se pudo anular el pago.",
    );
  }

  return (
    <FormDialog
      title="Anular pago"
      description={`${what}. Se registra el pago inverso: el original no se borra y la plata vuelve a la cuenta.`}
      submitLabel="Anular pago"
      pendingLabel="Anulando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        id="reverse-payment-reason"
        label="Motivo"
        value={reason}
        onChange={setReason}
        error={error || undefined}
        maxLength={200}
      />
    </FormDialog>
  );
}

import { useRef, useState, type FormEvent } from "react";
import {
  applyCustomerDepositInput,
  createCustomerDepositInput,
  refundCustomerDepositInput,
  type CustomerDepositDto,
  type SaleOrderDto,
} from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { api } from "../../api";
import { newIdempotencyKey } from "../inventory/idempotency";
import { DIALOG_HEADER, TOUCH_FIELD } from "../layout/touch";
import { appCodeOf } from "../decants/decantErrors";
import { useRefreshTreasury } from "../treasury/data";
import { CashClosedLink } from "../treasury/forms";
import { PaymentFields, RefundAccountField, usePaymentFields } from "./PaymentFields";
import { isStaleSaleError, saleDialogErrorMessage } from "./salesErrors";
import { parsePygText, pygOrDash } from "./salesView";

// Señas del cliente de un pedido (WP-E08, WP-C20; RF-VTA-07/08, RN-SEN). Tres operaciones, un
// diálogo: registrar una seña nueva, aplicarla al pedido o devolver parte del pasivo. Las tres
// llevan `Idempotency-Key` (docs/api-conventions.md §5): nace al abrir y se REUTILIZA al reintentar
// el MISMO cuerpo; cambiar el importe, el motivo o cualquier campo genera una clave nueva. La
// validación sale de los esquemas de `packages/contracts`, nunca de una copia.
// WP-T06b: registrar manda siempre dónde entra la plata (`payment`) y devolver, de qué cuenta sale.

export type DepositDialogMode =
  | { kind: "create"; order: SaleOrderDto; canLink: boolean }
  | { kind: "apply"; order: SaleOrderDto; deposit: CustomerDepositDto }
  | { kind: "refund"; deposit: CustomerDepositDto };

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

const AMOUNT_ERROR = "Escribí un importe en guaraníes: solo dígitos y mayor a cero.";

interface FieldErrors {
  amount?: string;
  reason?: string;
  expiresAt?: string;
  notes?: string;
}

function titleOf(mode: DepositDialogMode): string {
  if (mode.kind === "create") return "Registrar una seña";
  if (mode.kind === "apply") return "Aplicar la seña al pedido";
  return "Devolver parte de la seña";
}

export function DepositDialog({
  mode,
  onClose,
  onDone,
  onStale,
  onCloseFocus,
}: {
  mode: DepositDialogMode;
  onClose: () => void;
  /** La operación se registró: la pantalla relee el pedido y las señas. */
  onDone: () => void;
  onStale: () => void;
  onCloseFocus: () => void;
}) {
  const [amountText, setAmountText] = useState("");
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [notes, setNotes] = useState("");
  const [link, setLink] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [refundAccountId, setRefundAccountId] = useState("");
  const payment = usePaymentFields(mode.kind === "create");
  const refreshTreasury = useRefreshTreasury();
  const [submitting, setSubmitting] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const keyRef = useRef<{ key: string; body: string } | null>(null);

  function build(): {
    errors: FieldErrors;
    run?: (key: string) => Promise<unknown>;
    body?: string;
  } {
    const amount = parsePygText(amountText);
    const found: FieldErrors = {};
    if (mode.kind === "create") {
      const collected = payment.build();
      const parsed = createCustomerDepositInput.safeParse({
        customerId: mode.order.customerId,
        amountPyg: amount ?? "",
        saleOrderId: link ? mode.order.id : null,
        expiresAt: expiresAt === "" ? null : expiresAt,
        notes: notes.trim() === "" ? null : notes,
        ...(collected && { payment: collected }),
      });
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const field = String(issue.path[0]);
          if (field === "amountPyg") found.amount = AMOUNT_ERROR;
          if (field === "expiresAt") found.expiresAt = "La fecha de vencimiento no es válida.";
          if (field === "notes") found.notes = "Las notas no pueden pasar de 1000 caracteres.";
        }
        return { errors: found };
      }
      // Sin cuenta no se registra: la seña siempre dice dónde entró la plata.
      if (!collected) return { errors: found };
      return {
        errors: found,
        body: JSON.stringify(parsed.data),
        run: (key) => api.createDeposit(parsed.data, key),
      };
    }
    if (mode.kind === "apply") {
      const parsed = applyCustomerDepositInput.safeParse({
        depositId: mode.deposit.id,
        saleOrderId: mode.order.id,
        amountPyg: amount ?? "",
      });
      if (!parsed.success) return { errors: { amount: AMOUNT_ERROR } };
      if (BigInt(parsed.data.amountPyg) > BigInt(mode.deposit.availablePyg)) {
        return {
          errors: {
            amount: `La seña solo tiene ${pygOrDash(mode.deposit.availablePyg)} disponibles.`,
          },
        };
      }
      return {
        errors: found,
        body: JSON.stringify(parsed.data),
        run: (key) => api.applyDeposit(parsed.data, key),
      };
    }
    const parsed = refundCustomerDepositInput.safeParse({
      depositId: mode.deposit.id,
      amountPyg: amount ?? "",
      reason,
      ...(refundAccountId !== "" && { accountId: refundAccountId }),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0]);
        if (field === "amountPyg") found.amount = AMOUNT_ERROR;
        if (field === "reason") {
          found.reason = "Escribí el motivo de la devolución: es obligatorio y queda registrado.";
        }
      }
      return { errors: found };
    }
    if (BigInt(parsed.data.amountPyg) > BigInt(mode.deposit.availablePyg)) {
      return {
        errors: {
          amount: `Solo se pueden devolver los ${pygOrDash(mode.deposit.availablePyg)} disponibles.`,
        },
      };
    }
    return {
      errors: found,
      body: JSON.stringify(parsed.data),
      run: (key) => api.refundDeposit(parsed.data, key),
    };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    setErrorCode(null);
    const built = build();
    setErrors(built.errors);
    if (!built.run || built.body === undefined) {
      if (built.errors.amount) amountRef.current?.focus();
      else if (built.errors.reason) reasonRef.current?.focus();
      return;
    }
    const previous = keyRef.current;
    if (!previous || previous.body !== built.body) {
      keyRef.current = { key: newIdempotencyKey(), body: built.body };
    }
    setSubmitting(true);
    try {
      await built.run(keyRef.current!.key);
      refreshTreasury();
      onDone();
      onClose();
    } catch (cause) {
      setError(saleDialogErrorMessage(cause, "No se pudo registrar la operación de la seña."));
      setErrorCode(appCodeOf(cause));
      if (isStaleSaleError(cause)) onStale();
    } finally {
      setSubmitting(false);
    }
  }

  const available = mode.kind === "create" ? null : pygOrDash(mode.deposit.availablePyg);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogContent
        className="max-h-[min(88vh,40rem)] overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onCloseFocus();
        }}
      >
        <DialogHeader className={DIALOG_HEADER}>
          <DialogTitle>{titleOf(mode)}</DialogTitle>
          <DialogDescription>
            {mode.kind === "create" &&
              "La seña es plata del cliente que JODA todavía le debe en mercadería: no es un ingreso hasta que se aplica a una venta cobrada."}
            {mode.kind === "apply" &&
              `Disponible en la seña: ${available}. Se descuenta del total del pedido al cobrarlo.`}
            {mode.kind === "refund" &&
              `Disponible para devolver: ${available}. La devolución queda registrada con su motivo.`}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
          <div>
            <label htmlFor="deposit-amount" className="mb-1 block font-semibold">
              Importe (Gs.)
            </label>
            <input
              ref={amountRef}
              id="deposit-amount"
              name="amount"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={amountText}
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={errors.amount ? "deposit-amount-error" : undefined}
              className={inputClass}
              onChange={(event) => {
                setAmountText(event.target.value);
                setErrors((previous) => ({ ...previous, amount: undefined }));
              }}
            />
            {errors.amount && (
              <p id="deposit-amount-error" role="alert" className="mt-1 text-sm text-error">
                {errors.amount}
              </p>
            )}
          </div>
          {mode.kind === "create" && (
            <PaymentFields fields={payment} amountPyg={parsePygText(amountText) || null} />
          )}
          {mode.kind === "refund" && (
            <RefundAccountField value={refundAccountId} onChange={setRefundAccountId} />
          )}
          {mode.kind === "refund" && (
            <div>
              <label htmlFor="deposit-reason" className="mb-1 block font-semibold">
                Motivo
              </label>
              <input
                ref={reasonRef}
                id="deposit-reason"
                name="reason"
                type="text"
                autoComplete="off"
                value={reason}
                aria-invalid={errors.reason ? true : undefined}
                aria-describedby={errors.reason ? "deposit-reason-error" : undefined}
                className={inputClass}
                onChange={(event) => {
                  setReason(event.target.value);
                  setErrors((previous) => ({ ...previous, reason: undefined }));
                }}
              />
              {errors.reason && (
                <p id="deposit-reason-error" role="alert" className="mt-1 text-sm text-error">
                  {errors.reason}
                </p>
              )}
            </div>
          )}
          {mode.kind === "create" && (
            <>
              <div>
                <label htmlFor="deposit-expires" className="mb-1 block font-semibold">
                  Vence el (opcional)
                </label>
                <input
                  id="deposit-expires"
                  name="expiresAt"
                  type="date"
                  value={expiresAt}
                  aria-invalid={errors.expiresAt ? true : undefined}
                  aria-describedby={errors.expiresAt ? "deposit-expires-error" : undefined}
                  className={inputClass}
                  onChange={(event) => {
                    setExpiresAt(event.target.value);
                    setErrors((previous) => ({ ...previous, expiresAt: undefined }));
                  }}
                />
                {errors.expiresAt && (
                  <p id="deposit-expires-error" role="alert" className="mt-1 text-sm text-error">
                    {errors.expiresAt}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="deposit-notes" className="mb-1 block font-semibold">
                  Notas (opcional)
                </label>
                <input
                  id="deposit-notes"
                  name="notes"
                  type="text"
                  autoComplete="off"
                  value={notes}
                  aria-invalid={errors.notes ? true : undefined}
                  aria-describedby={errors.notes ? "deposit-notes-error" : undefined}
                  className={inputClass}
                  onChange={(event) => {
                    setNotes(event.target.value);
                    setErrors((previous) => ({ ...previous, notes: undefined }));
                  }}
                />
                {errors.notes && (
                  <p id="deposit-notes-error" role="alert" className="mt-1 text-sm text-error">
                    {errors.notes}
                  </p>
                )}
              </div>
              {mode.canLink && (
                <label className="flex items-center gap-2 max-md:min-h-11">
                  <input
                    type="checkbox"
                    checked={link}
                    onChange={(event) => setLink(event.target.checked)}
                  />
                  Engancharla a este pedido
                </label>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-error">
              {error}
            </p>
          )}
          <CashClosedLink code={errorCode} />
          <div className="flex justify-end gap-2 max-sm:flex-col">
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              Volver
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting
                ? "Registrando…"
                : mode.kind === "create"
                  ? "Registrar seña"
                  : mode.kind === "apply"
                    ? "Aplicar seña"
                    : "Devolver"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

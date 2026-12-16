import { useRef, useState, type FormEvent } from "react";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { newIdempotencyKey } from "../inventory/idempotency";
import { DIALOG_HEADER, TOUCH_FIELD } from "../layout/touch";
import { isStaleSaleError, saleErrorMessage } from "./salesErrors";

// Confirmación con motivo para las acciones de una venta (WP-E08): confirmar el pago, anular una
// venta cobrada y cancelar un pedido. El campo del motivo NO se precarga. Cuando la acción es
// irreversible (`idempotent`), la `Idempotency-Key` nace al abrir el diálogo y se REUTILIZA si el
// envío falla sin saber si llegó (red, 500): reintentar no repite el efecto. Cambiar el motivo (otro
// cuerpo) genera una clave nueva (docs/api-conventions.md §5).

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

export function ReasonDialog({
  title,
  description,
  reasonLabel,
  reasonHint,
  confirmLabel,
  pendingLabel,
  errorFallback,
  idempotent,
  validate,
  onConfirm,
  onClose,
  onStale,
  onCloseFocus,
}: {
  title: string;
  description: string;
  reasonLabel: string;
  reasonHint?: string;
  confirmLabel: string;
  pendingLabel: string;
  errorFallback: string;
  idempotent: boolean;
  /** Valida el motivo con el esquema del contrato; devuelve el mensaje o `""` si está bien. */
  validate: (reason: string) => string;
  /** Hace la acción. Si lanza, el diálogo muestra el error y queda abierto. */
  onConfirm: (reason: string, idempotencyKey: string) => Promise<void>;
  onClose: () => void;
  /** La API dijo que lo que se ve quedó viejo: hay que releerlo. */
  onStale: () => void;
  onCloseFocus: () => void;
}) {
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const reasonRef = useRef<HTMLInputElement>(null);
  const keyRef = useRef<{ key: string; reason: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    const message = validate(reason);
    setReasonError(message);
    if (message) {
      reasonRef.current?.focus();
      return;
    }
    const trimmed = reason.trim();
    const previous = keyRef.current;
    if (!previous || previous.reason !== trimmed) {
      keyRef.current = { key: newIdempotencyKey(), reason: trimmed };
    }
    setSubmitting(true);
    try {
      await onConfirm(reason, keyRef.current!.key);
      onClose();
    } catch (cause) {
      setError(saleErrorMessage(cause, errorFallback, idempotent));
      if (isStaleSaleError(cause)) onStale();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Mientras se envía no se puede cerrar: se perdería el resultado de una acción en curso.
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
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
          <div>
            <label htmlFor="sale-action-reason" className="mb-1 block font-semibold">
              {reasonLabel}
            </label>
            <input
              ref={reasonRef}
              id="sale-action-reason"
              name="reason"
              type="text"
              autoComplete="off"
              value={reason}
              aria-invalid={reasonError ? true : undefined}
              aria-describedby={
                [
                  reasonHint ? "sale-action-reason-hint" : "",
                  reasonError ? "sale-action-reason-error" : "",
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              className={inputClass}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError("");
              }}
            />
            {reasonHint && (
              <p id="sale-action-reason-hint" className="mt-1 text-sm text-text-secondary">
                {reasonHint}
              </p>
            )}
            {reasonError && (
              <p id="sale-action-reason-error" role="alert" className="mt-1 text-sm text-error">
                {reasonError}
              </p>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-error">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 max-sm:flex-col-reverse">
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              Volver
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? pendingLabel : confirmLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

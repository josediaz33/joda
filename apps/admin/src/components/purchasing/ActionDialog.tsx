import { useRef, useState, type FormEvent } from "react";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { DIALOG_HEADER, TOUCH_FIELD } from "../layout/touch";
import { isStalePurchasingError, purchasingErrorMessage } from "./purchasingErrors";

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

// Confirmación de una acción de compras (WP-E09): una transición de la orden o cancelar un borrador de
// recepción. Con `reasonLabel`, pide un motivo obligatorio que queda en el historial; el campo no se
// precarga. Ninguna de estas acciones lleva `Idempotency-Key`: repetirlas tras un error incierto se
// rechaza por el estado (409), no duplica nada.
export function ActionDialog({
  title,
  description,
  reasonLabel,
  reasonSchema,
  confirmLabel,
  pendingLabel,
  errorFallback,
  onConfirm,
  onClose,
  onStale,
}: {
  title: string;
  description: string;
  reasonLabel?: string;
  /** El esquema del motivo en packages/contracts (obligatorio cuando hay `reasonLabel`). */
  reasonSchema?: { safeParse: (value: unknown) => { success: boolean } };
  confirmLabel: string;
  pendingLabel: string;
  errorFallback: string;
  onConfirm: (reason: string | null) => Promise<void>;
  onClose: () => void;
  onStale: () => void;
}) {
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const reasonRef = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    if (
      reasonLabel &&
      (reason.trim() === "" || reasonSchema?.safeParse(reason).success === false)
    ) {
      setReasonError("Escribí el motivo: queda en el historial de la orden.");
      reasonRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(reasonLabel ? reason.trim() : null);
      onClose();
    } catch (cause) {
      setError(purchasingErrorMessage(cause, errorFallback));
      if (isStalePurchasingError(cause)) onStale();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className={DIALOG_HEADER}>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
          {reasonLabel && (
            <div>
              <label htmlFor="purchasing-action-reason" className="mb-1 block font-semibold">
                {reasonLabel}
              </label>
              <input
                ref={reasonRef}
                id="purchasing-action-reason"
                type="text"
                autoComplete="off"
                value={reason}
                aria-invalid={reasonError ? true : undefined}
                aria-describedby={reasonError ? "purchasing-action-reason-error" : undefined}
                className={inputClass}
                onChange={(event) => {
                  setReason(event.target.value);
                  setReasonError("");
                }}
              />
              {reasonError && (
                <p
                  id="purchasing-action-reason-error"
                  role="alert"
                  className="mt-1 text-sm text-error"
                >
                  {reasonError}
                </p>
              )}
            </div>
          )}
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

import { useState } from "react";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { DIALOG_HEADER } from "../layout/touch";
import { isStaleSaleError, saleErrorMessage } from "./salesErrors";

// Confirmación sin motivo para una acción que no lleva `Idempotency-Key` (borrar un borrador).
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  pendingLabel,
  errorFallback,
  onConfirm,
  onClose,
  onStale,
  onCloseFocus,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  pendingLabel: string;
  errorFallback: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
  onStale: () => void;
  onCloseFocus: () => void;
}) {
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function confirm() {
    if (submitting) return;
    setError("");
    setSubmitting(true);
    try {
      await onConfirm();
      onClose();
    } catch (cause) {
      setError(saleErrorMessage(cause, errorFallback));
      if (isStaleSaleError(cause)) onStale();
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
      <DialogContent
        className="sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onCloseFocus();
        }}
      >
        <DialogHeader className={DIALOG_HEADER}>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 max-sm:flex-col-reverse">
          <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
            Volver
          </Button>
          <Button type="button" disabled={submitting} onClick={() => void confirm()}>
            {submitting ? pendingLabel : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

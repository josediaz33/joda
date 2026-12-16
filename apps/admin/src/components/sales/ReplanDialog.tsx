import { useRef, useState, type FormEvent } from "react";
import { planDecantInput, type AdminUndeliveredDecantSale } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { api } from "../../api";
import { decantErrorMessage } from "../decants/decantErrors";
import { DIALOG_HEADER, TOUCH_FIELD } from "../layout/touch";

// Replanificar una venta cobrada cuya orden de fraccionamiento se canceló (WP-C13i, WP-E08): una orden
// NUEVA para la misma línea de la venta (`inventory.decant.plan`, permiso `inventory.decant:plan`). La
// cantidad sale de la línea vendida; el frasco de origen es opcional (si se omite, la API elige). Se
// valida con `planDecantInput` de `packages/contracts`. Planificar no es idempotente: el envío se
// bloquea mientras está en curso y, si no se sabe si llegó, se pide mirar la cola antes de repetir.

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

export function ReplanDialog({
  line,
  onClose,
  onDone,
  onCloseFocus,
}: {
  line: AdminUndeliveredDecantSale;
  onClose: () => void;
  onDone: () => void;
  onCloseFocus: () => void;
}) {
  const [qty, setQty] = useState(line.qty);
  const [sourceLotId, setSourceLotId] = useState("");
  const [qtyError, setQtyError] = useState("");
  const [lotError, setLotError] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const qtyRef = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    const parsed = planDecantInput.safeParse({
      saleOrderLineId: line.saleOrderLineId,
      targetVariantId: line.variantId,
      qtyUnits: /^[1-9]\d{0,5}$/.test(qty.trim()) ? Number(qty.trim()) : 0,
      ...(sourceLotId.trim() === "" ? {} : { sourceLotId: sourceLotId.trim() }),
    });
    const issues = parsed.success ? [] : parsed.error.issues.map((issue) => String(issue.path[0]));
    setQtyError(issues.includes("qtyUnits") ? "La cantidad es un número entero mayor a cero." : "");
    setLotError(
      issues.includes("sourceLotId")
        ? "El frasco de origen tiene que ser un identificador válido (UUID) o quedar vacío."
        : "",
    );
    if (!parsed.success) {
      if (issues.includes("qtyUnits")) qtyRef.current?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await api.planDecantOrder(parsed.data);
      onDone();
      onClose();
    } catch (cause) {
      setError(decantErrorMessage(cause, "No se pudo replanificar la venta."));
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
        className="max-h-[min(88vh,40rem)] overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onCloseFocus();
        }}
      >
        <DialogHeader className={DIALOG_HEADER}>
          <DialogTitle>Replanificar {line.saleCode}</DialogTitle>
          <DialogDescription>
            Crea una orden de fraccionamiento nueva para {line.sku}. La venta ya está cobrada: la
            orden se ejecuta con el pedido cobrado.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
          <div>
            <label htmlFor="replan-qty" className="mb-1 block font-semibold">
              Cantidad de decants
            </label>
            <input
              ref={qtyRef}
              id="replan-qty"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={qty}
              className={inputClass}
              aria-invalid={qtyError ? true : undefined}
              aria-describedby={qtyError ? "replan-qty-error" : undefined}
              onChange={(event) => {
                setQty(event.target.value);
                setQtyError("");
              }}
            />
            {qtyError && (
              <p id="replan-qty-error" role="alert" className="mt-1 text-sm text-error">
                {qtyError}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="replan-lot" className="mb-1 block font-semibold">
              Frasco de origen (opcional)
            </label>
            <input
              id="replan-lot"
              type="text"
              autoComplete="off"
              value={sourceLotId}
              className={inputClass}
              aria-invalid={lotError ? true : undefined}
              aria-describedby={lotError ? "replan-lot-hint replan-lot-error" : "replan-lot-hint"}
              onChange={(event) => {
                setSourceLotId(event.target.value);
                setLotError("");
              }}
            />
            <p id="replan-lot-hint" className="mt-1 text-sm text-text-secondary">
              Si lo dejás vacío, la API elige el frasco abierto con saldo.
            </p>
            {lotError && (
              <p id="replan-lot-error" role="alert" className="mt-1 text-sm text-error">
                {lotError}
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
              {submitting ? "Replanificando…" : "Replanificar"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

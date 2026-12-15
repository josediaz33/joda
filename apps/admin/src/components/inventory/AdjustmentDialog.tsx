import { useEffect, useRef, useState, type FormEvent } from "react";
import { createAdjustmentInput, type AdminLot, type AdminMovement } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { api } from "../../api";
import { newIdempotencyKey } from "./idempotency";
import { DIALOG_HEADER, TOUCH_FIELD } from "../layout/touch";
import { inventoryErrorMessage, isStaleLotError, isUncertainOutcome } from "./inventoryErrors";
import {
  balanceAfter,
  lotRef,
  parseSignedQuantity,
  safeQuantity,
  signedQuantity,
} from "./inventoryView";

// Ajuste manual de inventario (WP-E06, RF-INV-04, ADR-007). El ledger es append-only: la pantalla
// NO edita un saldo ni un movimiento, solo agrega un movimiento `adjustment` con cantidad con signo.
// El motivo es OBLIGATORIO y el campo NO se precarga (con un motivo por defecto, un Enter lo
// firmaría sin que nadie lo haya escrito). Dos pasos: se completa, se revisa y recién ahí se confirma.
// Cada confirmación lleva una `Idempotency-Key` que nace al entrar a la revisión y se REUTILIZA si el
// envío falla sin saber si llegó (red, 500): reintentar no duplica el ajuste. Cambiar la cantidad o el
// motivo (otro cuerpo) genera una clave nueva; volver y revisar lo mismo, no.

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

type Step = "form" | "review" | "done";

export function AdjustmentDialog({
  lot,
  onClose,
  onAdjusted,
  onStale,
  onCloseFocus,
}: {
  lot: AdminLot;
  onClose: () => void;
  /** El ajuste ya se registró: el lote se relee, pero el diálogo sigue abierto con el resultado. */
  onAdjusted: (movement: AdminMovement) => void;
  /** La API dijo que el lote que se ve quedó viejo: hay que releerlo. */
  onStale: () => void;
  onCloseFocus: () => void;
}) {
  const [step, setStep] = useState<Step>("form");
  const [qtyText, setQtyText] = useState("");
  const [reason, setReason] = useState("");
  const [qtyError, setQtyError] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [qty, setQty] = useState(0);
  // El saldo con el que se revisó: al registrarse el ajuste el lote se relee y `lot.onHand` ya lo incluye.
  const [baseline, setBaseline] = useState(0);
  const [movement, setMovement] = useState<AdminMovement | null>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const keyRef = useRef<{ key: string; qty: number; reason: string } | null>(null);
  const cameFromReview = useRef(false);
  const uom = lot.uom;
  const ref = lotRef(lot);

  // Al pasar de paso el botón que se apretó desaparece: el foco va al panel nuevo; al volver de la
  // revisión, al campo de la cantidad.
  useEffect(() => {
    if (step !== "form") {
      cameFromReview.current = true;
      reviewRef.current?.focus();
    } else if (cameFromReview.current) {
      qtyRef.current?.focus();
    }
  }, [step]);

  function review(event: FormEvent) {
    event.preventDefault();
    setError("");
    const parsed = parseSignedQuantity(qtyText, uom);
    const quantityMessage = parsed.ok ? "" : parsed.message;
    let nextQtyError = quantityMessage;
    if (parsed.ok && balanceAfter(lot.onHand, parsed.value, uom) < 0) {
      nextQtyError = `El ajuste dejaría el saldo en negativo: el lote tiene ${safeQuantity(lot.onHand, uom)}. El saldo nunca es negativo.`;
    }
    // El motivo y la forma de la entrada los valida el esquema del contrato (no una copia).
    const contract = createAdjustmentInput.safeParse({
      lotId: lot.id,
      qty: parsed.ok ? parsed.value : 1,
      reason,
    });
    const reasonInvalid =
      !contract.success && contract.error.issues.some((issue) => issue.path[0] === "reason");
    const nextReasonError = reasonInvalid
      ? "Escribí el motivo del ajuste: es obligatorio y queda registrado."
      : "";
    setQtyError(nextQtyError);
    setReasonError(nextReasonError);
    if (nextQtyError) {
      qtyRef.current?.focus();
      return;
    }
    if (nextReasonError) {
      reasonRef.current?.focus();
      return;
    }
    if (parsed.ok) {
      const trimmed = reason.trim();
      const previous = keyRef.current;
      if (!previous || previous.qty !== parsed.value || previous.reason !== trimmed) {
        keyRef.current = { key: newIdempotencyKey(), qty: parsed.value, reason: trimmed };
      }
      setQty(parsed.value);
      setBaseline(lot.onHand);
      setStep("review");
    }
  }

  async function confirm() {
    setError("");
    setSubmitting(true);
    try {
      const created = await api.createAdjustment(
        createAdjustmentInput.parse({ lotId: lot.id, qty, reason }),
        keyRef.current?.key ?? newIdempotencyKey(),
      );
      setMovement(created);
      setStep("done");
      onAdjusted(created);
    } catch (cause) {
      setError(
        inventoryErrorMessage(cause, "No se pudo registrar el ajuste. Intentá de nuevo.", {
          action: "adjust",
          uom,
        }),
      );
      // Sin saber si se registró (red, 500), se relee: el historial dice si el ajuste ya está.
      if (isStaleLotError(cause) || isUncertainOutcome(cause)) onStale();
    } finally {
      setSubmitting(false);
    }
  }

  // La proyección con la que se revisó, antes de enviar. Tras el envío se muestra el saldo releído.
  const resulting = (() => {
    try {
      return safeQuantity(balanceAfter(baseline, qty, uom), uom);
    } catch {
      return "—";
    }
  })();

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Mientras se envía no se puede cerrar: se perdería el resultado (o el error) de un ajuste
        // que sigue en curso en el servidor.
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
        {step === "done" && movement ? (
          <div ref={reviewRef} tabIndex={-1} className="space-y-4 outline-none">
            <DialogHeader className={DIALOG_HEADER}>
              <DialogTitle>Ajuste registrado</DialogTitle>
              <DialogDescription>
                Se agregó el movimiento {movement.id} al lote {ref}: {signedQuantity(qty, uom)}. El
                historial del lote ya lo muestra.
              </DialogDescription>
            </DialogHeader>
            <p role="status">
              {lot.onHand === baseline
                ? "Actualizando el saldo del lote…"
                : `Saldo del lote: ${safeQuantity(lot.onHand, uom)}.`}
            </p>
            <div className="flex justify-end">
              <Button type="button" onClick={onClose}>
                Cerrar
              </Button>
            </div>
          </div>
        ) : step === "review" ? (
          <div ref={reviewRef} tabIndex={-1} className="space-y-4 outline-none">
            <DialogHeader className={DIALOG_HEADER}>
              <DialogTitle>Confirmar ajuste</DialogTitle>
              <DialogDescription>
                Revisá antes de registrar. El ajuste queda en el historial y no se puede editar ni
                borrar: un error se corrige con otro ajuste.
              </DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 border-y border-border-subtle py-3">
              <dt className="text-text-secondary">Lote</dt>
              <dd>{ref}</dd>
              <dt className="text-text-secondary">Ajuste</dt>
              <dd className="font-semibold">{signedQuantity(qty, uom)}</dd>
              <dt className="text-text-secondary">Saldo actual</dt>
              <dd>{safeQuantity(baseline, uom)}</dd>
              <dt className="text-text-secondary">Saldo después</dt>
              <dd className="font-semibold">{resulting}</dd>
              <dt className="text-text-secondary">Motivo</dt>
              <dd>{reason.trim()}</dd>
            </dl>
            {error && (
              <p role="alert" className="text-sm text-error">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2 max-sm:flex-col-reverse">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => {
                  setError("");
                  setStep("form");
                }}
              >
                Volver
              </Button>
              <Button type="button" disabled={submitting} onClick={() => void confirm()}>
                {submitting ? "Registrando…" : "Confirmar ajuste"}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader className={DIALOG_HEADER}>
              <DialogTitle>Ajustar el lote {ref}</DialogTitle>
              <DialogDescription>
                Saldo actual: {safeQuantity(lot.onHand, uom)}. Un ajuste suma o resta una cantidad
                con su motivo; no se edita el saldo.
              </DialogDescription>
            </DialogHeader>
            <form className="space-y-4" noValidate onSubmit={review}>
              <div>
                <label htmlFor="adjustment-qty" className="mb-1 block font-semibold">
                  {uom === "ml" ? "Cantidad (ml)" : "Cantidad (unidades)"}
                </label>
                <input
                  ref={qtyRef}
                  id="adjustment-qty"
                  name="qty"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  required
                  aria-required="true"
                  value={qtyText}
                  aria-invalid={qtyError ? true : undefined}
                  aria-describedby={
                    qtyError ? "adjustment-qty-hint adjustment-qty-error" : "adjustment-qty-hint"
                  }
                  className={inputClass}
                  onChange={(event) => {
                    setQtyText(event.target.value);
                    setQtyError("");
                  }}
                />
                <p id="adjustment-qty-hint" className="mt-1 text-sm text-text-secondary">
                  Positiva para sumar lo que se encontró de más; negativa para restar lo que falta.
                </p>
                {qtyError && (
                  <p id="adjustment-qty-error" role="alert" className="mt-1 text-sm text-error">
                    {qtyError}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="adjustment-reason" className="mb-1 block font-semibold">
                  Motivo
                </label>
                <input
                  ref={reasonRef}
                  id="adjustment-reason"
                  name="reason"
                  type="text"
                  autoComplete="off"
                  required
                  aria-required="true"
                  value={reason}
                  aria-invalid={reasonError ? true : undefined}
                  aria-describedby={reasonError ? "adjustment-reason-error" : undefined}
                  className={inputClass}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setReasonError("");
                  }}
                />
                {reasonError && (
                  <p id="adjustment-reason-error" role="alert" className="mt-1 text-sm text-error">
                    {reasonError}
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 max-sm:flex-col-reverse">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancelar
                </Button>
                <Button type="submit">Revisar ajuste</Button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

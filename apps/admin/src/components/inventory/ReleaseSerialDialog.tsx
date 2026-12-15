import { useRef, useState, type FormEvent } from "react";
import {
  releaseSerializedUnitInput,
  type AdminReturnedSerializedUnit,
  type AdminSerializedUnit,
  type SerialReleaseDestination,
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
import { DIALOG_HEADER, TOUCH_FIELD } from "../layout/touch";
import { newIdempotencyKey } from "./idempotency";
import { isUncertainOutcome } from "./inventoryErrors";
import { SERIAL_STATUS_LABEL } from "./inventoryView";
import { isStaleReturnedUnitError, releaseErrorMessage } from "./serialErrors";

// Inspección de un reloj devuelto (WP-E08b, caso borde 14, RN-SER-05). Quien inspecciona elige el
// destino y escribe el motivo; NINGUNO viene elegido ni escrito (un Enter no puede firmar una
// inspección que nadie hizo). La `Idempotency-Key` nace con el primer envío de un destino y un motivo
// y se REUTILIZA si el envío falla sin saber si llegó (red, 500): reintentar no registra dos veces.
// Cambiar el destino o el motivo (otro cuerpo) genera una clave nueva. Sin costos.

const DESTINATIONS: ReadonlyArray<{ value: SerialReleaseDestination; hint: string }> = [
  { value: "available", hint: "Está en condiciones: vuelve a la venta." },
  { value: "quarantine", hint: "Hay que revisarlo más: sigue fuera de la venta." },
  { value: "damaged", hint: "No se puede vender: sigue fuera de la venta." },
  { value: "refurbished", hint: "Se reacondicionó: sigue fuera de la venta hasta decidir." },
];

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

export function ReleaseSerialDialog({
  unit,
  onClose,
  onReleased,
  onStale,
  onCloseFocus,
}: {
  unit: AdminReturnedSerializedUnit;
  onClose: () => void;
  /** La inspección se registró: la cola se relee, pero el diálogo sigue abierto con el resultado. */
  onReleased: (released: AdminSerializedUnit) => void;
  /** La API dijo que la cola que se ve quedó vieja (o no se sabe si se registró): hay que releerla. */
  onStale: () => void;
  onCloseFocus: () => void;
}) {
  const [destination, setDestination] = useState<SerialReleaseDestination | null>(null);
  const [reason, setReason] = useState("");
  const [destinationError, setDestinationError] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [released, setReleased] = useState<AdminSerializedUnit | null>(null);
  const firstOptionRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const keyRef = useRef<{ key: string; destination: string; reason: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    // El motivo y el destino los valida el esquema del contrato (no una copia).
    const parsed = releaseSerializedUnitInput.safeParse({
      serialUnitId: unit.id,
      destination: destination ?? undefined,
      reason,
    });
    const invalid = (field: string) =>
      !parsed.success && parsed.error.issues.some((issue) => issue.path[0] === field);
    const nextDestinationError = invalid("destination")
      ? "Elegí el destino del reloj: es obligatorio."
      : "";
    const nextReasonError = invalid("reason")
      ? "Escribí el motivo de la inspección: es obligatorio y queda registrado."
      : "";
    setDestinationError(nextDestinationError);
    setReasonError(nextReasonError);
    if (nextDestinationError) {
      firstOptionRef.current?.focus();
      return;
    }
    if (nextReasonError || !parsed.success) {
      reasonRef.current?.focus();
      return;
    }

    const body = parsed.data;
    const previous = keyRef.current;
    if (!previous || previous.destination !== body.destination || previous.reason !== body.reason) {
      keyRef.current = {
        key: newIdempotencyKey(),
        destination: body.destination,
        reason: body.reason,
      };
    }
    setSubmitting(true);
    try {
      const result = await api.releaseSerial(body, keyRef.current!.key);
      setReleased(result);
      onReleased(result);
    } catch (cause) {
      setError(releaseErrorMessage(cause));
      if (isStaleReturnedUnitError(cause) || isUncertainOutcome(cause)) onStale();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Mientras se envía no se cierra: se perdería el resultado de una inspección en curso.
        if (!open && !submitting) onClose();
      }}
    >
      <DialogContent
        className="max-h-[min(88vh,42rem)] overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onCloseFocus();
        }}
      >
        {released ? (
          <div className="space-y-4">
            <DialogHeader className={DIALOG_HEADER}>
              <DialogTitle>Inspección registrada</DialogTitle>
              <DialogDescription>
                El reloj {unit.serialNumber} quedó «{SERIAL_STATUS_LABEL[released.status]}».
                {released.status === "available"
                  ? " Vuelve a contar como disponible para la venta."
                  : " Sigue fuera de la venta."}
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end">
              <Button type="button" onClick={onClose}>
                Cerrar
              </Button>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader className={DIALOG_HEADER}>
              <DialogTitle>Inspeccionar {unit.serialNumber}</DialogTitle>
              <DialogDescription>
                {`${unit.productName} · ${unit.sku}${
                  unit.returnedOrderCode
                    ? `, devuelto por la anulación de ${unit.returnedOrderCode}`
                    : ""
                }. Elegí a dónde va el reloj y por qué: queda en la auditoría.`}
              </DialogDescription>
            </DialogHeader>
            <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
              <fieldset
                aria-describedby={destinationError ? "release-destination-error" : undefined}
              >
                <legend className="mb-1 font-semibold">Destino</legend>
                <div className="space-y-2">
                  {DESTINATIONS.map((option, index) => (
                    <label key={option.value} className="flex items-start gap-2 max-sm:min-h-11">
                      <input
                        ref={index === 0 ? firstOptionRef : undefined}
                        type="radio"
                        name="destination"
                        value={option.value}
                        className="mt-1"
                        checked={destination === option.value}
                        onChange={() => {
                          setDestination(option.value);
                          setDestinationError("");
                        }}
                      />
                      <span>
                        <span className="font-semibold">{SERIAL_STATUS_LABEL[option.value]}</span>
                        <span className="block text-sm text-text-secondary">{option.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
                {destinationError && (
                  <p
                    id="release-destination-error"
                    role="alert"
                    className="mt-1 text-sm text-error"
                  >
                    {destinationError}
                  </p>
                )}
              </fieldset>
              <div>
                <label htmlFor="release-reason" className="mb-1 block font-semibold">
                  Motivo de la inspección
                </label>
                <textarea
                  ref={reasonRef}
                  id="release-reason"
                  name="reason"
                  rows={3}
                  required
                  aria-required="true"
                  value={reason}
                  aria-invalid={reasonError ? true : undefined}
                  aria-describedby={reasonError ? "release-reason-error" : undefined}
                  className={inputClass}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setReasonError("");
                  }}
                />
                {reasonError && (
                  <p id="release-reason-error" role="alert" className="mt-1 text-sm text-error">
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
                  Cancelar
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Registrando…" : "Registrar la inspección"}
                </Button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

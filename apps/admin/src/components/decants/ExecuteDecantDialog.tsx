import { useRef, useState, type FormEvent } from "react";
import {
  executeDecantInput,
  type AdminDecantWorkOrder,
  type DecantQueueGroup,
  type ExecuteDecantOutput,
} from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { formatPyg } from "@joda/ui/format/money";
import { formatQuantity } from "@joda/ui/format/quantity";
import { api } from "../../api";
import { DIALOG_HEADER, TOUCH_FIELD } from "../layout/touch";
import { Can } from "../../Can";
import { decantErrorMessage, isStaleQueueError } from "./decantErrors";
import { lotLabel, orderRef } from "./decantQueue";

// Ejecutar una orden de fraccionamiento (WP-E07, RN-FRA-03, RN-FRA-05). La merma real es
// OBLIGATORIA y el campo NO se precarga: la esperada es una pista al lado, nunca un valor
// por defecto (decisión de José, 2026-10-07; docs/frontend-spec.md §8.6). Con el campo
// precargado, un Enter convertiría la expectativa en merma real y el COGS carga la real.

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

type WasteParse = { ok: true; value: number } | { ok: false; message: string };

/** Valida el texto escrito con el esquema del contrato (`executeDecantInput`); la coma decimal vale. */
export function parseWasteActual(text: string, workOrderId: string): WasteParse {
  const normalized = text.trim().replace(",", ".");
  if (normalized === "") {
    return {
      ok: false,
      message: "Indicá la merma real en mililitros. Si no hubo merma, escribí 0.",
    };
  }
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    return { ok: false, message: "Escribí un número en mililitros, por ejemplo 0,35." };
  }
  const parsed = executeDecantInput.safeParse({ workOrderId, wasteActual: Number(normalized) });
  if (parsed.success) return { ok: true, value: parsed.data.wasteActual };
  // Los mensajes de Zod de los contratos todavía no están en español (WP-M14): se traducen
  // por tipo de falla.
  const issue = parsed.error.issues.find((candidate) => candidate.path[0] === "wasteActual");
  if (issue?.code === "too_small") {
    return { ok: false, message: "La merma real no puede ser negativa." };
  }
  if (issue?.code === "custom") {
    return { ok: false, message: "La merma real admite hasta 3 decimales." };
  }
  return { ok: false, message: "La merma real no es un valor válido." };
}

function ml(value: number): string {
  return formatQuantity(value, "ml");
}

export function ExecuteDecantDialog({
  order,
  group,
  onClose,
  onExecuted,
  onStale,
  onCloseFocus,
}: {
  order: AdminDecantWorkOrder;
  group: Pick<DecantQueueGroup, "sourceLotCode" | "sourceLotId">;
  onClose: () => void;
  /** La orden ya se ejecutó: la cola se relee, pero el diálogo sigue abierto con el resultado. */
  onExecuted: (result: ExecuteDecantOutput) => void;
  /** La API dijo que la cola quedó vieja (otra persona tocó la orden): hay que releerla. */
  onStale: () => void;
  onCloseFocus: () => void;
}) {
  const [waste, setWaste] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ExecuteDecantOutput | null>(null);
  const ref = orderRef(order);
  const lot = lotLabel(group);
  const wasteRef = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const parsed = parseWasteActual(waste, order.id);
    if (!parsed.ok) {
      setFieldError(parsed.message);
      wasteRef.current?.focus();
      return;
    }
    setFieldError("");
    setSubmitting(true);
    try {
      const output = await api.executeDecantOrder(
        executeDecantInput.parse({ workOrderId: order.id, wasteActual: parsed.value }),
      );
      setResult(output);
      onExecuted(output);
    } catch (cause) {
      setError(decantErrorMessage(cause, "No se pudo ejecutar la orden. Intentá de nuevo."));
      if (isStaleQueueError(cause)) onStale();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Mientras se envía no se puede cerrar: se perdería el resultado (o el error) de una
        // ejecución que sigue en curso en el servidor.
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
        {result ? (
          <>
            <DialogHeader className={DIALOG_HEADER}>
              <DialogTitle>Orden {ref} ejecutada</DialogTitle>
              <DialogDescription>
                Se descontaron {ml(order.mlExpected)} de líquido y{" "}
                {ml(result.order.wasteActual ?? 0)} de merma real del frasco {lot}.
              </DialogDescription>
            </DialogHeader>
            <p role="status">
              {result.movements.length === 1
                ? "Se registró 1 movimiento en el kardex."
                : `Se registraron ${result.movements.length} movimientos en el kardex.`}
            </p>
            {result.skippedOptionalComponentIds.length > 0 && (
              <p className="text-sm text-text-secondary">
                {result.skippedOptionalComponentIds.length === 1
                  ? "Se ejecutó sin 1 insumo opcional que no había en stock."
                  : `Se ejecutó sin ${result.skippedOptionalComponentIds.length} insumos opcionales que no había en stock.`}
              </p>
            )}
            {/* El costo sale del ledger de lotes: el mismo permiso que ver los costos de lote. */}
            <Can perform="inventory.stock:read">
              <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 border-y border-border-subtle py-3">
                <dt>Líquido</dt>
                <dd className="text-right">{formatPyg(result.costBreakdown.liquid)}</dd>
                <dt>Merma</dt>
                <dd className="text-right">{formatPyg(result.costBreakdown.waste)}</dd>
                <dt>Insumos</dt>
                <dd className="text-right">{formatPyg(result.costBreakdown.supplies)}</dd>
                <dt className="font-semibold">Costo del decant</dt>
                <dd className="text-right font-semibold">{formatPyg(result.cogs)}</dd>
              </dl>
            </Can>
            <div className="flex justify-end">
              <Button type="button" onClick={onClose}>
                Cerrar
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader className={DIALOG_HEADER}>
              <DialogTitle>Ejecutar orden {ref}</DialogTitle>
              <DialogDescription>
                Descuenta {ml(order.mlExpected)} de líquido del frasco {lot} y la merma real que
                declares. No se puede deshacer: un error se corrige con un ajuste.
              </DialogDescription>
            </DialogHeader>
            <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
              <div>
                <label htmlFor="decant-waste-actual" className="mb-1 block font-semibold">
                  Merma real (ml)
                </label>
                <input
                  ref={wasteRef}
                  id="decant-waste-actual"
                  name="wasteActual"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  required
                  aria-required="true"
                  value={waste}
                  aria-invalid={fieldError ? true : undefined}
                  aria-describedby={
                    fieldError ? "decant-waste-hint decant-waste-error" : "decant-waste-hint"
                  }
                  className={inputClass}
                  onChange={(event) => {
                    setWaste(event.target.value);
                    setFieldError("");
                  }}
                />
                <p id="decant-waste-hint" className="mt-1 text-sm text-text-secondary">
                  Merma esperada: {ml(order.wasteExpected)} (solo una referencia; declará la que
                  realmente se perdió al trasvasar).
                </p>
                {fieldError && (
                  <p id="decant-waste-error" role="alert" className="mt-1 text-sm text-error">
                    {fieldError}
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
                  {submitting ? "Ejecutando…" : "Ejecutar orden"}
                </Button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

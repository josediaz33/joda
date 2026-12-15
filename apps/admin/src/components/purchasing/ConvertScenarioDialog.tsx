import { useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { convertSourcingScenarioInput, type SourcingScenarioDto } from "@joda/contracts";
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
import { isStalePurchasingError, purchasingErrorMessage } from "./purchasingErrors";

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

/** Las alternativas (A, B…) que compara un escenario: con más de una, hay que elegir cuál convertir. */
export function scenarioLabels(scenario: SourcingScenarioDto): string[] {
  return [
    ...new Set(scenario.lines.flatMap((line) => (line.variantLabel ? [line.variantLabel] : []))),
  ].sort();
}

// RF-SRC-05, WP-C16d/E09. Convertir un escenario guardado en una orden de compra en borrador. Es
// irreversible (crea la orden): la `Idempotency-Key` nace con el primer envío y se REUTILIZA mientras
// el cuerpo no cambie, así reintentar tras un error de red no crea dos órdenes. Cambiar un dato es
// otra operación y lleva una clave nueva (docs/api-conventions.md §5).
export function ConvertScenarioDialog({
  scenario,
  onClose,
  onConverted,
  onStale,
}: {
  scenario: SourcingScenarioDto;
  onClose: () => void;
  onConverted: (purchaseOrderId: string) => Promise<void> | void;
  onStale: () => void;
}) {
  const labels = scenarioLabels(scenario);
  const suppliers = useQuery({
    queryKey: ["suppliers"],
    queryFn: () => api.listSuppliers(),
    retry: false,
  });
  const active = suppliers.data?.items.filter((supplier) => supplier.isActive) ?? [];
  const [supplierId, setSupplierId] = useState("");
  const [variantLabel, setVariantLabel] = useState(labels.length === 1 ? labels[0]! : "");
  const [code, setCode] = useState("");
  const [expectedAt, setExpectedAt] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const keyRef = useRef<{ key: string; body: string } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const messages: string[] = [];
    if (labels.length > 1 && !variantLabel) messages.push("Elegí qué alternativa convertir.");
    const parsed = convertSourcingScenarioInput.safeParse({
      scenarioId: scenario.id,
      supplierId,
      code,
      ...(variantLabel && { variantLabel }),
      ...(expectedAt && { expectedAt }),
      ...(notes.trim() && { notes: notes.trim() }),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "supplierId") messages.push("Elegí el proveedor de la orden.");
        else if (issue.path[0] === "code") messages.push("Escribí el código de la orden.");
        else if (issue.path[0] === "expectedAt") messages.push("La llegada esperada no es válida.");
        else messages.push("Revisá los datos de la orden.");
      }
    }
    if (messages.length > 0 || !parsed.success) {
      setErrors([...new Set(messages)]);
      return;
    }
    setErrors([]);
    const body = JSON.stringify(parsed.data);
    if (!keyRef.current || keyRef.current.body !== body) {
      keyRef.current = { key: newIdempotencyKey(), body };
    }
    setSubmitting(true);
    try {
      const result = await api.convertSourcingScenario(parsed.data, keyRef.current.key);
      await onConverted(result.purchaseOrderId);
      onClose();
    } catch (cause) {
      setErrors([purchasingErrorMessage(cause, "No se pudo convertir el escenario.", true)]);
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
          <DialogTitle>Convertir «{scenario.name}» en orden de compra</DialogTitle>
          <DialogDescription>
            Se crea una orden en borrador con las líneas de la alternativa elegida, a sus precios y
            tipo de cambio asumidos. El escenario queda marcado como convertido.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
          {labels.length > 1 && (
            <div>
              <label htmlFor="convert-label" className="mb-1 block font-semibold">
                Alternativa
              </label>
              <select
                id="convert-label"
                className={inputClass}
                value={variantLabel}
                onChange={(event) => setVariantLabel(event.target.value)}
              >
                <option value="">Elegí una</option>
                {labels.map((label) => (
                  <option key={label} value={label}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="convert-supplier" className="mb-1 block font-semibold">
              Proveedor
            </label>
            <select
              id="convert-supplier"
              className={inputClass}
              value={supplierId}
              disabled={suppliers.isPending}
              onChange={(event) => setSupplierId(event.target.value)}
            >
              <option value="">{suppliers.isPending ? "Cargando…" : "Elegí uno"}</option>
              {active.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name} ({supplier.code})
                </option>
              ))}
            </select>
            {suppliers.isError && (
              <p role="alert" className="mt-1 text-sm text-error">
                No se pudieron cargar los proveedores.
              </p>
            )}
          </div>
          <div>
            <label htmlFor="convert-code" className="mb-1 block font-semibold">
              Código de la orden
            </label>
            <input
              id="convert-code"
              className={inputClass}
              autoComplete="off"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="convert-expected" className="mb-1 block font-semibold">
              Llegada esperada (opcional)
            </label>
            <input
              id="convert-expected"
              type="date"
              className={inputClass}
              value={expectedAt}
              onChange={(event) => setExpectedAt(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor="convert-notes" className="mb-1 block font-semibold">
              Notas (opcional)
            </label>
            <input
              id="convert-notes"
              className={inputClass}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
          {errors.length > 0 && (
            <ul role="alert" className="space-y-1">
              {errors.map((message) => (
                <li key={message} className="text-sm text-error">
                  {message}
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-end gap-2 max-sm:flex-col-reverse">
            <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
              Volver
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Convirtiendo…" : "Crear orden de compra"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

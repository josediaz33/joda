import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { openLotInput, type AdminLot, type OpenLotOutput } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { formatPyg } from "@joda/ui/format/money";
import { api } from "../../api";
import { DIALOG_HEADER } from "../layout/touch";
import { Can } from "../../Can";
import { newIdempotencyKey } from "./idempotency";
import { inventoryErrorMessage, isStaleLotError, isUncertainOutcome } from "./inventoryErrors";
import { lotRef, safeQuantity } from "./inventoryView";

// Apertura de frasco (WP-E06, RF-INV-08, RN-LOT-02, ADR-009). NO es un cambio de estado: es una
// CONVERSIÓN entre dos lotes, en una sola transacción. Del sellado (unidades) se descuenta UN frasco
// y nace un lote de granel (ml) que hereda su costo. Es irreversible (RN-LOT-03: un sellado abierto
// es terminal) y hoy NO se puede revertir: el alta de un sellado por ajuste (caso borde 22) no existe
// todavía (WP-C11b). Por eso no se envía sin una confirmación explícita. El volumen del granel lo fija el producto en el servidor: la pantalla
// no lo calcula ni lo inventa, lo muestra cuando la API lo devuelve.

export function OpenLotDialog({
  lot,
  onClose,
  onOpened,
  onStale,
  onCloseFocus,
}: {
  lot: AdminLot;
  onClose: () => void;
  /** El frasco ya se abrió: el lote se relee, pero el diálogo sigue abierto con el resultado. */
  onOpened: (result: OpenLotOutput) => void;
  /** La API dijo que el lote que se ve quedó viejo: hay que releerlo. */
  onStale: () => void;
  onCloseFocus: () => void;
}) {
  const [understood, setUnderstood] = useState(false);
  // La clave nace con el diálogo y se reutiliza al reintentar: una respuesta perdida tras el commit no
  // abre OTRO frasco (en un lote de varios, el siguiente) al volver a apretar.
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<OpenLotOutput | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const ref = lotRef(lot);
  const severalBottles = lot.qtyInitial > 1;

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  async function confirm() {
    setError("");
    setSubmitting(true);
    try {
      const output = await api.openLot(openLotInput.parse({ lotId: lot.id }), idempotencyKey);
      setResult(output);
      onOpened(output);
    } catch (cause) {
      setError(
        inventoryErrorMessage(cause, "No se pudo abrir el frasco. Intentá de nuevo.", {
          action: "open",
          uom: "unit",
        }),
      );
      // Sin saber si se abrió (red, 500), se relee: el estado del lote dice si el frasco ya está abierto.
      if (isStaleLotError(cause) || isUncertainOutcome(cause)) onStale();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // Mientras se envía no se puede cerrar: se perdería el resultado (o el error) de una apertura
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
        {result ? (
          <div ref={resultRef} tabIndex={-1} className="space-y-4 outline-none">
            <DialogHeader className={DIALOG_HEADER}>
              <DialogTitle>Frasco abierto</DialogTitle>
              <DialogDescription>
                Se abrió 1 unidad del lote {ref} y nació un lote de granel de{" "}
                {safeQuantity(result.bulkLot.qtyInitial, "ml")}.
              </DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 border-y border-border-subtle py-3">
              <dt className="text-text-secondary">Granel nuevo</dt>
              <dd>
                <Link
                  className="underline"
                  to={`/inventario/lotes/${result.bulkLot.id}`}
                  onClick={onClose}
                >
                  {lotRef(result.bulkLot)}
                </Link>{" "}
                · {safeQuantity(result.bulkLot.onHand, "ml")}
              </dd>
              <dt className="text-text-secondary">Frasco abierto</dt>
              <dd>{lotRef(result.openedSealedLot)} · ya no se vende sellado</dd>
              {result.sourceLot && (
                <>
                  <dt className="text-text-secondary">Lote original</dt>
                  <dd>
                    {lotRef(result.sourceLot)} · sellados que quedan:{" "}
                    {safeQuantity(result.sourceLot.onHand, "unit")}
                  </dd>
                </>
              )}
              {/* El costo heredado sale del lote: el mismo permiso que ver los costos de lote. */}
              <Can perform="inventory.stock:read">
                <dt className="text-text-secondary">Costo por ml</dt>
                <dd>{formatPyg(result.bulkLot.unitLandedCostPyg)}</dd>
              </Can>
            </dl>
            <p role="status">
              {result.movements.length === 1
                ? "Se registró 1 movimiento en el historial."
                : `Se registraron ${result.movements.length} movimientos en el historial.`}
            </p>
            <div className="flex justify-end">
              <Button type="button" onClick={onClose}>
                Cerrar
              </Button>
            </div>
          </div>
        ) : (
          <>
            <DialogHeader className={DIALOG_HEADER}>
              <DialogTitle>Abrir el frasco del lote {ref}</DialogTitle>
              <DialogDescription>
                La apertura convierte un frasco sellado en granel para fraccionar. Revisá qué se
                descuenta y qué se crea antes de confirmar.
              </DialogDescription>
            </DialogHeader>
            <dl className="space-y-3 border-y border-border-subtle py-3">
              <div>
                <dt className="font-semibold">Se descuenta</dt>
                <dd>
                  1 unidad sellada del lote {ref} (hoy tiene {safeQuantity(lot.onHand, "unit")}).
                  {severalBottles &&
                    ` El lote nació con ${safeQuantity(lot.qtyInitial, "unit")}: se separa primero esa unidad en su propio lote y se abre esa; los demás frascos siguen sellados y a la venta.`}
                </dd>
              </div>
              <div>
                <dt className="font-semibold">Se crea</dt>
                <dd>
                  Un lote de granel en mililitros con el contenido del frasco. El volumen lo fija el
                  producto (su volumen nominal) y hereda el costo de esa unidad; se informa al
                  terminar.
                </dd>
              </div>
            </dl>
            <p className="border-l-4 border-error pl-3 text-sm">
              <strong>No se puede deshacer.</strong> Un frasco abierto no vuelve a venderse sellado:
              el lote sellado queda cerrado para siempre. Tratá la apertura como definitiva: dar de
              alta un sellado nuevo por ajuste todavía no existe (WP-C11b), así que una apertura
              hecha por error no se puede revertir; solo se puede dar de baja el granel con un
              ajuste.
            </p>
            <div className="flex items-start gap-2">
              <input
                id="open-lot-understood"
                type="checkbox"
                checked={understood}
                disabled={submitting}
                className="mt-1 size-4 max-sm:mt-3 max-sm:size-5"
                onChange={(event) => setUnderstood(event.target.checked)}
              />
              <label htmlFor="open-lot-understood" className="flex-1 max-sm:py-2.5">
                Entiendo que la apertura no se puede deshacer.
              </label>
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
              <Button
                type="button"
                disabled={submitting || !understood}
                onClick={() => void confirm()}
              >
                {submitting ? "Abriendo…" : "Abrir frasco"}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

import { useId, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cancelReceiptInput,
  createReceiptDraftInput,
  receivableOrderInput,
  type ReceivableOrderDto,
} from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { ActionDialog } from "../components/purchasing/ActionDialog";
import {
  isStalePurchasingError,
  purchasingErrorMessage,
  purchasingReadErrorMessage,
} from "../components/purchasing/purchasingErrors";
import {
  DECIMAL_HINT,
  PO_STATUS_LABEL,
  parseQuantityText,
  quantityOrDash,
} from "../components/purchasing/purchasingView";
import { isUncertainOutcome } from "../components/inventory/inventoryErrors";
import { useVariants } from "../components/purchasing/useVariants";
import { dateOrDash, shortId } from "../components/sales/salesView";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { TOUCH_FIELD } from "../components/layout/touch";
import {
  QueryStatus,
  EmptyNotice,
  ErrorNotice,
  LoadingNotice,
} from "../components/feedback/QueryStatus";

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

type LineDraft = { qty: string; batchCode: string; expiryAt: string; serials: string };
const EMPTY_LINE: LineDraft = { qty: "", batchCode: "", expiryAt: "", serials: "" };

function serialList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((value) => value.trim())
    .filter(Boolean);
}

// RF-MKT-04/05, WP-E09. El depósito recibe la mercadería de una orden enviada: la busca por su código
// (no puede leer la orden por id ni sus precios: `market.purchase_order:receive` sin `:read`) y carga
// un BORRADOR con cantidades, lote del fabricante, vencimiento y seriales. Nada de esta pantalla
// muestra un precio, un gasto o un tipo de cambio: lo contabiliza después quien lee los costos.
export default function Receiving() {
  const queryClient = useQueryClient();
  const codeId = useId();
  const [codeText, setCodeText] = useState("");
  const [codeError, setCodeError] = useState("");
  const [orderCode, setOrderCode] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<{ id: string; code: string } | null>(null);

  const order = useQuery({
    queryKey: ["receivable-order", orderCode],
    queryFn: () => api.receivableOrder(orderCode!),
    enabled: orderCode !== null,
    retry: false,
  });
  const drafts = useQuery({
    queryKey: ["receipt-drafts"],
    queryFn: () => api.listReceiptDrafts(),
    retry: false,
  });

  function search(event: FormEvent) {
    event.preventDefault();
    const parsed = receivableOrderInput.safeParse({ code: codeText });
    if (!parsed.success) {
      setCodeError("Escribí el código de la orden, como figura en el remito.");
      return;
    }
    setCodeError("");
    setOrderCode(parsed.data.code);
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="font-display text-heading-lg">Recepción de mercadería</h1>
      <p className="mt-2 max-w-3xl text-text-secondary">
        Cargá lo que llegó de una orden de compra enviada. Queda como borrador hasta que alguien de
        administración lo contabilice con los costos reales; recién ahí entra al inventario.
      </p>

      <form
        className="mt-8 flex flex-wrap items-end gap-3 max-sm:flex-col max-sm:items-stretch"
        noValidate
        onSubmit={search}
      >
        <div>
          <label htmlFor={codeId} className="mb-1 block font-semibold">
            Código de la orden
          </label>
          <input
            id={codeId}
            className={inputClass}
            value={codeText}
            autoComplete="off"
            aria-invalid={codeError ? true : undefined}
            aria-describedby={codeError ? `${codeId}-error` : undefined}
            onChange={(event) => setCodeText(event.target.value)}
          />
        </div>
        <Button type="submit">Buscar orden</Button>
        {codeError && (
          <p id={`${codeId}-error`} role="alert" className="w-full text-sm text-error">
            {codeError}
          </p>
        )}
      </form>

      {order.isFetching && <LoadingNotice className="mt-6" what="la orden" />}
      {order.isError && (
        <ErrorNotice
          className="mt-6"
          message={purchasingReadErrorMessage(order.error, `la orden ${orderCode ?? ""}`.trim())}
          error={order.error}
          onRetry={() => void order.refetch()}
        />
      )}
      {order.data && (
        <ReceiptForm
          key={order.data.orderId}
          order={order.data}
          onSaved={async () => {
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ["receipt-drafts"] }),
              queryClient.invalidateQueries({ queryKey: ["receivable-order", orderCode] }),
            ]);
          }}
        />
      )}

      <section aria-labelledby="drafts-title" className="mt-12">
        <h2 id="drafts-title" className="font-display text-heading-sm">
          Borradores sin contabilizar
        </h2>
        <QueryStatus
          className="mt-3"
          query={drafts}
          loading="borradores"
          message={(error) => purchasingReadErrorMessage(error, "los borradores")}
        />
        {drafts.data && drafts.data.items.length === 0 && (
          <EmptyNotice className="mt-3">No hay borradores pendientes.</EmptyNotice>
        )}
        {drafts.data && drafts.data.items.length > 0 && (
          <ul className="mt-3 space-y-2">
            {drafts.data.items.map((draft) => (
              <li key={draft.id} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="font-semibold">{draft.code}</span>
                <span className="text-text-secondary">
                  {draft.lines.length} {draft.lines.length === 1 ? "línea" : "líneas"} ·{" "}
                  {dateOrDash(draft.receivedAt)}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCancelling({ id: draft.id, code: draft.code })}
                >
                  Cancelar borrador
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {cancelling && (
        <ActionDialog
          title={`Cancelar el borrador ${cancelling.code}`}
          description="El borrador se cancela y no entra al inventario. Para recibir esa mercadería, cargá otro."
          reasonLabel="Motivo"
          reasonSchema={cancelReceiptInput.shape.reason}
          confirmLabel="Cancelar borrador"
          pendingLabel="Cancelando…"
          errorFallback="No se pudo cancelar el borrador."
          onConfirm={async (reason) => {
            await api.cancelReceiptDraft({ id: cancelling.id, reason });
            await queryClient.invalidateQueries({ queryKey: ["receipt-drafts"] });
          }}
          onClose={() => setCancelling(null)}
          onStale={() => void queryClient.invalidateQueries({ queryKey: ["receipt-drafts"] })}
        />
      )}
    </main>
  );
}

function ReceiptForm({
  order,
  onSaved,
}: {
  order: ReceivableOrderDto;
  onSaved: () => Promise<void>;
}) {
  const variants = useVariants(order.lines.map((line) => line.variantId));
  const [code, setCode] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Record<string, LineDraft>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const receivable = order.status === "sent" || order.status === "partially_received";

  function update(lineId: string, patch: Partial<LineDraft>) {
    setSaved(null);
    setLines((current) => ({
      ...current,
      [lineId]: { ...EMPTY_LINE, ...current[lineId], ...patch },
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    // RN-DIN-01: la cantidad se escribe como se muestra («1.000» son mil); un punto ambiguo se rechaza.
    const ambiguous = order.lines.some((line) => {
      const qty = lines[line.id]?.qty.trim() ?? "";
      return qty !== "" && parseQuantityText(qty) === null;
    });
    if (ambiguous) {
      setErrors([`Una cantidad recibida no es válida. ${DECIMAL_HINT}`]);
      return;
    }
    const filled = order.lines.flatMap((line) => {
      const draft = lines[line.id];
      if (!draft || draft.qty.trim() === "") return [];
      const serials = serialList(draft.serials);
      return [
        {
          purchaseOrderLineId: line.id,
          qtyReceived: parseQuantityText(draft.qty)!,
          ...(draft.batchCode.trim() && { batchCode: draft.batchCode.trim() }),
          ...(draft.expiryAt && { expiryAt: draft.expiryAt }),
          ...(serials.length > 0 && { serialNumbers: serials }),
        },
      ];
    });
    const parsed = createReceiptDraftInput.safeParse({
      orderCode: order.code,
      code,
      ...(notes.trim() && { notes: notes.trim() }),
      lines: filled,
    });
    if (!parsed.success) {
      const messages = new Set<string>();
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "code") messages.add("Escribí el código de la recepción (remito).");
        else if (issue.path[0] === "lines" && issue.path.length === 1)
          messages.add("Cargá la cantidad recibida de al menos una línea.");
        else if (issue.path.includes("qtyReceived"))
          messages.add("Una cantidad recibida no es válida: usá un número mayor que cero.");
        else if (issue.path.includes("expiryAt"))
          messages.add("Un vencimiento no es una fecha válida.");
        else messages.add("Revisá los datos de las líneas.");
      }
      setErrors([...messages]);
      return;
    }
    setErrors([]);
    setSubmitting(true);
    try {
      const draft = await api.createReceiptDraft(parsed.data);
      setSaved(draft.code);
      setCode("");
      setNotes("");
      setLines({});
      await onSaved();
    } catch (cause) {
      if (isUncertainOutcome(cause)) {
        // Crear el borrador no lleva Idempotency-Key (WP-C15g): si la respuesta se perdió, pudo
        // guardarse. Se relee la lista para que la persona lo vea antes de cargarlo otra vez.
        setErrors([
          "No sabemos si el borrador se guardó: puede que sí. Revisá la lista de borradores de abajo antes de reintentar.",
        ]);
        await onSaved();
        return;
      }
      setErrors([purchasingErrorMessage(cause, "No se pudo guardar el borrador.")]);
      if (isStalePurchasingError(cause)) await onSaved();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="receipt-form-title" className="mt-8">
      <h2 id="receipt-form-title" className="font-display text-heading-md">
        Orden {order.code}
      </h2>
      <p className="mt-1 text-text-secondary">{PO_STATUS_LABEL[order.status]}</p>
      {!receivable && (
        <p role="alert" className="mt-3 text-error">
          Esta orden no está enviada al proveedor: no se puede recibir todavía.
        </p>
      )}
      <form className="mt-4 space-y-6" noValidate onSubmit={(event) => void submit(event)}>
        <div className="md:overflow-x-auto">
          <CardTable className="text-sm md:min-w-[56rem]">
            <caption className="sr-only">Líneas a recibir</caption>
            <CardTableHead>
              <CardTableColumn>Variante</CardTableColumn>
              <CardTableColumn className="text-right">Pendiente</CardTableColumn>
              <CardTableColumn>Recibido ahora</CardTableColumn>
              <CardTableColumn>Lote del fabricante</CardTableColumn>
              <CardTableColumn>Vencimiento</CardTableColumn>
              <CardTableColumn>Números de serie</CardTableColumn>
            </CardTableHead>
            <CardTableBody>
              {order.lines.map((line) => {
                const variant = variants.get(line.variantId);
                const name = variant?.sku ?? shortId(line.variantId);
                const draft = lines[line.id] ?? EMPTY_LINE;
                // Sin catálogo no se sabe si es serializada: se ofrece el campo y la API decide.
                const serialized = variant ? variant.isSerialized : true;
                return (
                  <CardTableRow key={line.id} className="align-top">
                    <CardTableCell rowHeader>{name}</CardTableCell>
                    <CardTableCell label="Pendiente" className="text-right tabular-nums">
                      {quantityOrDash(line.qtyPending, line.uom)}
                    </CardTableCell>
                    <CardTableCell label="Recibido ahora" stacked>
                      <input
                        className={inputClass}
                        inputMode="decimal"
                        aria-label={`Recibido ahora de ${name} (${line.uom === "ml" ? "ml" : "unidades"})`}
                        value={draft.qty}
                        disabled={!receivable}
                        onChange={(event) => update(line.id, { qty: event.target.value })}
                      />
                    </CardTableCell>
                    <CardTableCell label="Lote del fabricante" stacked>
                      <input
                        className={inputClass}
                        aria-label={`Lote del fabricante de ${name}`}
                        value={draft.batchCode}
                        disabled={!receivable}
                        onChange={(event) => update(line.id, { batchCode: event.target.value })}
                      />
                    </CardTableCell>
                    <CardTableCell label="Vencimiento" stacked>
                      <input
                        type="date"
                        className={inputClass}
                        aria-label={`Vencimiento de ${name}`}
                        value={draft.expiryAt}
                        disabled={!receivable}
                        onChange={(event) => update(line.id, { expiryAt: event.target.value })}
                      />
                    </CardTableCell>
                    <CardTableCell label="Números de serie" stacked>
                      {serialized ? (
                        <textarea
                          className={`${inputClass} min-h-16`}
                          aria-label={`Números de serie de ${name}, uno por renglón`}
                          value={draft.serials}
                          disabled={!receivable}
                          onChange={(event) => update(line.id, { serials: event.target.value })}
                        />
                      ) : (
                        <span className="text-text-secondary">No lleva</span>
                      )}
                    </CardTableCell>
                  </CardTableRow>
                );
              })}
            </CardTableBody>
          </CardTable>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="receipt-code" className="mb-1 block font-semibold">
              Código de la recepción
            </label>
            <input
              id="receipt-code"
              className={inputClass}
              value={code}
              autoComplete="off"
              disabled={!receivable}
              onChange={(event) => {
                setSaved(null);
                setCode(event.target.value);
              }}
            />
          </div>
          <div>
            <label htmlFor="receipt-notes" className="mb-1 block font-semibold">
              Notas
            </label>
            <input
              id="receipt-notes"
              className={inputClass}
              value={notes}
              disabled={!receivable}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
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
        {saved && (
          <p role="status" className="text-success">
            Borrador {saved} guardado. Falta que administración lo contabilice.
          </p>
        )}
        <Button type="submit" className="max-sm:w-full" disabled={!receivable || submitting}>
          {submitting ? "Guardando…" : "Guardar borrador"}
        </Button>
      </form>
    </section>
  );
}

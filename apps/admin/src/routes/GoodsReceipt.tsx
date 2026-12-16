import { useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { postReceiptInput, type GoodsReceiptDto, type PurchaseOrderDto } from "@joda/contracts";
import { formatPercent } from "@joda/ui/format/percent";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { api } from "../api";
import { useSession } from "../session";
import { newIdempotencyKey } from "../components/inventory/idempotency";
import {
  isStalePurchasingError,
  purchasingErrorMessage,
  purchasingReadErrorMessage,
} from "../components/purchasing/purchasingErrors";
import {
  FREIGHT_METHOD_LABEL,
  RECEIPT_STATUS_LABEL,
  canPostReceipt,
  DECIMAL_HINT,
  fxOrDash,
  moneyOrDash,
  parseFxText,
  parseMinorText,
  previewReceipt,
  quantityOrDash,
  type ReceiptMethod,
  type ReceiptPreview,
} from "../components/purchasing/purchasingView";
import { useVariants } from "../components/purchasing/useVariants";
import { dateTimeOrDash, pygOrDash, shortId } from "../components/sales/salesView";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { DIALOG_HEADER, TOUCH_FIELD, TOUCH_LINK } from "../components/layout/touch";
import { ErrorNotice, PageLoading } from "../components/feedback/QueryStatus";

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

type Expenses = {
  fx: string;
  freight: string;
  customs: string;
  other: string;
  method: ReceiptMethod;
  manual: Record<string, string>;
};

// RF-MKT-06/07, WP-E09. Una recepción con sus costos (exige `market.purchase_order:read`). Si es un
// borrador y la sesión además tiene `:receive`, se contabiliza acá: tipo de cambio REAL, flete,
// despacho y otros gastos de ESTA recepción (RN-COS-01) y el método de prorrateo. Mientras se cargan,
// la tabla recalcula el costo puesto y el margen con `packages/domain` (frontend-spec.md §8.7); la API
// recalcula todo al confirmar y es la que manda. Contabilizar lleva `Idempotency-Key`.
export default function GoodsReceipt() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const session = useSession();
  const permissions = session.data?.permissions ?? [];
  const receipt = useQuery({
    queryKey: ["goods-receipt", id],
    queryFn: () => api.goodsReceiptById(id),
    retry: false,
  });
  // El borrador NO trae precio (lo cargó el depósito, que no lo conoce: `unit_price_minor` = 0); la
  // contabilización lo copia de la línea de la orden. La vista previa usa ese mismo precio, leído de la orden.
  const isDraft = receipt.data?.status === "draft";
  const order = useQuery({
    queryKey: ["purchase-order", receipt.data?.purchaseOrderId],
    queryFn: () => api.purchaseOrderById(receipt.data!.purchaseOrderId),
    enabled: isDraft,
    retry: false,
  });
  const data =
    receipt.data && isDraft && order.data
      ? withOrderPrices(receipt.data, order.data)
      : receipt.data;
  const variants = useVariants(data?.lines.map((line) => line.variantId) ?? []);

  // El aviso de que otra persona ya contabilizó o canceló sobrevive a la relectura, que desmonta el formulario.
  const [notice, setNotice] = useState("");

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["goods-receipt", id] }),
      queryClient.invalidateQueries({ queryKey: ["goods-receipts"] }),
      queryClient.invalidateQueries({ queryKey: ["purchase-order"] }),
      queryClient.invalidateQueries({ queryKey: ["receipt-drafts"] }),
    ]);
  }

  if (receipt.isPending) return <PageLoading what="la recepción" />;
  if (isDraft && order.isPending) return <PageLoading what="la orden de la recepción" />;
  if (receipt.isError || order.isError || !data) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-10">
        <ErrorNotice
          message={
            receipt.isError
              ? purchasingReadErrorMessage(receipt.error, "la recepción")
              : purchasingReadErrorMessage(order.error, "la orden de la recepción")
          }
          error={receipt.isError ? receipt.error : order.error}
          onRetry={() => void (receipt.isError ? receipt.refetch() : order.refetch())}
        />
        <Link to="/compras" className={`mt-4 inline-block ${TOUCH_LINK}`}>
          Volver a compras
        </Link>
      </main>
    );
  }

  const nameOf = (variantId: string) => variants.get(variantId)?.sku ?? shortId(variantId);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <Link to={`/compras/${data.purchaseOrderId}`} className={`text-sm ${TOUCH_LINK}`}>
        Orden de compra
      </Link>
      <h1 className="mt-2 break-words font-display text-heading-lg">Recepción {data.code}</h1>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 break-words sm:gap-x-8 lg:grid-cols-4">
        <div>
          <dt className="text-sm text-text-secondary">Estado</dt>
          <dd className="font-semibold">{RECEIPT_STATUS_LABEL[data.status]}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Recibida</dt>
          <dd>{dateTimeOrDash(data.receivedAt)}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Moneda</dt>
          <dd>{data.currency}</dd>
        </div>
        {data.status === "posted" && (
          <>
            <div>
              <dt className="text-sm text-text-secondary">Tipo de cambio real</dt>
              <dd className="tabular-nums">{fxOrDash(data.fxRateToPyg)}</dd>
            </div>
            <div>
              <dt className="text-sm text-text-secondary">Contabilizada</dt>
              <dd>{dateTimeOrDash(data.postedAt)}</dd>
            </div>
            <div>
              <dt className="text-sm text-text-secondary">Prorrateo</dt>
              <dd>{FREIGHT_METHOD_LABEL[data.freightMethod]}</dd>
            </div>
          </>
        )}
      </dl>
      {data.notes && <p className="mt-4 max-w-3xl text-text-secondary">{data.notes}</p>}
      {notice && (
        <p role="alert" className="mt-4 text-error">
          {notice}
        </p>
      )}

      {data.status === "draft" && canPostReceipt(permissions) ? (
        <PostForm
          receipt={data}
          nameOf={nameOf}
          saleOf={(variantId) => {
            const variant = variants.get(variantId);
            return variant ? { pricePyg: variant.pricePyg, vatRate: variant.vatRate } : null;
          }}
          onPosted={refresh}
          onStale={(message) => {
            setNotice(message);
            void refresh();
          }}
        />
      ) : (
        <ReceiptLines receipt={data} nameOf={nameOf} />
      )}
    </main>
  );
}

/** Las líneas del borrador con el precio de su línea de la orden (el que copia la contabilización). */
function withOrderPrices(receipt: GoodsReceiptDto, order: PurchaseOrderDto): GoodsReceiptDto {
  const prices = new Map(order.lines.map((line) => [line.id, line.unitPriceMinor]));
  return {
    ...receipt,
    lines: receipt.lines.map((line) => ({
      ...line,
      unitPriceMinor: prices.get(line.purchaseOrderLineId) ?? line.unitPriceMinor,
    })),
  };
}

function ReceiptLines({
  receipt,
  nameOf,
}: {
  receipt: GoodsReceiptDto;
  nameOf: (variantId: string) => string;
}) {
  return (
    <section aria-labelledby="receipt-lines-title" className="mt-10">
      <h2 id="receipt-lines-title" className="font-display text-heading-sm">
        Líneas
      </h2>
      <div className="mt-3">
        <CardTable>
          <caption className="sr-only">Líneas de la recepción</caption>
          <CardTableHead>
            <CardTableColumn>Variante</CardTableColumn>
            <CardTableColumn className="text-right">Recibido</CardTableColumn>
            <CardTableColumn className="text-right">Precio unitario</CardTableColumn>
            <CardTableColumn className="text-right">Gastos prorrateados</CardTableColumn>
            <CardTableColumn>Lote / seriales</CardTableColumn>
          </CardTableHead>
          <CardTableBody>
            {receipt.lines.map((line) => (
              <CardTableRow key={line.id}>
                <CardTableCell rowHeader>{nameOf(line.variantId)}</CardTableCell>
                <CardTableCell label="Recibido" className="text-right tabular-nums">
                  {quantityOrDash(line.qtyReceived, line.uom)}
                </CardTableCell>
                <CardTableCell label="Precio unitario" className="text-right tabular-nums">
                  {moneyOrDash(line.unitPriceMinor, receipt.currency)}
                </CardTableCell>
                <CardTableCell label="Gastos prorrateados" className="text-right tabular-nums">
                  {receipt.status === "posted" ? pygOrDash(line.allocatedFreightPyg) : "—"}
                </CardTableCell>
                <CardTableCell label="Lote / seriales" className="text-sm">
                  {[line.batchCode, ...line.serialNumbers].filter(Boolean).join(", ") || "—"}
                </CardTableCell>
              </CardTableRow>
            ))}
          </CardTableBody>
        </CardTable>
      </div>
    </section>
  );
}

function PostForm({
  receipt,
  nameOf,
  saleOf,
  onPosted,
  onStale,
}: {
  receipt: GoodsReceiptDto;
  nameOf: (variantId: string) => string;
  saleOf: (
    variantId: string,
  ) => { pricePyg: string; vatRate: "iva_10" | "iva_5" | "exenta" } | null;
  onPosted: () => Promise<void>;
  /** La API dijo que el borrador ya no es borrador: el aviso se muestra fuera del formulario. */
  onStale: (message: string) => void;
}) {
  const isPyg = receipt.currency === "PYG";
  const [expenses, setExpenses] = useState<Expenses>({
    fx: isPyg ? "1" : "",
    freight: "",
    customs: "",
    other: "",
    method: "by_value",
    manual: {},
  });
  const [formError, setFormError] = useState("");
  const [confirming, setConfirming] = useState<{
    input: ReturnType<typeof postReceiptInput.parse>;
  } | null>(null);

  const amounts = {
    fx: expenses.fx.trim() === "" ? "" : parseFxText(expenses.fx),
    freight:
      expenses.freight.trim() === "" ? "0" : parseMinorText(expenses.freight, receipt.currency),
    customs:
      expenses.customs.trim() === "" ? "0" : parseMinorText(expenses.customs, receipt.currency),
    other: expenses.other.trim() === "" ? "0" : parseMinorText(expenses.other, receipt.currency),
  };
  const manualMinor = Object.fromEntries(
    receipt.lines.map((line) => {
      const text = expenses.manual[line.id] ?? "";
      return [line.id, text.trim() === "" ? null : parseMinorText(text, receipt.currency)];
    }),
  );

  const manualInvalid = receipt.lines.some(
    (line) => (expenses.manual[line.id] ?? "").trim() !== "" && manualMinor[line.id] === null,
  );

  // Se recalcula en cada render: es aritmética pura y barata (frontend-spec.md §8.8).
  const preview: ReceiptPreview = (() => {
    if (
      amounts.freight === null ||
      amounts.customs === null ||
      amounts.other === null ||
      manualInvalid
    ) {
      return { status: "error", message: `Un gasto no es un importe válido. ${DECIMAL_HINT}` };
    }
    if (amounts.fx === null) {
      return {
        status: "error",
        message: `El tipo de cambio no es un número válido. ${DECIMAL_HINT}`,
      };
    }
    return previewReceipt({
      currency: receipt.currency,
      fxRateToPyg: amounts.fx,
      freightMinor: amounts.freight,
      customsMinor: amounts.customs,
      otherCostsMinor: amounts.other,
      method: expenses.method,
      lines: receipt.lines.map((line) => ({
        id: line.id,
        qty: line.qtyReceived,
        uom: line.uom,
        unitPriceMinor: line.unitPriceMinor,
        manualAmountMinor: manualMinor[line.id] ?? null,
        sale: saleOf(line.variantId),
      })),
    });
  })();
  const byLine = new Map(preview.status === "ok" ? preview.lines.map((l) => [l.lineId, l]) : []);

  function setField(patch: Partial<Expenses>) {
    setFormError("");
    setExpenses((current) => ({ ...current, ...patch }));
  }

  function review(event: FormEvent) {
    event.preventDefault();
    if (preview.status !== "ok") {
      setFormError(preview.message);
      return;
    }
    const parsed = postReceiptInput.safeParse({
      id: receipt.id,
      fxRateToPyg: amounts.fx,
      freightMinor: amounts.freight,
      customsMinor: amounts.customs,
      otherCostsMinor: amounts.other,
      freightMethod: expenses.method,
      ...(expenses.method === "manual" && {
        manualExpenses: receipt.lines.map((line) => ({
          lineId: line.id,
          amountMinor: manualMinor[line.id] ?? "0",
        })),
      }),
    });
    if (!parsed.success) {
      setFormError("Revisá el tipo de cambio y los gastos.");
      return;
    }
    setConfirming({ input: parsed.data });
  }

  const unit = isPyg ? "Gs." : receipt.currency;

  return (
    <section aria-labelledby="post-title" className="mt-10">
      <h2 id="post-title" className="font-display text-heading-sm">
        Contabilizar la recepción
      </h2>
      <p className="mt-1 max-w-3xl text-text-secondary">
        Cargá el tipo de cambio real y los gastos de esta recepción. El costo puesto y el margen se
        recalculan mientras escribís: revisalos antes de confirmar. Al confirmar se crean los lotes
        y el asiento, y no se puede deshacer.
      </p>
      <form className="mt-4 space-y-6" noValidate onSubmit={review}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <ParsedField
            id="post-fx"
            label={`Tipo de cambio real (Gs. por ${receipt.currency})`}
            value={expenses.fx}
            disabled={isPyg}
            interpreted={
              isPyg
                ? ""
                : amounts.fx === null
                  ? null
                  : amounts.fx === ""
                    ? ""
                    : `Gs. ${fxOrDash(amounts.fx)} por ${receipt.currency}`
            }
            onChange={(fx) => setField({ fx })}
          />
          <ParsedField
            id="post-freight"
            label={`Flete (${unit})`}
            value={expenses.freight}
            interpreted={interpretedAmount(expenses.freight, amounts.freight, receipt.currency)}
            onChange={(freight) => setField({ freight })}
          />
          <ParsedField
            id="post-customs"
            label={`Despacho (${unit})`}
            value={expenses.customs}
            interpreted={interpretedAmount(expenses.customs, amounts.customs, receipt.currency)}
            onChange={(customs) => setField({ customs })}
          />
          <ParsedField
            id="post-other"
            label={`Otros gastos (${unit})`}
            value={expenses.other}
            interpreted={interpretedAmount(expenses.other, amounts.other, receipt.currency)}
            onChange={(other) => setField({ other })}
          />
          <div>
            <label htmlFor="post-method" className="mb-1 block font-semibold">
              Prorrateo
            </label>
            <select
              id="post-method"
              className={inputClass}
              value={expenses.method}
              onChange={(event) => setField({ method: event.target.value as ReceiptMethod })}
            >
              <option value="by_value">Por valor</option>
              <option value="by_unit">Por cantidad</option>
              <option value="manual">Manual</option>
            </select>
          </div>
        </div>

        <div className="md:overflow-x-auto">
          <CardTable className="text-sm md:min-w-[56rem]">
            <caption className="sr-only">Costo puesto proyectado por línea</caption>
            <CardTableHead>
              <CardTableColumn>Variante</CardTableColumn>
              <CardTableColumn className="text-right">Recibido</CardTableColumn>
              <CardTableColumn className="text-right">Precio unitario</CardTableColumn>
              {expenses.method === "manual" && (
                <CardTableColumn>Gastos de la línea ({unit})</CardTableColumn>
              )}
              <CardTableColumn className="text-right">Gastos prorrateados</CardTableColumn>
              <CardTableColumn className="text-right">Costo puesto/u.</CardTableColumn>
              <CardTableColumn className="text-right">Margen proyectado</CardTableColumn>
            </CardTableHead>
            <CardTableBody>
              {receipt.lines.map((line) => {
                const projected = byLine.get(line.id);
                const name = nameOf(line.variantId);
                const manualHint = interpretedAmount(
                  expenses.manual[line.id] ?? "",
                  manualMinor[line.id] ?? null,
                  receipt.currency,
                );
                return (
                  <CardTableRow key={line.id}>
                    <CardTableCell rowHeader>{name}</CardTableCell>
                    <CardTableCell label="Recibido" className="text-right tabular-nums">
                      {quantityOrDash(line.qtyReceived, line.uom)}
                    </CardTableCell>
                    <CardTableCell label="Precio unitario" className="text-right tabular-nums">
                      {moneyOrDash(line.unitPriceMinor, receipt.currency)}
                    </CardTableCell>
                    {expenses.method === "manual" && (
                      <CardTableCell label={`Gastos de la línea (${unit})`} stacked>
                        <input
                          className={inputClass}
                          inputMode="decimal"
                          aria-label={`Gastos de la línea (${unit}) ${name}`}
                          aria-invalid={manualHint === null ? true : undefined}
                          aria-describedby={
                            manualHint === "" ? undefined : `manual-${line.id}-hint`
                          }
                          value={expenses.manual[line.id] ?? ""}
                          onChange={(event) =>
                            setField({
                              manual: { ...expenses.manual, [line.id]: event.target.value },
                            })
                          }
                        />
                        {manualHint !== "" && (
                          <p
                            id={`manual-${line.id}-hint`}
                            className={`mt-1 text-sm ${manualHint === null ? "text-error" : "text-text-secondary"}`}
                          >
                            {manualHint === null ? DECIMAL_HINT : `= ${manualHint}`}
                          </p>
                        )}
                      </CardTableCell>
                    )}
                    <CardTableCell label="Gastos prorrateados" className="text-right tabular-nums">
                      {projected ? pygOrDash(projected.allocatedFreightPyg) : "—"}
                    </CardTableCell>
                    <CardTableCell
                      label="Costo puesto/u."
                      className="text-right font-semibold tabular-nums"
                    >
                      {projected ? pygOrDash(projected.unitLandedCostPyg) : "—"}
                    </CardTableCell>
                    <CardTableCell
                      label="Margen proyectado"
                      className={`text-right tabular-nums ${
                        projected?.profitPyg?.startsWith("-") ? "text-error" : ""
                      }`}
                    >
                      {projected && projected.profitPyg !== null && projected.marginPct !== null
                        ? `${pygOrDash(projected.profitPyg)} (${formatPercent(projected.marginPct)})`
                        : "—"}
                    </CardTableCell>
                  </CardTableRow>
                );
              })}
            </CardTableBody>
          </CardTable>
        </div>
        {preview.status === "ok" && (
          <p className="font-semibold">
            Costo puesto total: {pygOrDash(preview.totalLandedCostPyg)} · gastos prorrateados{" "}
            {pygOrDash(preview.totalAllocatedFreightPyg)}
          </p>
        )}
        {preview.status !== "ok" && (
          <p className={preview.status === "error" ? "text-error" : "text-text-secondary"}>
            {preview.message}
          </p>
        )}
        {formError && (
          <p role="alert" className="text-sm text-error">
            {formError}
          </p>
        )}
        <Button type="submit" className="max-sm:w-full">
          Revisar y contabilizar
        </Button>
      </form>

      {confirming && preview.status === "ok" && (
        <ConfirmPostDialog
          receiptCode={receipt.code}
          input={confirming.input}
          totalLandedCostPyg={preview.totalLandedCostPyg}
          onClose={() => setConfirming(null)}
          onPosted={onPosted}
          onStale={onStale}
        />
      )}
    </section>
  );
}

/** Lo que la pantalla entendió de un importe: «» vacío, `null` inválido, o el importe formateado. */
function interpretedAmount(
  text: string,
  minor: string | null,
  currency: GoodsReceiptDto["currency"],
): string | null {
  if (text.trim() === "") return "";
  return minor === null ? null : moneyOrDash(minor, currency);
}

/**
 * Un campo numérico que muestra al lado cómo se interpretó lo escrito (RN-DIN-01: coma decimal, punto
 * solo de miles), o por qué no se acepta. Así «140.50» no pasa en silencio por USD 14.050,00.
 */
function ParsedField({
  id,
  label,
  value,
  interpreted,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  /** «» sin dato, `null` inválido, o el texto de lo interpretado. */
  interpreted: string | null;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const invalid = interpreted === null;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      <input
        id={id}
        className={inputClass}
        inputMode="decimal"
        value={value}
        disabled={disabled}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={interpreted === "" ? undefined : `${id}-hint`}
        onChange={(event) => onChange(event.target.value)}
      />
      {interpreted !== "" && (
        <p
          id={`${id}-hint`}
          className={`mt-1 text-sm ${invalid ? "text-error" : "text-text-secondary"}`}
        >
          {invalid ? DECIMAL_HINT : `= ${interpreted}`}
        </p>
      )}
    </div>
  );
}

function ConfirmPostDialog({
  receiptCode,
  input,
  totalLandedCostPyg,
  onClose,
  onPosted,
  onStale,
}: {
  receiptCode: string;
  input: ReturnType<typeof postReceiptInput.parse>;
  totalLandedCostPyg: string;
  onClose: () => void;
  onPosted: () => Promise<void>;
  onStale: (message: string) => void;
}) {
  // La clave nace al abrir la confirmación y se REUTILIZA al reintentar: el cuerpo no cambia acá.
  const keyRef = useRef(newIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    if (submitting) return;
    setError("");
    setSubmitting(true);
    try {
      await api.postReceipt(input, keyRef.current);
      await onPosted();
      onClose();
    } catch (cause) {
      const message = purchasingErrorMessage(cause, "No se pudo contabilizar la recepción.", true);
      setError(message);
      if (isStalePurchasingError(cause)) onStale(message);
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
          <DialogTitle>Contabilizar la recepción {receiptCode}</DialogTitle>
          <DialogDescription>
            Se crean los lotes con su costo puesto ({pygOrDash(totalLandedCostPyg)} en total, según
            la vista previa) y el asiento contable. No se puede deshacer.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 max-sm:flex-col">
          <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
            Volver
          </Button>
          <Button type="button" disabled={submitting} onClick={() => void confirm()}>
            {submitting ? "Contabilizando…" : "Contabilizar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

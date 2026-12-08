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

const inputClass =
  "w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error";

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

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["goods-receipt", id] }),
      queryClient.invalidateQueries({ queryKey: ["goods-receipts"] }),
      queryClient.invalidateQueries({ queryKey: ["purchase-order"] }),
      queryClient.invalidateQueries({ queryKey: ["receipt-drafts"] }),
    ]);
  }

  if (receipt.isPending) {
    return <main className="mx-auto max-w-6xl px-6 py-10 text-text-secondary">Cargando…</main>;
  }
  if (isDraft && order.isPending) {
    return <main className="mx-auto max-w-6xl px-6 py-10 text-text-secondary">Cargando…</main>;
  }
  if (receipt.isError || order.isError || !data) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-10">
        <p role="alert" className="text-error">
          {receipt.isError
            ? purchasingReadErrorMessage(receipt.error, "la recepción")
            : purchasingReadErrorMessage(order.error, "la orden de la recepción")}
        </p>
        <Link to="/compras" className="mt-4 inline-block underline">
          Volver a compras
        </Link>
      </main>
    );
  }

  const nameOf = (variantId: string) => variants.get(variantId)?.sku ?? shortId(variantId);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <Link to={`/compras/${data.purchaseOrderId}`} className="text-sm underline">
        Orden de compra
      </Link>
      <h1 className="mt-2 font-display text-heading-lg">Recepción {data.code}</h1>
      <dl className="mt-4 grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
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
              <dd className="tabular-nums">{data.fxRateToPyg ?? "—"}</dd>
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

      {data.status === "draft" && canPostReceipt(permissions) ? (
        <PostForm
          receipt={data}
          nameOf={nameOf}
          saleOf={(variantId) => {
            const variant = variants.get(variantId);
            return variant ? { pricePyg: variant.pricePyg, vatRate: variant.vatRate } : null;
          }}
          onPosted={refresh}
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
      <div className="mt-3 overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Líneas de la recepción</caption>
          <thead>
            <tr className="border-b border-border-strong">
              <th scope="col" className="py-2 pr-4">
                Variante
              </th>
              <th scope="col" className="py-2 pr-4 text-right">
                Recibido
              </th>
              <th scope="col" className="py-2 pr-4 text-right">
                Precio unitario
              </th>
              <th scope="col" className="py-2 pr-4 text-right">
                Gastos prorrateados
              </th>
              <th scope="col" className="py-2">
                Lote / seriales
              </th>
            </tr>
          </thead>
          <tbody>
            {receipt.lines.map((line) => (
              <tr key={line.id} className="border-b border-border-subtle">
                <th scope="row" className="py-2 pr-4 font-normal">
                  {nameOf(line.variantId)}
                </th>
                <td className="py-2 pr-4 text-right tabular-nums">
                  {quantityOrDash(line.qtyReceived, line.uom)}
                </td>
                <td className="py-2 pr-4 text-right tabular-nums">
                  {moneyOrDash(line.unitPriceMinor, receipt.currency)}
                </td>
                <td className="py-2 pr-4 text-right tabular-nums">
                  {receipt.status === "posted" ? pygOrDash(line.allocatedFreightPyg) : "—"}
                </td>
                <td className="py-2 text-sm">
                  {[line.batchCode, ...line.serialNumbers].filter(Boolean).join(", ") || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PostForm({
  receipt,
  nameOf,
  saleOf,
  onPosted,
}: {
  receipt: GoodsReceiptDto;
  nameOf: (variantId: string) => string;
  saleOf: (
    variantId: string,
  ) => { pricePyg: string; vatRate: "iva_10" | "iva_5" | "exenta" } | null;
  onPosted: () => Promise<void>;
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

  // Se recalcula en cada render: es aritmética pura y barata (frontend-spec.md §8.8).
  const preview: ReceiptPreview = (() => {
    if (amounts.freight === null || amounts.customs === null || amounts.other === null) {
      return { status: "error", message: "Un gasto no es un importe válido." };
    }
    if (amounts.fx === null) {
      return { status: "error", message: "El tipo de cambio no es un número válido." };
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
          <div>
            <label htmlFor="post-fx" className="mb-1 block font-semibold">
              Tipo de cambio real (Gs. por {receipt.currency})
            </label>
            <input
              id="post-fx"
              className={inputClass}
              inputMode="decimal"
              value={expenses.fx}
              disabled={isPyg}
              onChange={(event) => setField({ fx: event.target.value })}
            />
          </div>
          <div>
            <label htmlFor="post-freight" className="mb-1 block font-semibold">
              Flete ({unit})
            </label>
            <input
              id="post-freight"
              className={inputClass}
              inputMode="decimal"
              value={expenses.freight}
              onChange={(event) => setField({ freight: event.target.value })}
            />
          </div>
          <div>
            <label htmlFor="post-customs" className="mb-1 block font-semibold">
              Despacho ({unit})
            </label>
            <input
              id="post-customs"
              className={inputClass}
              inputMode="decimal"
              value={expenses.customs}
              onChange={(event) => setField({ customs: event.target.value })}
            />
          </div>
          <div>
            <label htmlFor="post-other" className="mb-1 block font-semibold">
              Otros gastos ({unit})
            </label>
            <input
              id="post-other"
              className={inputClass}
              inputMode="decimal"
              value={expenses.other}
              onChange={(event) => setField({ other: event.target.value })}
            />
          </div>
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

        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
            <caption className="sr-only">Costo puesto proyectado por línea</caption>
            <thead>
              <tr className="border-b border-border-strong">
                <th scope="col" className="py-2 pr-3">
                  Variante
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Recibido
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Precio unitario
                </th>
                {expenses.method === "manual" && (
                  <th scope="col" className="py-2 pr-3">
                    Gastos de la línea ({unit})
                  </th>
                )}
                <th scope="col" className="py-2 pr-3 text-right">
                  Gastos prorrateados
                </th>
                <th scope="col" className="py-2 pr-3 text-right">
                  Costo puesto/u.
                </th>
                <th scope="col" className="py-2 text-right">
                  Margen proyectado
                </th>
              </tr>
            </thead>
            <tbody>
              {receipt.lines.map((line) => {
                const projected = byLine.get(line.id);
                const name = nameOf(line.variantId);
                return (
                  <tr key={line.id} className="border-b border-border-subtle">
                    <th scope="row" className="py-2 pr-3 font-normal">
                      {name}
                    </th>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {quantityOrDash(line.qtyReceived, line.uom)}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {moneyOrDash(line.unitPriceMinor, receipt.currency)}
                    </td>
                    {expenses.method === "manual" && (
                      <td className="py-2 pr-3">
                        <input
                          className={inputClass}
                          inputMode="decimal"
                          aria-label={`Gastos de la línea ${name}`}
                          value={expenses.manual[line.id] ?? ""}
                          onChange={(event) =>
                            setField({
                              manual: { ...expenses.manual, [line.id]: event.target.value },
                            })
                          }
                        />
                      </td>
                    )}
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {projected ? pygOrDash(projected.allocatedFreightPyg) : "—"}
                    </td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                      {projected ? pygOrDash(projected.unitLandedCostPyg) : "—"}
                    </td>
                    <td
                      className={`py-2 text-right tabular-nums ${
                        projected?.profitPyg?.startsWith("-") ? "text-error" : ""
                      }`}
                    >
                      {projected && projected.profitPyg !== null && projected.marginPct !== null
                        ? `${pygOrDash(projected.profitPyg)} (${formatPercent(projected.marginPct)})`
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
        <Button type="submit">Revisar y contabilizar</Button>
      </form>

      {confirming && preview.status === "ok" && (
        <ConfirmPostDialog
          receiptCode={receipt.code}
          input={confirming.input}
          totalLandedCostPyg={preview.totalLandedCostPyg}
          onClose={() => setConfirming(null)}
          onPosted={onPosted}
        />
      )}
    </section>
  );
}

function ConfirmPostDialog({
  receiptCode,
  input,
  totalLandedCostPyg,
  onClose,
  onPosted,
}: {
  receiptCode: string;
  input: ReturnType<typeof postReceiptInput.parse>;
  totalLandedCostPyg: string;
  onClose: () => void;
  onPosted: () => Promise<void>;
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
      setError(purchasingErrorMessage(cause, "No se pudo contabilizar la recepción.", true));
      if (isStalePurchasingError(cause)) await onPosted();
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
        <DialogHeader>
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
        <div className="flex justify-end gap-2">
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

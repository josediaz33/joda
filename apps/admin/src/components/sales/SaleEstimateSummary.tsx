import type { SaleOrderEstimate } from "./saleEstimate";
import { pygOrDash } from "./salesView";

/** El total estimado con el desglose de IVA (WP-E08d), compartido por «Nuevo pedido» y «Venta rápida». */
export function SaleEstimateSummary({ estimate }: { estimate: SaleOrderEstimate }) {
  return (
    <section aria-labelledby="sale-estimate-title">
      <h2 id="sale-estimate-title" className="font-display text-heading-sm">
        Total estimado
      </h2>
      <div aria-live="polite" className="mt-2">
        {estimate.kind === "ready" ? (
          <dl className="grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1">
            <dt className="text-text-secondary">Subtotal</dt>
            <dd className="text-right tabular-nums">{pygOrDash(estimate.subtotalPyg)}</dd>
            <dt className="text-text-secondary">Descuento</dt>
            <dd className="text-right tabular-nums">{pygOrDash(estimate.discountPyg)}</dd>
            <dt id="sale-estimate-total" className="font-semibold">
              Total
            </dt>
            <dd
              className="text-right font-semibold tabular-nums"
              aria-labelledby="sale-estimate-total"
            >
              {pygOrDash(estimate.totalPyg)}
            </dd>
            <dt className="text-text-secondary">IVA 10% incluido</dt>
            <dd className="text-right tabular-nums">{pygOrDash(estimate.vat10Pyg)}</dd>
            <dt className="text-text-secondary">IVA 5% incluido</dt>
            <dd className="text-right tabular-nums">{pygOrDash(estimate.vat5Pyg)}</dd>
            <dt className="text-text-secondary">Exento</dt>
            <dd className="text-right tabular-nums">{pygOrDash(estimate.exemptPyg)}</dd>
          </dl>
        ) : (
          <p className="text-text-secondary">{estimateHint(estimate)}</p>
        )}
      </div>
    </section>
  );
}

function estimateHint(estimate: Exclude<SaleOrderEstimate, { kind: "ready" }>): string {
  switch (estimate.kind) {
    case "incomplete":
      return "Elegí la variante y la cantidad de cada línea para ver el total.";
    case "invalid-discount":
      return "Corregí el descuento para ver el total.";
    case "rejected":
      return estimate.code === "NEGATIVE_TOTAL"
        ? "El descuento supera el subtotal: el total quedaría negativo."
        : "El pedido supera el importe máximo que admite el sistema.";
  }
}

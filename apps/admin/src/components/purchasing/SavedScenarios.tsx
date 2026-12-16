import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SourcingScenarioDto } from "@joda/contracts";
import { formatPercent } from "@joda/ui/format/percent";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../../api";
import { useSession } from "../../session";
import { dateOrDash, pygOrDash, shortId } from "../sales/salesView";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../layout/CardTable";
import { TOUCH_LINK } from "../layout/touch";
import { ConvertScenarioDialog } from "./ConvertScenarioDialog";
import { purchasingReadErrorMessage } from "./purchasingErrors";
import { canConvertScenario, moneyOrDash } from "./purchasingView";

// WP-C16d/E09. Los escenarios guardados (`market.sourcing.list`), con su proyección calculada por el
// SERVIDOR al guardarlos (no la del navegador), y la conversión en orden de compra para quien reúne
// los permisos que pide el servicio. Un escenario convertido enlaza a su orden.
export function SavedScenarios({
  convertTarget,
  onConvertHandled,
}: {
  /** Un escenario recién guardado desde el formulario que se pidió convertir. */
  convertTarget: SourcingScenarioDto | null;
  /** El diálogo se cerró; `converted` dice si la conversión se hizo. */
  onConvertHandled: (converted: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const session = useSession();
  const canConvert = canConvertScenario(session.data?.permissions ?? []);
  const canReadOrders = session.data?.permissions.includes("market.purchase_order:read") === true;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [converting, setConverting] = useState<SourcingScenarioDto | null>(null);
  const [convertedOrder, setConvertedOrder] = useState<string | null>(null);
  // Ref y no estado: el diálogo llama a onConverted y enseguida a onClose, en el mismo render.
  const convertedNow = useRef(false);
  const scenarios = useQuery({
    queryKey: ["sourcing-scenarios"],
    queryFn: () => api.listSourcingScenarios(),
    retry: false,
  });
  const selected = scenarios.data?.items.find((item) => item.id === selectedId) ?? null;
  const dialogScenario = convertTarget ?? converting;

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["sourcing-scenarios"] });
  }

  return (
    <section aria-labelledby="saved-scenarios-title" className="mt-12">
      <h2 id="saved-scenarios-title" className="font-display text-heading-sm">
        Escenarios guardados
      </h2>
      {convertedOrder && (
        <p role="status" className="mt-3 text-success">
          Orden de compra creada en borrador.{" "}
          {canReadOrders && (
            <Link to={`/compras/${convertedOrder}`} className={TOUCH_LINK}>
              Ver la orden
            </Link>
          )}
        </p>
      )}
      {scenarios.isPending && <p className="mt-3 text-text-secondary">Cargando escenarios…</p>}
      {scenarios.isError && (
        <p role="alert" className="mt-3 text-error">
          {purchasingReadErrorMessage(scenarios.error, "los escenarios guardados")}
        </p>
      )}
      {scenarios.data && scenarios.data.items.length === 0 && (
        <p className="mt-3 text-text-secondary">Todavía no hay escenarios guardados.</p>
      )}
      {scenarios.data && scenarios.data.items.length > 0 && (
        <ul className="mt-3 space-y-2">
          {scenarios.data.items.map((scenario) => (
            <li key={scenario.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={scenario.id === selectedId}
                onClick={() => setSelectedId(scenario.id === selectedId ? null : scenario.id)}
              >
                {scenario.name}
              </Button>
              <span className="text-sm text-text-secondary">
                {scenario.lines.length} {scenario.lines.length === 1 ? "línea" : "líneas"} ·{" "}
                {dateOrDash(scenario.createdAt)}
              </span>
              {scenario.convertedToPurchaseOrderId ? (
                <span className="text-sm">
                  Convertido{" "}
                  {canReadOrders && (
                    <Link
                      to={`/compras/${scenario.convertedToPurchaseOrderId}`}
                      className={TOUCH_LINK}
                    >
                      en orden
                    </Link>
                  )}
                </span>
              ) : (
                canConvert && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConverting(scenario)}
                  >
                    Convertir en orden
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <div className="mt-6">
          <CardTable className="text-sm">
            <caption className="mb-2 text-left font-semibold">
              {selected.name}: proyección guardada
            </caption>
            <CardTableHead>
              <CardTableColumn>Variante</CardTableColumn>
              <CardTableColumn>Alternativa</CardTableColumn>
              <CardTableColumn className="text-right">Precio proveedor</CardTableColumn>
              <CardTableColumn className="text-right">Costo puesto/u.</CardTableColumn>
              <CardTableColumn className="text-right">Precio de venta</CardTableColumn>
              <CardTableColumn className="text-right">Margen</CardTableColumn>
            </CardTableHead>
            <CardTableBody>
              {selected.lines.map((line) => (
                <CardTableRow key={line.id}>
                  <CardTableCell rowHeader>{shortId(line.variantId)}</CardTableCell>
                  <CardTableCell label="Alternativa">{line.variantLabel ?? "—"}</CardTableCell>
                  <CardTableCell label="Precio proveedor" className="text-right tabular-nums">
                    {moneyOrDash(line.unitPriceMinor, line.currency)}
                  </CardTableCell>
                  <CardTableCell label="Costo puesto/u." className="text-right tabular-nums">
                    {pygOrDash(line.projectedLandedPyg)}
                  </CardTableCell>
                  <CardTableCell label="Precio de venta" className="text-right tabular-nums">
                    {pygOrDash(line.projectedPricePyg)}
                  </CardTableCell>
                  <CardTableCell label="Margen" className="text-right tabular-nums">
                    {line.projectedMarginPct === null
                      ? "—"
                      : formatPercent(Number(line.projectedMarginPct))}
                  </CardTableCell>
                </CardTableRow>
              ))}
            </CardTableBody>
          </CardTable>
        </div>
      )}

      {dialogScenario && (
        <ConvertScenarioDialog
          scenario={dialogScenario}
          onClose={() => {
            setConverting(null);
            onConvertHandled(convertedNow.current);
            convertedNow.current = false;
          }}
          onConverted={async (purchaseOrderId) => {
            setConvertedOrder(purchaseOrderId);
            convertedNow.current = true;
            await refresh();
          }}
          onStale={() => void refresh()}
        />
      )}
    </section>
  );
}

import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lotHistoryInput, type AdminLot, type AdminMovement } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { formatPyg } from "@joda/ui/format/money";
import { api } from "../api";
import { Can } from "../Can";
import { AdjustmentDialog } from "../components/inventory/AdjustmentDialog";
import { inventoryReadErrorMessage } from "../components/inventory/inventoryErrors";
import {
  dateOrDash,
  isOpenable,
  isTerminalSealedLot,
  LOT_STATUS_LABEL,
  lotKindLabel,
  lotRef,
  MOVEMENT_LABEL,
  safeQuantity,
  signedQuantity,
} from "../components/inventory/inventoryView";
import { OpenLotDialog } from "../components/inventory/OpenLotDialog";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { TOUCH_LINK } from "../components/layout/touch";

type Dialogs = "adjust" | "open" | null;

// RF-INV-05, RF-INV-04, RF-INV-08, WP-E06. El lote con su historial de movimientos (con costo y
// referencia de origen), el ajuste y la apertura de frasco. Ver el lote exige inventory.stock:read
// (que incluye los costos del lote y del ledger, docs/security-spec.md §2.1); ajustar,
// inventory.stock:adjust; abrir un frasco, inventory.decant:execute
// (apps/api/src/modules/inventory/router.ts). La API vuelve a resolver el permiso; acá `Can` solo
// decide qué se muestra.
export default function InventoryLot() {
  const { lotId = "" } = useParams();
  const queryClient = useQueryClient();
  const lotKey = ["inventory-lot", lotId] as const;
  // Un identificador mal escrito en la URL no es un error de red: ni se consulta ni se dice «reintentá».
  const validId = lotHistoryInput.safeParse({ lotId }).success;
  const history = useQuery({
    queryKey: lotKey,
    queryFn: () => api.lotHistory(lotId),
    enabled: validId,
    retry: false,
  });
  const variantId = history.data?.lot.variantId;
  // La variante da el SKU y dice si el lote es de un sellado (solo esos se abren). Si no se puede
  // leer, el lote se ve igual y no se ofrece abrir (se prefiere no ofrecer a ofrecer de más).
  const variant = useQuery({
    queryKey: ["inventory-lot-variant", variantId],
    queryFn: () => api.variantById(variantId!),
    enabled: variantId !== undefined,
    retry: false,
  });
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [status, setStatus] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: lotKey });
  }

  const lot = history.data?.lot;
  const movements = history.data ? [...history.data.movements].reverse() : [];
  const terminal = lot ? isTerminalSealedLot(lot) : false;
  const openable = lot && variant.data?.variantType === "sealed" && isOpenable(lot);

  function focusOpener(id: string) {
    (document.getElementById(id) ?? headingRef.current)?.focus();
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <Link to="/inventario" className={`text-sm ${TOUCH_LINK}`}>
        Volver a Inventario
      </Link>
      <h1
        id="inventory-lot-title"
        ref={headingRef}
        tabIndex={-1}
        className="mt-2 break-words font-display text-heading-lg"
      >
        {lot ? `Lote ${lotRef(lot)}` : "Lote"}
      </h1>

      {!validId && (
        <p role="alert" className="mt-8 text-error">
          El identificador del lote de la dirección no es válido. Volvé a Inventario y escribilo de
          nuevo.
        </p>
      )}
      {validId && history.isPending && (
        <p className="mt-8 text-text-secondary">Cargando el lote…</p>
      )}
      {history.isError && (
        <div className="mt-8">
          <p role="alert" className="text-error">
            {inventoryReadErrorMessage(history.error, "el lote")}
          </p>
          <Button className="mt-3" variant="outline" onClick={() => void history.refetch()}>
            Reintentar
          </Button>
        </div>
      )}
      <p role="status" className="sr-only">
        {status}
      </p>

      {lot && (
        <>
          <LotSummary lot={lot} sku={variant.data?.sku ?? null} />
          <div className="mt-6 flex flex-wrap items-start gap-3">
            <Can perform="inventory.stock:adjust">
              {terminal ? (
                <p className="max-w-xl text-sm text-text-secondary">
                  Este frasco ya se abrió: un sellado abierto no admite más movimientos ni ajustes.
                  El líquido está en su lote de granel.
                </p>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  id="inventory-adjust"
                  onClick={() => setDialog("adjust")}
                >
                  Registrar ajuste
                </Button>
              )}
            </Can>
            <Can perform="inventory.decant:execute">
              {openable && (
                <Button type="button" id="inventory-open" onClick={() => setDialog("open")}>
                  Abrir frasco
                </Button>
              )}
            </Can>
          </div>
          <MovementTable lot={lot} movements={movements} />
        </>
      )}

      {lot && dialog === "adjust" && (
        <AdjustmentDialog
          lot={lot}
          onClose={() => setDialog(null)}
          onAdjusted={() => {
            setStatus("Ajuste registrado. El historial se actualizó.");
            void refresh();
          }}
          onStale={() => void refresh()}
          onCloseFocus={() => focusOpener("inventory-adjust")}
        />
      )}
      {lot && dialog === "open" && (
        <OpenLotDialog
          lot={lot}
          onClose={() => setDialog(null)}
          onOpened={() => {
            setStatus("Frasco abierto. Se creó el lote de granel.");
            void refresh();
          }}
          onStale={() => void refresh()}
          onCloseFocus={() => focusOpener("inventory-open")}
        />
      )}
    </main>
  );
}

function LotSummary({ lot, sku }: { lot: AdminLot; sku: string | null }) {
  return (
    <section aria-labelledby="inventory-lot-summary" className="mt-6">
      <h2 id="inventory-lot-summary" className="sr-only">
        Datos del lote
      </h2>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 break-words text-sm sm:gap-x-8 lg:grid-cols-4">
        <Fact label="Estado" value={LOT_STATUS_LABEL[lot.status]} />
        <Fact label="Medido en" value={lotKindLabel(lot.uom)} />
        <Fact label="Variante" value={sku ?? `#${lot.variantId.slice(0, 8)}`} />
        <Fact label="Código del fabricante" value={lot.batchCode ?? "—"} />
        <Fact label="Cantidad inicial" value={safeQuantity(lot.qtyInitial, lot.uom)} />
        <Fact label="En existencia" value={safeQuantity(lot.onHand, lot.uom)} strong />
        <Fact label="Recibido el" value={dateOrDash(lot.receivedAt)} />
        <Fact label="Abierto el" value={dateOrDash(lot.openedAt)} />
        <Fact label="Fabricado el" value={dateOrDash(lot.manufacturedAt)} />
        <Fact label="Vence el" value={dateOrDash(lot.expiryAt)} />
        {lot.parentLotId && (
          <div>
            <dt className="text-text-secondary">Lote de origen</dt>
            <dd>
              <Link className={TOUCH_LINK} to={`/inventario/lotes/${lot.parentLotId}`}>
                #{lot.parentLotId.slice(0, 8)}
              </Link>
            </dd>
          </div>
        )}
        {/* Costos del lote y del ledger: el mismo permiso que ver el lote (docs/security-spec.md §2.1). */}
        <Can perform="inventory.stock:read">
          <Fact
            label={lot.uom === "ml" ? "Costo por ml" : "Costo por unidad"}
            value={formatPyg(lot.unitLandedCostPyg)}
          />
          <Fact label="Costo total del lote" value={formatPyg(lot.landedCostPyg)} />
        </Can>
      </dl>
    </section>
  );
}

function Fact({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div>
      <dt className="text-text-secondary">{label}</dt>
      <dd className={strong ? "font-semibold" : undefined}>{value}</dd>
    </div>
  );
}

function MovementTable({ lot, movements }: { lot: AdminLot; movements: readonly AdminMovement[] }) {
  if (movements.length === 0) {
    return <p className="mt-8 text-text-secondary">Este lote todavía no tiene movimientos.</p>;
  }
  return (
    <div className="mt-8 md:overflow-x-auto">
      <CardTable className="text-sm md:min-w-[40rem]">
        <caption className="mb-2 text-left font-display text-heading-sm">
          Historial de movimientos (el más reciente primero)
        </caption>
        <CardTableHead>
          <CardTableColumn>Fecha</CardTableColumn>
          <CardTableColumn>Movimiento</CardTableColumn>
          <CardTableColumn className="text-right">Cantidad</CardTableColumn>
          <Can perform="inventory.stock:read">
            <CardTableColumn className="text-right">Costo</CardTableColumn>
          </Can>
          <CardTableColumn>Motivo o nota</CardTableColumn>
        </CardTableHead>
        <CardTableBody>
          {movements.map((movement) => (
            <CardTableRow key={movement.id} className="align-top">
              <CardTableCell label="Fecha">{dateOrDash(movement.occurredAt)}</CardTableCell>
              <CardTableCell label="Movimiento">
                {MOVEMENT_LABEL[movement.movementType]}
              </CardTableCell>
              <CardTableCell label="Cantidad" className="text-right">
                {signedQuantity(movement.qty, lot.uom)}
              </CardTableCell>
              <Can perform="inventory.stock:read">
                <CardTableCell label="Costo" className="text-right">
                  {movement.totalCostPyg === null ? "—" : formatPyg(movement.totalCostPyg)}
                </CardTableCell>
              </Can>
              <CardTableCell label="Motivo o nota">{movement.note ?? "—"}</CardTableCell>
            </CardTableRow>
          ))}
        </CardTableBody>
      </CardTable>
    </div>
  );
}

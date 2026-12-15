import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { lotHistoryInput, type AdminVariant, type VariantType } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { inventoryReadErrorMessage } from "../components/inventory/inventoryErrors";
import {
  dateOrDash,
  safeQuantity,
  SERIAL_STATUS_LABEL,
} from "../components/inventory/inventoryView";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { TOUCH_FIELD, TOUCH_LINK } from "../components/layout/touch";

const VARIANT_TYPE_LABEL: Readonly<Record<VariantType, string>> = {
  sealed: "Sellado",
  decant: "Decant",
  tester: "Tester",
  unit: "Unidad",
  supply: "Insumo",
  bulk: "Granel",
};

const selectClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus ${TOUCH_FIELD}`;

// RF-INV-03, RF-INV-10, WP-E06. El saldo de una variante (`inventory.stock.available`) y, si es
// serializada, sus unidades. Ver todo esto exige inventory.stock:read (docs/security-spec.md §2.1).
// La API todavía no lista lotes de una variante (WP-C27): a un lote se llega por su identificador
// o desde las unidades serializadas; con el listado, esta pantalla lo suma sin cambiar el resto.
export default function Inventory() {
  const [productId, setProductId] = useState("");
  const [variantId, setVariantId] = useState("");

  const products = useInfiniteQuery({
    queryKey: ["inventory-products"],
    queryFn: ({ pageParam }) => api.listProducts({ limit: 100, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
  const items = products.data?.pages.flatMap((page) => page.items) ?? [];
  const product = items.find((candidate) => candidate.id === productId);
  const variants: readonly AdminVariant[] = product?.variants ?? [];
  const variant = variants.find((candidate) => candidate.id === variantId);

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="font-display text-heading-lg">Inventario</h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        Saldo por variante, unidades serializadas e historial de cada lote. Los saldos salen del
        registro de movimientos: no se editan, se corrigen con un ajuste.
      </p>

      <section aria-labelledby="inventory-balance-title" className="mt-8 space-y-4">
        <h2 id="inventory-balance-title" className="font-display text-heading-sm">
          Saldo por variante
        </h2>
        {products.isPending && <p className="text-text-secondary">Cargando productos…</p>}
        {products.isError && (
          <div>
            <p role="alert" className="text-error">
              {inventoryReadErrorMessage(products.error, "el catálogo")}
            </p>
            <Button className="mt-3" variant="outline" onClick={() => void products.refetch()}>
              Reintentar
            </Button>
          </div>
        )}
        {products.data && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="inventory-product" className="mb-1 block font-semibold">
                Producto
              </label>
              <select
                id="inventory-product"
                className={selectClass}
                value={productId}
                onChange={(event) => {
                  setProductId(event.target.value);
                  setVariantId("");
                }}
              >
                <option value="">Elegí un producto</option>
                {items.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </option>
                ))}
              </select>
              {products.hasNextPage && (
                <Button
                  className="mt-2"
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={products.isFetchingNextPage}
                  onClick={() => void products.fetchNextPage()}
                >
                  {products.isFetchingNextPage ? "Cargando…" : "Cargar más productos"}
                </Button>
              )}
            </div>
            <div>
              <label htmlFor="inventory-variant" className="mb-1 block font-semibold">
                Variante
              </label>
              <select
                id="inventory-variant"
                className={selectClass}
                value={variantId}
                disabled={!product}
                onChange={(event) => setVariantId(event.target.value)}
              >
                <option value="">Elegí una variante</option>
                {variants.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.sku} · {VARIANT_TYPE_LABEL[candidate.variantType]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        {variant && <Balance variant={variant} />}
      </section>

      {variant?.isSerialized && <SerialUnits variant={variant} />}

      <LotLookup />
    </main>
  );
}

function Balance({ variant }: { variant: AdminVariant }) {
  const stock = useQuery({
    queryKey: ["inventory-stock", variant.id],
    queryFn: () => api.stockAvailable(variant.id),
    retry: false,
  });
  const uom = variant.uom;
  return (
    <div aria-live="polite">
      {stock.isPending && <p className="text-text-secondary">Cargando el saldo…</p>}
      {stock.isError && (
        <div>
          <p role="alert" className="text-error">
            {inventoryReadErrorMessage(stock.error, `el saldo de ${variant.sku}`)}
          </p>
          <Button className="mt-3" variant="outline" onClick={() => void stock.refetch()}>
            Reintentar
          </Button>
        </div>
      )}
      {stock.data && (
        <dl
          aria-label={`Saldo de ${variant.sku}`}
          className="grid max-w-2xl gap-x-8 gap-y-2 border border-border-subtle bg-surface-elevated p-4 sm:grid-cols-3"
        >
          <div>
            <dt className="text-text-secondary">En existencia</dt>
            <dd className="font-semibold">{safeQuantity(stock.data.onHand, uom)}</dd>
          </div>
          <div>
            <dt className="text-text-secondary">Reservado</dt>
            <dd className="font-semibold">{safeQuantity(stock.data.reserved, uom)}</dd>
          </div>
          <div>
            <dt className="text-text-secondary">Disponible</dt>
            <dd className="font-semibold">{safeQuantity(stock.data.available, uom)}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

function SerialUnits({ variant }: { variant: AdminVariant }) {
  const units = useInfiniteQuery({
    queryKey: ["inventory-serials", variant.id],
    queryFn: ({ pageParam }) =>
      api.listSerials({ variantId: variant.id, limit: 50, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
  const items = units.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <section aria-labelledby="inventory-serials-title" className="mt-10">
      <h2 id="inventory-serials-title" className="font-display text-heading-sm">
        Unidades serializadas de {variant.sku}
      </h2>
      {units.isPending && <p className="mt-3 text-text-secondary">Cargando las unidades…</p>}
      {units.isError && (
        <div className="mt-3">
          <p role="alert" className="text-error">
            {inventoryReadErrorMessage(units.error, "las unidades serializadas")}
          </p>
          <Button className="mt-3" variant="outline" onClick={() => void units.refetch()}>
            Reintentar
          </Button>
        </div>
      )}
      {units.data && items.length === 0 && (
        <p className="mt-3 text-text-secondary">Esta variante no tiene unidades registradas.</p>
      )}
      {items.length > 0 && (
        <div className="mt-3 md:overflow-x-auto">
          <CardTable className="text-sm md:min-w-[36rem]" aria-labelledby="inventory-serials-title">
            <CardTableHead>
              <CardTableColumn>Número de serie</CardTableColumn>
              <CardTableColumn>Estado</CardTableColumn>
              <CardTableColumn>Garantía hasta</CardTableColumn>
              <CardTableColumn>Lote</CardTableColumn>
            </CardTableHead>
            <CardTableBody>
              {items.map((unit) => (
                <CardTableRow key={unit.id}>
                  <CardTableCell label="Número de serie">{unit.serialNumber}</CardTableCell>
                  <CardTableCell label="Estado">{SERIAL_STATUS_LABEL[unit.status]}</CardTableCell>
                  <CardTableCell label="Garantía hasta">
                    {unit.warrantyUntil === null ? "—" : dateOrDash(unit.warrantyUntil)}
                  </CardTableCell>
                  <CardTableCell label="Lote">
                    {unit.lotId === null ? (
                      "—"
                    ) : (
                      <Link
                        className={TOUCH_LINK}
                        to={`/inventario/lotes/${unit.lotId}`}
                        aria-label={`Ver el lote de la unidad ${unit.serialNumber}`}
                      >
                        #{unit.lotId.slice(0, 8)}
                      </Link>
                    )}
                  </CardTableCell>
                </CardTableRow>
              ))}
            </CardTableBody>
          </CardTable>
        </div>
      )}
      {units.hasNextPage && (
        <Button
          className="mt-3"
          type="button"
          variant="outline"
          disabled={units.isFetchingNextPage}
          onClick={() => void units.fetchNextPage()}
        >
          {units.isFetchingNextPage ? "Cargando…" : "Ver más unidades"}
        </Button>
      )}
    </section>
  );
}

/** Se llega a un lote por su identificador mientras la API no liste lotes (WP-C27). */
function LotLookup() {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    // El mismo esquema del contrato que valida la consulta del historial.
    const parsed = lotHistoryInput.safeParse({ lotId: value.trim() });
    if (!parsed.success) {
      setError("Escribí el identificador completo del lote (un UUID, por ejemplo 3f2b1c9e-…).");
      return;
    }
    setError("");
    void navigate(`/inventario/lotes/${parsed.data.lotId}`);
  }

  return (
    <section aria-labelledby="inventory-lot-lookup-title" className="mt-10">
      <h2 id="inventory-lot-lookup-title" className="font-display text-heading-sm">
        Ir a un lote
      </h2>
      <p className="mt-1 max-w-2xl text-sm text-text-secondary">
        Para ver el historial de un lote, ajustarlo o abrir un frasco. Las unidades serializadas de
        una variante llevan directo al lote de cada una.
      </p>
      <form
        className="mt-3 flex max-w-2xl flex-wrap items-start gap-3"
        noValidate
        onSubmit={submit}
      >
        <div className="min-w-[16rem] flex-1">
          <label htmlFor="inventory-lot-id" className="mb-1 block font-semibold">
            Identificador del lote
          </label>
          <input
            id="inventory-lot-id"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={value}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "inventory-lot-id-error" : undefined}
            className={`${selectClass} font-mono`}
            onChange={(event) => {
              setValue(event.target.value);
              setError("");
            }}
          />
          {error && (
            <p id="inventory-lot-id-error" role="alert" className="mt-1 text-sm text-error">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" className="max-sm:w-full sm:mt-7">
          Ver lote
        </Button>
      </form>
    </section>
  );
}

import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createSaleOrderInput,
  type AdminProduct,
  type AdminVariant,
  type SaleCustomerOptionDto,
} from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { CustomerPicker } from "../components/sales/CustomerPicker";
import { appCodeOf } from "../components/decants/decantErrors";
import { estimateSaleOrder, type SaleOrderEstimate } from "../components/sales/saleEstimate";
import {
  TOTAL_MISMATCH_CODE,
  saleErrorMessage,
  saleReadErrorMessage,
} from "../components/sales/salesErrors";
import { calendarDateOrDash, parsePygText, pygOrDash } from "../components/sales/salesView";

/** Unidades vendibles por página: una variante rara vez tiene más, y si tiene se cargan las siguientes. */
const SERIAL_PAGE_SIZE = 200;

const inputClass =
  "w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error";

interface LineDraft {
  readonly key: number;
  readonly productId: string;
  readonly variantId: string;
  readonly qty: string;
  readonly serialUnitId: string;
}

interface LineErrors {
  variant?: string;
  qty?: string;
  serial?: string;
}

function newLine(key: number): LineDraft {
  return { key, productId: "", variantId: "", qty: "1", serialUnitId: "" };
}

// RF-VTA-01…03, WP-E08. Un pedido nuevo nace en borrador: el precio de cada línea NO se manda, sale de
// la variante en el servidor, y el total lo calcula él (RN-VTA-01). WP-E08d: la pantalla muestra el
// total estimado en vivo con la misma función del dominio y manda el `totalPyg` que se vio; si un precio
// cambió entremedio, el servidor lo rechaza (`VALIDATION_TOTAL_MISMATCH`) y se relee el catálogo. Lo que se elige acá es qué se vende,
// cuántas unidades y, para un reloj, cuál unidad. Exige `sales.order:write`; el catálogo que se ofrece
// exige `catalog.product:read`. Los envíos se validan con `createSaleOrderInput` de `packages/contracts`.
// WP-E08c: el cliente se elige con un buscador y el reloj de la lista de unidades vendibles
// (`sales.serial.available`, con el mismo `sales.order:write`: sin lote ni costo). Nada se pega a mano.
export default function SaleNew() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const nextKey = useRef(1);
  const [channelId, setChannelId] = useState("");
  const [customer, setCustomer] = useState<SaleCustomerOptionDto | null>(null);
  const [discountText, setDiscountText] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([newLine(0)]);
  const [channelError, setChannelError] = useState("");
  const [discountError, setDiscountError] = useState("");
  const [lineErrors, setLineErrors] = useState<Record<number, LineErrors>>({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const channels = useQuery({
    queryKey: ["sales-channels"],
    queryFn: api.listSalesChannels,
    retry: false,
  });
  const products = useInfiniteQuery({
    queryKey: ["sale-new-products"],
    queryFn: ({ pageParam }) => api.listProducts({ limit: 100, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
  const catalog: readonly AdminProduct[] = products.data?.pages.flatMap((page) => page.items) ?? [];
  const activeChannels = channels.data?.items.filter((channel) => channel.isActive) ?? [];
  // Un solo canal activo (el mostrador): no hay nada que elegir.
  const effectiveChannelId =
    channelId || (activeChannels.length === 1 ? (activeChannels[0]?.id ?? "") : "");

  function variantsOf(productId: string): readonly AdminVariant[] {
    return catalog.find((product) => product.id === productId)?.variants ?? [];
  }

  // Lo mismo que se muestra es lo que se manda: el envío usa esta misma cuenta.
  const estimate = estimateSaleOrder(
    lines.map((line) => ({
      variant: variantsOf(line.productId).find((item) => item.id === line.variantId),
      qty: line.qty,
    })),
    discountText,
  );

  function patchLine(key: number, patch: Partial<LineDraft>) {
    setLines((previous) =>
      previous.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
    setLineErrors((previous) => ({ ...previous, [key]: {} }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError("");
    const discount = discountText.trim() === "" ? null : parsePygText(discountText);
    const found: Record<number, LineErrors> = {};
    let firstProblem = false;

    const nextChannelError = effectiveChannelId ? "" : "Elegí el canal de venta.";
    const nextDiscountError =
      discountText.trim() !== "" && discount === null
        ? "El descuento son guaraníes: solo dígitos."
        : "";
    for (const line of lines) {
      const variant = variantsOf(line.productId).find((item) => item.id === line.variantId);
      const problems: LineErrors = {};
      if (!variant) problems.variant = "Elegí el producto y la variante.";
      if (!/^[1-9]\d{0,5}$/.test(line.qty.trim())) {
        problems.qty = "La cantidad es un número entero mayor a cero.";
      } else if (variant?.isSerialized && line.qty.trim() !== "1") {
        problems.qty = "Un reloj serializado se vende de a una unidad.";
      }
      if (variant?.isSerialized && line.serialUnitId === "") {
        problems.serial = "Elegí la unidad que se vende.";
      }
      if (problems.variant || problems.qty || problems.serial) {
        found[line.key] = problems;
        firstProblem = true;
      }
    }
    setChannelError(nextChannelError);
    setDiscountError(nextDiscountError);
    setLineErrors(found);
    if (nextChannelError || nextDiscountError || firstProblem) return;
    if (estimate.kind === "rejected") {
      if (estimate.code === "NEGATIVE_TOTAL") {
        setDiscountError("El descuento no puede ser mayor al subtotal del pedido.");
      } else {
        setError("El pedido supera el importe máximo permitido: dividilo en pedidos más chicos.");
      }
      return;
    }
    if (estimate.kind !== "ready") {
      setError("No se pudo calcular el total del pedido. Revisá las líneas.");
      return;
    }

    const parsed = createSaleOrderInput.safeParse({
      channelId: effectiveChannelId,
      customerId: customer?.id ?? null,
      ...(discount !== null && discount !== "0" ? { discountPyg: discount } : {}),
      notes: notes.trim() === "" ? null : notes,
      totalPyg: estimate.totalPyg,
      lines: lines.map((line) => ({
        variantId: line.variantId,
        qty: line.qty.trim(),
        ...(line.serialUnitId === "" ? {} : { serialUnitId: line.serialUnitId }),
      })),
    });
    if (!parsed.success) {
      setError(
        "Revisá el pedido: algún dato no es válido (las notas admiten hasta 1000 caracteres).",
      );
      return;
    }
    setSubmitting(true);
    try {
      const created = await api.createSaleOrder(parsed.data);
      await queryClient.invalidateQueries({ queryKey: ["sale-orders"] });
      void navigate(`/ventas/${created.id}`);
    } catch (cause) {
      setError(saleErrorMessage(cause, "No se pudo crear el pedido."));
      // El precio que se vio quedó viejo: se relee el catálogo y el total estimado se recalcula solo.
      if (appCodeOf(cause) === TOTAL_MISMATCH_CODE) {
        await queryClient.invalidateQueries({ queryKey: ["sale-new-products"] });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <p className="text-sm">
        <Link to="/ventas" className="underline">
          Ventas
        </Link>
      </p>
      <h1 className="mt-2 font-display text-heading-lg">Nuevo pedido</h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        El pedido nace en borrador. El total que ves es una estimación con los precios del catálogo:
        el servidor lo vuelve a calcular al crearlo y, si un precio cambió entremedio, te lo avisa.
        Después se reserva el stock pasándolo a «esperando el pago».
      </p>

      {(channels.isPending || products.isPending) && (
        <p className="mt-6 text-text-secondary">Cargando canales y catálogo…</p>
      )}
      {channels.isError && (
        <p role="alert" className="mt-6 text-error">
          {saleReadErrorMessage(channels.error, "los canales de venta")}
        </p>
      )}
      {products.isError && (
        <p role="alert" className="mt-6 text-error">
          {saleReadErrorMessage(products.error, "el catálogo")}
        </p>
      )}

      {channels.data && products.data && (
        <form className="mt-8 space-y-6" noValidate onSubmit={(event) => void submit(event)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="sale-channel" className="mb-1 block font-semibold">
                Canal de venta
              </label>
              <select
                id="sale-channel"
                className={inputClass}
                value={effectiveChannelId}
                aria-invalid={channelError ? true : undefined}
                aria-describedby={channelError ? "sale-channel-error" : undefined}
                onChange={(event) => {
                  setChannelId(event.target.value);
                  setChannelError("");
                }}
              >
                <option value="">Elegí un canal</option>
                {activeChannels.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    {channel.name}
                  </option>
                ))}
              </select>
              {channelError && (
                <p id="sale-channel-error" role="alert" className="mt-1 text-sm text-error">
                  {channelError}
                </p>
              )}
            </div>
            <CustomerPicker selected={customer} onSelect={setCustomer} />
          </div>

          <fieldset className="space-y-4">
            <legend className="font-display text-heading-sm">Líneas</legend>
            {lines.map((line, index) => (
              <SaleLineEditor
                key={line.key}
                index={index}
                line={line}
                catalog={catalog}
                variants={variantsOf(line.productId)}
                errors={lineErrors[line.key] ?? {}}
                canRemove={lines.length > 1}
                onChange={(patch) => patchLine(line.key, patch)}
                onRemove={() =>
                  setLines((previous) => previous.filter((it) => it.key !== line.key))
                }
              />
            ))}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setLines((previous) => [...previous, newLine(nextKey.current++)])}
              >
                Agregar línea
              </Button>
              {products.hasNextPage && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={products.isFetchingNextPage}
                  onClick={() => void products.fetchNextPage()}
                >
                  {products.isFetchingNextPage ? "Cargando…" : "Cargar más productos"}
                </Button>
              )}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="sale-discount" className="mb-1 block font-semibold">
                Descuento (Gs., opcional)
              </label>
              <input
                id="sale-discount"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                className={inputClass}
                value={discountText}
                aria-invalid={discountError ? true : undefined}
                aria-describedby={discountError ? "sale-discount-error" : undefined}
                onChange={(event) => {
                  setDiscountText(event.target.value);
                  setDiscountError("");
                }}
              />
              {discountError && (
                <p id="sale-discount-error" role="alert" className="mt-1 text-sm text-error">
                  {discountError}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="sale-notes" className="mb-1 block font-semibold">
                Notas (opcional)
              </label>
              <input
                id="sale-notes"
                type="text"
                autoComplete="off"
                className={inputClass}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
          </div>

          <SaleEstimateSummary estimate={estimate} />

          {error && (
            <p role="alert" className="text-error">
              {error}
            </p>
          )}
          <div className="flex gap-3">
            <Button type="submit" disabled={submitting}>
              {submitting ? "Creando…" : "Crear pedido"}
            </Button>
            <Button asChild variant="outline">
              <Link to="/ventas">Cancelar</Link>
            </Button>
          </div>
        </form>
      )}
    </main>
  );
}

function SaleEstimateSummary({ estimate }: { estimate: SaleOrderEstimate }) {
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

function SaleLineEditor({
  index,
  line,
  catalog,
  variants,
  errors,
  canRemove,
  onChange,
  onRemove,
}: {
  index: number;
  line: LineDraft;
  catalog: readonly AdminProduct[];
  variants: readonly AdminVariant[];
  errors: LineErrors;
  canRemove: boolean;
  onChange: (patch: Partial<LineDraft>) => void;
  onRemove: () => void;
}) {
  const number = index + 1;
  const variant = variants.find((item) => item.id === line.variantId);
  // Las unidades vendibles, por páginas: si hay más, «Cargar más unidades» pide la siguiente.
  const serials = useInfiniteQuery({
    queryKey: ["sale-new-serials", line.variantId],
    queryFn: ({ pageParam }) =>
      api.listAvailableSerialUnits({
        variantId: line.variantId,
        limit: SERIAL_PAGE_SIZE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(variant?.isSerialized),
    retry: false,
  });
  const units = serials.data?.pages.flatMap((page) => page.items) ?? [];
  const prefix = `sale-line-${line.key}`;

  return (
    <div className="space-y-3 border border-border-subtle p-4">
      <p className="font-semibold">Línea {number}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${prefix}-product`} className="mb-1 block">
            Producto de la línea {number}
          </label>
          <select
            id={`${prefix}-product`}
            className={inputClass}
            value={line.productId}
            onChange={(event) =>
              onChange({ productId: event.target.value, variantId: "", serialUnitId: "" })
            }
          >
            <option value="">Elegí un producto</option>
            {catalog.map((product) => (
              <option key={product.id} value={product.id}>
                {product.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${prefix}-variant`} className="mb-1 block">
            Variante de la línea {number}
          </label>
          <select
            id={`${prefix}-variant`}
            className={inputClass}
            value={line.variantId}
            disabled={!line.productId}
            aria-invalid={errors.variant ? true : undefined}
            aria-describedby={errors.variant ? `${prefix}-variant-error` : undefined}
            onChange={(event) => onChange({ variantId: event.target.value, serialUnitId: "" })}
          >
            <option value="">Elegí una variante</option>
            {variants.map((item) => (
              <option key={item.id} value={item.id}>
                {item.sku} · {pygOrDash(item.pricePyg)}
              </option>
            ))}
          </select>
          {errors.variant && (
            <p id={`${prefix}-variant-error`} role="alert" className="mt-1 text-sm text-error">
              {errors.variant}
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`${prefix}-qty`} className="mb-1 block">
            Cantidad de la línea {number}
          </label>
          <input
            id={`${prefix}-qty`}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            className={inputClass}
            value={line.qty}
            aria-invalid={errors.qty ? true : undefined}
            aria-describedby={errors.qty ? `${prefix}-qty-error` : undefined}
            onChange={(event) => onChange({ qty: event.target.value })}
          />
          {errors.qty && (
            <p id={`${prefix}-qty-error`} role="alert" className="mt-1 text-sm text-error">
              {errors.qty}
            </p>
          )}
        </div>
        {variant?.isSerialized && (
          <div>
            <label htmlFor={`${prefix}-serial`} className="mb-1 block">
              Unidad serializada de la línea {number}
            </label>
            <select
              id={`${prefix}-serial`}
              className={inputClass}
              value={line.serialUnitId}
              aria-invalid={errors.serial ? true : undefined}
              aria-describedby={errors.serial ? `${prefix}-serial-error` : undefined}
              onChange={(event) => onChange({ serialUnitId: event.target.value })}
            >
              <option value="">
                {serials.isPending
                  ? "Cargando unidades…"
                  : units.length === 0
                    ? "No hay unidades disponibles"
                    : "Elegí una unidad disponible"}
              </option>
              {units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.warrantyUntil
                    ? `${unit.serialNumber} · garantía hasta el ${calendarDateOrDash(unit.warrantyUntil)}`
                    : unit.serialNumber}
                </option>
              ))}
            </select>
            {serials.hasNextPage && (
              <Button
                className="mt-2"
                type="button"
                variant="outline"
                size="sm"
                disabled={serials.isFetchingNextPage}
                onClick={() => void serials.fetchNextPage()}
              >
                {serials.isFetchingNextPage
                  ? "Cargando…"
                  : `Cargar más unidades de la línea ${number}`}
              </Button>
            )}
            {serials.isError && (
              <p role="alert" className="mt-1 text-sm text-error">
                {saleReadErrorMessage(serials.error, "las unidades disponibles")}
              </p>
            )}
            {errors.serial && (
              <p id={`${prefix}-serial-error`} role="alert" className="mt-1 text-sm text-error">
                {errors.serial}
              </p>
            )}
          </div>
        )}
      </div>
      {canRemove && (
        <Button type="button" variant="outline" size="sm" onClick={onRemove}>
          Quitar línea {number}
        </Button>
      )}
    </div>
  );
}

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MAX_SALE_ORDER_LINES,
  type PermissionCode,
  type SaleCustomerOptionDto,
} from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { api } from "../api";
import { CustomerPicker, customerLabel } from "../components/sales/CustomerPicker";
import {
  PAYMENT_METHODS,
  abandonQuickSale,
  accountsForMethod,
  cartIsStale,
  changeQuickSaleMethod,
  clearQuickSale,
  paymentLabel,
  paymentNote,
  quickSaleCustomer,
  quickSaleMessage,
  readQuickSale,
  readTurn,
  runQuickSale,
  startQuickSale,
  useQuickSale,
  useQuickSaleRunning,
  useQuickSaleTurn,
  useQuickSaleUnsaved,
  type PaymentMethod,
  type QuickSaleOutcome,
  type QuickSaleState,
  type QuickSaleStep,
} from "../components/sales/quickSale";
import {
  isDecantOnDemand,
  searchSellable,
  variantLabel,
  type Sellable,
} from "../components/sales/quickSaleCatalog";
import { SaleEstimateSummary } from "../components/sales/SaleEstimateSummary";
import { WHOLE_QTY, estimateSaleOrder } from "../components/sales/saleEstimate";
import { saleErrorMessage, saleReadErrorMessage } from "../components/sales/salesErrors";
import { dateTimeOrDash, pygOrDash } from "../components/sales/salesView";
import { SerialUnitSelect } from "../components/sales/SerialUnitSelect";
import { SALE_CATALOG_KEY, useSaleCatalog } from "../components/sales/useSaleCatalog";
import { useSession } from "../session";
import { ErrorNotice, PageLoading } from "../components/feedback/QueryStatus";

const MAX_RESULTS = 12;
const ONLY_A_NOTE =
  "El medio de pago queda solo como una nota del pedido: no registra dinero en caja ni en cuentas.";
// WP-T04: con una cuenta elegida el cobro entra a ella (y la comisión del medio la descuenta el
// sistema); sin cuenta (no hay una para el medio) queda la nota de antes.
const ACCOUNT_NOTE =
  "El cobro entra a la cuenta elegida y, si el medio cobra comisión, el sistema la descuenta de esa cuenta.";
const BUSY_ELSEWHERE = "Hay una venta en curso en otra pestaña: esperá a que termine.";

const fieldClass =
  "min-h-11 min-w-0 rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error";
const inputClass = `${fieldClass} w-full`;

interface CartLine {
  readonly key: number;
  readonly variantId: string;
  readonly qty: string;
  readonly serialUnitId: string;
}

interface LineErrors {
  qty?: string;
  serial?: string;
}

// WP-E16, RF-VTA-01…06. La venta de mostrador más frecuente en una sola pantalla: buscar, cantidad,
// cliente opcional, medio de pago y confirmar. Sobre la API de ventas existente (la secuencia vive en
// `components/sales/quickSale.ts`). El precio y el total los decide el servidor (RN-VTA-01). Descuentos,
// señas y notas son de «Nuevo pedido». La ruta pide `sales.order:write`; además hacen falta
// `sales.order:read` (canales y estado del pedido) y `catalog.product:read`. La API vuelve a resolver todo.
export default function QuickSale() {
  const session = useSession();
  if (!session.data) {
    return <PageLoading what="la sesión" />;
  }
  const permissions = session.data.permissions;
  const allowed = (
    ["sales.order:write", "sales.order:read", "catalog.product:read"] as const
  ).every((permission) => permissions.includes(permission));
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="font-display text-heading-lg">Venta rápida</h1>
      {allowed ? (
        <Counter userKey={session.data.profile.id} permissions={permissions} />
      ) : (
        <p className="mt-4 text-text-secondary">
          Tu rol no puede cobrar desde el mostrador: hace falta crear y ver pedidos y ver el
          catálogo.
        </p>
      )}
    </main>
  );
}

function Counter({
  userKey,
  permissions,
}: {
  userKey: string;
  permissions: readonly PermissionCode[];
}) {
  const queryClient = useQueryClient();
  const sale = useQuickSale(userKey);
  const nextKey = useRef(0);
  const mounted = useRef(true);
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<SaleCustomerOptionDto | null>(null);
  const [method, setMethod] = useState<PaymentMethod | "">("");
  const [lineErrors, setLineErrors] = useState<Record<number, LineErrors>>({});
  const [methodError, setMethodError] = useState("");
  const [accountChoice, setAccountChoice] = useState("");
  const accountsQuery = useCollectionAccounts();
  const compatibleAccounts = method
    ? accountsForMethod(accountsQuery.data?.items ?? [], method)
    : [];
  const chosenAccount =
    compatibleAccounts.find((account) => account.id === accountChoice) ??
    compatibleAccounts[0] ??
    null;
  const [formError, setFormError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState("");
  // Se vació lo armado acá por lo que hizo otra pestaña.
  const [dropped, setDropped] = useState(false);
  const turn = useQuickSaleTurn(userKey);
  /** El turno que había cuando se empezó a armar el carrito. */
  const cartTurn = useRef(turn);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const channels = useQuery({
    queryKey: ["sales-channels"],
    queryFn: api.listSalesChannels,
    retry: false,
  });
  const products = useSaleCatalog();
  const { hasNextPage, isFetchingNextPage, isError: catalogFailed, fetchNextPage } = products;
  // La API no busca por texto: se carga el catálogo entero para que la búsqueda no esconda nada.
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !catalogFailed) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, catalogFailed, fetchNextPage]);

  const catalog = products.data?.pages.flatMap((page) => page.items) ?? [];
  const byVariant = new Map<string, Sellable>(
    catalog.flatMap((product) =>
      product.variants.map((variant) => [variant.id, { product, variant }] as const),
    ),
  );
  const channel = channels.data?.items.find((item) => item.code === "presencial" && item.isActive);
  const estimate = estimateSaleOrder(
    lines.map((line) => ({ variant: byVariant.get(line.variantId)?.variant, qty: line.qty })),
    "",
  );
  const hasDecant = lines.some((line) => {
    const item = byVariant.get(line.variantId);
    return item ? isDecantOnDemand(item.variant) : false;
  });
  const decantBlocked = hasDecant && !permissions.includes("inventory.decant:plan");

  function patchLine(key: number, patch: Partial<CartLine>) {
    setLines((previous) =>
      previous.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
    setLineErrors((previous) => ({ ...previous, [key]: {} }));
    setFormError("");
  }

  function add({ variant }: Sellable) {
    setDropped(false);
    setFormError("");
    setSearch("");
    setLines((previous) => {
      const same = previous.find((line) => line.variantId === variant.id);
      if (same && !variant.isSerialized) {
        const qty = WHOLE_QTY.test(same.qty) ? String(Number(same.qty) + 1) : "1";
        return previous.map((line) => (line.key === same.key ? { ...line, qty } : line));
      }
      if (previous.length >= MAX_SALE_ORDER_LINES) return previous;
      return [
        ...previous,
        { key: nextKey.current++, variantId: variant.id, qty: "1", serialUnitId: "" },
      ];
    });
  }

  function review(event: FormEvent) {
    event.preventDefault();
    const found: Record<number, LineErrors> = {};
    for (const line of lines) {
      const problems: LineErrors = {};
      if (!WHOLE_QTY.test(line.qty)) problems.qty = "La cantidad es un número entero mayor a cero.";
      if (byVariant.get(line.variantId)?.variant.isSerialized && line.serialUnitId === "") {
        problems.serial = "Elegí la unidad que se vende.";
      }
      if (problems.qty || problems.serial) found[line.key] = problems;
    }
    setLineErrors(found);
    const nextMethodError = method ? "" : "Elegí el medio de pago.";
    setMethodError(nextMethodError);
    let problem = "";
    if (lines.length === 0) problem = "Agregá al menos un producto.";
    else if (!channel) problem = "No hay un canal presencial activo: usá «Nuevo pedido».";
    else if (decantBlocked) problem = "Tu rol no puede vender decants: quitalos de la venta.";
    else if (Object.keys(found).length === 0 && estimate.kind !== "ready") {
      problem = "No se pudo calcular el total. Quitá lo que ya no está en el catálogo.";
    }
    setFormError(problem);
    if (!problem && !nextMethodError && Object.keys(found).length === 0) setConfirming(true);
  }

  function resetCart() {
    setLines([]);
    setCustomer(null);
    setMethod("");
    setAccountChoice("");
    setSearch("");
    setLineErrors({});
    setMethodError("");
    setFormError("");
    setConfirming(false);
    setNotice("");
  }

  /** Otra pestaña movió una venta: lo armado acá puede ser eso mismo, así que no queda para cobrar. */
  function dropCart() {
    cartTurn.current = readTurn(userKey);
    if (lines.length > 0 || customer || method) setDropped(true);
    resetCart();
  }

  useEffect(() => {
    if (cartIsStale(userKey, cartTurn.current)) dropCart();
  }, [turn]);

  // Cobrada la venta (acá o en otra pestaña), su carrito no vuelve.
  const paid = sale?.phase === "paid";
  useEffect(() => {
    if (paid) resetCart();
  }, [paid]);

  /** No se creó nada en el servidor: se vuelve a la venta con lo cargado. */
  function backToCart(failed: QuickSaleState) {
    if (lines.length === 0) {
      setLines(
        failed.input.lines.map((line) => ({
          key: nextKey.current++,
          variantId: line.variantId,
          qty: line.qty,
          serialUnitId: line.serialUnitId ?? "",
        })),
      );
      setMethod(failed.method);
    }
    setDropped(false);
    const lostCustomer = failed.input.customerId && !customer ? " Volvé a elegir el cliente." : "";
    setFormError(
      failed.failure?.priceChanged
        ? `Un precio cambió: actualizamos el catálogo. Revisá el total nuevo y volvé a cobrar. No se creó ningún pedido.${lostCustomer}`
        : `${quickSaleMessage(failed.confirmKey) ?? "No se pudo crear el pedido."} No se creó ningún pedido.${lostCustomer}`,
    );
    if (failed.failure?.priceChanged) {
      void queryClient.invalidateQueries({ queryKey: SALE_CATALOG_KEY });
    }
    void clearQuickSale(userKey);
  }

  async function run(operation: Promise<QuickSaleOutcome>) {
    setNotice("");
    const outcome = await operation;
    if (outcome === "busy-here") return;
    if (outcome === "stale") {
      if (mounted.current) dropCart();
      return;
    }
    if (outcome === "busy-elsewhere") {
      if (mounted.current) setNotice(BUSY_ELSEWHERE);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ["sale-orders"] });
    void queryClient.invalidateQueries({ queryKey: ["sale-order"] });
    void queryClient.invalidateQueries({ queryKey: ["undelivered-sales"] });
    void queryClient.invalidateQueries({ queryKey: ["sale-new-serials"] });
    if (!mounted.current || outcome === "exists") return;
    const after = readQuickSale(userKey);
    if (after?.phase === "failed" && after.orderId === null && !after.createSent) backToCart(after);
  }

  function charge() {
    setConfirming(false);
    if (estimate.kind !== "ready" || !channel || !method) return;
    void run(
      startQuickSale(
        userKey,
        {
          channelId: channel.id,
          customerId: customer?.id ?? null,
          totalPyg: estimate.totalPyg,
          lines: lines.map((line) => ({
            variantId: line.variantId,
            qty: line.qty,
            ...(line.serialUnitId === "" ? {} : { serialUnitId: line.serialUnitId }),
          })),
        },
        method,
        { turn: cartTurn.current, customerName: customer ? customerLabel(customer) : "" },
        chosenAccount?.id ?? null,
      ),
    );
  }

  if (sale) {
    return (
      <SaleProgress
        // La referencia de las notas identifica la venta: otra venta no hereda estado de la anterior.
        key={sale.input.notes}
        userKey={userKey}
        sale={sale}
        permissions={permissions}
        notice={notice}
        soldTo={quickSaleCustomer(sale.confirmKey)}
        items={sale.input.lines.map((line) => {
          const item = byVariant.get(line.variantId);
          return {
            label: item
              ? `${line.qty} × ${item.product.name} · ${variantLabel(item.variant)}`
              : `${line.qty} × producto del catálogo`,
            decant: item ? isDecantOnDemand(item.variant) : false,
          };
        })}
        onRetry={() => void run(runQuickSale(userKey))}
        onBackToCart={() => backToCart(sale)}
        onNewSale={() => {
          resetCart();
          void clearQuickSale(userKey);
        }}
        onBusyElsewhere={() => setNotice(BUSY_ELSEWHERE)}
        onAbandoned={() => {
          void queryClient.invalidateQueries({ queryKey: ["sale-orders"] });
          if (readQuickSale(userKey) === null) resetCart();
        }}
      />
    );
  }

  const results = searchSellable(catalog, search);

  return (
    <>
      <p className="mt-2 max-w-2xl text-text-secondary">
        Cobra y descuenta el stock en un paso. Para descuentos, señas o notas usá{" "}
        <Link to="/ventas/nueva" className="underline">
          Nuevo pedido
        </Link>
        .
      </p>
      {dropped && (
        <p role="alert" className="mt-4 text-error">
          Vaciamos lo que tenías armado acá: en otra pestaña se registró o descartó una venta. Antes
          de cargarlo de nuevo, mirá{" "}
          <Link to="/ventas" className="underline">
            Ventas
          </Link>
          .
        </p>
      )}
      {(channels.isError || products.isError) && (
        <ErrorNotice
          className="mt-4"
          message={
            channels.isError
              ? saleReadErrorMessage(channels.error, "los canales de venta")
              : saleReadErrorMessage(products.error, "el catálogo")
          }
          error={channels.isError ? channels.error : products.error}
          onRetry={() => {
            if (channels.isError) void channels.refetch();
            if (products.isError) void products.refetch();
          }}
        />
      )}
      <form
        className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
        noValidate
        onSubmit={review}
      >
        <div className="min-w-0 space-y-6">
          <div>
            <label htmlFor="quick-search" className="mb-1 block font-semibold">
              Buscar producto
            </label>
            <input
              id="quick-search"
              type="search"
              autoComplete="off"
              className={inputClass}
              placeholder="Nombre o SKU"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              // Enter busca, no cobra.
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
            />
            <div aria-live="polite">
              {search.trim() !== "" && results.length === 0 && (
                <p className="mt-2 text-sm text-text-secondary">
                  {products.isPending || hasNextPage
                    ? "Cargando el catálogo…"
                    : "Nada para vender con ese texto."}
                </p>
              )}
            </div>
            {results.length > 0 && (
              <ul
                aria-label="Productos encontrados"
                className="mt-2 divide-y divide-border-subtle border border-border-subtle"
              >
                {results.slice(0, MAX_RESULTS).map(({ product, variant }) => (
                  <li key={variant.id}>
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-focus"
                      onClick={() => add({ product, variant })}
                    >
                      <span className="min-w-0">
                        {/* El nombre accesible CONTIENE el texto visible (WCAG 2.5.3): solo suma el verbo. */}
                        <span className="sr-only">Agregar </span>
                        <span className="block wrap-anywhere font-semibold">{product.name}</span>
                        <span className="block text-sm text-text-secondary">
                          {variantLabel(variant)} · {variant.sku}
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums">{pygOrDash(variant.pricePyg)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {results.length > MAX_RESULTS && (
              <p className="mt-1 text-sm text-text-secondary">
                Hay más resultados: seguí escribiendo.
              </p>
            )}
          </div>

          <section aria-labelledby="quick-cart-title">
            <h2 id="quick-cart-title" className="font-display text-heading-sm">
              En esta venta
            </h2>
            {lines.length === 0 ? (
              <p className="mt-2 text-text-secondary">Todavía no agregaste productos.</p>
            ) : (
              <ul className="mt-2 space-y-3">
                {lines.map((line) => (
                  <CartItem
                    key={line.key}
                    line={line}
                    item={byVariant.get(line.variantId)}
                    errors={lineErrors[line.key] ?? {}}
                    otherSerials={lines
                      .filter((other) => other.key !== line.key && other.serialUnitId !== "")
                      .map((other) => other.serialUnitId)}
                    onChange={(patch) => patchLine(line.key, patch)}
                    onRemove={() => {
                      setLines((previous) => previous.filter((other) => other.key !== line.key));
                      setFormError("");
                    }}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="min-w-0 space-y-6">
          <CustomerPicker selected={customer} onSelect={setCustomer} />
          {customer && (
            <p className="text-sm text-text-secondary">
              La venta rápida no aplica señas. Si este cliente dejó una, usá «Nuevo pedido».
            </p>
          )}

          <fieldset aria-describedby={methodError ? "quick-method-error" : undefined}>
            <legend className="mb-1 font-semibold">Medio de pago</legend>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((option) => (
                <label
                  key={option.code}
                  className="flex min-h-11 items-center gap-2 border border-border-strong px-3 has-checked:border-accent has-checked:bg-surface-elevated has-checked:font-semibold"
                >
                  <input
                    type="radio"
                    name="quick-method"
                    value={option.code}
                    checked={method === option.code}
                    onChange={() => {
                      setMethod(option.code);
                      setAccountChoice("");
                      setMethodError("");
                    }}
                  />
                  {option.label}
                </label>
              ))}
            </div>
            {methodError && (
              <p id="quick-method-error" role="alert" className="mt-1 text-sm text-error">
                {methodError}
              </p>
            )}
            {compatibleAccounts.length > 0 && (
              <div className="mt-3">
                <label htmlFor="quick-account" className="mb-1 block font-semibold">
                  Cuenta donde entra
                </label>
                <select
                  id="quick-account"
                  className={fieldClass}
                  value={chosenAccount?.id ?? ""}
                  onChange={(event) => setAccountChoice(event.target.value)}
                >
                  {compatibleAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <p className="mt-2 text-sm text-text-secondary">
              {chosenAccount ? ACCOUNT_NOTE : ONLY_A_NOTE}
              {method === "cash" && !chosenAccount && (
                <>
                  {" "}
                  Registrá la entrada del efectivo en <CashboxLink permissions={permissions} />.
                </>
              )}
            </p>
          </fieldset>

          {lines.length > 0 && <SaleEstimateSummary estimate={estimate} />}
          {hasDecant && (
            <p className="text-sm text-text-secondary">
              {decantBlocked
                ? "Tu rol no puede vender decants: pedíselo a quien pueda planificar el fraccionamiento."
                : "El decant se cobra ahora y queda pendiente de fraccionar."}
            </p>
          )}
          {formError && (
            <p role="alert" className="text-error">
              {formError}
            </p>
          )}
          <Button
            type="submit"
            className="min-h-12 w-full text-base"
            disabled={!channels.data || !products.data || products.isFetching}
          >
            {estimate.kind === "ready" ? `Cobrar ${pygOrDash(estimate.totalPyg)}` : "Cobrar"}
          </Button>
        </div>
      </form>

      {confirming && estimate.kind === "ready" && method && (
        <Dialog open onOpenChange={(open) => !open && setConfirming(false)}>
          <DialogContent className="max-h-[min(88vh,40rem)] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Confirmar la venta</DialogTitle>
              <DialogDescription>
                Se crea el pedido, se reserva el stock y queda cobrado: descuenta el inventario y no
                se deshace desde acá. La entrega no se registra.
              </DialogDescription>
            </DialogHeader>
            <p className="text-sm text-text-secondary">
              {chosenAccount ? ACCOUNT_NOTE : ONLY_A_NOTE}
            </p>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1 wrap-anywhere">
              <dt className="text-text-secondary">Total</dt>
              <dd className="text-right font-semibold tabular-nums">
                {pygOrDash(estimate.totalPyg)}
              </dd>
              <dt className="text-text-secondary">Medio de pago</dt>
              <dd className="text-right">{paymentLabel(method)}</dd>
              {chosenAccount && (
                <>
                  <dt className="text-text-secondary">Cuenta</dt>
                  <dd className="text-right">{chosenAccount.name}</dd>
                </>
              )}
              <dt className="text-text-secondary">Cliente</dt>
              <dd className="text-right">{customer ? customerLabel(customer) : "Sin cliente"}</dd>
            </dl>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => setConfirming(false)}
              >
                Volver
              </Button>
              <Button type="button" className="min-h-11" onClick={charge}>
                Confirmar el cobro
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function CartItem({
  line,
  item,
  errors,
  otherSerials,
  onChange,
  onRemove,
}: {
  line: CartLine;
  item: Sellable | undefined;
  errors: LineErrors;
  otherSerials: readonly string[];
  onChange: (patch: Partial<CartLine>) => void;
  onRemove: () => void;
}) {
  const id = `quick-line-${line.key}`;
  const name = item
    ? `${item.product.name} ${variantLabel(item.variant)}`
    : "Producto no disponible";
  const quantity = WHOLE_QTY.test(line.qty) ? Number(line.qty) : 0;
  return (
    <li aria-label={name} className="space-y-3 border border-border-subtle p-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0">
          <span className="block wrap-anywhere font-semibold">{item?.product.name ?? name}</span>
          {item && (
            <span className="block text-sm text-text-secondary">
              {variantLabel(item.variant)} · {item.variant.sku}
            </span>
          )}
        </p>
        {item && <p className="shrink-0 tabular-nums">{pygOrDash(item.variant.pricePyg)} c/u</p>}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        {item?.variant.isSerialized ? (
          <div className="w-full min-w-0 sm:w-auto sm:flex-1">
            <SerialUnitSelect
              variantId={line.variantId}
              id={`${id}-serial`}
              label="Unidad (número de serie)"
              loadMoreLabel="Cargar más unidades"
              value={line.serialUnitId}
              error={errors.serial}
              excludedIds={otherSerials}
              className={inputClass}
              onChange={(serialUnitId) => onChange({ serialUnitId })}
            />
          </div>
        ) : (
          <div>
            <label htmlFor={`${id}-qty`} className="mb-1 block text-sm">
              Cantidad
            </label>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={`Restar una unidad de ${name}`}
                disabled={quantity <= 1}
                onClick={() => onChange({ qty: String(quantity - 1) })}
              >
                −
              </Button>
              <input
                id={`${id}-qty`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                className={`${fieldClass} w-20 text-center tabular-nums`}
                value={line.qty}
                aria-invalid={errors.qty ? true : undefined}
                aria-describedby={errors.qty ? `${id}-qty-error` : undefined}
                onChange={(event) => onChange({ qty: event.target.value.trim() })}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={`Sumar una unidad de ${name}`}
                onClick={() => onChange({ qty: String(quantity + 1) })}
              >
                +
              </Button>
            </div>
            {errors.qty && (
              <p id={`${id}-qty-error`} role="alert" className="mt-1 text-sm text-error">
                {errors.qty}
              </p>
            )}
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          aria-label={`Quitar ${name}`}
          onClick={onRemove}
        >
          Quitar
        </Button>
      </div>
    </li>
  );
}

const STEPS: readonly { readonly step: QuickSaleStep; readonly label: string }[] = [
  { step: "create", label: "Crear el pedido" },
  { step: "reserve", label: "Reservar el stock" },
  { step: "confirm", label: "Confirmar el cobro" },
];

function CashboxLink({ permissions }: { permissions: readonly PermissionCode[] }) {
  return permissions.includes("accounting.cashbox:read") ? (
    <Link to="/caja" className="underline">
      Caja
    </Link>
  ) : (
    "Caja (avisale al encargado)"
  );
}

/** Las cuentas donde se cobra, sin saldos (WP-T04). Si no se pueden leer, se cobra como antes. */
function useCollectionAccounts() {
  return useQuery({
    queryKey: ["collection-accounts"],
    queryFn: () => api.listAccountOptions(),
    retry: false,
    staleTime: 60_000,
  });
}

/** La venta en curso, a medias o hecha. Mientras hay un intento guardado no se arma otra. */
function SaleProgress({
  userKey,
  sale,
  permissions,
  notice,
  soldTo,
  items,
  onRetry,
  onBackToCart,
  onNewSale,
  onAbandoned,
  onBusyElsewhere,
}: {
  userKey: string;
  sale: QuickSaleState;
  permissions: readonly PermissionCode[];
  notice: string;
  soldTo: string;
  items: readonly { readonly label: string; readonly decant: boolean }[];
  onRetry: () => void;
  onBackToCart: () => void;
  onNewSale: () => void;
  onAbandoned: () => void;
  onBusyElsewhere: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [abandoning, setAbandoning] = useState(false);
  const [abandonError, setAbandonError] = useState("");
  const running = useQuickSaleRunning(userKey);
  const accountsQuery = useCollectionAccounts();
  const accountOptions = accountsQuery.data?.items ?? [];
  const savedAccount = accountOptions.find((account) => account.id === sale.accountId) ?? null;
  const unsaved = useQuickSaleUnsaved(userKey);
  const paid = sale.phase === "paid";
  const nothingCreated = sale.phase === "failed" && sale.orderId === null && !sale.createSent;
  const unfinished = !paid && !nothingCreated;
  // Tras recargar, el nombre del cliente se lee del pedido (no se guarda en el navegador).
  const order = useQuery({
    queryKey: ["sale-order", sale.orderId],
    queryFn: () => api.saleOrderById(sale.orderId!),
    enabled: Boolean(sale.orderId && sale.input.customerId && !soldTo),
    retry: false,
  });
  const customerText = !sale.input.customerId
    ? "Sin cliente"
    : soldTo || order.data?.customerName || "Con cliente";
  const title = paid
    ? "Venta cobrada"
    : abandoning
      ? "Cancelando la venta…"
      : running
        ? "Registrando la venta…"
        : nothingCreated
          ? "No se creó el pedido"
          : "La venta quedó sin terminar";

  useEffect(() => {
    headingRef.current?.focus();
  }, [title]);

  // Recargar o cerrar la pestaña con la venta en curso o sin terminar pide confirmación.
  useEffect(() => {
    if (!unfinished) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unfinished]);

  async function abandon() {
    setAbandonError("");
    setAbandoning(true);
    try {
      const outcome = await abandonQuickSale(userKey);
      if (outcome === "busy-elsewhere") onBusyElsewhere();
      else onAbandoned();
    } catch (cause) {
      setAbandonError(saleErrorMessage(cause, "No se pudo cancelar el pedido."));
    } finally {
      setAbandoning(false);
    }
  }

  const stepIndex = STEPS.findIndex((item) => item.step === sale.step);

  return (
    <section aria-labelledby="quick-progress-title" className="mt-6 max-w-xl space-y-4">
      <h2
        id="quick-progress-title"
        ref={headingRef}
        tabIndex={-1}
        className="font-display text-heading-md outline-none"
      >
        {title}
      </h2>
      <p>
        {sale.orderCode ? `Pedido ${sale.orderCode} · ` : ""}
        <strong className="tabular-nums">{pygOrDash(sale.input.totalPyg ?? "0")}</strong>
        {paid ? "" : ` · ${paymentLabel(sale.method)}`}
      </p>
      <div className="text-sm wrap-anywhere text-text-secondary">
        <ul aria-label="Productos de la venta">
          {items.map((item, index) => (
            <li key={index}>{item.label}</li>
          ))}
        </ul>
        <p>
          {customerText} · empezada el {dateTimeOrDash(sale.startedAt)}
        </p>
      </div>
      {unsaved && (
        <p role="alert" className="text-error">
          Este navegador no dejó guardar la venta en curso: no cierres ni recargues esta pestaña, y
          no la repitas en otra, hasta que termine.
        </p>
      )}
      {notice && (
        <p role="alert" className="text-error">
          {notice}
        </p>
      )}

      {!paid && !nothingCreated && (
        <ol aria-label="Pasos de la venta" className="space-y-1">
          {STEPS.map(({ step, label }, index) => (
            <li key={step} className={index > stepIndex ? "text-text-secondary" : ""}>
              {index + 1}. {label}:{" "}
              {index < stepIndex
                ? "hecho"
                : index > stepIndex
                  ? "pendiente"
                  : running
                    ? "en curso…"
                    : "sin terminar"}
            </li>
          ))}
        </ol>
      )}

      {!running && !paid && (
        <p role="alert" className="text-error">
          {(sale.phase === "failed" ? quickSaleMessage(sale.confirmKey) : null) ??
            "La venta no terminó: se cerró o recargó la pantalla, o sigue en otra pestaña. Reintentá: primero se revisa en qué quedó."}
        </p>
      )}

      {paid && (
        <>
          <p className="text-text-secondary">
            {sale.paidWithMethod
              ? paymentNote(sale.method)
              : "El pedido ya figuraba cobrado: el medio está en su historial."}
          </p>
          <p className="text-text-secondary">
            {sale.accountId !== null
              ? `${ACCOUNT_NOTE}${savedAccount ? ` Cuenta: ${savedAccount.name}.` : ""}`
              : ONLY_A_NOTE}
          </p>
          <p className="text-text-secondary">La entrega no se registra desde acá.</p>
          {items.some((item) => item.decant) && (
            <p>
              Falta fraccionar el decant.{" "}
              {permissions.includes("inventory.decant:plan") && (
                <Link to="/ventas/sin-entrega" className="underline">
                  Ver cobradas sin entrega
                </Link>
              )}
            </p>
          )}
          {sale.paidWithMethod && sale.method === "cash" && sale.accountId === null && (
            <p>
              Registrá la entrada del efectivo en <CashboxLink permissions={permissions} />.
            </p>
          )}
        </>
      )}

      {!sale.orderId && !running && !paid && !nothingCreated && (
        <p>
          <Link to="/ventas" className="inline-flex min-h-11 items-center underline">
            Revisar en Ventas
          </Link>
        </p>
      )}

      {sale.orderId && (
        <p>
          <Link
            to={`/ventas/${sale.orderId}`}
            className="inline-flex min-h-11 items-center underline"
          >
            Abrir el pedido {sale.orderCode ?? ""}
          </Link>
        </p>
      )}

      {sale.phase === "failed" && !nothingCreated && !sale.failure?.uncertain && (
        <div>
          <label htmlFor="quick-retry-method" className="mb-1 block font-semibold">
            Medio de pago
          </label>
          <select
            id="quick-retry-method"
            className={inputClass}
            value={sale.method}
            onChange={(event) => {
              const next = event.target.value as PaymentMethod;
              void changeQuickSaleMethod(
                userKey,
                next,
                accountsForMethod(accountOptions, next)[0]?.id ?? null,
              );
            }}
          >
            {PAYMENT_METHODS.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
          {accountsForMethod(accountOptions, sale.method).length > 0 && (
            <>
              <label htmlFor="quick-retry-account" className="mb-1 mt-3 block font-semibold">
                Cuenta donde entra
              </label>
              <select
                id="quick-retry-account"
                className={inputClass}
                value={sale.accountId ?? ""}
                onChange={(event) =>
                  void changeQuickSaleMethod(userKey, sale.method, event.target.value || null)
                }
              >
                {accountsForMethod(accountOptions, sale.method).map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {paid && (
          <Button type="button" className="min-h-11" onClick={onNewSale}>
            Nueva venta
          </Button>
        )}
        {!paid && !running && nothingCreated && (
          <Button type="button" className="min-h-11" onClick={onBackToCart}>
            Volver a la venta
          </Button>
        )}
        {!paid && !nothingCreated && (
          <>
            <Button
              type="button"
              className="min-h-11"
              disabled={running || abandoning}
              onClick={onRetry}
            >
              {running && !abandoning ? "Registrando…" : "Reintentar"}
            </Button>
            {(!running || abandoning) && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={abandoning}
                onClick={() => void abandon()}
              >
                {abandoning ? "Cancelando…" : "Cancelar el pedido y empezar de nuevo"}
              </Button>
            )}
          </>
        )}
      </div>

      {abandonError && !running && !paid && (
        <div className="space-y-2">
          <p role="alert" className="text-error">
            {abandonError}
          </p>
          <p className="text-sm text-text-secondary">
            Si lo dejás así, el pedido queda en Ventas: resolvelo desde ahí y no lo vuelvas a cobrar
            sin mirarlo.
          </p>
          <Button type="button" variant="outline" className="min-h-11" onClick={onNewSale}>
            Dejarlo pendiente y empezar otra venta
          </Button>
        </div>
      )}
    </section>
  );
}

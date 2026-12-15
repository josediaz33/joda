import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminDecantWorkOrder, DecantQueueGroup } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { formatInstantDate } from "@joda/ui/format/date";
import { formatQuantity } from "@joda/ui/format/quantity";
import { api } from "../api";
import { Can } from "../Can";
import {
  decantErrorMessage,
  decantReadErrorMessage,
  isStaleQueueError,
} from "../components/decants/decantErrors";
import {
  groupAvailability,
  lotLabel,
  orderCommittedMl,
  orderRef,
  pendingOrders,
  requestedBySize,
  startOrders,
  STATUS_LABEL,
} from "../components/decants/decantQueue";
import { ExecuteDecantDialog } from "../components/decants/ExecuteDecantDialog";

const QUEUE_KEY = ["decant-queue"] as const;

interface OpenExecute {
  readonly order: AdminDecantWorkOrder;
  readonly group: DecantQueueGroup;
}

function ml(value: number): string {
  return formatQuantity(value, "ml");
}

function dateOrDash(value: string | null): string {
  if (value === null) return "—";
  try {
    return formatInstantDate(value);
  } catch {
    return "—";
  }
}

function sizeSummary(group: DecantQueueGroup): string {
  return requestedBySize(group)
    .map((size) => `${size.qtyUnits} × ${ml(size.mlPerUnit)}`)
    .join(" · ");
}

// RF-FRA-06, WP-E07. La cola de fraccionamiento, agrupada por frasco de origen: se llenan
// todos los decants de un mismo frasco de una vez. Ver la cola exige inventory.stock:read;
// iniciar y ejecutar, inventory.decant:execute (apps/api/src/modules/decant/router.ts). La
// API vuelve a resolver el permiso; acá `Can` solo decide qué se muestra.
export default function Decants() {
  const queryClient = useQueryClient();
  const queue = useQuery({ queryKey: QUEUE_KEY, queryFn: api.listDecantQueue, retry: false });
  const [busy, setBusy] = useState(false);
  // Falla de cada orden que no se pudo iniciar, por id de orden; se limpia al reintentar.
  const [orderErrors, setOrderErrors] = useState<Readonly<Record<string, string>>>({});
  // Resultado de «Iniciar todas» por frasco (lote de origen).
  const [groupNotices, setGroupNotices] = useState<
    Readonly<Record<string, { text: string; failedIds: readonly string[] }>>
  >({});
  const [status, setStatus] = useState("");
  const [execute, setExecute] = useState<OpenExecute | null>(null);
  const [pendingFocus, setPendingFocus] = useState<readonly string[] | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Tras una acción la lista se relee y el botón que se apretó desaparece o cambia: el
  // foco pasa al que lo reemplaza (o al título del frasco) en vez de perderse en el <body>.
  useEffect(() => {
    if (pendingFocus === null || busy) return;
    const target = pendingFocus
      .map((id) => document.getElementById(id))
      .find(
        (element): element is HTMLElement =>
          element instanceof HTMLElement &&
          !(element instanceof HTMLButtonElement && element.disabled),
      );
    target?.focus();
    setPendingFocus(null);
  }, [pendingFocus, busy]);

  const groups = queue.data?.groups ?? [];

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: QUEUE_KEY });
  }

  async function startMany(group: DecantQueueGroup, targets: readonly AdminDecantWorkOrder[]) {
    setBusy(true);
    setStatus("");
    setOrderErrors((previous) => {
      const next = { ...previous };
      for (const order of targets) delete next[order.id];
      return next;
    });
    setGroupNotices((previous) => {
      const next = { ...previous };
      delete next[group.sourceLotId];
      return next;
    });
    const result = await startOrders(targets, (order) =>
      api.startDecantOrder({ workOrderId: order.id }),
    );
    if (result.failed.length > 0) {
      setOrderErrors((previous) => ({
        ...previous,
        ...Object.fromEntries(
          result.failed.map(({ order, cause }) => [
            order.id,
            decantErrorMessage(cause, "No se pudo iniciar la orden. Intentá de nuevo."),
          ]),
        ),
      }));
    }
    const lot = lotLabel(group);
    if (targets.length > 1) {
      const text =
        result.failed.length === 0
          ? `Se iniciaron las ${result.started.length} órdenes del frasco ${lot}.`
          : `Se iniciaron ${result.started.length} de ${targets.length} órdenes del frasco ${lot}. ` +
            `${result.started.length > 0 ? "Las ya iniciadas siguen iniciadas. " : ""}No se pudieron iniciar: ${result.failed
              .map(({ order }) => orderRef(order))
              .join(", ")}. «Iniciar todas» reintenta solo las que faltan.`;
      setGroupNotices((previous) => ({
        ...previous,
        [group.sourceLotId]: { text, failedIds: result.failed.map(({ order }) => order.id) },
      }));
    } else if (result.started.length === 1) {
      setStatus(`La orden ${orderRef(result.started[0]!)} quedó en curso.`);
    }
    // La orden que falló por estar vieja deja de estar pendiente al releer: su error ya no se ve,
    // así que se anuncia en la región de estado.
    if (result.failed.some(({ cause }) => isStaleQueueError(cause))) {
      setStatus("La cola se actualizó: otra persona tocó una o más órdenes.");
    }
    // Si alguna falló, el frasco puede haber cambiado a medias: se relee siempre.
    try {
      await refresh();
    } finally {
      setBusy(false);
    }
    setPendingFocus([
      ...result.started.map((order) => `decant-${order.id}-execute`),
      ...result.failed.map(({ order }) => `decant-${order.id}-start`),
      `decant-group-${group.sourceLotId}`,
      "decant-title",
    ]);
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 id="decant-title" ref={headingRef} tabIndex={-1} className="font-display text-heading-lg">
        Fraccionamiento
      </h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        Órdenes de decants agrupadas por frasco de origen, para llenar todos los viales de un mismo
        frasco de una vez.
      </p>

      {queue.isPending && <p className="mt-8 text-text-secondary">Cargando la cola…</p>}
      {queue.isError && (
        <div className="mt-8">
          <p role="alert" className="text-error">
            {decantReadErrorMessage(queue.error)}
          </p>
          <Button className="mt-3" variant="outline" onClick={() => void queue.refetch()}>
            Reintentar
          </Button>
        </div>
      )}
      <p role="status" className="sr-only">
        {status}
      </p>
      {queue.data && groups.length === 0 && (
        <p className="mt-8 text-text-secondary">No hay órdenes de fraccionamiento pendientes.</p>
      )}

      <div className="mt-8 space-y-8">
        {groups.map((group) => {
          const { onHand, committed, available } = groupAvailability(group);
          const pending = pendingOrders(group);
          // Una falla vieja deja de mostrarse cuando la cola ya no tiene pendiente ninguna de las
          // órdenes que fallaron (otra persona las inició, o se ejecutaron): el aviso quedó viejo.
          const stored = groupNotices[group.sourceLotId];
          const notice =
            stored &&
            (stored.failedIds.length === 0 ||
              group.orders.some(
                (order) => stored.failedIds.includes(order.id) && order.status === "pending",
              ))
              ? stored
              : undefined;
          const lot = lotLabel(group);
          const headingId = `decant-group-${group.sourceLotId}`;
          return (
            <section
              key={group.sourceLotId}
              aria-labelledby={headingId}
              className="border border-border-subtle bg-surface-elevated"
            >
              <header className="space-y-2 border-b border-border-subtle p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2
                      id={headingId}
                      tabIndex={-1}
                      className="font-display text-heading-sm focus-visible:outline-2 focus-visible:outline-focus"
                    >
                      Frasco {lot}
                    </h2>
                    <p className="text-sm text-text-secondary">
                      Abierto el {dateOrDash(group.openedAt)} · {group.orders.length}{" "}
                      {group.orders.length === 1 ? "orden" : "órdenes"}
                      {" · Pedidos: "}
                      {sizeSummary(group)}
                    </p>
                  </div>
                  <Can perform="inventory.decant:execute">
                    <Button
                      type="button"
                      variant="outline"
                      className="max-sm:w-full"
                      disabled={busy || pending.length === 0}
                      aria-label={`Iniciar todas las órdenes pendientes del frasco ${lot}`}
                      onClick={() => void startMany(group, pending)}
                    >
                      Iniciar todas ({pending.length})
                    </Button>
                  </Can>
                </div>
                <dl className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
                  <div>
                    <dt className="text-text-secondary">En el frasco</dt>
                    <dd className="font-semibold">{ml(onHand.value)}</dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary">Comprometido por la cola</dt>
                    <dd className="font-semibold">{ml(committed.value)}</dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary">Disponible</dt>
                    <dd
                      className={
                        available.isNegative() ? "font-semibold text-error" : "font-semibold"
                      }
                    >
                      {available.isNegative()
                        ? `Faltan ${ml(-available.value)}`
                        : ml(available.value)}
                    </dd>
                  </div>
                </dl>
                {notice && (
                  <p
                    role={notice.failedIds.length > 0 ? "alert" : "status"}
                    className={notice.failedIds.length > 0 ? "text-sm text-error" : "text-sm"}
                  >
                    {notice.text}
                  </p>
                )}
              </header>
              <ul role="list" aria-label={`Órdenes del frasco ${lot}`}>
                {group.orders.map((order) => (
                  <li
                    key={order.id}
                    className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border-subtle p-4 last:border-0"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {order.qtyUnits} × {ml(order.mlPerUnit)}{" "}
                        <span className="font-normal text-text-secondary">{orderRef(order)}</span>
                        <span className="ml-2 border border-border-strong px-1.5 py-0.5 text-xs font-normal text-text-secondary">
                          {STATUS_LABEL[order.status]}
                        </span>
                      </p>
                      <p className="text-sm text-text-secondary">
                        Compromete {ml(orderCommittedMl(order).value)} (incluye{" "}
                        {ml(order.wasteExpected)} de merma esperada) · Creada el{" "}
                        {dateOrDash(order.createdAt)}
                      </p>
                      {order.status === "pending" && orderErrors[order.id] && (
                        // Con aviso del frasco ya hay un alert por este fallo: este solo lo detalla.
                        <p role={notice ? undefined : "alert"} className="mt-1 text-sm text-error">
                          {orderRef(order)}: {orderErrors[order.id]}
                        </p>
                      )}
                    </div>
                    <Can perform="inventory.decant:execute">
                      {order.status === "pending" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="max-sm:w-full"
                          id={`decant-${order.id}-start`}
                          disabled={busy}
                          aria-label={`Iniciar orden ${orderRef(order)}`}
                          onClick={() => void startMany(group, [order])}
                        >
                          Iniciar
                        </Button>
                      )}
                      {order.status === "in_progress" && (
                        <Button
                          type="button"
                          size="sm"
                          className="max-sm:w-full"
                          id={`decant-${order.id}-execute`}
                          disabled={busy}
                          aria-label={`Ejecutar orden ${orderRef(order)}`}
                          onClick={() => setExecute({ order, group })}
                        >
                          Ejecutar
                        </Button>
                      )}
                    </Can>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {execute && (
        <ExecuteDecantDialog
          order={execute.order}
          group={execute.group}
          onClose={() => setExecute(null)}
          onExecuted={(result) => {
            setStatus(`La orden ${orderRef(result.order)} quedó ejecutada.`);
            void refresh();
          }}
          onStale={() => void refresh()}
          onCloseFocus={() => {
            const opener = document.getElementById(`decant-${execute.order.id}-execute`);
            (opener ?? headingRef.current)?.focus();
          }}
        />
      )}
    </main>
  );
}

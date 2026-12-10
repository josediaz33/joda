import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ChevronRight,
  Clock,
  Droplets,
  PackageOpen,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { safeQuantity } from "../inventory/inventoryView";
import { pygOrDash } from "../sales/salesView";
import { plural } from "./dashboardView";
import { QueryNotice, Section } from "./Section";
import type { Dashboard } from "./useDashboard";

function Alert({
  to,
  icon: Icon,
  label,
  count,
  detail,
  children,
}: {
  to: string;
  icon: LucideIcon;
  label: string;
  count: number;
  detail?: string;
  children?: ReactNode;
}) {
  return (
    <li className="border-b border-border-subtle">
      <Link
        to={to}
        className="flex min-h-11 items-center gap-3 py-3 hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-focus"
      >
        <Icon
          aria-hidden="true"
          className={`size-5 shrink-0 ${count > 0 ? "text-warning" : "text-text-secondary"}`}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{label}</span>
          {detail && <span className="block text-sm text-text-secondary">{detail}</span>}
        </span>
        <span
          className={`font-display text-heading-sm tabular-nums ${count > 0 ? "" : "text-text-secondary"}`}
        >
          {count}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-text-secondary" />
      </Link>
      {children}
    </li>
  );
}

/** Lo que hay que atender. Cada fila es de un permiso y lleva a la pantalla donde se resuelve. */
export function Alerts({ dashboard }: { dashboard: Dashboard }) {
  const { seesSales, seesStock, seesUndelivered, sales, inventory, decants, undelivered } =
    dashboard;
  if (!seesSales && !seesStock && !seesUndelivered) return null;

  const lowStock = inventory.data?.lowStock;
  const pendingDecants = decants.data?.groups.flatMap((group) => group.orders).length;

  return (
    <Section title="Para atender">
      <ul>
        {seesStock && lowStock && (
          <Alert
            to="/inventario"
            icon={TriangleAlert}
            label="Stock bajo"
            count={lowStock.total}
            detail={
              lowStock.monitored === 0
                ? "Ninguna variante tiene stock mínimo cargado."
                : "Variantes por debajo de su mínimo"
            }
          >
            {lowStock.items.length > 0 && (
              <ul aria-label="Variantes con stock bajo" className="pb-3 pl-8">
                {lowStock.items.map((item) => (
                  <li key={item.variantId} className="flex flex-wrap justify-between gap-x-3 py-1">
                    <span className="min-w-0 break-words">
                      {item.productName}{" "}
                      <span className="text-sm text-text-secondary">{item.sku}</span>
                    </span>
                    <span className="text-sm text-stock-low tabular-nums">
                      {Number(item.available) <= 0
                        ? "Agotado"
                        : `Quedan ${safeQuantity(Number(item.available), item.uom)}`}
                      {` · mínimo ${safeQuantity(Number(item.minStockAlert), item.uom)}`}
                    </span>
                  </li>
                ))}
                {lowStock.total > lowStock.items.length && (
                  <li className="py-1 text-sm text-text-secondary">
                    Y {lowStock.total - lowStock.items.length} más.
                  </li>
                )}
              </ul>
            )}
          </Alert>
        )}
        {seesStock && pendingDecants !== undefined && (
          <Alert
            to="/fraccionamiento"
            icon={Droplets}
            label="Decants por preparar"
            count={pendingDecants}
            detail="Órdenes de fraccionamiento abiertas"
          />
        )}
        {seesSales && sales.data && (
          <Alert
            to="/ventas?estado=awaiting_payment"
            icon={Clock}
            label="Pedidos esperando el pago"
            count={sales.data.awaitingPayment.count}
            detail={
              sales.data.awaitingPayment.count > 0
                ? `Por ${pygOrDash(sales.data.awaitingPayment.totalPyg)}`
                : undefined
            }
          />
        )}
        {seesUndelivered && undelivered.data && (
          <Alert
            to="/ventas/sin-entrega"
            icon={PackageOpen}
            label="Cobradas sin entrega"
            count={new Set(undelivered.data.lines.map((line) => line.saleOrderId)).size}
            detail={
              undelivered.data.lines.length > 0
                ? plural(undelivered.data.lines.length, "decant sin orden", "decants sin orden")
                : undefined
            }
          />
        )}
      </ul>
      {seesStock && <QueryNotice query={inventory} what="el stock" />}
      {seesStock && <QueryNotice query={decants} what="los decants" />}
      {seesSales && <QueryNotice query={sales} what="los pedidos pendientes" />}
      {seesUndelivered && <QueryNotice query={undelivered} what="las ventas sin entrega" />}
    </Section>
  );
}

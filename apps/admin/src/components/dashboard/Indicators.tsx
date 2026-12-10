import { pygOrDash } from "../sales/salesView";
import { safeQuantity } from "../inventory/inventoryView";
import { plural } from "./dashboardView";
import type { Dashboard } from "./useDashboard";

function Indicator({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="min-w-0 border-t-2 border-border-strong py-3">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd>
        <span className="block font-display text-heading-md break-words tabular-nums">{value}</span>
        <span className="block text-sm text-text-secondary">{detail}</span>
      </dd>
    </div>
  );
}

/** Las cifras de arriba: cada una aparece cuando su consulta (y su permiso) la trajo. */
export function Indicators({ dashboard }: { dashboard: Dashboard }) {
  const sales = dashboard.seesSales ? dashboard.sales.data : undefined;
  const margin = dashboard.seesMargin ? dashboard.margin.data : undefined;
  const inventory = dashboard.seesStock ? dashboard.inventory.data : undefined;
  if (!sales && !margin && !inventory) return null;

  return (
    <dl className="mt-6 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
      {sales && (
        <Indicator
          label="Ventas de hoy"
          value={pygOrDash(sales.today.totalPyg)}
          detail={plural(sales.today.count, "venta cobrada", "ventas cobradas")}
        />
      )}
      {margin && (
        <>
          <Indicator
            label="Ventas del mes"
            value={pygOrDash(margin.monthSales.totalPyg)}
            detail={plural(margin.monthSales.count, "venta cobrada", "ventas cobradas")}
          />
          <Indicator
            label="Margen bruto del mes"
            value={pygOrDash(margin.month.grossMarginPyg)}
            detail={
              margin.month.pendingCostSales > 0
                ? `Sin IVA y menos el costo. ${plural(margin.month.pendingCostSales, "venta queda", "ventas quedan")} afuera: falta fraccionar.`
                : "Venta sin IVA menos el costo."
            }
          />
        </>
      )}
      {inventory && (
        <Indicator
          label="Productos activos"
          value={String(inventory.activeProducts)}
          detail={`Frascos sellados en stock: ${safeQuantity(Number(inventory.sealedUnits), "unit")}`}
        />
      )}
    </dl>
  );
}

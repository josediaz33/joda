import { pygOrDash } from "../sales/salesView";
import { barWidths, dayLabel, plural } from "./dashboardView";
import { QueryNotice, Section } from "./Section";
import type { Dashboard } from "./useDashboard";

// Ventas de los últimos 7 días como barras horizontales con su importe escrito: se lee igual a 360 px,
// no necesita biblioteca de gráficos y el dato no depende del color ni de pasar el mouse. El margen,
// para quien puede verlo, va como texto bajo cada importe.
export function SalesWeek({ dashboard }: { dashboard: Dashboard }) {
  const { sales, margin, seesMargin } = dashboard;
  const days = sales.data?.days ?? [];
  const widths = barWidths(days.map((day) => day.totalPyg));
  const marginByDate = new Map(
    (seesMargin ? (margin.data?.days ?? []) : []).map((day) => [day.date, day] as const),
  );

  return (
    <Section title="Ventas de los últimos 7 días">
      <QueryNotice query={sales} what="las ventas" />
      {seesMargin && <QueryNotice query={margin} what="el margen" />}
      {days.length > 0 && (
        <ol className="mt-2 grid grid-cols-[3rem_minmax(0,1fr)_auto] gap-x-3">
          {days.map((day, index) => {
            const dayMargin = marginByDate.get(day.date);
            return (
              <li
                key={day.date}
                // `subgrid`: las 7 barras comparten el mismo ancho de carril; si no, no se comparan.
                className="col-span-3 grid grid-cols-subgrid items-center py-2"
              >
                <span className="text-sm text-text-secondary tabular-nums">
                  {dayLabel(day.date)}
                </span>
                <span aria-hidden="true" className="h-3">
                  <span
                    className="block h-full rounded-r-small bg-accent"
                    style={{ width: `${widths[index]}%` }}
                  />
                </span>
                <span className="text-right">
                  <span className="block text-sm font-semibold tabular-nums">
                    {pygOrDash(day.totalPyg)}
                  </span>
                  <span className="sr-only">
                    {plural(day.count, "venta cobrada", "ventas cobradas")}
                  </span>
                  {dayMargin && day.count > dayMargin.pendingCostSales && (
                    <span className="block text-sm text-text-secondary tabular-nums">
                      Margen {pygOrDash(dayMargin.grossMarginPyg)}
                    </span>
                  )}
                  {dayMargin && dayMargin.pendingCostSales > 0 && (
                    <span className="block text-sm text-text-secondary">
                      {dayMargin.pendingCostSales} sin costo todavía
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </Section>
  );
}

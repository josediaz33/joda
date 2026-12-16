import { Link } from "react-router-dom";
import { COUNTER_SALE_LABEL, dateTimeOrDash, pygOrDash } from "../sales/salesView";
import { QueryNotice, Section } from "./Section";
import type { Dashboard } from "./useDashboard";
import { EmptyNotice } from "../feedback/QueryStatus";

export function RecentSales({ dashboard }: { dashboard: Dashboard }) {
  const { sales } = dashboard;
  const recent = sales.data?.recent ?? [];

  return (
    <Section title="Últimas ventas">
      <QueryNotice query={sales} what="las últimas ventas" />
      {sales.data && recent.length === 0 && (
        <EmptyNotice className="py-3">Todavía no hay ventas cobradas.</EmptyNotice>
      )}
      {recent.length > 0 && (
        <ul>
          {recent.map((sale) => (
            <li key={sale.id} className="border-b border-border-subtle">
              <Link
                to={`/ventas/${sale.id}`}
                className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 py-3 hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-focus"
              >
                <span className="min-w-0">
                  <span className="block font-semibold">{sale.code}</span>
                  <span className="block text-sm break-words text-text-secondary">
                    {sale.customerName ?? COUNTER_SALE_LABEL}
                  </span>
                </span>
                <span className="ml-auto text-right">
                  <span className="block font-semibold tabular-nums">
                    {pygOrDash(sale.totalPyg)}
                  </span>
                  <span className="block text-sm text-text-secondary tabular-nums">
                    {dateTimeOrDash(sale.confirmedAt)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

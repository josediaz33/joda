import { AccountBalancesSlot } from "../components/dashboard/AccountBalancesSlot";
import { Alerts } from "../components/dashboard/Alerts";
import { Indicators } from "../components/dashboard/Indicators";
import { RecentSales } from "../components/dashboard/RecentSales";
import { SalesWeek } from "../components/dashboard/SalesWeek";
import { useDashboard } from "../components/dashboard/useDashboard";
import { useSession } from "../session";

// El inicio del admin como tablero de trabajo (WP-E15). Cada bloque depende de un permiso; para llegar
// a las áreas está el menú lateral (WP-E14).
export default function Home() {
  const session = useSession();
  const dashboard = useDashboard();
  const { seesSales, seesStock, seesUndelivered } = dashboard;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
      <p className="text-sm text-text-secondary">Panel de trabajo</p>
      <h1 className="mt-2 font-display text-heading-lg break-words">
        Buen día, {session.data?.profile.fullName}
      </h1>
      {!seesSales && !seesStock && !seesUndelivered && (
        <p className="mt-2 max-w-2xl text-text-secondary">
          Tu rol no tiene indicadores en el inicio. Usá el menú para llegar a tus áreas.
        </p>
      )}
      <Indicators dashboard={dashboard} />
      <div className="mt-8 grid items-start gap-8 lg:grid-cols-2">
        <Alerts dashboard={dashboard} />
        {seesSales && <SalesWeek dashboard={dashboard} />}
        {seesSales && <RecentSales dashboard={dashboard} />}
        <AccountBalancesSlot />
      </div>
    </main>
  );
}

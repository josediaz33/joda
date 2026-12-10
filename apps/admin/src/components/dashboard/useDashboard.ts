import { useQuery } from "@tanstack/react-query";
import type { PermissionCode } from "@joda/contracts";
import { api } from "../../api";
import { useSession } from "../../session";

// Qué consulta el inicio según los permisos (WP-E15). Es presentación: quien niega es la API, con un
// procedimiento por permiso. Lo que el rol no puede ver ni se pide.
export function useDashboard() {
  const session = useSession();
  const can = (code: PermissionCode) => session.data?.permissions.includes(code) ?? false;

  const seesSales = can("sales.order:read");
  const seesMargin = seesSales && can("sales.cogs:read");
  const seesStock = can("inventory.stock:read");
  const seesUndelivered = can("inventory.decant:plan");

  return {
    seesSales,
    seesMargin,
    seesStock,
    seesUndelivered,
    sales: useQuery({
      queryKey: ["dashboard", "sales"],
      queryFn: api.dashboardSales,
      enabled: seesSales,
      retry: false,
    }),
    margin: useQuery({
      queryKey: ["dashboard", "margin"],
      queryFn: api.dashboardMargin,
      enabled: seesMargin,
      retry: false,
    }),
    inventory: useQuery({
      queryKey: ["dashboard", "inventory"],
      queryFn: api.dashboardInventory,
      enabled: seesStock,
      retry: false,
    }),
    decants: useQuery({
      queryKey: ["dashboard", "decant-queue"],
      queryFn: api.listDecantQueue,
      enabled: seesStock,
      retry: false,
    }),
    undelivered: useQuery({
      queryKey: ["dashboard", "undelivered-sales"],
      queryFn: api.listUndeliveredSales,
      enabled: seesUndelivered,
      retry: false,
    }),
  };
}

export type Dashboard = ReturnType<typeof useDashboard>;

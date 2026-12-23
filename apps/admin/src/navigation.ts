// Menú lateral del admin: este archivo es la única fuente de qué se ve y en qué grupo (WP-E14).
//
// Cómo sumar una entrada:
//   1. Agregala al grupo que corresponda: ruta, texto, icono de lucide y el permiso que la muestra.
//   2. En App.tsx, declará la ruta (con `lazy`) y su `Guard` con EL MISMO permiso
//      (`navigation.test.tsx` falla si difieren) y sumala a `scripts/check-route-chunks.mjs`.
// Un grupo sin entradas visibles no se dibuja. Esto es solo presentación: la API vuelve a
// comprobar cada permiso.
import {
  ArrowLeftRight,
  Boxes,
  BookOpen,
  FolderTree,
  Droplets,
  Home,
  Landmark,
  PackageCheck,
  PackageOpen,
  ReceiptText,
  Scale,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { PermissionCode } from "@joda/contracts";

export interface NavEntry {
  readonly to: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /** Permiso que la muestra. Sin permiso la ve cualquier sesión completa (solo «Inicio»). */
  readonly permission?: PermissionCode;
  /** Otros permisos que la pantalla también necesita: sin alguno, la entrada no se muestra. */
  readonly also?: readonly PermissionCode[];
}

export interface NavGroup {
  readonly id: string;
  /** Sin texto, las entradas van sueltas, sin encabezado de grupo. */
  readonly label?: string;
  readonly entries: readonly NavEntry[];
}

export const NAVIGATION: readonly NavGroup[] = [
  { id: "inicio", entries: [{ to: "/", label: "Inicio", icon: Home }] },
  {
    id: "ventas",
    label: "Ventas",
    entries: [
      {
        to: "/ventas/rapida",
        label: "Venta rápida",
        icon: Store,
        permission: "sales.order:write",
        also: ["sales.order:read", "catalog.product:read"],
      },
      { to: "/ventas", label: "Ventas", icon: ShoppingCart, permission: "sales.order:read" },
      // El depósito no ve pedidos: llega a las cobradas sin entrega desde acá.
      {
        to: "/ventas/sin-entrega",
        label: "Sin entrega",
        icon: PackageOpen,
        permission: "inventory.decant:plan",
      },
      // La inspección de relojes devueltos es de quien puede liberarlos (WP-E08b).
      {
        to: "/inventario/devueltos",
        label: "Devueltos",
        icon: ArrowLeftRight,
        permission: "inventory.stock:adjust",
      },
      // Caja y arqueo (WP-E10, parte de caja): dueño y encargado. El vendedor no ve caja.
      { to: "/caja", label: "Caja", icon: Wallet, permission: "accounting.cashbox:read" },
    ],
  },
  // Tesorería (WP-T06): saldos y extractos son de dueño y encargado; el vendedor no los ve.
  {
    id: "tesoreria",
    label: "Tesorería",
    entries: [
      { to: "/cuentas", label: "Cuentas", icon: Landmark, permission: "accounting.account:read" },
      {
        to: "/cuentas/movimientos",
        label: "Movimientos",
        icon: ReceiptText,
        permission: "accounting.account:read",
      },
    ],
  },
  {
    id: "inventario",
    label: "Inventario",
    entries: [
      { to: "/inventario", label: "Inventario", icon: Boxes, permission: "inventory.stock:read" },
      {
        to: "/fraccionamiento",
        label: "Fraccionamiento",
        icon: Droplets,
        permission: "inventory.stock:read",
      },
      // El depósito recibe sin leer órdenes ni precios (WP-C15).
      {
        to: "/recepcion",
        label: "Recepción",
        icon: PackageCheck,
        permission: "market.purchase_order:receive",
      },
    ],
  },
  {
    id: "compras",
    label: "Compras",
    entries: [
      {
        to: "/compras",
        label: "Compras",
        icon: Truck,
        permission: "market.purchase_order:read",
      },
      { to: "/sourcing", label: "Sourcing", icon: Scale, permission: "market.sourcing:read" },
    ],
  },
  {
    id: "catalogo",
    label: "Catálogo",
    entries: [
      {
        to: "/vista-catalogo",
        label: "Catálogo",
        icon: ShoppingBag,
        permission: "catalog.product:read",
      },
      {
        to: "/categorias",
        label: "Categorías",
        icon: FolderTree,
        permission: "catalog.product:read",
      },
    ],
  },
  {
    id: "administracion",
    label: "Administración",
    // Usuarios y roles (WP-C24): los ve quien lee la administración; cambiarlos es del dueño.
    entries: [
      { to: "/usuarios", label: "Usuarios", icon: Users, permission: "settings.user:read" },
      { to: "/roles", label: "Roles", icon: ShieldCheck, permission: "settings.user:read" },
      {
        to: "/contabilidad",
        label: "Contabilidad",
        icon: BookOpen,
        permission: "accounting.journal:read",
      },
    ],
  },
];

/** Los grupos que la sesión puede ver; un grupo que queda vacío desaparece. */
export function visibleNavigation(permissions: readonly PermissionCode[]): NavGroup[] {
  return NAVIGATION.map((group) => ({
    ...group,
    entries: group.entries.filter((entry) =>
      [entry.permission, ...(entry.also ?? [])].every(
        (code) => !code || permissions.includes(code),
      ),
    ),
  })).filter((group) => group.entries.length > 0);
}

/**
 * La entrada que corresponde a `pathname`: la de ruta más larga que lo contiene por segmentos.
 * `/ventas/sin-entrega` marca «Sin entrega» y no «Ventas»; `/inventario/lotes/x`, «Inventario».
 * «Inicio» solo se marca en `/`.
 */
export function activeEntry(groups: readonly NavGroup[], pathname: string): NavEntry | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  let best: NavEntry | undefined;
  for (const entry of groups.flatMap((group) => group.entries)) {
    const matches = path === entry.to || (entry.to !== "/" && path.startsWith(`${entry.to}/`));
    if (matches && (!best || entry.to.length > best.to.length)) best = entry;
  }
  return best;
}

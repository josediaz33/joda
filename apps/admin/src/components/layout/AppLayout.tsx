import { useEffect, useId, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Menu, PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react";
import { Button } from "@joda/ui/primitives/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@joda/ui/primitives/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@joda/ui/primitives/tooltip";
import { activeEntry, visibleNavigation, type NavGroup } from "../../navigation";
import { useLogout, useSession } from "../../session";
import "./scrollShadow.css";

// Preferencia de presentación (menú contraído en escritorio); no guarda nada de la sesión.
const COLLAPSED_KEY = "joda.admin.menu-contraido";
// El mismo corte que las clases `lg:` de este archivo.
const DESKTOP_QUERY = "(min-width: 1024px)";

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function saveCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // Sin almacenamiento (modo privado estricto) la preferencia dura lo que dure la pestaña.
  }
}

/** Una entrada del menú. Contraído, el texto se oculta y la etiqueta sale al enfocar o apuntar. */
function NavLink({
  to,
  label,
  icon: Icon,
  collapsed,
  isActive,
  current,
  onNavigate,
}: {
  to: string;
  label: string;
  icon: LucideIcon;
  collapsed: boolean;
  isActive: boolean;
  current: "page" | "true" | undefined;
  onNavigate?: () => void;
}) {
  const link = (
    <Link
      to={to}
      aria-current={current}
      onClick={onNavigate}
      className={`flex min-h-11 items-center gap-3 rounded-md border-l-4 px-3 text-sm outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-focus pointer-fine:min-h-9 ${
        collapsed ? "justify-center" : ""
      } ${
        isActive
          ? "border-accent bg-surface-elevated font-semibold text-text"
          : "border-transparent text-text hover:bg-surface-elevated"
      }`}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className={collapsed ? "sr-only" : ""}>{label}</span>
    </Link>
  );
  // El árbol es el mismo con el menú abierto y contraído (sin la etiqueta): así el enlace no se
  // vuelve a montar al cambiar y el foco no se pierde.
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      {collapsed && <TooltipContent side="right">{label}</TooltipContent>}
    </Tooltip>
  );
}

function NavList({
  groups,
  collapsed = false,
  onNavigate,
}: {
  groups: readonly NavGroup[];
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { pathname } = useLocation();
  const active = activeEntry(groups, pathname);
  const idPrefix = useId();

  return (
    <nav aria-label="Principal" className="flex flex-col gap-3 px-2 py-3">
      {groups.map((group) => {
        const labelId = `${idPrefix}-${group.id}`;
        return (
          <div
            key={group.id}
            role={group.label ? "group" : undefined}
            aria-labelledby={group.label ? labelId : undefined}
            className={
              collapsed ? "border-t border-border-subtle pt-3 first:border-0 first:pt-0" : ""
            }
          >
            {group.label && (
              <p
                id={labelId}
                className={
                  collapsed ? "sr-only" : "px-3 pb-1 text-sm font-semibold text-text-secondary"
                }
              >
                {group.label}
              </p>
            )}
            <ul className="flex flex-col gap-1">
              {group.entries.map(({ to, label, icon: Icon }) => {
                const isActive = active?.to === to;
                return (
                  <li key={to}>
                    <NavLink
                      to={to}
                      label={label}
                      icon={Icon}
                      collapsed={collapsed}
                      isActive={isActive}
                      current={isActive ? (pathname === to ? "page" : "true") : undefined}
                      onNavigate={onNavigate}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

/** Menú del celular y la tableta (por debajo de 1024 px): panel que se cierra al navegar. */
function MobileMenu({ groups }: { groups: readonly NavGroup[] }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [shownAt, setShownAt] = useState(pathname);
  // También se cierra si la ruta cambia sin tocar el menú (botón «atrás» del teléfono).
  if (shownAt !== pathname) {
    setShownAt(pathname);
    setOpen(false);
  }
  // Y al pasar a escritorio (girar la tableta, agrandar la ventana): ahí está el menú fijo.
  useEffect(() => {
    // jsdom no implementa matchMedia.
    const desktop = window.matchMedia?.(DESKTOP_QUERY);
    if (!desktop) return;
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="icon" className="size-11 lg:hidden">
          <Menu aria-hidden="true" />
          <span className="sr-only">Abrir menú</span>
        </Button>
      </SheetTrigger>
      <SheetContent aria-describedby={undefined}>
        <SheetTitle className="flex min-h-16 items-center border-b border-border-subtle px-4 font-display text-heading-sm uppercase">
          Menú
        </SheetTitle>
        <div className="flex-1 overflow-y-auto">
          <NavList groups={groups} onNavigate={() => setOpen(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Menú fijo de escritorio (1024 px o más), contraíble a una columna de iconos. */
function Sidebar({ groups }: { groups: readonly NavGroup[] }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = () => {
    saveCollapsed(!collapsed);
    setCollapsed(!collapsed);
  };
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const label = collapsed ? "Expandir menú" : "Contraer menú";
  const toggleButton = (
    <Button
      variant="ghost"
      className={`min-h-11 w-full pointer-fine:min-h-9 ${collapsed ? "" : "justify-start gap-3"}`}
      onClick={toggle}
    >
      <Icon aria-hidden="true" />
      <span className={collapsed ? "sr-only" : ""}>{label}</span>
    </Button>
  );

  return (
    <aside
      className={`sticky top-16 hidden h-[calc(100vh-4rem)] shrink-0 flex-col border-r border-border-subtle lg:flex ${
        collapsed ? "w-16" : "w-60"
      }`}
    >
      <div className="scroll-shadow-y flex-1 overflow-y-auto">
        <NavList groups={groups} collapsed={collapsed} />
      </div>
      <div className="border-t border-border-subtle p-2">
        <Tooltip>
          <TooltipTrigger asChild>{toggleButton}</TooltipTrigger>
          {collapsed && <TooltipContent side="right">{label}</TooltipContent>}
        </Tooltip>
      </div>
    </aside>
  );
}

/** Marco de toda pantalla con la sesión completa: encabezado, menú y contenido. */
export function AppLayout({ children }: { children: ReactNode }) {
  const session = useSession();
  const logout = useLogout();
  const groups = visibleNavigation(session.data?.permissions ?? []);

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-surface text-text">
        <header className="sticky top-0 z-40 flex min-h-16 flex-wrap items-center gap-3 border-b border-border-subtle bg-surface-elevated px-4">
          <MobileMenu groups={groups} />
          <Link
            to="/"
            className="flex min-h-11 items-center font-display text-heading-sm uppercase tracking-tight focus-visible:outline-2 focus-visible:outline-focus"
          >
            JODA / Admin
          </Link>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-text-secondary sm:inline">
              {session.data?.profile.fullName}
            </span>
            {logout.isError && (
              <span role="alert" className="text-error">
                No se pudo cerrar la sesión.
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              className="max-lg:min-h-11"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              Salir
            </Button>
          </div>
        </header>
        <div className="flex">
          <Sidebar groups={groups} />
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </div>
    </TooltipProvider>
  );
}

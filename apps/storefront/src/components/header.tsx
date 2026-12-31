"use client";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, ShoppingBag, Heart, ChevronRight } from "lucide-react";
import { AddedToast } from "./added-toast";
import { Brand } from "./brand";
import { flightDelay } from "./celebrate-add";
import { HeaderSearch } from "./header-search";
import { useOffers } from "./offers-provider";
import { useStore } from "./store-provider";
import { COUNT_BUMP, useChangeMotion } from "./use-change-motion";
const links = [
  { label: "Perfumes", href: "/catalogo?categoria=perfumes" },
  { label: "Decants", href: "/catalogo?categoria=decants" },
  { label: "Relojes", href: "/catalogo?categoria=relojes" },
];
/** La barra de escritorio no lo muestra: va en el menú de celular y en el pie. */
const allProducts = { label: "Todos los productos", href: "/catalogo" };
const helpLinks = [
  { label: "Envíos y pagos", href: "/envios-y-pagos" },
  { label: "Cambios y devoluciones", href: "/cambios-y-devoluciones" },
  { label: "Contacto", href: "/contacto" },
];
/**
 * `true` al bajar más que el centinela; `null` mientras no se sabe (sin JavaScript o antes de
 * hidratar). Un observador, sin escuchar el desplazamiento.
 */
function useScrolled() {
  const sentinel = useRef<HTMLSpanElement>(null);
  const [scrolled, setScrolled] = useState<boolean | null>(null);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setScrolled(!entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { sentinel, scrolled };
}

/**
 * Encabezado (WP-S26): en el inicio va transparente sobre el banner, con el color de texto de la
 * diapositiva (`html[data-hero-tone]`); al bajar, y en las demás páginas, fijo y sólido.
 */
export function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const overlay = usePathname() === "/";
  const { sentinel, scrolled } = useScrolled();
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const { count, hydrated, favorites, openBag } = useStore();
  // Solo al sumar: leer la bolsa guardada al entrar no es un agregado.
  const counter = useChangeMotion<HTMLElement, number>(
    hydrated ? count : null,
    COUNT_BUMP,
    (before, after) => after > before,
    flightDelay,
  );
  const { active, hasCombos, navLabel } = useOffers();
  // «Combos» y la campaña llevan a su sección del inicio; la de la campaña se va al vencer.
  const menu: { label: string; href: string; campaign?: boolean }[] = [
    ...links,
    ...(hasCombos ? [{ label: "Combos", href: "/#combos" }] : []),
    ...(active ? [{ label: navLabel, href: "/#ofertas", campaign: true }] : []),
  ];
  return (
    <>
      <span ref={sentinel} className="header-sentinel" aria-hidden="true" />
      <header
        className="site-header"
        data-overlay={overlay ? "" : undefined}
        data-ready={scrolled === null ? undefined : ""}
        data-scrolled={scrolled ? "" : undefined}
      >
        <div className="utility-bar">Pedidos por WhatsApp · Envíos a todo el país</div>
        <div className="header-bar">
          <div className="header-inner">
            <button
              ref={menuTrigger}
              className="icon-button mobile-menu-trigger"
              aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"}
              aria-expanded={menuOpen}
              aria-controls="mobile-nav"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
            <Brand />
            <nav className="desktop-nav" aria-label="Navegación principal">
              {menu.map((link) => (
                <Link
                  prefetch={false}
                  key={link.label}
                  href={link.href}
                  data-campaign-only={link.campaign ? "" : undefined}
                >
                  {link.label}
                </Link>
              ))}
            </nav>
            <HeaderSearch />
            <div className="header-actions">
              <Link
                className="header-action"
                href="/catalogo?categoria=favoritos"
                prefetch={false}
                aria-label={`Favoritos ${favorites.length > 0 ? `${favorites.length} ` : ""}guardados`}
              >
                <Heart size={24} />
                <span>Favoritos</span>
                {favorites.length > 0 && (
                  <>
                    {" "}
                    <b>{favorites.length}</b>
                  </>
                )}
              </Link>
              <button
                className="header-action"
                data-bag-button=""
                onClick={openBag}
                aria-label={`Mi bolsa ${count} ${count === 1 ? "artículo" : "artículos"}, abrir`}
              >
                <ShoppingBag size={24} data-bag-target="" />
                <span>Mi bolsa</span> <b ref={counter}>{count}</b>
              </button>
            </div>
          </div>
          {menuOpen && (
            <nav
              id="mobile-nav"
              className="mobile-nav"
              aria-label="Navegación móvil"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setMenuOpen(false);
                  menuTrigger.current?.focus();
                }
              }}
            >
              {[
                allProducts,
                ...menu,
                { label: "Cómo funcionan los decants", href: "/como-funcionan-los-decants" },
                ...helpLinks,
              ].map((link) => (
                <Link
                  prefetch={false}
                  key={link.href}
                  href={link.href}
                  data-campaign-only={"campaign" in link && link.campaign ? "" : undefined}
                  onClick={() => setMenuOpen(false)}
                >
                  {link.label}
                  <ChevronRight size={16} />
                </Link>
              ))}
            </nav>
          )}
          <AddedToast />
        </div>
      </header>
    </>
  );
}

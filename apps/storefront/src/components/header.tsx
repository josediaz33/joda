"use client";
import { useState, useRef } from "react";
import Link from "next/link";
import { Menu, X, ShoppingBag, Heart, ChevronRight, MapPin } from "lucide-react";
import { Brand } from "./brand";
import { HeaderSearch } from "./header-search";
import { useOffers } from "./offers-provider";
import { useStore } from "./store-provider";
import { COUNT_BUMP, useChangeMotion } from "./use-change-motion";
const links = [
  { label: "Todos los productos", href: "/catalogo" },
  { label: "Perfumes", href: "/catalogo?categoria=perfumes" },
  { label: "Decants", href: "/catalogo?categoria=decants" },
  { label: "Relojes", href: "/catalogo?categoria=relojes" },
];
const helpLinks = [
  { label: "Envíos y pagos", href: "/envios-y-pagos" },
  { label: "Cambios y devoluciones", href: "/cambios-y-devoluciones" },
  { label: "Contacto", href: "/contacto" },
];
export function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const { count, hydrated, favorites, openBag } = useStore();
  // Solo al sumar: leer la bolsa guardada al entrar no es un agregado.
  const counter = useChangeMotion<HTMLElement, number>(
    hydrated ? count : null,
    COUNT_BUMP,
    (before, after) => after > before,
  );
  const { active, hasCombos, navLabel } = useOffers();
  // «Combos» y la campaña llevan a su sección del inicio; la de la campaña se va al vencer.
  const menu: { label: string; href: string; campaign?: boolean }[] = [
    ...links,
    ...(hasCombos ? [{ label: "Combos", href: "/#combos" }] : []),
    ...(active ? [{ label: navLabel, href: "/#ofertas", campaign: true }] : []),
  ];
  return (
    <header className="site-header">
      <div className="utility-bar">
        <div className="utility-inner">
          <span>Perfumes, decants y relojes. Encontrá tu próxima elección.</span>
          <span>
            <MapPin size={13} /> Encarnación, Paraguay
          </span>
        </div>
      </div>
      <div className="header-inner">
        <button
          ref={menuTrigger}
          className="icon-button mobile-menu-trigger"
          aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
        <Brand />
        <HeaderSearch />
        <div className="header-actions">
          <Link
            className="header-action"
            href="/catalogo?categoria=favoritos"
            prefetch={false}
            aria-label={`Favoritos ${favorites.length > 0 ? `${favorites.length} ` : ""}guardados`}
          >
            <Heart size={22} strokeWidth={1.6} />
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
            onClick={openBag}
            aria-label={`Mi bolsa ${count} ${count === 1 ? "artículo" : "artículos"}, abrir`}
          >
            <ShoppingBag size={22} strokeWidth={1.6} />
            <span>Mi bolsa</span> <b ref={counter}>{count}</b>
          </button>
        </div>
      </div>
      <div className="nav-row">
        <nav className="desktop-nav" aria-label="Navegación principal">
          {menu.map((link) => (
            <Link
              prefetch={false}
              key={link.label}
              href={link.href}
              data-campaign-only={link.campaign ? "" : undefined}
            >
              {link.label === "Todos los productos" ? (
                <>
                  <Menu size={16} />
                  <span className="nav-all-long">Todos los productos</span>
                  <span className="nav-all-short">Todo</span>
                </>
              ) : (
                link.label
              )}
            </Link>
          ))}
        </nav>
        <nav className="help-nav" aria-label="Información y ayuda">
          <Link prefetch={false} className="guide-nav" href="/como-funcionan-los-decants">
            ¿Primera vez con decants? <ChevronRight size={15} />
          </Link>
          {helpLinks.map((link) => (
            <Link prefetch={false} className="help-link" key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>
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
          {menu.map((link) => (
            <Link
              prefetch={false}
              key={link.label}
              href={link.href}
              data-campaign-only={link.campaign ? "" : undefined}
              onClick={() => setMenuOpen(false)}
            >
              {link.label}
              <ChevronRight size={16} />
            </Link>
          ))}
          {[
            { label: "Cómo funcionan los decants", href: "/como-funcionan-los-decants" },
            ...helpLinks,
          ].map((link) => (
            <Link
              prefetch={false}
              key={link.href}
              href={link.href}
              onClick={() => setMenuOpen(false)}
            >
              {link.label}
              <ChevronRight size={16} />
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}

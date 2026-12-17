"use client";
import { useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Menu, X, Search, ShoppingBag, Heart, ChevronRight, MapPin } from "lucide-react";
import { Brand } from "./brand";
import { useStore } from "./store-provider";
const links = [
  { label: "Todos los productos", href: "/catalogo" },
  { label: "Perfumes", href: "/catalogo?categoria=perfumes" },
  { label: "Decants", href: "/catalogo?categoria=decants" },
  { label: "Relojes", href: "/catalogo?categoria=relojes" },
];
export function Header() {
  const [menuOpen, setMenuOpen] = useState(false);
  const router = useRouter();
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const { items, favorites, openBag } = useStore();
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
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
        <form
          className="header-search"
          action="/catalogo"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
            router.push(q ? `/catalogo?q=${encodeURIComponent(q)}` : "/catalogo");
          }}
        >
          <label className="sr-only" htmlFor="site-search">
            Buscar perfumes, aromas o relojes
          </label>
          <Search size={20} aria-hidden="true" />
          <input
            id="site-search"
            name="q"
            type="search"
            placeholder="Buscá un perfume, un aroma, un reloj…"
          />
          <button aria-label="Buscar productos" type="submit">
            <ChevronRight size={20} />
          </button>
        </form>
        <div className="header-actions">
          <Link
            className="header-action"
            href="/catalogo?categoria=favoritos"
            aria-label={`Ver favoritos, ${favorites.length} guardados`}
          >
            <Heart size={22} strokeWidth={1.6} />
            <span>Favoritos</span>
            {favorites.length > 0 && <b>{favorites.length}</b>}
          </Link>
          <button
            className="header-action"
            onClick={openBag}
            aria-label={`Abrir bolsa, ${count} ${count === 1 ? "artículo" : "artículos"}`}
          >
            <ShoppingBag size={22} strokeWidth={1.6} />
            <span>Mi bolsa</span>
            <b>{count}</b>
          </button>
        </div>
      </div>
      <div className="nav-row">
        <nav className="desktop-nav" aria-label="Navegación principal">
          {links.map((link) => (
            <Link key={link.label} href={link.href}>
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
        <Link className="guide-nav" href="/#decants">
          ¿Primera vez con decants? <ChevronRight size={15} />
        </Link>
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
          {links.map((link) => (
            <Link key={link.label} href={link.href} onClick={() => setMenuOpen(false)}>
              {link.label}
              <ChevronRight size={16} />
            </Link>
          ))}
          <Link href="/#decants" onClick={() => setMenuOpen(false)}>
            Guía de decants
          </Link>
        </nav>
      )}
    </header>
  );
}

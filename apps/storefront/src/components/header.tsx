"use client";
// Encabezado según la maqueta (WP-S11): aviso · logo · menú · buscador · WhatsApp · Bolsa. En el
// celular: aviso corto · logo · buscar · Bolsa; «buscar» abre el campo y los accesos que ahí no
// entran en la barra.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, Search, X } from "lucide-react";
import { whatsappDigits } from "@/config/business";
import { MAIN_NAV, hasHref } from "@/config/home";
import { Brand } from "./brand";
import { HeaderSearch } from "./header-search";
import { useStore } from "./store-provider";

const panelLinks = [
  { label: "Todos los productos", href: "/catalogo" },
  ...MAIN_NAV.filter(hasHref),
  { label: "Mis favoritos", href: "/catalogo?categoria=favoritos" },
  { label: "Cómo funcionan los decants", href: "/como-funcionan-los-decants" },
  { label: "Contacto", href: "/contacto" },
];

export function Header() {
  const [searchOpen, setSearchOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { count, openBag } = useStore();
  const whatsapp = whatsappDigits();

  useEffect(() => {
    if (searchOpen) panel.current?.querySelector("input")?.focus();
  }, [searchOpen]);

  return (
    <header className="site-header">
      <div className="utility-bar">
        <p>
          Pedidos por WhatsApp · Envíos a todo el país
          <span className="utility-extra"> · Decants desde 3 ml</span>
        </p>
      </div>
      <div className="header-inner">
        <Brand />
        <nav className="main-nav" aria-label="Navegación principal">
          {MAIN_NAV.filter(hasHref).map((link) => (
            <Link prefetch={false} key={link.label} href={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>
        <div
          id="header-search-panel"
          ref={panel}
          className={`search-slot ${searchOpen ? "open" : ""}`}
          onSubmit={() => setSearchOpen(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && searchOpen) {
              setSearchOpen(false);
              trigger.current?.focus();
            }
          }}
        >
          <HeaderSearch />
          <nav className="search-links" aria-label="Accesos">
            {panelLinks.map((link) => (
              <Link
                prefetch={false}
                key={link.label}
                href={link.href}
                onClick={() => setSearchOpen(false)}
              >
                {link.label}
                <ChevronRight size={16} aria-hidden="true" />
              </Link>
            ))}
          </nav>
        </div>
        <div className="header-actions">
          <button
            ref={trigger}
            type="button"
            className="search-toggle"
            aria-label={searchOpen ? "Cerrar la búsqueda" : "Buscar"}
            aria-expanded={searchOpen}
            aria-controls="header-search-panel"
            onClick={() => setSearchOpen(!searchOpen)}
          >
            {searchOpen ? <X size={20} /> : <Search size={20} />}
          </button>
          {whatsapp && (
            <a
              className="header-whatsapp"
              href={`https://wa.me/${whatsapp}`}
              rel="noopener noreferrer"
              target="_blank"
            >
              WhatsApp
            </a>
          )}
          <button
            type="button"
            className="header-bag"
            onClick={openBag}
            aria-label={`Bolsa (${count}), abrir`}
          >
            <span className="bag-word">Bolsa</span>
            <span className="bag-count"> ({count})</span>
          </button>
        </div>
      </div>
    </header>
  );
}

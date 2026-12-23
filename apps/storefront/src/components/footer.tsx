// Pie según la maqueta (WP-S11): marca y ubicación · Tienda · Ayuda · Contacto. En el celular:
// marca, ubicación y los dos enlaces de ayuda.
import Link from "next/link";
import { business, instagramHref, whatsappDigits } from "@/config/business";
import { MAIN_NAV, hasHref } from "@/config/home";

export function Footer() {
  const whatsapp = whatsappDigits();
  const instagram = instagramHref();
  return (
    <footer className="site-footer" id="universo">
      <div className="footer-main">
        <div className="footer-brand">
          <p className="footer-name">
            JODA <span>Parfums</span>
          </p>
          <p>
            Encarnación, Paraguay
            {instagram && (
              <>
                <span className="footer-separator"> · </span>
                <a href={instagram} rel="noopener noreferrer" target="_blank">
                  {business.instagramHandle}
                </a>
              </>
            )}
          </p>
          <p className="footer-short">
            <Link prefetch={false} href="/envios-y-pagos">
              Envíos y pagos
            </Link>
            <span> · </span>
            <Link prefetch={false} href="/cambios-y-devoluciones">
              Cambios y devoluciones
            </Link>
          </p>
        </div>
        <div className="footer-column">
          <h2>Tienda</h2>
          <nav aria-label="Tienda">
            {MAIN_NAV.filter(hasHref).map((link) => (
              <Link prefetch={false} key={link.label} href={link.href}>
                {link.label}
              </Link>
            ))}
            <Link prefetch={false} href="/catalogo?categoria=favoritos">
              Mis favoritos
            </Link>
          </nav>
        </div>
        <div className="footer-column">
          <h2>Ayuda</h2>
          <nav aria-label="Ayuda">
            <Link prefetch={false} href="/como-funcionan-los-decants">
              Cómo funcionan los decants
            </Link>
            <Link prefetch={false} href="/envios-y-pagos">
              Envíos y pagos
            </Link>
            <Link prefetch={false} href="/cambios-y-devoluciones">
              Cambios y devoluciones
            </Link>
          </nav>
        </div>
        <div className="footer-column">
          <h2>Contacto</h2>
          <nav aria-label="Contacto">
            {whatsapp && (
              <a href={`https://wa.me/${whatsapp}`} rel="noopener noreferrer" target="_blank">
                WhatsApp
              </a>
            )}
            {instagram && (
              <a href={instagram} rel="noopener noreferrer" target="_blank">
                Instagram
              </a>
            )}
            <Link prefetch={false} href="/contacto">
              Horarios y dirección
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}

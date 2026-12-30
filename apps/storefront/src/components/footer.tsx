import Link from "next/link";
import { ArrowRight, MapPin } from "lucide-react";
import { instagramHref, whatsappDigits } from "@/config/business";
import { Brand } from "./brand";
export function Footer() {
  const whatsapp = whatsappDigits();
  const instagram = instagramHref();
  return (
    <footer className="site-footer" id="universo">
      <div className="footer-main">
        <div className="footer-brand">
          <Brand large />
          <p>
            Perfumes, decants y relojes.
            <br />
            Un lugar para encontrar lo que va con vos.
          </p>
          <span>
            <MapPin size={16} aria-hidden="true" /> Encarnación, Paraguay
          </span>
        </div>
        <div>
          <h2>Explorá la tienda</h2>
          <nav aria-label="Navegación de pie de página">
            <Link prefetch={false} href="/catalogo">
              Todos los productos
            </Link>
            <Link prefetch={false} href="/catalogo?categoria=perfumes">
              Perfumes
            </Link>
            <Link prefetch={false} href="/catalogo?categoria=decants">
              Decants
            </Link>
            <Link prefetch={false} href="/catalogo?categoria=relojes">
              Relojes
            </Link>
            <Link prefetch={false} href="/catalogo?categoria=favoritos">
              Mis favoritos
            </Link>
          </nav>
        </div>
        <div>
          <h2>Información</h2>
          <nav aria-label="Información y ayuda">
            <Link prefetch={false} href="/como-funcionan-los-decants">
              Cómo funcionan los decants
            </Link>
            <Link prefetch={false} href="/envios-y-pagos">
              Envíos y pagos
            </Link>
            <Link prefetch={false} href="/cambios-y-devoluciones">
              Cambios y devoluciones
            </Link>
            <Link prefetch={false} href="/#preguntas">
              Preguntas frecuentes
            </Link>
            <Link prefetch={false} href="/contacto">
              Contacto
            </Link>
          </nav>
        </div>
        <div className="footer-invitation">
          <h2>
            Tu próxima elección
            <br />
            puede estar acá.
          </h2>
          <Link prefetch={false} href="/catalogo" className="text-link">
            Volver a la colección <ArrowRight size={16} aria-hidden="true" />
          </Link>
          {(whatsapp || instagram) && (
            <nav aria-label="Redes y contacto" className="footer-social">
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
            </nav>
          )}
        </div>
      </div>
      <div className="footer-bottom">
        <span>JODA Parfums</span>
        <span>Perfumes, decants y relojes · Encarnación, Paraguay</span>
      </div>
    </footer>
  );
}

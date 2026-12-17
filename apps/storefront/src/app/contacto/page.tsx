import type { Metadata } from "next";
import Link from "next/link";
import { business, instagramHref, whatsappDigits } from "@/config/business";
import { ContentPage, ContentSection, DataRow } from "@/components/content-page";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Contacto | JODA Parfums",
  description:
    "Escribinos por WhatsApp o Instagram para consultar por un producto o confirmar tu pedido.",
  path: "/contacto",
});

// Los enlaces se arman solo con valores válidos de `config/business.ts`; con un
// marcador se muestra el texto pendiente, nunca un enlace roto (WP-S04).
export default function ContactPage() {
  const whatsapp = whatsappDigits();
  const instagram = instagramHref();
  return (
    <ContentPage
      title="Contacto"
      intro="La forma más rápida de hablar con nosotros es WhatsApp: ahí confirmamos tu pedido y respondemos tus dudas."
    >
      <ContentSection id="contacto-canales" title="Dónde encontrarnos">
        <dl className="data-list">
          <DataRow
            label="WhatsApp"
            value={whatsapp ? `+${whatsapp}` : business.whatsappNumber}
            href={whatsapp ? `https://wa.me/${whatsapp}` : null}
          />
          <DataRow label="Instagram" value={business.instagramHandle} href={instagram} />
          <DataRow label="Dirección" value={business.address} />
          <DataRow label="Horarios" value={business.hours} />
        </dl>
      </ContentSection>

      <ContentSection id="contacto-antes" title="Antes de escribirnos">
        <p>Quizás ya está respondido en alguna de estas páginas.</p>
        <nav aria-label="Páginas de ayuda" className="content-links">
          <Link prefetch={false} href="/envios-y-pagos" className="text-link">
            Envíos y pagos
          </Link>
          <Link prefetch={false} href="/cambios-y-devoluciones" className="text-link">
            Cambios y devoluciones
          </Link>
          <Link prefetch={false} href="/#preguntas" className="text-link">
            Preguntas frecuentes
          </Link>
        </nav>
      </ContentSection>
    </ContentPage>
  );
}

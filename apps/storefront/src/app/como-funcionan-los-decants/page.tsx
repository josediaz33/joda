import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { business } from "@/config/business";
import { BusinessText, ContentPage, ContentSection } from "@/components/content-page";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Cómo funcionan los decants | JODA Parfums",
  description:
    "Qué es un decant, cómo se fracciona un perfume, cómo comparar formatos y qué esperar de higiene, origen y duración.",
  path: "/como-funcionan-los-decants",
});

// Contenido estático (ADR-027). Solo se afirma lo que el producto y las reglas
// del dominio establecen (PRODUCT.md, docs/domain-rules.md); higiene, origen,
// lote y duración vienen de `config/business.ts` hasta que José los complete.
export default function DecantsPage() {
  const { decants } = business;
  return (
    <ContentPage
      title="Cómo funcionan los decants"
      intro="Un decant es perfume trasvasado del frasco a un atomizador más pequeño. Una forma de descubrir cómo va con vos antes de elegir el frasco completo."
    >
      <ContentSection id="decant-que-es" title="Qué es un decant">
        <p>
          El perfume sellado es el frasco completo. Un decant contiene una porción de esa misma
          fragancia, en un atomizador chico que podés llevar con vos.
        </p>
        <p>
          Es una forma de conocer una fragancia en un formato chico antes de decidir si querés el
          frasco completo.
        </p>
      </ContentSection>

      <ContentSection id="decant-como-se-fracciona" title="Cómo se fracciona">
        <ol className="content-steps">
          <li>Se abre un frasco sellado del perfume que elegiste.</li>
          <li>Se trasvasa la cantidad del formato que pediste a un atomizador.</li>
          <li>El frasco abierto queda para fraccionar: no se vuelve a vender como sellado.</li>
        </ol>
      </ContentSection>

      <ContentSection id="decant-formatos" title="Formatos y precio">
        <p>
          Los decants se venden por mililitros. Cada ficha muestra los formatos que hay de ese
          perfume, el precio total de cada uno y el precio por mililitro, para que compares.
        </p>
        <p>
          La disponibilidad se muestra como estado: Disponible, Últimas unidades o Consultar
          disponibilidad. Si un formato está a consultar, lo confirmamos por WhatsApp antes de
          cerrar el pedido.
        </p>
        <Link prefetch={false} href="/catalogo?categoria=decants" className="text-link">
          Explorar decants <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </ContentSection>

      <ContentSection id="decant-higiene" title="Higiene">
        <BusinessText text={decants.hygiene} />
      </ContentSection>

      <ContentSection id="decant-origen" title="Origen y lote">
        <BusinessText text={decants.origin} />
        <BusinessText text={decants.lot} />
      </ContentSection>

      <ContentSection id="decant-duracion" title="Duración y conservación">
        <BusinessText text={decants.duration} />
      </ContentSection>

      <ContentSection id="decant-pedido" title="Cómo hacer tu pedido">
        <p>
          Armás tu bolsa y, al finalizar, se abre WhatsApp con tu pedido listo para enviar. En el
          sitio no se cobra ni se reserva nada: lo confirmamos por mensaje.
        </p>
        <Link prefetch={false} href="/envios-y-pagos" className="text-link">
          Envíos y pagos <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </ContentSection>
    </ContentPage>
  );
}

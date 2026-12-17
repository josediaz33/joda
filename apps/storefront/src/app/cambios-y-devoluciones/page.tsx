import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { business } from "@/config/business";
import { BusinessText, ContentPage, ContentSection } from "@/components/content-page";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Cambios y devoluciones | JODA Parfums",
  description:
    "Plazos, condiciones y cómo pedir un cambio o una devolución de perfumes, decants y relojes.",
  path: "/cambios-y-devoluciones",
});

// Las políticas son decisión de José: todo sale de `config/business.ts`
// (WP-S04) y no se inventa ninguna condición.
export default function ReturnsPage() {
  const { returns } = business;
  return (
    <ContentPage
      title="Cambios y devoluciones"
      intro="Qué podés cambiar o devolver, en qué plazo y cómo pedirlo."
    >
      <ContentSection id="cambios-plazo" title="Plazo">
        <BusinessText text={returns.deadline} />
      </ContentSection>

      <ContentSection id="cambios-condiciones" title="Condiciones del producto">
        <BusinessText text={returns.conditions} />
      </ContentSection>

      <ContentSection id="cambios-perfumes" title="Perfumes sellados">
        <BusinessText text={returns.sealedPerfumes} />
      </ContentSection>

      <ContentSection id="cambios-decants" title="Decants">
        <BusinessText text={returns.decants} />
      </ContentSection>

      <ContentSection id="cambios-relojes" title="Relojes y garantía">
        <BusinessText text={returns.watches} />
        <BusinessText text={returns.warranty} />
      </ContentSection>

      <ContentSection id="cambios-como" title="Cómo pedirlo">
        <BusinessText text={returns.howToRequest} />
        <Link prefetch={false} href="/contacto" className="text-link">
          Contacto <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </ContentSection>
    </ContentPage>
  );
}

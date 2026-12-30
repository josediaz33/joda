import type { Metadata } from "next";
import { OffersProvider } from "@/components/offers-provider";
import { ScheduleGuard } from "@/components/schedule-guard";
import { StoreProvider } from "@/components/store-provider";
import { whatsappDigits } from "@/config/business";
import { ACTIVE_CAMPAIGN } from "@/config/campaign";
import { loadCampaign } from "@/lib/campaign/load";
import { HERO_SLIDES } from "@/config/home";
import { hasEnded, hideCampaignScript, hideInactiveScript, isActive } from "@/lib/home/schedule";
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { HOME_DESCRIPTION, HOME_TITLE } from "@/lib/seo/metadata";
import { siteUrl } from "@/lib/seo/site";
import "./globals.css";

// Título y descripción de respaldo para las rutas que no definen los suyos (404). Cada página declara
// su metadata completa con `pageMetadata` (canónica, Open Graph, Twitter; WP-S05). `metadataBase`
// resuelve las URL relativas contra `SITE_URL`.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { offers, combos } = await loadCampaign();
  const { window: period, navLabel } = ACTIVE_CAMPAIGN;
  // Terminada al construir, la campaña no viaja al navegador.
  const buildTime = Date.now();
  const ended = hasEnded(period, buildTime);
  // Antes que el contenido: ni un precio de oferta ni una diapositiva vencidos llegan a verse.
  const guard = [ended ? null : hideCampaignScript(period), hideInactiveScript(HERO_SLIDES)]
    .filter(Boolean)
    .join(";");
  // Color del encabezado sobre el banner del inicio, hasta que el slider diga otra cosa (WP-S26).
  const heroTone = HERO_SLIDES.find((slide) => isActive(slide, buildTime))?.tone ?? "light";
  return (
    <html lang="es-PY" data-hero-tone={heroTone} suppressHydrationWarning>
      <head>
        <link
          rel="preload"
          href="/fonts/manrope-latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        {guard && <ScheduleGuard script={guard} />}
        <OffersProvider
          data={{
            window: period,
            navLabel,
            buildTime,
            offers: ended ? [] : offers,
            hasCombos: combos.length > 0,
          }}
        >
          <StoreProvider whatsapp={whatsappDigits()}>
            <a href="#main" className="skip-link">
              Saltar al contenido
            </a>
            <Header />
            {children}
            <Footer />
          </StoreProvider>
        </OffersProvider>
      </body>
    </html>
  );
}

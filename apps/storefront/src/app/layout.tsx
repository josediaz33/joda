import type { Metadata } from "next";
import { OffersProvider } from "@/components/offers-provider";
import { StoreProvider } from "@/components/store-provider";
import { ACTIVE_CAMPAIGN } from "@/config/campaign";
import { loadCampaign } from "@/lib/campaign/load";
import { hasEnded, hideCampaignScript } from "@/lib/home/schedule";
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
  const hideExpired = ended ? null : hideCampaignScript(period);
  return (
    <html lang="es-PY">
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
        {/* Antes que el contenido: un precio de oferta vencido no llega a verse. */}
        {hideExpired && <script dangerouslySetInnerHTML={{ __html: hideExpired }} />}
        <OffersProvider
          data={{
            window: period,
            navLabel,
            buildTime,
            offers: ended ? [] : offers,
            hasCombos: combos.length > 0,
          }}
        >
          <StoreProvider>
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

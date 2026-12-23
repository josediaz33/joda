import type { Metadata } from "next";
import { StoreProvider } from "@/components/store-provider";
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

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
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
        <StoreProvider>
          <a href="#main" className="skip-link">
            Saltar al contenido
          </a>
          <Header />
          {children}
          <Footer />
        </StoreProvider>
      </body>
    </html>
  );
}

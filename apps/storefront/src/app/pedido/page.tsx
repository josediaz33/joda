import type { Metadata } from "next";
import { Checkout } from "@/components/checkout";
import { noIndexMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = noIndexMetadata(
  "Finalizar pedido | JODA Parfums",
  "Completá tus datos y enviá tu pedido por WhatsApp.",
);

// Página estática: el carrito vive en el navegador (WP-S03), no se renderiza acá.
export default function OrderPage() {
  return (
    <main id="main">
      <Checkout />
    </main>
  );
}

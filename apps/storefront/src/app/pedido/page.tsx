import type { Metadata } from "next";
import { Checkout } from "@/components/checkout";

export const metadata: Metadata = {
  title: "Finalizar pedido | JODA Parfums",
  description: "Completá tus datos y enviá tu pedido por WhatsApp.",
  robots: { index: false, follow: false },
};

// Página estática: el carrito vive en el navegador (WP-S03), no se renderiza acá.
export default function OrderPage() {
  return (
    <main id="main">
      <Checkout />
    </main>
  );
}

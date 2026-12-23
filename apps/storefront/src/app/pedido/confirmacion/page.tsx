import type { Metadata } from "next";
import { OrderConfirmation } from "@/components/order-confirmation";
import { noIndexMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = noIndexMetadata(
  "Pedido enviado | JODA Parfums",
  "Próximos pasos de tu pedido por WhatsApp.",
);

export default function OrderConfirmationPage() {
  return (
    <main id="main">
      <OrderConfirmation />
    </main>
  );
}

import type { Metadata } from "next";
import { OrderConfirmation } from "@/components/order-confirmation";

export const metadata: Metadata = {
  title: "Pedido enviado | JODA Parfums",
  description: "Próximos pasos de tu pedido por WhatsApp.",
  robots: { index: false, follow: false },
};

export default function OrderConfirmationPage() {
  return (
    <main id="main">
      <OrderConfirmation />
    </main>
  );
}

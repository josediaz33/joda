"use client";
// «Consultar precio» (WP-S22): el decant sin precio no entra a la bolsa; el botón abre WhatsApp con el
// nombre del perfume ya escrito. Sin número cargado no hay botón.
import { MessageCircle } from "lucide-react";
import { consultPriceMessage, buildWhatsappUrl } from "@/lib/cart/order";
import { useStore } from "./store-provider";

export function ConsultPriceLink({
  name,
  brand,
  className,
}: {
  name: string;
  brand: string;
  className: string;
}) {
  const { whatsapp } = useStore();
  if (!whatsapp) return null;
  return (
    <a
      className={className}
      href={buildWhatsappUrl(whatsapp, consultPriceMessage(name, brand))}
      target="_blank"
      rel="noopener noreferrer"
    >
      <MessageCircle size={17} aria-hidden="true" />
      Consultar precio
      <span className="sr-only"> de {name} por WhatsApp</span>
    </a>
  );
}

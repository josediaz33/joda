import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { business, hasText, isPending } from "@/config/business";
import { BusinessText, ContentPage, ContentSection, DataRow } from "@/components/content-page";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata({
  title: "Envíos y pagos | JODA Parfums",
  description:
    "Retiro y delivery, zonas y costos de envío, y formas de pago: transferencia bancaria o efectivo.",
  path: "/envios-y-pagos",
});

// Todo dato de negocio sale de `config/business.ts` (única fuente, WP-S04).
export default function ShippingAndPaymentsPage() {
  const { shipping, payments, deliveryZones, address, hours } = business;
  const { transfer, cash } = payments;
  return (
    <ContentPage
      title="Envíos y pagos"
      intro="Elegís retiro o delivery y pagás por transferencia bancaria o en efectivo. El pedido se confirma por WhatsApp."
    >
      <ContentSection id="envio-retiro" title="Retiro">
        <dl className="data-list">
          <DataRow label="Dónde" value={address} />
          <DataRow label="Horarios" value={hours} />
        </dl>
        <BusinessText text={shipping.pickupInstructions} />
      </ContentSection>

      <ContentSection id="envio-delivery" title="Delivery">
        <BusinessText text={shipping.coverage} />
        {deliveryZones.length > 0 && (
          <div
            className="table-scroll"
            role="region"
            aria-label="Zonas y costos de envío"
            tabIndex={0}
          >
            <table className="content-table">
              <caption>Zonas de delivery y costo de envío</caption>
              <thead>
                <tr>
                  <th scope="col">Zona</th>
                  <th scope="col">Costo de envío</th>
                </tr>
              </thead>
              <tbody>
                {deliveryZones.map((zone) => (
                  <tr key={zone.id}>
                    <th scope="row">{zone.label}</th>
                    <td>
                      <span className={isPending(zone.shippingNote) ? "pending-marker" : undefined}>
                        {zone.shippingNote}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <BusinessText text={shipping.deliveryTimes} />
        <p>
          El total del pedido no incluye el envío: lo confirmamos por WhatsApp antes de cerrar la
          compra.
        </p>
      </ContentSection>

      <ContentSection id="pago-formas" title="Formas de pago">
        <h3>Transferencia bancaria</h3>
        <dl className="data-list">
          <DataRow label="Banco" value={transfer.bank} />
          <DataRow label="Titular" value={transfer.holder} />
          <DataRow label="Documento del titular" value={transfer.holderDocument} />
          <DataRow label="Cuenta" value={transfer.account} />
          <DataRow label="Alias" value={transfer.alias} />
        </dl>
        <BusinessText text={transfer.instructions} />
        {hasText(cash.terms) && (
          <>
            <h3>Efectivo</h3>
            <BusinessText text={cash.terms} />
          </>
        )}
      </ContentSection>

      <ContentSection id="pago-confirmacion" title="Cuándo queda confirmado tu pedido">
        <p>
          El sitio no cobra ni reserva stock: el pedido queda confirmado cuando respondemos tu
          mensaje de WhatsApp y coordinamos el pago.
        </p>
        <BusinessText text={payments.confirmation} />
        <Link prefetch={false} href="/catalogo" className="text-link">
          Ver la colección <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </ContentSection>
    </ContentPage>
  );
}

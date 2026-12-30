"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MessageCircle, Trash2 } from "lucide-react";
import { useStore } from "./store-provider";

/** Próximos pasos después de armar el pedido; el pedido se confirma por WhatsApp. */
export function OrderConfirmation() {
  const { hydrated, count, clear, lastOrderUrl } = useStore();
  const [cleared, setCleared] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <section className="section confirmation" aria-labelledby="confirmation-title">
      <h1 id="confirmation-title" ref={heading} tabIndex={-1}>
        {cleared ? "Tu bolsa quedó vacía." : "Tu pedido está listo para enviar."}
      </h1>
      <p className="lead">
        {cleared
          ? "Gracias por elegir JODA Parfums. Cuando quieras, seguí explorando la colección."
          : "Se abrió WhatsApp con tu pedido escrito. Para que llegue, enviá el mensaje desde ahí."}
      </p>
      {!cleared && (
        <>
          <ol className="next-steps">
            <li>
              <strong>Enviá el mensaje por WhatsApp.</strong> Sin ese envío, tu pedido no llega.
            </li>
            <li>
              <strong>Confirmamos disponibilidad y total.</strong> Te respondemos por el mismo chat;
              si elegiste delivery, también el costo de envío.
            </li>
            <li>
              <strong>Coordinamos el pago y la entrega.</strong> No pagás nada en este sitio y no
              hay stock reservado hasta que confirmemos.
            </li>
          </ol>
          <div className="confirmation-actions">
            {lastOrderUrl && (
              <a
                className="button button-whatsapp"
                href={lastOrderUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={20} aria-hidden="true" />
                ¿No se abrió? Abrir WhatsApp de nuevo
              </a>
            )}
            {hydrated && count > 0 && (
              <button
                type="button"
                className="button button-danger"
                onClick={() => {
                  clear();
                  setCleared(true);
                }}
              >
                <Trash2 size={20} aria-hidden="true" />
                Vaciar mi bolsa
              </button>
            )}
            <Link prefetch={false} className="text-link" href="/catalogo">
              Seguir explorando
            </Link>
          </div>
          {hydrated && count > 0 && (
            <p className="small muted">
              Tu bolsa se mantiene por si querés ajustar el pedido; vaciala cuando ya lo hayas
              enviado.
            </p>
          )}
        </>
      )}
      {cleared && (
        <Link prefetch={false} className="button" href="/catalogo">
          Ver todos los productos
        </Link>
      )}
    </section>
  );
}

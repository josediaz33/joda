"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { MessageCircle, Trash2 } from "lucide-react";
import { useStore } from "./store-provider";

const NEXT_STEPS = [
  { title: "Enviá el mensaje por WhatsApp", detail: "Sin ese envío, tu pedido no llega." },
  {
    title: "Confirmamos disponibilidad y total",
    detail: "Te respondemos en el mismo chat; si elegiste delivery, también con el costo de envío.",
  },
  {
    title: "Coordinamos pago y entrega",
    detail: "No pagás nada en este sitio y no hay stock reservado hasta que confirmemos.",
  },
];

/** Próximos pasos después de armar el pedido; el pedido se confirma por WhatsApp. */
export function OrderConfirmation() {
  const { hydrated, count, clear, lastOrderUrl } = useStore();
  const [cleared, setCleared] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // Al entrar y al vaciar la bolsa: el botón que tenía el foco desaparece y el título es otro.
  useEffect(() => {
    heading.current?.focus();
  }, [cleared]);

  return (
    <section className="section confirmation" aria-labelledby="confirmation-title">
      <svg
        className="confirmation-check"
        width="96"
        height="96"
        viewBox="0 0 96 96"
        aria-hidden="true"
      >
        <circle cx="48" cy="48" r="44" />
        <path d="M29 50l13 13 26-29" />
      </svg>
      <h1 id="confirmation-title" ref={heading} tabIndex={-1}>
        {cleared ? "Tu bolsa quedó vacía." : "Tu pedido está armado"}
      </h1>
      <p className="lead">
        {cleared
          ? "Gracias por elegir JODA Parfums. Cuando quieras, seguí explorando la colección."
          : "Falta un paso: enviá el mensaje que se abrió en WhatsApp."}
      </p>
      {!cleared && (
        <>
          <ol className="next-steps">
            {NEXT_STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="next-step-number" aria-hidden="true">
                  {index + 1}
                </span>
                <div>
                  <strong>{step.title}</strong>
                  <p>{step.detail}</p>
                </div>
              </li>
            ))}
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
                Abrir WhatsApp de nuevo
              </a>
            )}
            <Link prefetch={false} className="button button-neutral" href="/catalogo">
              Seguir explorando
            </Link>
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
        <div className="confirmation-actions">
          <Link prefetch={false} className="button" href="/catalogo">
            Ver todos los productos
          </Link>
        </div>
      )}
    </section>
  );
}

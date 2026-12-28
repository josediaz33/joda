import { whatsappDigits } from "@/config/business";
import { CLOSING } from "@/config/home";

/** Cierre del inicio y barra fija inferior en celular: los dos abren WhatsApp. */
export function WhatsappClosing() {
  const whatsapp = whatsappDigits();
  if (!whatsapp) return null;
  const href = `https://wa.me/${whatsapp}`;
  return (
    <>
      <section className="decant-section section" aria-labelledby="closing-title">
        <div className="decant-banner closing-banner">
          <div className="decant-intro">
            <h2 id="closing-title">{CLOSING.title}</h2>
            <p>{CLOSING.copy}</p>
          </div>
          <a className="button button-gold" href={href} rel="noopener noreferrer" target="_blank">
            {CLOSING.button}
          </a>
        </div>
      </section>
      <div className="whatsapp-bar">
        <a className="button button-gold" href={href} rel="noopener noreferrer" target="_blank">
          {CLOSING.mobileButton}
        </a>
      </div>
    </>
  );
}

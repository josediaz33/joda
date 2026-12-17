import Link from "next/link";
import { ArrowRight, MapPin } from "lucide-react";
import { Brand } from "./brand";
export function Footer() {
  return (
    <footer className="site-footer" id="universo">
      <div className="footer-main">
        <div className="footer-brand">
          <Brand large />
          <p>
            Perfumes, decants y relojes.
            <br />
            Un lugar para encontrar lo que va con vos.
          </p>
          <span>
            <MapPin size={15} /> Encarnación, Paraguay
          </span>
        </div>
        <div>
          <h3>Explorá la tienda</h3>
          <nav aria-label="Navegación de pie de página">
            <Link prefetch={false} href="/catalogo?categoria=perfumes">
              Perfumes
            </Link>
            <Link prefetch={false} href="/catalogo?categoria=decants">
              Decants
            </Link>
            <Link prefetch={false} href="/catalogo?categoria=relojes">
              Relojes
            </Link>
            <Link prefetch={false} href="/catalogo?categoria=favoritos">
              Mis favoritos
            </Link>
          </nav>
        </div>
        <div>
          <h3>Antes de elegir</h3>
          <nav aria-label="Guías">
            <Link prefetch={false} href="/#decants">
              ¿Qué es un decant?
            </Link>
            <Link prefetch={false} href="/#decants">
              Elegir mi formato
            </Link>
            <Link prefetch={false} href="/#preguntas">
              Preguntas frecuentes
            </Link>
          </nav>
        </div>
        <div className="footer-invitation">
          <h3>
            Tu próxima elección
            <br />
            puede estar acá.
          </h3>
          <Link prefetch={false} href="/catalogo" className="text-link">
            Volver a la colección <ArrowRight size={16} />
          </Link>
        </div>
      </div>
      <div className="footer-bottom">
        <span>JODA Parfums</span>
        <span>Perfumes, decants y relojes · Encarnación, Paraguay</span>
      </div>
    </footer>
  );
}
export function Questions() {
  return (
    <section className="questions section" id="preguntas">
      <div>
        <h2>Elegí con más información.</h2>
        <p>Lo esencial para empezar a explorar.</p>
      </div>
      <div className="question-list">
        <details>
          <summary>¿Cuál es la diferencia entre un decant y un sellado?</summary>
          <p>
            El sellado es el frasco completo. Un decant contiene una porción de la fragancia,
            trasvasada a un atomizador más pequeño. En cada ficha podés comparar los formatos.
          </p>
        </details>
        <details>
          <summary>¿Cómo comparo los formatos?</summary>
          <p>
            Seleccioná los mililitros en la tarjeta. Vas a ver el precio total y el precio por
            mililitro juntos. Cada formato indica si está disponible, en últimas unidades o a
            consultar: en ese caso lo confirmamos por WhatsApp.
          </p>
        </details>
        <details>
          <summary>¿Cómo hago mi pedido?</summary>
          <p>
            Armás tu bolsa y, al finalizar, se abre WhatsApp con tu pedido listo para enviar. En el
            sitio no se cobra ni se reserva nada: lo coordinamos por mensaje.
          </p>
        </details>
      </div>
    </section>
  );
}

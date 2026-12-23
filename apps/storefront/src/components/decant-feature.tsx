import Link from "next/link";
import { ArrowRight, Droplets } from "lucide-react";
export function DecantFeature() {
  return (
    <section className="decant-section section" id="decants" aria-labelledby="decants-title">
      <div className="decant-banner">
        <div className="decant-intro">
          <Droplets size={32} strokeWidth={1.5} />
          <h2 id="decants-title">
            Conocelo en pequeño.
            <br />
            Elegilo con confianza.
          </h2>
          <p>
            Un decant es perfume trasvasado del frasco a un atomizador más pequeño. Una forma de
            descubrir cómo va con vos antes de elegir el frasco completo.
          </p>
          <Link prefetch={false} href="/catalogo?categoria=decants" className="button">
            Explorar decants <ArrowRight size={18} />
          </Link>
          <Link prefetch={false} href="/como-funcionan-los-decants" className="text-link">
            Cómo funcionan los decants
          </Link>
        </div>
        <div className="size-guide">
          <h3>Un formato para cada plan</h3>
          <div className="size-guide-options">
            {[
              {
                size: 5,
                title: "Para descubrir",
                copy: "Una primera experiencia.",
              },
              {
                size: 10,
                title: "Para llevar con vos",
                copy: "Un formato que te acompaña.",
              },
              {
                size: 30,
                title: "Para seguir disfrutando",
                copy: "Más de esa fragancia que elegís.",
              },
            ].map((item) => (
              <Link
                prefetch={false}
                key={item.size}
                href={`/catalogo?categoria=decants&volumen=${item.size}`}
              >
                <strong>
                  {item.size}
                  <span>ml</span>
                </strong>
                <div>
                  <b>{item.title}</b>
                  <p>{item.copy}</p>
                </div>
                <ArrowRight size={18} />
              </Link>
            ))}
          </div>
          <span className="size-guide-note">Compará el precio por ml en cada producto.</span>
        </div>
      </div>
    </section>
  );
}

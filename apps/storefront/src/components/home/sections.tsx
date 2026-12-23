// Secciones estáticas del inicio (componentes de servidor), en el orden de la maqueta (WP-S11).
import Link from "next/link";
import { ArrowRight, CircleCheck } from "lucide-react";
import { instagramHref, whatsappDigits, business } from "@/config/business";
import {
  CLOSING,
  DECANTS_GUIDE,
  HOME_WATCHES,
  INSTAGRAM_POSTS,
  PRODUCT_COVERS,
  REVIEWS,
  STYLE_COVERS,
  TRUST_POINTS,
  type InstagramPost,
  type Review,
} from "@/config/home";
import type { Watch } from "@/lib/catalog/types";
import { WatchBestSeller } from "./best-sellers";

export function TrustStrip() {
  return (
    <ul className="trust-strip">
      {TRUST_POINTS.map((point) => (
        <li key={point.title}>
          <CircleCheck size={20} strokeWidth={1.5} aria-hidden="true" />
          <span>
            <strong>{point.title}</strong>
            <small>{point.detail}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ProductCovers() {
  return (
    <section className="home-section section" aria-labelledby="covers-title">
      <h2 id="covers-title">{PRODUCT_COVERS.title}</h2>
      <p className="home-subtitle">{PRODUCT_COVERS.subtitle}</p>
      <ul className="product-covers">
        {PRODUCT_COVERS.items.map((cover) => (
          <li key={cover.title}>
            <Link prefetch={false} href={cover.href}>
              <img
                src={cover.image}
                alt=""
                width={PRODUCT_COVERS.width}
                height={PRODUCT_COVERS.height}
                loading="lazy"
                decoding="async"
              />
              <span className="cover-name">
                <strong>{cover.title}</strong>
                <small>{cover.subtitle}</small>
              </span>
              <span className="cover-more">
                Ver todos <ArrowRight size={15} aria-hidden="true" />
              </span>
              <ArrowRight className="cover-arrow" size={18} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StyleCovers() {
  return (
    <section className="home-section section" aria-labelledby="style-title">
      <h2 id="style-title">{STYLE_COVERS.title}</h2>
      <p className="home-subtitle">{STYLE_COVERS.subtitle}</p>
      <ul className="style-covers">
        {STYLE_COVERS.items.map((cover) => (
          <li key={cover.title}>
            <Link prefetch={false} href={cover.href}>
              <img
                src={`${cover.base}-${STYLE_COVERS.widths[0]}.webp`}
                srcSet={STYLE_COVERS.widths
                  .map((width) => `${cover.base}-${width}.webp ${width}w`)
                  .join(", ")}
                sizes="(max-width: 700px) 42vw, 19vw"
                alt=""
                width={480}
                height={600}
                loading="lazy"
                decoding="async"
              />
              <span>{cover.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WatchesRow({ watches }: { watches: Watch[] }) {
  if (!watches.length) return null;
  return (
    <section className="home-section section home-watches" aria-labelledby="home-watches-title">
      <div className="home-heading">
        <div>
          <h2 id="home-watches-title">{HOME_WATCHES.title}</h2>
          <p className="home-subtitle">{HOME_WATCHES.subtitle}</p>
        </div>
        <Link prefetch={false} href={HOME_WATCHES.href} className="best-all">
          Ver relojes <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
      <ul className="home-rail">
        {watches.map((watch) => (
          <li key={watch.id} className="home-card">
            <WatchBestSeller product={watch} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DecantsGuide() {
  return (
    <section className="home-section section" id="decants" aria-labelledby="guide-title">
      <div className="decants-guide">
        <div className="guide-intro">
          <h2 id="guide-title">{DECANTS_GUIDE.title}</h2>
          <p>{DECANTS_GUIDE.copy}</p>
          <Link prefetch={false} href={DECANTS_GUIDE.link.href} className="button">
            {DECANTS_GUIDE.link.label}
          </Link>
        </div>
        <ol>
          {DECANTS_GUIDE.steps.map((step, position) => (
            <li key={step.title}>
              <span className="guide-step">Paso {position + 1}</span>
              <strong>
                <span className="guide-number" aria-hidden="true">
                  {position + 1} ·{" "}
                </span>
                <span className={"mobileTitle" in step ? "guide-title-wide" : undefined}>
                  {step.title}
                </span>
                {"mobileTitle" in step && (
                  <span className="guide-title-narrow">{step.mobileTitle}</span>
                )}
              </strong>
              <small>{step.detail}</small>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Clientes e Instagram: sin contenido real no existe (nada de reseñas ni posts de muestra). */
export function Community({
  reviews = REVIEWS,
  posts = INSTAGRAM_POSTS,
}: {
  reviews?: readonly Review[];
  posts?: readonly InstagramPost[];
}) {
  if (!reviews.length && !posts.length) return null;
  const instagram = instagramHref();
  return (
    <section className="home-section section community" aria-label="Clientes e Instagram">
      {reviews.length > 0 && (
        <div className="community-reviews">
          <h2>Lo que dicen nuestros clientes</h2>
          <ul>
            {reviews.map((review) => (
              <li key={`${review.author}-${review.text}`}>
                <p>{review.text}</p>
                <strong>
                  {review.author}, {review.city}
                </strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      {posts.length > 0 && (
        <div className="community-posts">
          <h2>{instagram ? <a href={instagram}>{business.instagramHandle}</a> : "Instagram"}</h2>
          <ul>
            {posts.map((post) => (
              <li key={post.url}>
                <a href={post.url} rel="noopener noreferrer" target="_blank">
                  <img src={post.image} alt={post.alt} width={400} height={400} loading="lazy" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Cierre (escritorio) y barra fija inferior (móvil): los dos abren WhatsApp. */
export function Closing() {
  const whatsapp = whatsappDigits();
  if (!whatsapp) return null;
  const href = `https://wa.me/${whatsapp}`;
  return (
    <>
      <section className="home-section section closing" aria-labelledby="closing-title">
        <div>
          <div>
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

"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  HERO_AUTOPLAY_MS,
  HERO_IMAGE_SIZE,
  hasHref,
  type ActionLink,
  type HeroSlide,
} from "@/config/home";
import { isActive, SLIDES_HIDDEN_ID } from "@/lib/home/schedule";
import { useOffers } from "./offers-provider";
import { useEmblaSlider } from "./use-embla-slider";
import { useScheduleNow } from "./use-schedule-now";

/**
 * El slider es una fila con `scroll-snap`: con el dedo se desliza sin JavaScript de por medio.
 * Cuando el navegador puede, Embla toma el movimiento (vuelta sin rebobinar y arrastre con mouse).
 */
const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Foco de teclado: el que deja un clic no frena el avance. */
function isKeyboardFocus(element: Element) {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
}

function Actions({ slide }: { slide: HeroSlide }) {
  const own = [slide.primary, slide.secondary]
    .filter((link): link is ActionLink => link !== undefined)
    .filter(hasHref);
  const [primary, secondary] = own.length
    ? own
    : [slide.fallback].filter((link) => link !== undefined).filter(hasHref);
  return (
    <div className="campaign-actions">
      {primary && (
        <Link
          prefetch={false}
          href={primary.href}
          className={`button ${slide.tone === "light" ? "button-light" : ""}`}
        >
          {primary.label}
        </Link>
      )}
      {secondary && (
        <Link prefetch={false} href={secondary.href} className="campaign-secondary">
          {secondary.label}
        </Link>
      )}
    </div>
  );
}

export function CampaignSlider({ slides, buildTime }: { slides: HeroSlide[]; buildTime: number }) {
  // El HTML estático se arma con la hora del build; al hidratar se filtra con la real y se vuelve a
  // filtrar cuando algo vence con la pestaña abierta.
  // Al volver al inicio sin recargar se parte de la hora que la tienda ya conoce: lo vencido no se
  // pinta ni un instante.
  const known = useOffers().now;
  const { now, live } = useScheduleNow(slides, Math.max(buildTime, known));
  const [index, setIndex] = useState(0);
  // Motivos para no avanzar, cada uno por separado: que termine uno no borra los demás.
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touching, setTouching] = useState(false);
  const [mounted, setMounted] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const visible = slides.filter((slide) => isActive(slide, now));
  const count = visible.length;
  const current = Math.min(index, Math.max(0, count - 1));
  const { viewport, embla } = useEmblaSlider(count, current, setIndex);

  useEffect(() => setMounted(true), []);

  // Con la hora real ya pintada, el estilo que puso el script del HTML estático sobra (y ocultaría
  // una diapositiva que empiece con la pestaña abierta).
  useEffect(() => {
    if (live) document.getElementById(SLIDES_HIDDEN_ID)?.remove();
  }, [live]);

  // El encabezado transparente toma el color de texto de la diapositiva que tiene debajo. Antes de
  // conocer la hora real vale lo que puso el HTML (o el script de vigencias).
  const tone = visible[current]?.tone;
  useLayoutEffect(() => {
    if (live && tone) document.documentElement.dataset.heroTone = tone;
  }, [live, tone]);

  const goTo = useCallback(
    (target: number) => {
      if (embla.current) {
        embla.current.scrollTo(target, prefersReducedMotion());
        return;
      }
      const element = rail.current;
      if (!element) return;
      element.scrollTo({
        left: target * element.clientWidth,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    },
    [embla],
  );

  useEffect(() => {
    if (hovered || focused || touching || count < 2 || prefersReducedMotion()) return;
    const timer = window.setTimeout(() => goTo((current + 1) % count), HERO_AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [hovered, focused, touching, count, current, goTo]);

  if (!count) return null;
  return (
    <section
      className="campaign-slider"
      aria-roledescription="carrusel"
      aria-label="Destacados"
      onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={(event) => event.pointerType === "mouse" && setHovered(false)}
      onFocus={(event) => isKeyboardFocus(event.target) && setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {/* Van primero en el DOM: al llegar el teclado, el avance se frena antes de las diapositivas. */}
      {count > 1 && (
        <div className="campaign-nav">
          <button
            type="button"
            className="button button-outline button-icon campaign-arrow"
            aria-label="Diapositiva anterior"
            onClick={() => goTo((current - 1 + count) % count)}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="button button-outline button-icon campaign-arrow"
            aria-label="Diapositiva siguiente"
            onClick={() => goTo((current + 1) % count)}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="campaign-viewport" ref={viewport}>
        <div
          className="campaign-rail"
          ref={rail}
          // Solo mientras el dedo está apoyado: un desplazamiento vertical no lo frena para siempre.
          onTouchStart={() => setTouching(true)}
          onTouchEnd={() => setTouching(false)}
          onTouchCancel={() => setTouching(false)}
          onScroll={(event) => {
            if (embla.current) return;
            const element = event.currentTarget;
            setIndex(Math.trunc(element.scrollLeft / element.clientWidth + 0.5));
          }}
        >
          {visible.map((slide, position) => (
            <div
              key={slide.id}
              className={`campaign campaign-slide campaign-slide-${slide.id} campaign-tone-${slide.tone}`}
              role="group"
              aria-roledescription="diapositiva"
              aria-label={`${position + 1} de ${count}`}
              inert={mounted && position !== current}
            >
              <div className="campaign-copy">
                <span className="campaign-eyebrow">{slide.eyebrow}</span>
                <h2>
                  {slide.title}
                  {slide.accent && (
                    <>
                      <br />
                      <span>{slide.accent}</span>
                    </>
                  )}
                </h2>
                <p>{slide.copy}</p>
                <Actions slide={slide} />
                {slide.formats && (
                  <div className="campaign-formats" aria-label="Formatos de decant">
                    <span>Explorá por tamaño</span>
                    {slide.formats.map((size) => (
                      <Link
                        prefetch={false}
                        // Vista combinada: `noindex` (frontend-spec §6.3).
                        rel="nofollow"
                        key={size}
                        href={`/catalogo?categoria=decants&volumen=${size}`}
                      >
                        {size} ml
                      </Link>
                    ))}
                  </div>
                )}
              </div>
              <picture className="campaign-image">
                <source
                  media="(max-width: 700px)"
                  srcSet={slide.image.mobile}
                  width={HERO_IMAGE_SIZE.mobile.width}
                  height={HERO_IMAGE_SIZE.mobile.height}
                />
                {/* La foto es decorativa: el título y el texto van en HTML. */}
                <img
                  src={slide.image.desktop}
                  alt=""
                  width={HERO_IMAGE_SIZE.desktop.width}
                  height={HERO_IMAGE_SIZE.desktop.height}
                  loading={position === 0 ? "eager" : "lazy"}
                  fetchPriority={position === 0 ? "high" : "low"}
                  decoding="async"
                />
              </picture>
            </div>
          ))}
        </div>
      </div>
      {count > 1 && (
        <div className={`campaign-dots campaign-tone-${visible[current]?.tone}`}>
          {visible.map((slide, position) => (
            <button
              key={slide.id}
              type="button"
              aria-label={`Ir a la diapositiva ${position + 1}`}
              aria-current={position === current ? "true" : undefined}
              onClick={() => goTo(position)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

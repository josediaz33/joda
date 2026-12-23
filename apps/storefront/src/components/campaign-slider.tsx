"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import {
  HERO_AUTOPLAY_MS,
  HERO_IMAGE_SIZE,
  hasHref,
  type ActionLink,
  type HeroSlide,
} from "@/config/home";
import { isActive } from "@/lib/home/schedule";

/** El slider es una fila con `scroll-snap`: con el dedo se desliza sin JavaScript de por medio. */
const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
          className={`button ${slide.tone === "light" ? "button-gold" : ""}`}
        >
          {primary.label} <ArrowRight size={18} aria-hidden="true" />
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
  // El HTML estático se arma con la hora del build; al hidratar se vuelve a filtrar con la real.
  const [now, setNow] = useState(buildTime);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [mounted, setMounted] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const visible = slides.filter((slide) => isActive(slide, now));
  const count = visible.length;
  const current = Math.min(index, Math.max(0, count - 1));

  useEffect(() => {
    setNow(Date.now());
    setMounted(true);
    setPaused(prefersReducedMotion());
  }, []);

  const goTo = useCallback((target: number) => {
    const element = rail.current;
    if (!element) return;
    element.scrollTo({
      left: target * element.clientWidth,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, []);

  useEffect(() => {
    if (paused || engaged || count < 2) return;
    const timer = window.setTimeout(() => goTo((current + 1) % count), HERO_AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [paused, engaged, count, current, goTo]);

  if (!count) return null;
  return (
    <section
      className="campaign-slider"
      aria-roledescription="carrusel"
      aria-label="Destacados"
      onPointerEnter={(event) => event.pointerType === "mouse" && setEngaged(true)}
      onPointerLeave={(event) => event.pointerType === "mouse" && setEngaged(false)}
      onTouchStart={() => setPaused(true)}
      onFocus={() => setEngaged(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setEngaged(false);
      }}
    >
      <div
        className="campaign-rail"
        ref={rail}
        onScroll={(event) => {
          const element = event.currentTarget;
          setIndex(Math.trunc(element.scrollLeft / element.clientWidth + 0.5));
        }}
      >
        {visible.map((slide, position) => {
          const Title = position === 0 ? "h1" : "h2";
          return (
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
                {/* Un solo h1 en la página: el de la primera diapositiva. Las demás usan h2. */}
                <Title>
                  {slide.title}
                  {slide.accent && (
                    <>
                      <br />
                      <span>{slide.accent}</span>
                    </>
                  )}
                </Title>
                <p>{slide.copy}</p>
                <Actions slide={slide} />
                {slide.formats && (
                  <div className="campaign-formats" aria-label="Formatos de decant">
                    <span>Explorá por tamaño</span>
                    {slide.formats.map((size) => (
                      <Link
                        prefetch={false}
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
          );
        })}
      </div>
      {count > 1 && (
        <>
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
          <div className="campaign-nav">
            <button
              type="button"
              className="button button-outline button-icon"
              aria-label={paused ? "Reanudar el avance" : "Pausar el avance"}
              onClick={() => setPaused(!paused)}
            >
              {paused ? (
                <Play size={16} aria-hidden="true" />
              ) : (
                <Pause size={16} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className="button button-outline button-icon campaign-arrow"
              aria-label="Diapositiva anterior"
              onClick={() => goTo((current - 1 + count) % count)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="button button-outline button-icon campaign-arrow"
              aria-label="Diapositiva siguiente"
              onClick={() => goTo((current + 1) % count)}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </>
      )}
    </section>
  );
}

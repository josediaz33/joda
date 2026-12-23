"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import {
  HERO_AUTOPLAY_MS,
  HERO_IMAGE_SIZE,
  hasHref,
  type ActionLink,
  type HeroSlide,
} from "@/config/home";
import { isActive } from "@/lib/home/schedule";

/** Sin JavaScript de por medio el slider es una fila con `scroll-snap`: se desliza con el dedo. */
const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function Actions({ slide }: { slide: HeroSlide }) {
  const links = [slide.primary, slide.secondary]
    .filter((link): link is ActionLink => link !== undefined)
    .filter(hasHref);
  const shown = links.length ? links : [slide.fallback].filter((l) => l !== undefined);
  return (
    <div className="hero-actions">
      {shown.filter(hasHref).map((link, index) => (
        <Link
          prefetch={false}
          key={link.label}
          href={link.href}
          className={`button ${
            index > 0
              ? "hero-button-outline"
              : slide.tone === "light"
                ? "button-gold"
                : "hero-button-pine"
          }`}
        >
          {link.label}
        </Link>
      ))}
    </div>
  );
}

export function HeroSlider({ slides, buildTime }: { slides: HeroSlide[]; buildTime: number }) {
  // El HTML estático se arma con la hora del build; al hidratar se vuelve a filtrar con la real.
  const [now, setNow] = useState(buildTime);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [mounted, setMounted] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const visible = slides.filter((slide) => isActive(slide, now));
  const count = visible.length;
  const current = Math.min(index, Math.max(0, count - 1));

  useEffect(() => {
    setNow(Date.now());
    setMounted(true);
    setPaused(prefersReducedMotion());
  }, []);

  const goTo = useCallback((target: number) => {
    const element = track.current;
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
      className="hero"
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
        className="hero-track"
        ref={track}
        onScroll={(event) => {
          const element = event.currentTarget;
          setIndex(Math.trunc(element.scrollLeft / element.clientWidth + 0.5));
        }}
      >
        {visible.map((slide, position) => (
          <div
            key={slide.id}
            className={`hero-slide hero-${slide.id} hero-tone-${slide.tone}`}
            style={{ backgroundColor: slide.surface }}
            role="group"
            aria-roledescription="diapositiva"
            aria-label={`${position + 1} de ${count}`}
            inert={mounted && position !== current}
          >
            <picture>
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
            <div className="hero-copy">
              <p className="hero-eyebrow">{slide.eyebrow}</p>
              <h2>
                {slide.title} {slide.accent && <span>{slide.accent}</span>}
              </h2>
              <p className="hero-text">{slide.copy}</p>
              {slide.formats && (
                <div className="hero-formats">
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
              <Actions slide={slide} />
            </div>
          </div>
        ))}
      </div>
      {count > 1 && (
        <>
          <div className={`hero-dots hero-tone-${visible[current]?.tone}`}>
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
          <div className="hero-controls">
            <button
              type="button"
              className="hero-pause"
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
              className="hero-arrow"
              aria-label="Diapositiva anterior"
              onClick={() => goTo((current - 1 + count) % count)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hero-arrow"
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

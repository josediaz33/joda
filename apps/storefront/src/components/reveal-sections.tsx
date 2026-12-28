"use client";
// Aparición suave de las secciones del inicio (WP-S13). Solo las que todavía no se ven al entrar:
// lo de arriba del pliegue nunca se oculta, y sin JavaScript no se oculta nada.
import { useEffect } from "react";

export function RevealSections() {
  useEffect(() => {
    if (
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const sections = [...document.querySelectorAll<HTMLElement>("#main > section")].filter(
      (section) => section.getBoundingClientRect().top > window.innerHeight,
    );
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.replace("reveal-pending", "reveal-in");
        observer.unobserve(entry.target);
      }
    });
    for (const section of sections) {
      section.classList.add("reveal-pending");
      observer.observe(section);
    }
    return () => {
      observer.disconnect();
      for (const section of sections) section.classList.remove("reveal-pending", "reveal-in");
    };
  }, []);
  return null;
}

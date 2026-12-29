"use client";
import { useLayoutEffect, useRef } from "react";

type Fallback = () => HTMLElement | null | undefined;

/**
 * Para controles que pueden desaparecer al usarlos (WP-S20): se anota el usado y, si al repintar ya
 * no está, el foco va a donde diga `fallback` en vez de caer en el documento.
 */
export function useRefocus() {
  const pending = useRef<{ control: Element; fallback: Fallback } | null>(null);
  useLayoutEffect(() => {
    const used = pending.current;
    pending.current = null;
    if (used && !used.control.isConnected) used.fallback()?.focus();
  });
  return (control: Element, fallback: Fallback) => {
    pending.current = { control, fallback };
  };
}

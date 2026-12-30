"use client";
// «Agregado a tu bolsa · Ver bolsa» (WP-S27, Mj3 y DsEstados). Un solo aviso que se va solo y espera
// con el mouse o el foco encima. No lleva `role="status"`: el agregado ya lo anuncia el de la tienda.
import { useEffect, useState } from "react";
import { CircleCheck } from "lucide-react";
import { flightDelay } from "./celebrate-add";
import { useStore } from "./store-provider";

export const TOAST_MS = 4000;

export function AddedToast() {
  const { added, openBag } = useStore();
  const [visible, setVisible] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  // Sale cuando la foto llega a la bolsa; otro agregado renueva el mismo aviso.
  useEffect(() => {
    if (!added.count) return;
    const timer = setTimeout(() => setVisible(true), flightDelay());
    return () => clearTimeout(timer);
  }, [added.count]);

  const hide = () => {
    setVisible(false);
    setHovered(false);
    setFocused(false);
  };

  useEffect(() => {
    if (!visible || hovered || focused) return;
    const timer = setTimeout(hide, TOAST_MS);
    return () => clearTimeout(timer);
  }, [visible, hovered, focused, added.count]);

  return (
    <div
      className="added-toast"
      data-visible={visible || undefined}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <CircleCheck size={20} aria-hidden="true" />
      <span className="added-toast-text">Agregado a tu bolsa</span>
      <button
        type="button"
        onClick={() => {
          // Al cerrar la bolsa, el foco vuelve al botón con el que se agregó.
          added.trigger?.focus();
          openBag();
          hide();
        }}
      >
        Ver bolsa
      </button>
    </div>
  );
}

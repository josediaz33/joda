"use client";
// Barra de compra fija de la ficha (WP-S27, Mj6): sube cuando el botón principal ya quedó arriba de la
// pantalla. Usa el formato elegido y el mismo estado que la ficha, porque se arma dentro de ella.
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import type { Product } from "@/lib/catalog/types";

/** Alto de la cabecera compacta: el botón tapado por ella ya no está a la vista. */
const HEADER_PX = 64;

export function BuyBar({
  anchor,
  product,
  format,
  price,
  action,
}: {
  /** El botón principal (o su contenedor). */
  anchor: RefObject<HTMLElement | null>;
  product: Product;
  format: string;
  price: ReactNode;
  action: ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  // El contenido se arma la primera vez que sube: sin botones repetidos ni foto de más al entrar.
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const node = anchor.current;
    if (!node || !("IntersectionObserver" in window)) return;
    // El margen de abajo cubre todo lo que sigue: solo «sale» por arriba, no por no haber llegado.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        setVisible(!entry.isIntersecting);
        if (!entry.isIntersecting) setShown(true);
      },
      { rootMargin: `-${HEADER_PX}px 0px 1000000px 0px` },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [anchor]);

  return (
    <section
      className="buy-bar"
      aria-label="Compra rápida"
      data-visible={visible || undefined}
      inert={!visible}
    >
      {shown && (
        <div className="buy-bar-inner">
          {product.image && (
            <img
              src={product.image.src}
              srcSet={product.image.srcSet}
              sizes="56px"
              alt=""
              width={product.image.width}
              height={product.image.height}
              decoding="async"
            />
          )}
          <div className="buy-bar-text">
            <strong>{product.name}</strong>
            <span>{format}</span>
          </div>
          {price}
          {action}
        </div>
      )}
    </section>
  );
}

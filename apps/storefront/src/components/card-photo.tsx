"use client";
// Foto de una tarjeta, con la transición a la ficha (WP-S13, View Transitions). El nombre de la
// transición se pone recién al tocar ESA tarjeta: el mismo producto puede estar en dos filas y dos
// elementos con el mismo nombre cancelan la animación.
import { ViewTransition, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { photoTransition, productPath } from "@/lib/catalog/queries";
import type { Product } from "@/lib/catalog/types";
import { ProductImage } from "./product-image";
import { usePhotoReveal } from "./use-photo-reveal";

export function CardPhoto({
  product,
  sizes,
  eager = false,
}: {
  product: Product;
  sizes: string;
  eager?: boolean;
}) {
  const href = productPath(product);
  const link = useRef<HTMLAnchorElement>(null);
  const [leaving, setLeaving] = useState(false);
  usePhotoReveal(link, product.image?.src, eager);

  useEffect(() => {
    // La foto y el nombre de la tarjeta llevan a la misma ficha.
    const card = link.current?.closest("article");
    if (!card) return;
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      if ((event.target as Element).closest(`a[href="${href}"]`)) setLeaving(true);
    };
    card.addEventListener("click", onClick, true);
    return () => card.removeEventListener("click", onClick, true);
  }, [href]);

  return (
    <Link
      ref={link}
      href={href}
      prefetch={false}
      className="product-image-link"
      tabIndex={-1}
      aria-hidden
    >
      <ViewTransition
        name={leaving ? photoTransition(product) : "auto"}
        share="morph"
        default="none"
      >
        <ProductImage product={product} sizes={sizes} eager={eager} />
      </ViewTransition>
    </Link>
  );
}

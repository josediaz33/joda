"use client";
import { useSearchParams } from "next/navigation";
import type { Product } from "@/lib/catalog/types";
import { Catalog } from "./catalog";

/** Lee los filtros de la URL en el cliente: la página exportada es estática. */
export function CatalogRoute({ products }: { products: Product[] }) {
  const params = useSearchParams();
  const category = params.get("categoria") ?? undefined;
  const q = params.get("q") ?? undefined;
  const familia = params.get("familia") ?? undefined;
  const volumen = params.get("volumen");
  const filtros = params.get("filtros");
  return (
    <Catalog
      key={`${category}-${q}-${familia}-${volumen}-${filtros}`}
      products={products}
      category={category}
      initialQuery={q}
      initialFamily={familia}
      initialVolume={volumen ? Number(volumen) : category === "perfumes" ? 100 : undefined}
      initialFiltersOpen={filtros === "aroma"}
    />
  );
}

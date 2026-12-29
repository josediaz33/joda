"use client";
import { useState } from "react";
import { BEST_SELLERS } from "@/config/home";
import type { Product } from "@/lib/catalog/types";
import { ProductRow } from "./product-row";

export type BestSellerTab = (typeof BEST_SELLERS.tabs)[number] & { products: Product[] };

/**
 * «Perfumes» es el frasco (sellado o tester), como la categoría del catálogo; los relojes no tienen
 * formatos y usan la vista general.
 */
const CATEGORY = { perfumes: "perfumes", decants: "decants", watches: "todos" } as const;

export function BestSellers({ tabs }: { tabs: BestSellerTab[] }) {
  const [activeId, setActiveId] = useState(tabs[0]?.id);
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  if (!active) return null;
  return (
    <section className="featured section" aria-labelledby="best-sellers-title">
      <ProductRow
        titleId="best-sellers-title"
        title={BEST_SELLERS.title}
        href={active.href}
        linkLabel="Ver todos"
        products={active.products}
        category={CATEGORY[active.id]}
        ranked
        controls={
          <fieldset className="card-formats">
            <legend className="sr-only">Categoría de los más vendidos</legend>
            {tabs.map((tab) => (
              <label
                key={tab.id}
                className={`card-format ${tab.id === active.id ? "selected" : ""}`}
              >
                <input
                  type="radio"
                  name="best-sellers"
                  checked={tab.id === active.id}
                  onChange={() => setActiveId(tab.id)}
                />
                <span>{tab.label}</span>
              </label>
            ))}
          </fieldset>
        }
      />
    </section>
  );
}

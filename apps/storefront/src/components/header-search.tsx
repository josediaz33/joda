"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, Search } from "lucide-react";

function SearchForm({ initial }: { initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  return (
    <form
      className="header-search"
      action="/catalogo"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const q = value.trim();
        // Una búsqueda de solo espacios no es una búsqueda: queda el campo limpio.
        setValue(q);
        router.push(q ? `/catalogo?q=${encodeURIComponent(q)}` : "/catalogo");
      }}
    >
      <label className="sr-only" htmlFor="site-search">
        Buscar perfumes, aromas o relojes
      </label>
      <Search size={20} aria-hidden="true" />
      <input
        id="site-search"
        name="q"
        type="search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Buscá un perfume, un aroma, un reloj…"
      />
      <button aria-label="Buscar productos" type="submit">
        <ChevronRight size={20} aria-hidden="true" />
      </button>
    </form>
  );
}

/** Con `?q=` en la URL el campo arranca con ese texto (y se actualiza al navegar). */
function SearchFromUrl() {
  const q = useSearchParams().get("q")?.trim() ?? "";
  return <SearchForm key={q} initial={q} />;
}

/** `useSearchParams` exige un Suspense en el export estático: el fallback es el campo vacío. */
export function HeaderSearch() {
  return (
    <Suspense fallback={<SearchForm initial="" />}>
      <SearchFromUrl />
    </Suspense>
  );
}

"use client";
import { Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, Search } from "lucide-react";
import { DEFAULT_FILTERS, filterCatalog } from "@/lib/catalog/filters";
import { productPath } from "@/lib/catalog/queries";
import { withOffer } from "@/lib/campaign/offers";
import { loadSearch, type SearchData } from "@/lib/search/load";
import { useOffers } from "./offers-provider";
import { useCascade } from "./use-cascade";
import { useModalSearch, useSmallScreen } from "./use-modal-search";
import {
  SearchResults,
  SearchSkeleton,
  type SearchGroup,
  type SearchOption,
} from "./search-results";

const MAX_RESULTS = 8;
/** Si el índice llega antes, no hay siluetas: un destello molesta más que la espera. */
export const SKELETON_DELAY = 250;

const catalogSearch = (query: string) =>
  query ? `/catalogo?q=${encodeURIComponent(query)}` : "/catalogo";

/** Clic que abre en otra pestaña o ventana: el panel se queda como está. */
const isModified = (event: React.MouseEvent) =>
  event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

function SearchForm({ initial }: { initial: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [data, setData] = useState<SearchData | null>(null);
  const [failed, setFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  const { offers, active: campaign, hasCombos, navLabel } = useOffers();
  const listId = `${useId()}search`;
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const small = useSmallScreen();
  const modal = open && small;
  const takeEntry = useModalSearch(modal, box);

  const query = value.trim();
  const found = useMemo(() => (data && query ? data.search(query) : []), [data, query]);
  // Lo que mostraría la página del catálogo con el mismo texto (coincidencia literal).
  const inCatalog = useMemo(
    () => (data && query ? filterCatalog(data.products, { ...DEFAULT_FILTERS, query }).length : 0),
    [data, query],
  );

  const productOption = (product: SearchData["products"][number]): SearchOption => ({
    href: productPath(product),
    product: withOffer(product, offers),
  });
  const groups: SearchGroup[] = [];
  if (data && !query) {
    if (data.suggested.length) {
      groups.push({ label: "Los más pedidos", options: data.suggested.map(productOption) });
    }
    groups.push({
      label: "Explorar",
      options: [
        { label: "Perfumes", href: "/catalogo?categoria=perfumes" },
        { label: "Decants", href: "/catalogo?categoria=decants" },
        { label: "Relojes", href: "/catalogo?categoria=relojes" },
        ...(hasCombos ? [{ label: "Combos", href: "/#combos" }] : []),
        ...(campaign ? [{ label: navLabel, href: "/#ofertas" }] : []),
      ],
    });
  } else if (data) {
    if (found.length) {
      groups.push({
        label: "Productos",
        untitled: true,
        options: found.slice(0, MAX_RESULTS).map(productOption),
      });
    }
    groups.push({
      label: "Catálogo",
      untitled: true,
      options: [
        inCatalog
          ? {
              label: `Ver ${inCatalog === 1 ? "el resultado" : `los ${inCatalog} resultados`} en el catálogo`,
              href: catalogSearch(query),
              button: true,
            }
          : { label: "Ver todo el catálogo", href: "/catalogo", button: true },
      ],
    });
  }
  const options = groups.flatMap((group) => group.options);
  const loading = open && !data && !failed;
  useCascade(panel, open, data ? (query ? (found.length ? "results" : "") : "suggested") : "");

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), SKELETON_DELAY);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [loading]);

  function show() {
    setOpen(true);
    if (data) return;
    setFailed(false);
    loadSearch().then(setData, () => setFailed(true));
  }
  function close() {
    setOpen(false);
    setActive(-1);
  }
  function leave() {
    close();
    (document.activeElement as HTMLElement | null)?.blur();
  }
  const isHere = (href: string) =>
    href === window.location.pathname + window.location.search + window.location.hash;
  function go(href: string) {
    // Ya se está ahí: alcanza con cerrar (y deshacer la entrada del buscador).
    if (modal && isHere(href)) return leave();
    const replace = takeEntry();
    leave();
    if (replace) router.replace(href);
    else router.push(href);
  }
  function choose(event: React.MouseEvent<HTMLAnchorElement>) {
    if (isModified(event)) return;
    if (modal && isHere(event.currentTarget.getAttribute("href") ?? "")) event.preventDefault();
    else takeEntry();
    leave();
  }

  // Atrás/adelante con el panel abierto: la página cambió por debajo.
  useEffect(() => {
    window.addEventListener("popstate", close);
    return () => window.removeEventListener("popstate", close);
  }, []);

  useEffect(() => {
    if (active >= 0) {
      document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: "nearest" });
    }
  }, [active, listId]);

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show();
      if (!options.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) =>
        current < 0 && step < 0
          ? options.length - 1
          : (current + step + options.length) % options.length,
      );
    } else if (event.key === "Enter" && open && options[active]) {
      event.preventDefault();
      go(options[active].href);
    } else if (event.key === "Escape") {
      // El primer Escape cierra la lista; el segundo limpia el campo.
      event.preventDefault();
      if (open) close();
      else setValue("");
    } else if (event.key === "Tab" && !modal) {
      close();
    }
  }

  const count = found.length === 1 ? "1 resultado" : `${found.length} resultados`;
  const status = !open
    ? ""
    : failed
      ? "No pudimos cargar las sugerencias. Presioná Enter para buscar en el catálogo."
      : !data
        ? "Cargando…"
        : query && !found.length
          ? `No encontramos «${query}». Probá con otra palabra.`
          : "";

  return (
    <div
      ref={box}
      className={`search-box ${open ? "is-open" : ""}`}
      onBlur={(event) => {
        // A pantalla completa no: «Listo» en iOS o un toque en un hueco quitan el foco.
        if (!small && !event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        // Escape desde «Cancelar» o el botón de buscar; en el campo ya lo atendió `onKeyDown`.
        if (modal && event.key === "Escape" && !event.defaultPrevented) leave();
      }}
    >
      {/* En iOS tocar algo no interactivo no quita el foco: el velo cierra por su cuenta. Sin el
          `preventDefault` se iría antes del clic y el toque caería en lo de abajo. */}
      {open && (
        <div
          className="search-scrim"
          aria-hidden="true"
          onMouseDown={(event) => event.preventDefault()}
          onClick={leave}
        />
      )}
      <div
        className="search-surface"
        role={modal ? "dialog" : undefined}
        aria-modal={modal || undefined}
        aria-label={modal ? "Buscador" : undefined}
      >
        <form
          className="header-search"
          action="/catalogo"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            // Una búsqueda de solo espacios no es una búsqueda: queda el campo limpio.
            setValue(query);
            // Con un error de tipeo el catálogo quedaría vacío: se abre el primer resultado.
            go(found[0] && !inCatalog ? productPath(found[0]) : catalogSearch(query));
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
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setActive(-1);
              if (!open) show();
            }}
            onFocus={show}
            onClick={() => {
              if (!open) show();
            }}
            onKeyDown={onKeyDown}
            placeholder="Buscar perfume o reloj…"
          />
          {/* En iOS tocar un botón no le da el foco: sin esto el campo lo pierde antes del envío. */}
          <button
            aria-label="Buscar productos"
            type="submit"
            onMouseDown={(event) => event.preventDefault()}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </form>
        <button type="button" className="text-link search-cancel" onClick={leave}>
          Cancelar
        </button>
        {/* Fuera del panel: una región viva que nace oculta no siempre se anuncia. */}
        <span className="sr-only" role="status">
          {status || (open && query ? count : "")}
        </span>
        {/* Sin `preventDefault` en mousedown, tocar un resultado desenfoca el campo y lo cierra antes. */}
        <div
          ref={panel}
          className="search-panel"
          hidden={!open || (loading && !slow)}
          onMouseDown={(event) => event.preventDefault()}
        >
          {loading && slow && <SearchSkeleton titled={!query} />}
          {status && !loading && (
            <p className="search-status" aria-hidden="true">
              {status}
            </p>
          )}
          <SearchResults
            listId={listId}
            groups={open ? groups : []}
            query={query}
            active={active}
            replace={modal}
            onChoose={choose}
          />
        </div>
      </div>
    </div>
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

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { perfume, sampleCatalog, variant } from "@/lib/catalog/fixtures";
import type { Product } from "@/lib/catalog/types";
import { CatalogBrowser } from "./catalog-browser";
import { StoreProvider } from "./store-provider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const show = (url: string, products: Product[] = sampleCatalog()) => {
  window.history.replaceState(null, "", url);
  return render(
    <StoreProvider>
      <CatalogBrowser products={products} />
    </StoreProvider>,
  );
};

const column = () => within(screen.getByRole("region", { name: "Filtros" }));
const group = (name: string) => within(column().getByRole("group", { name }));
const titles = () =>
  column()
    .getAllByRole("heading", { level: 3 })
    .map((heading) => heading.textContent);
const count = () => document.querySelector(".result-count")?.textContent;

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", async () => Response.json({ products: [] }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("WP-S20 · filtros a un clic", () => {
  it("ordena los grupos: género, tipo, tamaño, precio, familia y marca", () => {
    show("/catalogo");
    expect(titles()).toEqual(["Género", "Tipo", "Tamaño", "Precio", "Familia olfativa", "Marca"]);
  });

  it("un clic aplica la opción y otro la quita, con la URL y la cantidad de siempre", () => {
    show("/catalogo");
    const masculino = () => group("Género").getByRole("button", { name: "Masculino 2" });
    expect(masculino().getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(masculino());
    expect(window.location.search).toBe("?genero=masculino");
    expect(masculino().getAttribute("aria-pressed")).toBe("true");
    expect(count()).toBe("2 productos");

    fireEvent.click(masculino());
    expect(window.location.search).toBe("");
    expect(count()).toBe("6 productos");
  });

  it("el tamaño también se aplica y se quita", () => {
    show("/catalogo?categoria=decants");
    const three = () => group("Tamaño").getByRole("button", { name: "3 ml 1" });
    fireEvent.click(three());
    expect(window.location.search).toBe("?categoria=decants&volumen=3");
    fireEvent.click(three());
    expect(window.location.search).toBe("?categoria=decants");
  });

  it("«Limpiar todo» quita búsqueda y filtros, y deja la categoría", () => {
    show("/catalogo?categoria=decants&q=sauvage&genero=masculino");
    fireEvent.click(screen.getByRole("link", { name: "Limpiar todo" }));
    expect(window.location.search).toBe("?categoria=decants");
  });

  it("en Relojes no muestra género, tipo, tamaño, familia ni accesos rápidos", () => {
    show("/catalogo?categoria=relojes");
    expect(titles()).toEqual(["Precio", "Marca"]);
    expect(screen.queryByRole("group", { name: "Accesos rápidos" })).toBeNull();
  });

  const brands = ["Aa", "Bb", "Cc", "Dd", "Ee", "Ff", "Gg", "Hh", "Ii", "Zeta"].map((brand) =>
    perfume(brand.toLowerCase(), {
      brand,
      variants: [variant(brand.toLowerCase(), "sealed", 100, 100000)],
    }),
  );
  const marcas = () =>
    group("Marca")
      .getAllByRole("button", { pressed: false })
      .map((button) => button.textContent)
      .filter((label) => label !== "Ver más" && label !== "Ver menos");

  it("muestra 8 marcas, «Ver más» las completa y el campo las busca", () => {
    show("/catalogo", brands);
    expect(marcas()).toHaveLength(8);

    fireEvent.click(group("Marca").getByRole("button", { name: "Ver más" }));
    expect(marcas()).toHaveLength(10);

    fireEvent.change(group("Marca").getByRole("searchbox", { name: "Buscar marca" }), {
      target: { value: "zet" },
    });
    expect(marcas()).toEqual(["Zeta 1"]);
  });

  it("los accesos rápidos van en el orden pedido y aplican el filtro", () => {
    show("/catalogo");
    const quick = within(screen.getByRole("group", { name: "Accesos rápidos" }));
    expect(quick.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Masculino 2",
      "Unisex 1",
      "Árabe 2",
      "Diseñador 1",
      "3 ml 1",
      "5 ml 3",
      "10 ml 2",
    ]);
    fireEvent.click(quick.getByRole("button", { name: "Árabe 2" }));
    expect(window.location.search).toBe("?tipo=arabe");
  });

  it("«Más filtros» abre un diálogo cuyo botón dice cuántos productos se van a ver", () => {
    show("/catalogo");
    fireEvent.click(screen.getByRole("button", { name: "Más filtros" }));
    const sheet = within(screen.getByRole("dialog", { name: "Filtros" }));
    expect(sheet.getByRole("button", { name: "Ver 6 productos" })).toBeTruthy();

    fireEvent.click(sheet.getByRole("button", { name: "Unisex 1" }));
    fireEvent.click(sheet.getByRole("button", { name: "Ver 1 producto" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.location.search).toBe("?genero=unisex");
  });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
const box = (name: string, option: string) =>
  group(name).getByRole("checkbox", { name: option }) as HTMLInputElement;
/** Abre un grupo plegado. */
const unfold = (name: string) =>
  fireEvent.click(group(name).getByRole("button", { name, expanded: false }));
const group = (name: string) => within(column().getByRole("group", { name }));
const titles = () =>
  column()
    .getAllByRole("heading", { level: 3 })
    .map((heading) => heading.textContent);
const count = () => document.querySelector(".result-count")?.textContent;

beforeEach(() => {
  window.localStorage.clear();
  document.head.querySelectorAll("meta[name=robots]").forEach((meta) => meta.remove());
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", async () => Response.json({ products: [] }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("WP-S20 · filtros a un clic", () => {
  it("ordena los grupos: género, tipo, tamaño, precio, marca y familia", () => {
    show("/catalogo");
    expect(titles()).toEqual(["Género", "Tipo", "Tamaño", "Precio", "Marca", "Familia olfativa"]);
  });

  it("un clic aplica la opción y otro la quita, con la URL y la cantidad de siempre", () => {
    show("/catalogo");
    const masculino = () => box("Género", "Masculino 2");
    expect(masculino().checked).toBe(false);

    fireEvent.click(masculino());
    expect(window.location.search).toBe("?genero=masculino");
    expect(masculino().checked).toBe(true);
    expect(count()).toBe("2 productos");

    fireEvent.click(masculino());
    expect(window.location.search).toBe("");
    expect(count()).toBe("6 productos");
  });

  it("el tamaño también se aplica y se quita", () => {
    show("/catalogo?categoria=decants");
    unfold("Tamaño");
    fireEvent.click(box("Tamaño", "3 ml 1"));
    expect(window.location.search).toBe("?categoria=decants&volumen=3");
    fireEvent.click(box("Tamaño", "3 ml 1"));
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
      .getAllByRole("checkbox")
      .map((input) => input.closest("label")?.textContent);

  it("muestra 8 marcas, «Ver más» las completa y el campo las busca", () => {
    show("/catalogo", brands);
    unfold("Marca");
    expect(marcas()).toHaveLength(8);

    fireEvent.click(group("Marca").getByRole("button", { name: "Ver más" }));
    expect(marcas()).toHaveLength(10);

    fireEvent.change(group("Marca").getByRole("searchbox", { name: "Buscar marca" }), {
      target: { value: "zet" },
    });
    expect(marcas()).toEqual(["Zeta 1"]);
  });

  it("el texto de «Buscar marca» no sobrevive al cambio de categoría", () => {
    show("/catalogo", [...brands, ...sampleCatalog()]);
    unfold("Marca");
    fireEvent.change(group("Marca").getByRole("searchbox", { name: "Buscar marca" }), {
      target: { value: "zet" },
    });
    fireEvent.click(screen.getByRole("link", { name: "Relojes" }));
    expect(marcas()).toEqual(["Casio 2"]);
  });

  it("si la marca quitada sale de la lista, el foco queda en el botón del grupo", () => {
    show("/catalogo?marca=zeta", brands);
    const zeta = box("Marca", "Zeta 1");
    zeta.focus();
    fireEvent.click(zeta);
    expect(document.activeElement).toBe(column().getByRole("button", { name: "Marca" }));
  });

  it("al quitar una etiqueta el foco pasa a la siguiente y, sin etiquetas, a la cantidad", () => {
    show("/catalogo?genero=masculino&tipo=arabe");
    const chip = (name: string) => screen.getByRole("button", { name: `Quitar filtro ${name}` });
    fireEvent.click(chip("Género: Masculino"));
    expect(document.activeElement).toBe(chip("Tipo: Árabe"));
    fireEvent.click(chip("Tipo: Árabe"));
    expect(document.activeElement).toBe(document.querySelector(".result-count"));
  });

  it("«Limpiar todo» deja el foco en la cantidad, no en el documento", () => {
    show("/catalogo?genero=masculino");
    fireEvent.click(screen.getByRole("link", { name: "Limpiar todo" }));
    expect(document.activeElement).toBe(document.querySelector(".result-count"));
  });

  it("los accesos rápidos van en el orden pedido y aplican el filtro", () => {
    show("/catalogo");
    const quick = within(screen.getByRole("group", { name: "Accesos rápidos" }));
    expect(quick.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Masculino",
      "Unisex",
      "Árabe",
      "Diseñador",
      "3 ml",
      "5 ml",
      "10 ml",
    ]);
    fireEvent.click(quick.getByRole("button", { name: "Árabe" }));
    expect(window.location.search).toBe("?tipo=arabe");
  });

  it("«Filtros» abre un diálogo cuyo botón dice cuántos productos se van a ver", () => {
    show("/catalogo");
    fireEvent.click(screen.getByRole("button", { name: "Filtros" }));
    const sheet = within(screen.getByRole("dialog", { name: "Filtros" }));
    expect(sheet.getByRole("button", { name: "Ver 6 productos" })).toBeTruthy();

    fireEvent.click(sheet.getByRole("checkbox", { name: "Unisex 1" }));
    fireEvent.click(sheet.getByRole("button", { name: "Ver 1 producto" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.location.search).toBe("?genero=unisex");
  });
});

describe("WP-S29 · selección múltiple en la interfaz", () => {
  it("dos valores del mismo grupo suman y cada uno tiene su etiqueta", () => {
    show("/catalogo");
    fireEvent.click(box("Género", "Masculino 2"));
    fireEvent.click(box("Género", "Unisex 1"));
    expect(window.location.search).toBe("?genero=masculino&genero=unisex");
    expect(count()).toBe("3 productos");

    fireEvent.click(screen.getByRole("button", { name: "Quitar filtro Género: Masculino" }));
    expect(window.location.search).toBe("?genero=unisex");
    expect(box("Género", "Masculino 2").checked).toBe(false);
  });

  it("el precio es de un solo valor, y el marcado se quita con otro clic", () => {
    show("/catalogo");
    const price = (name: RegExp) =>
      group("Precio").getByRole("radio", { name }) as HTMLInputElement;
    fireEvent.click(price(/^Hasta Gs. 50\.000/));
    fireEvent.click(price(/^Más de Gs. 500\.000/));
    expect(window.location.search).toBe("?precio=mas-500");
    fireEvent.click(price(/^Más de Gs. 500\.000/));
    expect(window.location.search).toBe("");
  });

  it("el precio marcado también se quita con la barra espaciadora", () => {
    show("/catalogo?precio=hasta-50");
    const price = group("Precio").getByRole("radio", { name: /^Hasta/ }) as HTMLInputElement;
    fireEvent.keyUp(price, { key: " " });
    expect(window.location.search).toBe("");
    expect(price.checked).toBe(false);
  });

  it("recargada con el panel abierto, deshace su entrada y conserva la URL", async () => {
    window.history.replaceState(null, "", "/catalogo");
    window.history.pushState({ jodaFilters: true }, "", "/catalogo?genero=unisex");
    render(
      <StoreProvider>
        <CatalogBrowser products={sampleCatalog()} />
      </StoreProvider>,
    );
    await waitFor(() => expect(window.history.state?.jodaFilters).toBeUndefined());
    await waitFor(() => expect(window.history.scrollRestoration).toBe("auto"));
    expect(window.location.search).toBe("?genero=unisex");
  });

  it("los grupos se pliegan, y uno con algo elegido por la URL se abre solo", () => {
    show("/catalogo?marca=dior");
    const toggle = (name: string) => group(name).getByRole("button", { name });
    expect(toggle("Marca").getAttribute("aria-expanded")).toBe("true");
    expect(toggle("Familia olfativa").getAttribute("aria-expanded")).toBe("false");
    expect(toggle("Género").getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle("Género"));
    expect(group("Género").queryByRole("checkbox")).toBeNull();
  });

  it("sin campaña no hay «Solo ofertas», y una URL con «ofertas=1» muestra todo", () => {
    show("/catalogo?ofertas=1");
    expect(screen.queryByRole("switch")).toBeNull();
    expect(count()).toBe("6 productos");
  });

  it("marca como no indexable la vista con dos facetas, y lo quita al volver a una", () => {
    const robots = () => document.querySelector("meta[name=robots]")?.getAttribute("content");
    show("/catalogo?genero=masculino");
    expect(robots()).toBeUndefined();
    fireEvent.click(box("Género", "Unisex 1"));
    expect(robots()).toBe("noindex, follow");
    fireEvent.click(box("Género", "Unisex 1"));
    expect(robots()).toBeUndefined();
  });

  const sheet = () => screen.queryByRole("dialog", { name: "Filtros" });
  const openSheet = () => fireEvent.click(screen.getByRole("button", { name: /^Filtros/ }));
  const marked = () => window.history.state?.jodaFilters === true;

  it("«atrás» cierra el panel y conserva lo elegido", async () => {
    show("/catalogo");
    openSheet();
    expect(marked()).toBe(true);
    fireEvent.click(within(sheet()!).getByRole("checkbox", { name: "Unisex 1" }));
    expect(marked()).toBe(true);

    act(() => window.history.back());
    await waitFor(() => expect(sheet()).toBeNull());
    expect(window.location.search).toBe("?genero=unisex");
    expect(marked()).toBe(false);
  });

  it.each([
    ["Escape", () => fireEvent.keyDown(sheet()!, { key: "Escape" })],
    ["la X", () => fireEvent.click(screen.getByRole("button", { name: "Cerrar filtros" }))],
  ])("cerrar con %s deshace su entrada de historial", async (_name, close) => {
    show("/catalogo");
    openSheet();
    fireEvent.click(within(sheet()!).getByRole("checkbox", { name: "Unisex 1" }));
    close();
    expect(sheet()).toBeNull();
    await waitFor(() => expect(marked()).toBe(false));
    expect(window.location.search).toBe("?genero=unisex");
  });

  it("«Limpiar» del panel quita todo sin cerrarlo", () => {
    show("/catalogo?genero=masculino&tipo=arabe");
    openSheet();
    fireEvent.click(within(sheet()!).getByRole("button", { name: "Limpiar" }));
    expect(window.location.search).toBe("");
    expect(sheet()).not.toBeNull();
  });
});

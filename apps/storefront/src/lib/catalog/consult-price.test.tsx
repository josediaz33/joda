// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PerfumePurchase } from "@/components/purchase-panel";
import { StoreProvider } from "@/components/store-provider";
import { buildCatalogIndex } from "@/lib/cart/catalog-index";
import { offerMap, resolveOffers, withOffer } from "@/lib/campaign/offers";
import { buildSearchIndex, parseSearchIndex } from "@/lib/search/index-data";
import { productDescription, productJsonLd } from "@/lib/seo/product";
import { catalogFacets, DEFAULT_FILTERS, filterCatalog } from "./filters";
import { perfume, variant } from "./fixtures";
import { startingPrice } from "./queries";
import type { Perfume, Variant } from "./types";

const consultVariant = (slug: string): Variant => ({
  id: `${slug}-decant`,
  format: "decant",
  label: "Decant",
  volumeMl: 0,
  pricePyg: null,
  pricePerMlPyg: null,
  availability: "consult",
});

const onlyConsult = perfume("sin-precio", {
  name: "Eros Flame",
  brand: "Versace",
  variants: [consultVariant("sin-precio")],
});
const cheap = perfume("barato", { variants: [variant("barato", "decant", 3, 20000)] });
const dear = perfume("caro", { variants: [variant("caro", "sealed", 100, 600000)] });
const mixed = perfume("mixto", {
  variants: [consultVariant("mixto"), variant("mixto", "sealed", 100, 205000)],
});
const products = [onlyConsult, cheap, dear, mixed];
const slugs = (filters: Parameters<typeof filterCatalog>[1]) =>
  filterCatalog(products, filters).map((entry) => entry.product.slug);

afterEach(cleanup);

describe("WP-S22 · un «Consultar precio» no entra al orden ni al filtro por precio", () => {
  it("queda al final al ordenar, de menor y de mayor", () => {
    expect(slugs({ ...DEFAULT_FILTERS, sort: "menor" })).toEqual([
      "barato",
      "mixto",
      "caro",
      "sin-precio",
    ]);
    expect(slugs({ ...DEFAULT_FILTERS, sort: "mayor" })).toEqual([
      "caro",
      "mixto",
      "barato",
      "sin-precio",
    ]);
  });

  it("no cumple ningún rango de precio y sigue saliendo sin filtro", () => {
    expect(slugs({ ...DEFAULT_FILTERS, price: "hasta-50" })).toEqual(["barato"]);
    expect(slugs({ ...DEFAULT_FILTERS, category: "decants" })).toEqual([
      "sin-precio",
      "barato",
      "mixto",
    ]);
  });

  it("no suma un «0 ml» a los tamaños", () => {
    const sizes = catalogFacets(products, DEFAULT_FILTERS).volumes.map((option) => option.key);
    expect(sizes).toEqual(["3", "100"]);
  });

  it("el precio «desde» es el de un formato con precio, o ninguno", () => {
    expect(startingPrice(mixed)).toBe("205000");
    expect(startingPrice(onlyConsult)).toBeNull();
  });
});

describe("WP-S22 · un «Consultar precio» no lleva precio en bolsa, JSON-LD ni ofertas", () => {
  it("no figura en el índice de la bolsa", () => {
    expect(buildCatalogIndex(products).map((item) => item.id)).toEqual([
      "barato-decant-3",
      "caro-sealed-100",
      "mixto-sealed-100",
    ]);
  });

  it("el JSON-LD no trae `offers` si ningún formato tiene precio", () => {
    const data = productJsonLd(onlyConsult);
    expect(data).not.toHaveProperty("offers");
    expect(productDescription(onlyConsult)).toContain("Consultá el precio por WhatsApp.");
  });

  it("el JSON-LD de una ficha mixta solo ofrece el formato con precio", () => {
    const offers = productJsonLd(mixed).offers as { sku: string }[];
    expect(offers.map((offer) => offer.sku)).toEqual(["mixto-sealed-100"]);
  });

  it("una oferta no le pone precio", () => {
    const { applied, skipped } = resolveOffers(
      [onlyConsult],
      [
        {
          key: "x",
          name: "x",
          beforePyg: "50000",
          offerPyg: "40000",
          photo: null,
          target: { slug: "sin-precio", format: "decant", volumeMl: 0 },
        },
      ],
    );
    expect(applied).toEqual([]);
    expect(skipped.map((entry) => entry.reason)).toEqual(["sin-formato"]);
    expect(withOffer(onlyConsult, offerMap(applied))).toBe(onlyConsult);
  });

  it("sale en el buscador aunque no tenga precio", () => {
    const index = buildSearchIndex(products, { perfumes: [], decants: [], watches: [] });
    const parsed = parseSearchIndex(JSON.parse(JSON.stringify(index)));
    expect(parsed?.products.map((product) => product.slug)).toContain("sin-precio");
  });
});

describe("WP-S22 · la ficha de un decant sin precio consulta por WhatsApp", () => {
  async function renderPurchase(product: Perfume) {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {} })),
    );
    render(
      <StoreProvider whatsapp="595981000000">
        <PerfumePurchase product={product} />
      </StoreProvider>,
    );
    await act(async () => {});
  }

  it("dice «Consultar precio», abre WhatsApp con el nombre y no ofrece la bolsa", async () => {
    await renderPurchase(onlyConsult);
    const link = screen.getByRole("link", { name: /Consultar precio/ });
    expect(link.getAttribute("href")).toBe(
      "https://wa.me/595981000000?text=Hola%2C%20quiero%20consultar%20el%20precio%20del%20decant%20de%20Eros%20Flame%20(Versace).",
    );
    expect(screen.queryByRole("button", { name: /Agregar a la bolsa/ })).toBeNull();
  });
});

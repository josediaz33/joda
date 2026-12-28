import { describe, expect, it } from "vitest";
import { perfume, variant, watch } from "../catalog/fixtures";
import type { CatalogSource } from "../catalog/source";
import { noIndexMetadata, pageMetadata, productMetadata } from "./metadata";
import { sitemapPaths } from "./paths";
import { ogImage, productDescription, productJsonLd, publicText, serializeJsonLd } from "./product";
import { DEFAULT_SITE_URL, absoluteUrl, parseSiteUrl, siteUrl } from "./site";

const SITE = { SITE_URL: "https://joda.example" };

const photo = {
  src: "/catalog-img/khamrah-480.webp",
  srcSet:
    "/catalog-img/khamrah-240.webp 240w, /catalog-img/khamrah-480.webp 480w, /catalog-img/khamrah-800.webp 800w",
  width: 480,
  height: 600,
};

const khamrah = perfume("khamrah", {
  name: "Khamrah",
  brand: "Lattafa",
  family: "Eau de Parfum · Gourmand",
  description: "Eau de Parfum de familia gourmand.",
  image: photo,
  variants: [
    variant("khamrah", "decant", 5, 40000, "available"),
    variant("khamrah", "decant", 10, 70000, "low"),
    variant("khamrah", "sealed", 100, 280000, "consult"),
  ],
});

describe("WP-S05 · dirección pública del sitio (ADR-027)", () => {
  it("normaliza un origen y descarta lo que no lo es", () => {
    expect(parseSiteUrl("https://joda.com.py/")).toBe("https://joda.com.py");
    expect(parseSiteUrl("https://joda.com.py/tienda")).toBeNull();
    expect(parseSiteUrl("ftp://joda.com.py")).toBeNull();
    expect(parseSiteUrl("")).toBeNull();
    expect(parseSiteUrl(undefined)).toBeNull();
  });

  it("sin SITE_URL usa la dirección de relleno que no resuelve (.invalid)", () => {
    expect(siteUrl({})).toBe(DEFAULT_SITE_URL);
    expect(DEFAULT_SITE_URL).toBe("https://sitio-sin-configurar.invalid");
  });

  it("arma URL absolutas desde SITE_URL", () => {
    expect(absoluteUrl("/catalogo", SITE)).toBe("https://joda.example/catalogo");
    expect(absoluteUrl("catalogo", SITE)).toBe("https://joda.example/catalogo");
  });
});

describe("WP-S05 · JSON-LD Product/Offer de la ficha (honesto, nunca costos ni stock)", () => {
  const ld = productJsonLd(khamrah) as Record<string, unknown>;
  const offers = ld.offers as Record<string, unknown>[];

  it("describe el producto con su marca y su foto absoluta", () => {
    expect(ld["@type"]).toBe("Product");
    expect(ld.name).toBe("Khamrah");
    expect(ld.brand).toEqual({ "@type": "Brand", name: "Lattafa" });
    expect(ld.sku).toBe("khamrah");
    expect(ld.image).toEqual([`${DEFAULT_SITE_URL}/catalog-img/khamrah-800.webp`]);
  });

  it("una oferta por formato, con el precio en guaraníes como string entero", () => {
    expect(offers.map((offer) => [offer.sku, offer.price, offer.priceCurrency])).toEqual([
      ["khamrah-decant-5", "40000", "PYG"],
      ["khamrah-decant-10", "70000", "PYG"],
      ["khamrah-sealed-100", "280000", "PYG"],
    ]);
  });

  it("mapea Disponible a InStock y Últimas unidades a LimitedAvailability", () => {
    expect(offers[0]?.availability).toBe("https://schema.org/InStock");
    expect(offers[1]?.availability).toBe("https://schema.org/LimitedAvailability");
  });

  it("«Consultar disponibilidad» no afirma agotado ni preventa: la oferta sale sin availability", () => {
    expect(offers[2]).not.toHaveProperty("availability");
    expect(offers[2]?.price).toBe("280000");
  });

  it("un reloj sale con una sola oferta", () => {
    const reloj = productJsonLd(watch("casio-mtp", { name: "MTP-1183", pricePyg: "250000" }));
    expect(reloj.offers).toEqual({
      "@type": "Offer",
      url: `${DEFAULT_SITE_URL}/relojes/casio-mtp`,
      sku: "casio-mtp",
      price: "250000",
      priceCurrency: "PYG",
      availability: "https://schema.org/InStock",
    });
  });

  it("no contiene ninguna clave de costos, proveedor ni stock", () => {
    const json = JSON.stringify(ld);
    expect(json).not.toMatch(
      /"[A-Za-z]*(cost|supplier|proveedor|stock|inventory|quantity)[A-Za-z]*":/i,
    );
  });

  it("escapa «<» para que un texto no cierre la etiqueta script", () => {
    expect(serializeJsonLd({ name: "</script><b>" })).toBe('{"name":"\\u003c/script>\\u003cb>"}');
  });
});

describe("WP-S05 · descripción e imagen Open Graph de la ficha", () => {
  it("la descripción es factual: lo que dice el producto, el precio desde y los formatos", () => {
    expect(productDescription(khamrah)).toBe(
      "Khamrah de Lattafa. Eau de Parfum de familia gourmand. Desde Gs. 40.000. Formatos: decants, frasco sellado.",
    );
  });

  it("sin descripción propia usa la familia olfativa", () => {
    const sinTexto = perfume("x", {
      name: "X",
      brand: "Marca",
      description: "",
      variants: [variant("x", "sealed", 100, 150000)],
    });
    expect(productDescription(sinTexto)).toBe(
      "X de Marca. Eau de Parfum · Floral. Desde Gs. 150.000. Formatos: frasco sellado.",
    );
  });

  it("corta una descripción larga en 160 caracteres sin partir palabras", () => {
    const largo = perfume("l", {
      name: "L",
      brand: "M",
      description: "palabra ".repeat(40).trim(),
      variants: [variant("l", "decant", 5, 30000)],
    });
    const text = productDescription(largo);
    expect(text.length).toBeLessThanOrEqual(160);
    expect(text.endsWith("…")).toBe(true);
  });

  it("usa la variante más grande de la foto con su alto proporcional", () => {
    expect(ogImage(khamrah)).toEqual({
      url: `${DEFAULT_SITE_URL}/catalog-img/khamrah-800.webp`,
      width: 800,
      height: 1000,
      alt: "khamrah",
    });
  });

  it("sin foto usa la imagen de marca", () => {
    const sinFoto = perfume("sf", { image: null, variants: [variant("sf", "decant", 5, 30000)] });
    expect(ogImage(sinFoto)).toEqual({
      url: `${DEFAULT_SITE_URL}/assets/joda-logo.png`,
      width: 256,
      height: 256,
      alt: "JODA Parfums",
    });
  });

  it("un marcador de negocio pendiente en un texto público corta el build", () => {
    expect(() => publicText("Escribinos al [COMPLETAR: José]")).toThrowError(/marcador/);
    expect(() => publicText("[ completar : x]")).toThrowError(/marcador/);
    expect(publicText("Texto normal")).toBe("Texto normal");
  });

  it("un producto cuyo nombre trae un marcador no llega a la descripción", () => {
    const malo = perfume("m", {
      name: "[COMPLETAR: José]",
      variants: [variant("m", "decant", 5, 30000)],
    });
    expect(() => productDescription(malo)).toThrowError(/marcador/);
  });
});

describe("WP-S05 · metadata por página, Open Graph y robots", () => {
  const page = pageMetadata({
    title: "Catálogo | JODA Parfums",
    description: "Perfumes y relojes.",
    path: "/catalogo",
  });

  it("declara canónica relativa a SITE_URL, locale es_PY y tarjeta grande de Twitter", () => {
    expect(page.alternates?.canonical).toBe("/catalogo");
    expect(page.openGraph).toMatchObject({ locale: "es_PY", url: "/catalogo", type: "website" });
    expect(page.twitter).toMatchObject({ card: "summary_large_image" });
  });

  it("sin imagen propia usa la imagen de marca", () => {
    expect(page.openGraph?.images).toEqual([
      { url: "/assets/joda-logo.png", width: 256, height: 256, alt: "JODA Parfums" },
    ]);
  });

  it("las páginas del pedido no se indexan", () => {
    expect(noIndexMetadata("Finalizar pedido | JODA Parfums", "Datos.").robots).toEqual({
      index: false,
      follow: false,
    });
  });

  it("la ficha de un producto trae su título, canónica y foto; un slug inexistente no se indexa", async () => {
    const source: CatalogSource = {
      listProducts: async () => [khamrah],
      listBestSellers: async () => ({ perfumes: [], decants: [], watches: [] }),
    };
    const found = await productMetadata("perfume", "khamrah", source);
    expect(found.title).toBe("Khamrah de Lattafa | JODA Parfums");
    expect(found.alternates?.canonical).toBe("/perfumes/khamrah");
    const filler = await productMetadata("perfume", "catalogo-vacio", source);
    expect(filler.robots).toEqual({ index: false, follow: false });
    expect(filler.alternates).toBeUndefined();
  });
});

describe("WP-S05 · el sitemap solo lista páginas indexables", () => {
  it("las fijas más una ficha por producto, sin /pedido ni la ruta de relleno", () => {
    const paths = sitemapPaths([khamrah, watch("casio-mtp")]);
    expect(paths).toEqual([
      "/",
      "/catalogo",
      "/como-funcionan-los-decants",
      "/envios-y-pagos",
      "/cambios-y-devoluciones",
      "/contacto",
      "/perfumes/khamrah",
      "/relojes/casio-mtp",
    ]);
  });

  it("con el catálogo vacío no inventa fichas", () => {
    expect(sitemapPaths([])).toHaveLength(6);
  });
});

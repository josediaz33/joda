import { describe, expect, it } from "vitest";
import { auditExport, type ExportFiles } from "./audit.ts";

const SITE = "https://tienda.example";

const JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Product",
  name: "Perfume de prueba",
  description: "Perfume de prueba de Marca.",
  sku: "perfume-prueba",
  url: `${SITE}/perfumes/perfume-prueba`,
  brand: { "@type": "Brand", name: "Marca" },
  image: [`${SITE}/catalog-img/perfume-prueba-800.webp`],
  offers: [
    {
      "@type": "Offer",
      url: `${SITE}/perfumes/perfume-prueba`,
      sku: "perfume-prueba-decant-5",
      name: "Decant 5 ml",
      price: "30000",
      priceCurrency: "PYG",
      availability: "https://schema.org/InStock",
    },
  ],
});

const OG_VALUES: Record<string, string> = {
  "og:locale": "es_PY",
  "og:url": `${SITE}/perfumes/perfume-prueba`,
  "og:image": `${SITE}/catalog-img/perfume-prueba-800.webp`,
};
const OG = ["og:title", "og:description", "og:image", "og:url", "og:locale", "og:site_name"]
  .map((property) => `<meta property="${property}" content="${OG_VALUES[property] ?? "x"}"/>`)
  .join("");

function productHtml(overrides: { head?: string; jsonLd?: string } = {}): string {
  const head =
    overrides.head ??
    `<link rel="canonical" href="${SITE}/perfumes/perfume-prueba"/>${OG}<meta name="twitter:card" content="summary_large_image"/>`;
  return `<html><head><title>t</title>${head}</head><body><script type="application/ld+json">${overrides.jsonLd ?? JSON_LD}</script></body></html>`;
}

const NOINDEX_HTML = `<html><head><meta name="robots" content="noindex, nofollow"/></head><body></body></html>`;

function sitemap(...paths: string[]): string {
  return `<urlset>${paths.map((path) => `<url><loc>${SITE}${path}</loc></url>`).join("")}</urlset>`;
}

/** Export mínimo que cumple todo; cada prueba rompe una sola cosa. */
function validExport(): Map<string, string> {
  return new Map([
    ["index.html", "<html><head><title>JODA</title></head><body></body></html>"],
    ["catalogo.html", "<html><head><title>Catálogo</title></head><body></body></html>"],
    ["perfumes/perfume-prueba.html", productHtml()],
    ["pedido.html", NOINDEX_HTML],
    ["pedido/confirmacion.html", NOINDEX_HTML],
    ["sitemap.xml", sitemap("/", "/catalogo", "/perfumes/perfume-prueba")],
    ["robots.txt", `User-Agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml`],
    ["catalogo-index.json", '[{"id":"perfume-prueba-decant-5","name":"Perfume de prueba"}]'],
  ]);
}

function rules(files: ExportFiles): string[] {
  return auditExport(files).map((problem) => `${problem.rule}:${problem.file}`);
}

describe("WP-S05 · el export cumple lo que se publica (ADR-027)", () => {
  it("un export correcto no tiene hallazgos", () => {
    expect(auditExport(validExport())).toEqual([]);
  });
});

describe("WP-S05 · ningún campo prohibido del v2 llega al sitio (ADR-027, WP-S01)", () => {
  it("detecta el costo en el JSON del catálogo", () => {
    const files = validExport();
    files.set("catalogo-index.json", '[{"id":"x","costPYG":"1000"}]');
    // La clave prohibida también queda fuera de la lista blanca del índice.
    expect(rules(files)).toEqual([
      "campo-prohibido:catalogo-index.json",
      "lista-blanca:catalogo-index.json",
    ]);
  });

  it("detecta una clave prohibida dentro del payload RSC de una página", () => {
    const files = validExport();
    files.set("catalogo.html", '<html><head></head><body>{\\"supplierId\\":4}</body></html>');
    expect(rules(files)).toEqual(["campo-prohibido:catalogo.html"]);
  });

  it("la palabra suelta en un texto no es una clave", () => {
    const files = validExport();
    files.set(
      "contacto.html",
      "<html><head></head><body>Nuestro supplier habla de notes</body></html>",
    );
    expect(auditExport(files)).toEqual([]);
  });
});

describe("WP-S05 · los marcadores [COMPLETAR] no llegan a metadata, JSON-LD, sitemap ni robots (WP-S04)", () => {
  it("falla con un marcador en la descripción de <head>", () => {
    const files = validExport();
    files.set(
      "contacto.html",
      '<html><head><meta name="description" content="Escribinos [COMPLETAR: José]"/></head><body></body></html>',
    );
    expect(rules(files)).toEqual(["marcador:contacto.html"]);
  });

  it("falla con un marcador en Open Graph aunque cambie mayúsculas y espacios", () => {
    const files = validExport();
    files.set(
      "contacto.html",
      '<html><head><meta property="og:title" content="[ completar : x]"/></head><body></body></html>',
    );
    expect(rules(files)).toEqual(["marcador:contacto.html"]);
  });

  it("falla con un marcador en el JSON-LD de una ficha", () => {
    const files = validExport();
    files.set(
      "perfumes/perfume-prueba.html",
      productHtml({ jsonLd: JSON_LD.replace("Perfume de prueba de Marca.", "[COMPLETAR: José]") }),
    );
    expect(rules(files)).toEqual(["marcador:perfumes/perfume-prueba.html"]);
  });

  it("falla con un marcador en el sitemap y en robots.txt", () => {
    const files = validExport();
    files.set(
      "sitemap.xml",
      `${sitemap("/", "/catalogo", "/perfumes/perfume-prueba")}<!-- [COMPLETAR: x] -->`,
    );
    files.set("robots.txt", "Sitemap: [COMPLETAR: dominio]");
    expect(rules(files)).toEqual(["marcador:sitemap.xml", "marcador:robots.txt"]);
  });

  it("un marcador en el cuerpo visible de una página de contenido sí está permitido (es lo que revisa José)", () => {
    const files = validExport();
    files.set(
      "contacto.html",
      "<html><head><title>Contacto</title></head><body>[COMPLETAR: José]</body></html>",
    );
    expect(auditExport(files)).toEqual([]);
  });
});

describe("WP-S05 · el sitemap lista solo páginas indexables (WP-S05)", () => {
  it("no admite /pedido ni /pedido/confirmacion", () => {
    const files = validExport();
    files.set(
      "sitemap.xml",
      sitemap("/", "/catalogo", "/perfumes/perfume-prueba", "/pedido", "/pedido/confirmacion"),
    );
    expect(rules(files)).toEqual(["sitemap:sitemap.xml", "sitemap:sitemap.xml"]);
  });

  it("no admite la ruta de relleno catalogo-vacio", () => {
    const files = validExport();
    files.set("perfumes/catalogo-vacio.html", NOINDEX_HTML);
    files.set(
      "sitemap.xml",
      sitemap("/", "/catalogo", "/perfumes/perfume-prueba", "/perfumes/catalogo-vacio"),
    );
    expect(rules(files)).toEqual(["sitemap:sitemap.xml"]);
  });

  it("falla si una ficha del export no está en el sitemap", () => {
    const files = validExport();
    files.set("sitemap.xml", sitemap("/", "/catalogo"));
    expect(rules(files)).toEqual(["sitemap:perfumes/perfume-prueba.html"]);
  });

  it("falla si el sitemap lista una página que no existe", () => {
    const files = validExport();
    files.set(
      "sitemap.xml",
      sitemap("/", "/catalogo", "/perfumes/perfume-prueba", "/envios-y-pagos"),
    );
    expect(rules(files)).toEqual(["sitemap:sitemap.xml"]);
  });

  it("falla si falta el sitemap", () => {
    const files = validExport();
    files.delete("sitemap.xml");
    expect(rules(files)).toEqual(["sitemap:sitemap.xml"]);
  });
});

describe("WP-S05 · el índice del carrito solo tiene claves de la lista blanca (WP-S01)", () => {
  it("falla con una cantidad de stock en catalogo-index.json", () => {
    const files = validExport();
    files.set("catalogo-index.json", '[{"id":"x","name":"X","stock":4}]');
    expect(rules(files)).toEqual(["lista-blanca:catalogo-index.json"]);
  });

  it("falla con un campo interno nuevo del v2", () => {
    const files = validExport();
    files.set("catalogo-index.json", '[{"id":"x","campoFuturo":"CANARIO"}]');
    expect(rules(files)).toEqual(["lista-blanca:catalogo-index.json"]);
  });
});

describe("WP-S05 · en modo publicación el sitio no apunta a un dominio de relleno ni al catálogo de muestra", () => {
  const publish = { publish: true };
  const real = (files: Map<string, string>) =>
    new Map(
      [...files].map(([file, content]) => [
        file,
        content.replaceAll("tienda.example", "joda.com.py"),
      ]),
    );

  it("un export con dominio real pasa", () => {
    expect(auditExport(real(validExport()), publish)).toEqual([]);
  });

  it("el modo normal acepta el dominio de relleno (el CI no tiene SITE_URL)", () => {
    expect(auditExport(validExport())).toEqual([]);
  });

  it("falla si el sitemap, robots, la canónica o Open Graph usan el host de relleno .invalid", () => {
    const files = real(validExport());
    const filler = (text: string) => text.replaceAll("joda.com.py", "sitio-sin-configurar.invalid");
    files.set("sitemap.xml", filler(files.get("sitemap.xml") ?? ""));
    files.set("robots.txt", filler(files.get("robots.txt") ?? ""));
    files.set(
      "perfumes/perfume-prueba.html",
      filler(files.get("perfumes/perfume-prueba.html") ?? ""),
    );
    expect(rules(new Map(files)).length).toBe(0);
    const found = auditExport(files, publish).map((problem) => `${problem.rule}:${problem.file}`);
    expect(found).toContain("site-url:sitemap.xml");
    expect(found).toContain("site-url:robots.txt");
    expect(found).toContain("site-url:perfumes/perfume-prueba.html");
  });

  it.each(["https://localhost", "https://127.0.0.1", "https://joda.test", "http://joda.com.py"])(
    "falla con la URL %s en el sitemap",
    (base) => {
      const files = real(validExport());
      files.set(
        "sitemap.xml",
        `<urlset><url><loc>${base}/</loc></url><url><loc>${base}/catalogo</loc></url><url><loc>${base}/perfumes/perfume-prueba</loc></url></urlset>`,
      );
      expect(auditExport(files, publish).some((problem) => problem.rule === "site-url")).toBe(true);
    },
  );

  it("falla si queda un rastro del catálogo sintético de muestra (ids muestra-)", () => {
    const files = real(validExport());
    files.set(
      "catalogo-index.json",
      '[{"id":"muestra-perfume-01-decant-5","name":"Perfume de muestra 01"}]',
    );
    expect(auditExport(files, publish).map((problem) => `${problem.rule}:${problem.file}`)).toEqual(
      ["catalogo-muestra:catalogo-index.json"],
    );
  });

  it("fuera del modo publicación el catálogo de muestra es lo esperado en el CI", () => {
    const files = validExport();
    files.set("catalogo-index.json", '[{"id":"muestra-perfume-01-decant-5"}]');
    expect(auditExport(files)).toEqual([]);
  });
});

describe("WP-S05 · el pedido y la ruta de relleno no se indexan (WP-S05)", () => {
  it("falla si /pedido pierde el noindex", () => {
    const files = validExport();
    files.set("pedido.html", "<html><head><title>Pedido</title></head><body></body></html>");
    expect(rules(files)).toEqual(["noindex:pedido.html"]);
  });

  it("falla si la ruta de relleno catalogo-vacio no lleva noindex", () => {
    const files = validExport();
    files.set("relojes/catalogo-vacio.html", "<html><head></head><body></body></html>");
    expect(rules(files)).toEqual(["noindex:relojes/catalogo-vacio.html"]);
  });
});

describe("WP-S05 · cada ficha trae metadata y JSON-LD Product honestos (WP-S05)", () => {
  it("falla sin URL canónica ni Open Graph", () => {
    const files = validExport();
    files.set("perfumes/perfume-prueba.html", productHtml({ head: "<title>t</title>" }));
    expect(rules(files)).toContain("metadata:perfumes/perfume-prueba.html");
  });

  it("falla con un precio que no es un entero en guaraníes", () => {
    const files = validExport();
    files.set(
      "perfumes/perfume-prueba.html",
      productHtml({ jsonLd: JSON_LD.replace('"price":"30000"', '"price":30000.5') }),
    );
    expect(rules(files)).toEqual(["json-ld:perfumes/perfume-prueba.html"]);
  });

  it("falla con una moneda distinta de PYG", () => {
    const files = validExport();
    files.set(
      "perfumes/perfume-prueba.html",
      productHtml({ jsonLd: JSON_LD.replace('"priceCurrency":"PYG"', '"priceCurrency":"USD"') }),
    );
    expect(rules(files)).toEqual(["json-ld:perfumes/perfume-prueba.html"]);
  });

  it("falla con una disponibilidad que el sitio no puede afirmar (agotado)", () => {
    const files = validExport();
    files.set(
      "perfumes/perfume-prueba.html",
      productHtml({
        jsonLd: JSON_LD.replace("https://schema.org/InStock", "https://schema.org/OutOfStock"),
      }),
    );
    expect(rules(files)).toEqual(["json-ld:perfumes/perfume-prueba.html"]);
  });

  it("falla con una clave ajena en el Offer (p. ej. una cantidad de stock)", () => {
    const files = validExport();
    files.set(
      "perfumes/perfume-prueba.html",
      productHtml({
        jsonLd: JSON_LD.replace('"price":"30000"', '"price":"30000","inventoryLevel":7'),
      }),
    );
    expect(rules(files)).toEqual(["json-ld:perfumes/perfume-prueba.html"]);
  });

  it("acepta una oferta sin availability (estado «consultar disponibilidad»)", () => {
    const files = validExport();
    files.set(
      "perfumes/perfume-prueba.html",
      productHtml({ jsonLd: JSON_LD.replace(',"availability":"https://schema.org/InStock"', "") }),
    );
    expect(auditExport(files)).toEqual([]);
  });
});

describe("WP-S13 · el índice del buscador solo tiene claves de la lista blanca (WP-S01)", () => {
  it("admite la lista de sugeridos", () => {
    const files = validExport();
    files.set("buscador-index.json", '{"products":[{"id":"x","name":"X"}],"suggested":["x"]}');
    expect(rules(files)).toEqual([]);
  });

  it("falla con una cantidad de stock", () => {
    const files = validExport();
    files.set("buscador-index.json", '{"products":[{"id":"x","stock":4}],"suggested":[]}');
    expect(rules(files)).toEqual(["lista-blanca:buscador-index.json"]);
  });
});

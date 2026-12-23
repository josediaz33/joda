import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildFaqs } from "@/content/faq";
import { Questions } from "@/components/questions";
import { business, unauthorizedClaims } from "@/config/business";
import CambiosPage from "./cambios-y-devoluciones/page";
import ContactoPage from "./contacto/page";
import DecantsPage from "./como-funcionan-los-decants/page";
import EnviosPage from "./envios-y-pagos/page";

// Estas pruebas verifican el mecanismo de las páginas, no los datos reales de JODA: leen una
// configuración de PRUEBA con marcadores (`business.fixture.ts`) en lugar de `business.ts`.
vi.mock("@/config/business", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/business")>();
  const { pendingBusiness } = await import("@/config/business.fixture");
  return {
    ...actual,
    business: pendingBusiness,
    whatsappDigits: (config = pendingBusiness) => actual.whatsappDigits(config),
    instagramHref: (config = pendingBusiness) => actual.instagramHref(config),
  };
});

const PAGES = [
  { name: "decants", Page: DecantsPage },
  { name: "envíos y pagos", Page: EnviosPage },
  { name: "cambios y devoluciones", Page: CambiosPage },
  { name: "contacto", Page: ContactoPage },
] as const;

/** Niveles de encabezado en orden de aparición. */
function headingLevels(html: string): number[] {
  return [...html.matchAll(/<h([1-6])[\s>]/g)].map((match) => Number(match[1]));
}

const ROUTES = new Set([
  "/",
  "/catalogo",
  "/como-funcionan-los-decants",
  "/envios-y-pagos",
  "/cambios-y-devoluciones",
  "/contacto",
]);

describe("WP-S04 · páginas de contenido: estructura accesible (WCAG 2.1 AA)", () => {
  it.each(PAGES)("$name: un solo h1, primero, y sin saltos de nivel", ({ Page }) => {
    const levels = headingLevels(renderToStaticMarkup(<Page />));
    expect(levels[0]).toBe(1);
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    levels.slice(1).forEach((level, index) => {
      expect(level - levels[index]!).toBeLessThanOrEqual(1);
    });
    expect(levels.length).toBeGreaterThan(2);
  });

  it.each(PAGES)("$name: un solo <main id=main> y migas de pan", ({ Page }) => {
    const html = renderToStaticMarkup(<Page />);
    expect(html.match(/<main[\s>]/g)).toHaveLength(1);
    expect(html).toContain('id="main"');
    expect(html).toContain('aria-label="Ruta de navegación"');
  });

  it.each(PAGES)("$name: los enlaces internos llevan a páginas que existen", ({ Page }) => {
    const html = renderToStaticMarkup(<Page />);
    const internal = [...html.matchAll(/href="(\/[^"#?]*)/g)].map((match) => match[1]!);
    for (const href of internal) expect(ROUTES.has(href), href).toBe(true);
  });

  it("las páginas leen sus textos de la configuración: los marcadores se ven resaltados", () => {
    const html = renderToStaticMarkup(<EnviosPage />);
    expect(html).toContain("pending-marker");
    expect(html).toContain(business.payments.transfer.bank.split("]")[1]!.trim());
    expect(renderToStaticMarkup(<DecantsPage />)).toContain(
      business.decants.hygiene.split("]")[1]!.trim(),
    );
  });

  it("envíos y pagos no publica cuenta, documento ni alias: dice que se envían por WhatsApp", () => {
    const html = renderToStaticMarkup(<EnviosPage />);
    expect(html).toContain(
      "Los datos para transferir se envían por WhatsApp al confirmar el pedido.",
    );
    expect(html).not.toMatch(/<dt[^>]*>(Cuenta|Alias|Documento del titular)</);
  });

  it("sin condiciones de efectivo no se dibuja ninguna afirmación sobre efectivo", () => {
    const cash = business.payments.cash;
    const original = cash.terms;
    cash.terms = "";
    try {
      const html = renderToStaticMarkup(<EnviosPage />);
      expect(html).not.toContain("<h3>Efectivo</h3>");
      expect(html).not.toContain("al retirar o al recibir");
    } finally {
      cash.terms = original;
    }
  });

  it("la descripción de contacto no menciona un local que ninguna fuente autoriza", async () => {
    const { metadata } = await import("./contacto/page");
    expect(String(metadata.description)).not.toMatch(/local|Encarnación/i);
  });

  it("contacto no arma enlaces con valores pendientes", () => {
    const html = renderToStaticMarkup(<ContactoPage />);
    expect(html).not.toContain("wa.me");
    expect(html).not.toContain("instagram.com");
  });

  it("los decants solo afirman lo autorizado: higiene, origen, lote y duración son de la configuración", () => {
    const html = renderToStaticMarkup(<DecantsPage />);
    expect(html).toContain("Higiene");
    expect(html).toContain("Origen y lote");
    expect(html).toContain("Duración y conservación");
    expect(unauthorizedClaims(html.replace(/<[^>]+>/g, " "))).toEqual([]);
  });

  it("la página de decants muestra «100 % originales» si la configuración lo dice (afirmación autorizada)", () => {
    const original = business.decants.origin;
    business.decants.origin = "Frascos 100 % originales.";
    try {
      const text = renderToStaticMarkup(<DecantsPage />).replace(/<[^>]+>/g, " ");
      expect(text).toContain("100 % originales");
      expect(unauthorizedClaims(text)).toEqual([]);
    } finally {
      business.decants.origin = original;
    }
  });
});

describe("WP-S11 · preguntas frecuentes del inicio", () => {
  const faqs = buildFaqs(business);
  const questions = [
    "¿Cómo hago mi pedido?",
    "¿Qué es un decant y cómo se prepara?",
    "¿Hacen envíos? ¿Cuánto tardan?",
    "¿Qué medios de pago aceptan?",
    "¿Puedo cambiar o devolver un producto?",
  ];

  it("son las cinco de la maqueta, en orden, y enlazan a páginas que existen", () => {
    expect(faqs.map((faq) => faq.question)).toEqual(questions);
    for (const faq of faqs) {
      if (faq.link) expect(ROUTES.has(faq.link.href), faq.link.href).toBe(true);
    }
  });

  it("plazos y condiciones salen de business.ts, no de un texto copiado", () => {
    const text = faqs.flatMap((faq) => faq.answer).join("\n");
    expect(text).toContain(business.shipping.deliveryTimes);
    expect(text).toContain(business.returns.deadline);
    expect(text).toContain(business.decants.hygiene);
  });

  it("la sección usa un h2 y un details por pregunta", () => {
    const html = renderToStaticMarkup(<Questions />);
    expect(headingLevels(html)).toEqual([2]);
    expect(html.match(/<details/g)).toHaveLength(questions.length);
  });
});

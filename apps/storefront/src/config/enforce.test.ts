import { describe, expect, it } from "vitest";
import { business, type BusinessConfig } from "./business";
import { pendingBusiness } from "./business.fixture";
import {
  BUSINESS_FILE,
  OPTIONAL_EMPTY_FIELDS,
  ENFORCE_FLAG,
  accountDataProblems,
  assertBusinessComplete,
  businessProblems,
  formatBusinessReport,
  isEnforced,
  publicationProblems,
  siteUrlProblems,
} from "./enforce";

/** Copia de la configuración de PRUEBA con todos los textos completos (sin marcadores). */
function completeConfig(): BusinessConfig {
  const fill = (value: unknown): unknown => {
    if (typeof value === "string") return value.includes("[COMPLETAR") ? "Dato real" : value;
    if (Array.isArray(value)) return value.map(fill);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item)]));
    }
    return value;
  };
  const config = fill(pendingBusiness) as BusinessConfig;
  return {
    ...config,
    whatsappNumber: "+595 981 123 456",
    instagramHandle: "@joda.parfums",
    instagramUrl: "https://www.instagram.com/joda.parfums/",
  };
}

const PRODUCTION = {
  NODE_ENV: "production",
  [ENFORCE_FLAG]: "1",
  SITE_URL: "https://joda.com.py",
};

describe("WP-S04 · el build de producción falla si queda un marcador (ADR-027)", () => {
  it("con la variable activa en producción, lanza un error que lista cada campo pendiente", () => {
    expect(() => assertBusinessComplete(PRODUCTION, pendingBusiness)).toThrowError(
      new RegExp(
        `${BUSINESS_FILE.replaceAll(".", "\\.")}[\\s\\S]*whatsappNumber[\\s\\S]*returns\\.deadline`,
      ),
    );
    try {
      assertBusinessComplete(PRODUCTION, pendingBusiness);
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain("deliveryZones.0.shippingNote");
      expect(message).toContain("payments.transfer.holder");
      expect(message).toContain("decants.hygiene");
      expect(message).toContain("docs/runbooks/storefront-textos-de-negocio.md");
    }
  });

  it("el build normal y el de CI (sin la variable) siguen en verde con los marcadores", () => {
    expect(() => assertBusinessComplete({ NODE_ENV: "production" })).not.toThrow();
    expect(() =>
      assertBusinessComplete({ NODE_ENV: "production", [ENFORCE_FLAG]: "0" }),
    ).not.toThrow();
    expect(() => assertBusinessComplete({})).not.toThrow();
  });

  it("desarrollo y pruebas no cortan aunque la variable esté activa", () => {
    expect(isEnforced({ NODE_ENV: "development", [ENFORCE_FLAG]: "1" })).toBe(false);
    expect(isEnforced({ NODE_ENV: "test", [ENFORCE_FLAG]: "1" })).toBe(false);
    expect(isEnforced(PRODUCTION)).toBe(true);
  });

  it("con todo completo, el build de producción pasa", () => {
    const config = completeConfig();
    expect(businessProblems(config)).toEqual([]);
    expect(() => assertBusinessComplete(PRODUCTION, config)).not.toThrow();
  });

  it("un solo marcador que quede alguna parte corta el build y nombra solo ese campo", () => {
    const config = completeConfig();
    config.returns.watches = "[COMPLETAR: José] política para relojes";
    expect(businessProblems(config)).toEqual([
      { path: "returns.watches", kind: "pending", detail: "política para relojes" },
    ]);
    expect(() => assertBusinessComplete(PRODUCTION, config)).toThrowError(/Faltan 1 dato/);
  });

  it("también corta un número de WhatsApp o un enlace de Instagram que no sirven", () => {
    const config = completeConfig();
    config.whatsappNumber = "pendiente";
    config.instagramUrl = "http://example.com/joda";
    expect(businessProblems(config).map((problem) => [problem.path, problem.kind])).toEqual([
      ["whatsappNumber", "invalid"],
      ["instagramUrl", "invalid"],
    ]);
  });

  it("corta zonas de delivery con id repetido", () => {
    const config = completeConfig();
    config.deliveryZones = [
      { id: "centro", label: "Centro", shippingNote: "Gs. 10.000" },
      { id: "centro", label: "Otra", shippingNote: "Gs. 20.000" },
    ];
    expect(businessProblems(config)).toEqual([
      { path: "deliveryZones", kind: "invalid", detail: "hay zonas con id repetido" },
    ]);
  });

  it("un marcador escrito en minúsculas o con espacios también corta el build", () => {
    const config = completeConfig();
    config.hours = "[completar: José] horarios";
    config.address = "[ COMPLETAR: José ]";
    expect(businessProblems(config).map((problem) => problem.path)).toEqual(["address", "hours"]);
  });

  it("un campo vacío o en blanco corta el build, salvo los dos que pueden quedar vacíos", () => {
    const config = completeConfig();
    config.hours = "";
    config.returns.deadline = "   ";
    config.payments.cash.terms = "";
    config.payments.transfer.instructions = "";
    expect(businessProblems(config)).toEqual([
      { path: "hours", kind: "invalid", detail: "no puede quedar vacío" },
      { path: "returns.deadline", kind: "invalid", detail: "no puede quedar vacío" },
    ]);
    expect(OPTIONAL_EMPTY_FIELDS).toEqual([
      "payments.cash.terms",
      "payments.transfer.instructions",
    ]);
  });

  it("un WhatsApp vacío se informa una sola vez", () => {
    const config = completeConfig();
    config.whatsappNumber = "";
    expect(
      businessProblems(config).filter((problem) => problem.path === "whatsappNumber"),
    ).toHaveLength(1);
  });

  it("sin zonas de delivery no se publica", () => {
    const config = completeConfig();
    config.deliveryZones = [];
    expect(businessProblems(config)).toEqual([
      { path: "deliveryZones", kind: "invalid", detail: "falta al menos una zona de delivery" },
    ]);
  });

  it("el usuario de Instagram exige arroba y caracteres válidos", () => {
    for (const handle of ["joda.parfums", "@", "@joda parfums", "@joda/parfums", " "]) {
      const config = completeConfig();
      config.instagramHandle = handle;
      expect(
        businessProblems(config).some((problem) => problem.path === "instagramHandle"),
        handle,
      ).toBe(true);
    }
    const config = completeConfig();
    config.instagramHandle = " @joda_parfums.2 ";
    expect(businessProblems(config)).toEqual([]);
  });

  it("la variable acepta 1 y true (con espacios y mayúsculas) y avisa si no la reconoce", () => {
    const warnings: string[] = [];
    const warn = (message: string) => warnings.push(message);
    for (const value of ["1", "true", " TRUE ", " 1 "]) {
      expect(isEnforced({ NODE_ENV: "production", [ENFORCE_FLAG]: value }), value).toBe(true);
      expect(() =>
        assertBusinessComplete(
          { NODE_ENV: "production", [ENFORCE_FLAG]: value },
          pendingBusiness,
          warn,
        ),
      ).toThrowError();
    }
    expect(warnings).toEqual([]);
    for (const value of ["yes", "si", "2"]) {
      expect(isEnforced({ NODE_ENV: "production", [ENFORCE_FLAG]: value }), value).toBe(false);
      assertBusinessComplete(
        { NODE_ENV: "production", [ENFORCE_FLAG]: value },
        pendingBusiness,
        warn,
      );
    }
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain(ENFORCE_FLAG);
    for (const value of ["", "0", "false", undefined]) {
      assertBusinessComplete(
        { NODE_ENV: "production", [ENFORCE_FLAG]: value },
        pendingBusiness,
        warn,
      );
    }
    expect(warnings).toHaveLength(3);
  });

  it("el informe cuenta los pendientes y distingue completar de corregir", () => {
    const report = formatBusinessReport([
      { path: "hours", kind: "pending", detail: "días y horarios" },
      { path: "whatsappNumber", kind: "invalid", detail: "no es un número" },
    ]);
    expect(report).toContain("Faltan 2 dato(s)");
    expect(report).toContain("hours: completar días y horarios");
    expect(report).toContain("whatsappNumber: corregir no es un número");
  });
});

describe("WP-S05 · la publicación exige la dirección pública del sitio (SITE_URL)", () => {
  it("sin SITE_URL corta el build de producción y lo nombra", () => {
    const env = { NODE_ENV: "production", [ENFORCE_FLAG]: "1" };
    expect(() => assertBusinessComplete(env, completeConfig())).toThrowError(/SITE_URL/);
  });

  it("acepta un origen https y rechaza http, rutas y basura", () => {
    expect(siteUrlProblems({ SITE_URL: "https://joda.com.py" })).toEqual([]);
    expect(siteUrlProblems({ SITE_URL: "https://joda.com.py/" })).toEqual([]);
    expect(siteUrlProblems({ SITE_URL: "http://joda.com.py" }).map((p) => p.kind)).toEqual([
      "invalid",
    ]);
    expect(siteUrlProblems({ SITE_URL: "https://joda.com.py/tienda" }).map((p) => p.kind)).toEqual([
      "invalid",
    ]);
    expect(siteUrlProblems({ SITE_URL: "no es una url" }).map((p) => p.kind)).toEqual(["invalid"]);
    expect(siteUrlProblems({}).map((p) => p.kind)).toEqual(["pending"]);
  });

  it.each([
    "https://sitio-sin-configurar.invalid",
    "https://tienda.invalid",
    "https://joda.test",
    "https://joda.example",
    "https://example.com",
    "https://localhost",
    "https://tienda.localhost",
    "https://127.0.0.1",
    "https://192.168.1.10",
    "https://[::1]",
    "https://joda",
    "https://joda.local",
  ])("rechaza %s: no es un dominio real para publicar", (url) => {
    expect(siteUrlProblems({ SITE_URL: url }).map((p) => p.kind)).toEqual(["invalid"]);
  });

  it("rechaza http aunque el dominio sea real y acepta un subdominio real", () => {
    expect(siteUrlProblems({ SITE_URL: "http://joda.com.py" })).toHaveLength(1);
    expect(siteUrlProblems({ SITE_URL: "https://www.joda.com.py" })).toEqual([]);
  });

  it("el build normal y el de CI no exigen SITE_URL", () => {
    expect(() => assertBusinessComplete({ NODE_ENV: "production" })).not.toThrow();
  });
});

describe("WP-S04 · chequeo de publicación (publicationProblems)", () => {
  it("una configuración completa y con afirmaciones autorizadas no tiene problemas", () => {
    const config = completeConfig();
    config.decants.origin = "Frascos 100 % originales.";
    config.returns.conditions = "Todos nuestros perfumes son originales.";
    expect(publicationProblems(config)).toEqual([]);
  });

  it("no exige cuenta, documento ni alias: banco, titular e instrucciones alcanzan", () => {
    const config = completeConfig();
    expect(Object.keys(config.payments.transfer)).toEqual(["bank", "holder", "instructions"]);
    expect(publicationProblems(config)).toEqual([]);
  });

  it("corta una afirmación que no está en la lista autorizada y nombra el campo", () => {
    const config = completeConfig();
    config.decants.duration = "Duran 12 meses y garantizamos su pureza.";
    expect(publicationProblems(config)).toEqual([
      expect.objectContaining({
        path: "decants.duration",
        kind: "invalid",
        detail: expect.stringContaining("«meses», «garantizamos»"),
      }),
    ]);
    expect(() => assertBusinessComplete(PRODUCTION, config)).toThrowError(/decants\.duration/);
  });

  it("también lista los marcadores y los valores inválidos", () => {
    const paths = publicationProblems(pendingBusiness).map((problem) => problem.path);
    expect(paths).toContain("whatsappNumber");
    expect(paths).toContain("payments.transfer.holder");
  });
});

// Todos los números de acá son inventados: el repositorio es público.
describe("WP-S08 · ningún dato de cuenta vuelve a la configuración (ADR-027)", () => {
  it.each([
    "Cuenta: 123456789012",
    "Cuenta 12-345678",
    "CI 1234567",
    "RUC 1234567-8",
    "Documento 1.234.567",
    "Alias: 100200",
    "Alias: +595900000000 (número de teléfono)",
    "Alias: 0900 000 000",
    "Te esperamos.\n\nCuenta 123.456.789",
    "12  34  56",
    "12 - 34 - 56",
    "12/34/56",
    "12, 34, 56",
    "12_34_56",
    "12\n34\n56",
    "12\t34\t56",
    "12\u200934\u200956",
    "12\u221234\u221256",
    "12·34·56",
    "Cuenta en Gs. 123.456.789",
    "Gs. 123.456.789",
    "123 456 700 Gs.",
    "Alias 1.500.000 Gs.",
    "CI: 4.000.000 guaraníes",
    "C.I. 4.000.000 Gs.",
    "RUC Gs. 5000000",
  ])("corta la publicación con «%s» y nombra el campo sin repetir el valor", (text) => {
    const config = completeConfig();
    config.payments.transfer.instructions = text;
    expect(publicationProblems(config)).toEqual([
      {
        path: "payments.transfer.instructions",
        kind: "invalid",
        detail: expect.not.stringMatching(/\d/),
      },
    ]);
    expect(() => assertBusinessComplete(PRODUCTION, config)).toThrowError(
      /payments\.transfer\.instructions/,
    );
  });

  it("revisa cualquier texto, también dentro de las zonas", () => {
    const config = completeConfig();
    config.address = "Local 12345678";
    config.deliveryZones = [{ id: "centro", label: "Centro", shippingNote: "Alias 7654321" }];
    expect(accountDataProblems(config).map((problem) => problem.path)).toEqual([
      "address",
      "deliveryZones.0.shippingNote",
    ]);
  });

  it.each([
    "7.000 Gs. en el centro; entre 12.000 y 15.000 Gs. afuera",
    "Hasta 1.500.000 Gs. en efectivo",
    "Gs. 250.000 de seña",
    "₲ 1.000.000",
    "Lunes a viernes: 08:00 a 20:00 hs",
    "Frascos 100 % originales, 1 año de garantía",
    "Ruta 14, km 2,5, casa 1234",
    "entre 100.000 y 150.000 Gs.",
    "150.000-200.000 Gs.",
    "Gs. 150.000 o 200.000",
    "Gs. 150.000 - Gs. 200.000",
    "12.000, 15.000 y 20.000 Gs.",
    "150.000 guaraníes",
    "Desde 150000 Gs.",
    "Zona 3, 150.000 Gs.",
    "Tené en cuenta que el mínimo es 150.000 Gs.",
    "Válido hasta el 31.12.2026",
    "Válido desde el 2026-12-31",
    "Del 01/12/2026 al 31/12/2026",
    "Abierto 08.00-20.00 hs",
  ])("no confunde «%s» con una cuenta", (text) => {
    const config = completeConfig();
    config.payments.transfer.instructions = text;
    expect(accountDataProblems(config)).toEqual([]);
  });

  it("el número de WhatsApp es el único número largo permitido", () => {
    const config = completeConfig();
    config.whatsappNumber = "595900000000";
    expect(accountDataProblems(config)).toEqual([]);
  });

  it("la configuración real no trae datos de cuenta (falla en CI antes de publicar)", () => {
    expect(accountDataProblems(business)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { CHRISTMAS_WINDOW } from "../../config/home";
import type { OfferEntry, OfferTarget } from "../../config/campaign";
import { DEFAULT_FILTERS, filterCatalog } from "../catalog/filters";
import { sampleCatalog } from "../catalog/fixtures";
import { isActive, nextBoundary } from "../home/schedule";
import {
  discountPercent,
  maxDiscountPercent,
  offerMap,
  priceItem,
  resolveOffers,
  withOffer,
} from "./offers";

const sealedKhamrah: OfferTarget = { slug: "lattafa-khamrah", format: "sealed", volumeMl: 100 };

function offer(overrides: Partial<OfferEntry> = {}): OfferEntry {
  return {
    key: "khamrah",
    name: "Khamrah 100 ml sellado",
    beforePyg: "300000",
    offerPyg: "210000",
    target: sealedKhamrah,
    photo: null,
    ...overrides,
  };
}

describe("WP-S12 · una oferta se aplica solo si el formato del catálogo es exactamente ese", () => {
  const products = sampleCatalog();

  it("aplica sobre slug, formato y tamaño, con «antes» y «ahora» de la lista", () => {
    const [applied] = resolveOffers(products, [offer()]).applied;
    expect(applied).toMatchObject({
      id: "lattafa-khamrah-sealed-100",
      beforePyg: "300000",
      offerPyg: "210000",
      catalogPyg: "280000",
      offerPricePerMlPyg: "2100",
    });
  });

  it.each([
    ["no-cargado", offer({ target: null })],
    ["no-publicado", offer({ target: { ...sealedKhamrah, slug: "otro" } })],
    ["sin-formato", offer({ target: { ...sealedKhamrah, format: "tester" } })],
    ["sin-formato", offer({ target: { ...sealedKhamrah, volumeMl: 80 } })],
    ["concentracion", offer({ target: { ...sealedKhamrah, concentration: "Eau de Toilette" } })],
    ["precio-no-menor", offer({ offerPyg: "280000" })],
    ["precio-invalido", offer({ offerPyg: "300000" })],
    ["precio-invalido", offer({ offerPyg: "0" })],
  ])("no aplica: %s", (reason, entry) => {
    const resolution = resolveOffers(products, [entry]);
    expect(resolution.applied).toEqual([]);
    expect(resolution.skipped[0]?.reason).toBe(reason);
  });

  it("anota cuando el catálogo no tiene el precio «antes» de la lista", () => {
    expect(resolveOffers(products, [offer()]).mismatches[0]?.catalogPyg).toBe("280000");
    expect(resolveOffers(products, [offer({ beforePyg: "280000" })]).mismatches).toEqual([]);
  });
});

describe("WP-S12 · el máximo descuento se calcula y nunca se redondea hacia arriba", () => {
  it("trunca el porcentaje y toma el mayor", () => {
    expect(discountPercent("235000", "162000")).toBe(31);
    expect(discountPercent("300", "201")).toBe(33);
    expect(discountPercent("100000", "99001")).toBe(0);
    const { applied } = resolveOffers(sampleCatalog(), [offer()]);
    expect(maxDiscountPercent(applied)).toBe(30);
    expect(maxDiscountPercent([])).toBe(0);
  });
});

describe("WP-S12 · vigencia de la campaña, hora de Paraguay", () => {
  const last = Date.parse("2026-12-31T23:59:59-03:00");

  it("incluye el último segundo y el próximo cambio es justo después", () => {
    expect(isActive(CHRISTMAS_WINDOW, last)).toBe(true);
    expect(isActive(CHRISTMAS_WINDOW, last + 1)).toBe(false);
    expect(nextBoundary([CHRISTMAS_WINDOW], Date.parse("2026-12-23T00:00:00-03:00"))).toBe(
      last + 1,
    );
    expect(nextBoundary([CHRISTMAS_WINDOW], last + 1)).toBeNull();
  });
});

describe("WP-S12 · el precio de oferta entra en un solo lugar", () => {
  const products = sampleCatalog();
  const offers = offerMap(resolveOffers(products, [offer({ offerPyg: "30000" })]).applied);
  const khamrah = withOffer(products[0]!, offers);

  it("el catálogo ordena y filtra por el precio vigente", () => {
    const [first] = filterCatalog([khamrah], { ...DEFAULT_FILTERS, price: "hasta-50" });
    expect(first?.options.map((option) => option.pricePyg)).toEqual(["30000", "40000"]);
    expect(filterCatalog([products[0]!], { ...DEFAULT_FILTERS, price: "hasta-50" })).toHaveLength(
      1,
    );
  });

  it("conserva el precio de catálogo y aplicar dos veces no cambia nada", () => {
    expect(withOffer(khamrah, offers)).toBe(khamrah);
    const sealed = khamrah.kind === "perfume" ? khamrah.variants[2] : undefined;
    expect(sealed?.offer).toEqual({ beforePyg: "300000", catalogPyg: "280000" });
  });

  it("una línea guardada toma la oferta solo mientras se la pasa", () => {
    const line = {
      id: "lattafa-khamrah-sealed-100",
      name: "Khamrah",
      label: "Sellado 100 ml",
      pricePyg: "280000",
      availability: "available" as const,
    };
    expect(priceItem(line, offers).pricePyg).toBe("30000");
    expect(priceItem(line, new Map()).pricePyg).toBe("280000");
  });
});

// Productos de prueba del storefront (WP-S02): solo los usan las pruebas.
import type { Availability, Perfume, Product, Variant, Watch } from "./types";

export function variant(
  slug: string,
  format: Variant["format"],
  volumeMl: number,
  pricePyg: number,
  availability: Availability = "available",
): Variant {
  const label = `${format === "decant" ? "Decant" : format === "tester" ? "Tester" : "Sellado"} ${volumeMl} ml`;
  return {
    id: `${slug}-${format}-${volumeMl}`,
    format,
    label,
    volumeMl,
    pricePyg: String(pricePyg),
    pricePerMlPyg: String(Math.trunc(pricePyg / volumeMl)),
    availability,
  };
}

const photo = { src: "/a-480.webp", srcSet: "/a-480.webp 480w", width: 480, height: 480 };

export function perfume(
  slug: string,
  overrides: Partial<Perfume> & { variants: Perfume["variants"] },
): Perfume {
  return {
    id: slug,
    slug,
    name: slug,
    brand: "Marca",
    gender: null,
    segment: null,
    image: photo,
    imageAlt: slug,
    description: "",
    kind: "perfume",
    family: "Eau de Parfum · Floral",
    ...overrides,
  };
}

export function watch(slug: string, overrides: Partial<Watch> = {}): Watch {
  return {
    id: slug,
    slug,
    name: slug,
    brand: "Casio",
    image: photo,
    imageAlt: slug,
    description: "",
    kind: "watch",
    pricePyg: "350000",
    availability: "available",
    ...overrides,
  };
}

/** Catálogo chico con un caso de cada forma que importa. */
export function sampleCatalog(): Product[] {
  return [
    perfume("lattafa-khamrah", {
      name: "Khamrah",
      brand: "Lattafa",
      family: "Eau de Parfum · Gourmand",
      gender: "unisex",
      segment: "arabe",
      image: null,
      variants: [
        variant("lattafa-khamrah", "decant", 5, 40000),
        variant("lattafa-khamrah", "decant", 10, 70000, "low"),
        variant("lattafa-khamrah", "sealed", 100, 280000),
      ],
    }),
    perfume("dior-sauvage", {
      name: "Sauvage",
      brand: "Dior",
      family: "Eau de Toilette · Cítrica",
      gender: "masculino",
      segment: "disenador",
      variants: [
        variant("dior-sauvage", "decant", 5, 60000, "consult"),
        variant("dior-sauvage", "decant", 10, 110000),
        variant("dior-sauvage", "sealed", 100, 620000),
      ],
    }),
    watch("casio-aq-230", { name: "AQ-230", pricePyg: "370000", availability: "consult" }),
    perfume("armaf-club", {
      name: "Club de Nuit Intense",
      brand: "Armaf",
      family: "Eau de Parfum · Amaderada",
      gender: "masculino",
      segment: "arabe",
      variants: [
        variant("armaf-club", "decant", 5, 35000),
        variant("armaf-club", "decant", 3, 22000),
      ],
    }),
    watch("casio-mtp", { name: "MTP-1183", brand: "CASIO", pricePyg: "250000" }),
    perfume("sin-familia", {
      name: "Eau Simple",
      brand: "Otra",
      family: "Eau de Parfum",
      variants: [variant("sin-familia", "sealed", 100, 150000, "low")],
    }),
  ];
}

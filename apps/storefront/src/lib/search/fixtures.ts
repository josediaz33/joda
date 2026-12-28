// Productos de prueba del buscador (WP-S13); inventados, con la forma del catálogo público.
import type { Perfume, Product, Watch } from "@/lib/catalog/types";

function perfume(slug: string, brand: string, name: string, family: string): Perfume {
  return {
    id: slug,
    slug,
    name,
    brand,
    image: {
      src: `/catalog-img/${name.toLowerCase()}-480.webp`,
      srcSet: `/catalog-img/${name.toLowerCase()}-240.webp 240w, /catalog-img/${name.toLowerCase()}-480.webp 480w`,
      width: 480,
      height: 480,
    },
    imageAlt: name,
    description: "Descripción",
    kind: "perfume",
    family,
    gender: "unisex",
    segment: "arabe",
    variants: [
      {
        id: `${slug}-decant-5`,
        format: "decant",
        label: "Decant 5 ml",
        volumeMl: 5,
        pricePyg: "40000",
        pricePerMlPyg: "8000",
        availability: "available",
      },
    ],
  };
}

const casio: Watch = {
  id: "casio-mtp",
  slug: "casio-mtp",
  name: "Casio MTP-1302",
  brand: "Casio",
  image: null,
  imageAlt: "",
  description: "",
  kind: "watch",
  pricePyg: "350000",
  availability: "low",
};

export const SEARCH_PRODUCTS: Product[] = [
  perfume("lattafa-khamrah", "Lattafa", "Khamrah", "Eau de Parfum · Cítrico"),
  perfume("afnan-9pm", "Afnan", "9PM Elixir", "Parfum · Amber"),
  perfume("al-haramain-amber-oud", "Al Haramain", "Amber Oud", "Eau de Parfum · Amaderado"),
  casio,
];

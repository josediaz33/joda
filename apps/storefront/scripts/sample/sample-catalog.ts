// Catálogo de MUESTRA sintético (WP-S05), solo para el CI y las pruebas del export (Lighthouse, axe,
// humo e2e). El CI no tiene el snapshot del v2 ni el catálogo real, y el build vacío no sirve para
// medir: este catálogo da una tienda con el tamaño y la forma de la real. No tiene un solo dato real:
// nombres, marcas, precios y fotos son inventados y dicen «muestra». Sus ids empiezan con
// `muestra-`: `SnapshotSource` se niega a publicarlo con `CATALOG_REQUIRED=1`.
import sharp from "sharp";
import type {
  Catalog,
  Gender,
  Perfume,
  Product,
  Segment,
  Variant,
  Watch,
} from "../../src/lib/catalog/types.ts";
import { COMBOS } from "../../src/config/combos.ts";
import { SAMPLE_ID_PREFIX } from "../../src/lib/catalog/snapshot-source.ts";
import { writeImageVariants } from "../catalog/images.ts";

export const SAMPLE_PREFIX = SAMPLE_ID_PREFIX;

/** Apunta a una oferta de `config/campaign.ts`. */
export const SAMPLE_OFFER_SLUG = "rasasi-hawas-ice";

/** Combos de `config/combos.ts` que la muestra resuelve: listas de una y de varias líneas. */
const SAMPLE_COMBOS = ["el-y-ella", "dulces-para-ella", "clasicos-caballeros"];

const GENDERS: readonly Gender[] = ["masculino", "femenino", "unisex"];
const SEGMENTS: readonly Segment[] = ["nicho", "disenador", "arabe"];

const FAMILIES = ["Floral", "Amaderada", "Cítrica", "Gourmand", "Oriental"];
const BRANDS = ["Marca de muestra A", "Marca de muestra B", "Marca de muestra C"];
const AVAILABILITY = ["available", "low", "consult", "available"] as const;

/** Foto sintética: un degradé liso por producto. Nunca una foto real. */
export async function syntheticPhoto(seed: number): Promise<Buffer> {
  const hue = (seed * 47) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},30%,82%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},35%,62%)"/></linearGradient></defs><rect width="900" height="900" fill="url(#g)"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function comboDecant(n: number, ml: 5 | 10): Variant {
  return {
    id: `${SAMPLE_PREFIX}combo-${n}-decant-${ml}`,
    format: "decant",
    label: `Decant ${ml} ml`,
    volumeMl: ml,
    pricePyg: String(ml * 16000),
    pricePerMlPyg: "16000",
    availability: "available",
  };
}

export function buildSampleCatalog(): { catalog: Catalog; withPhoto: Set<string> } {
  const withPhoto = new Set<string>();
  const products: Product[] = [];
  for (let n = 1; n <= 30; n += 1) {
    const slug = `${SAMPLE_PREFIX}perfume-${String(n).padStart(2, "0")}`;
    const hasPhoto = n % 6 !== 0;
    if (hasPhoto) withPhoto.add(slug);
    const price = 20000 + n * 3000;
    const state = (offset: number) =>
      AVAILABILITY[(n + offset) % AVAILABILITY.length] ?? "available";
    const perfume: Perfume = {
      id: slug,
      slug,
      kind: "perfume",
      name: `Perfume de muestra ${String(n).padStart(2, "0")}`,
      brand: BRANDS[n % BRANDS.length] ?? "Marca de muestra A",
      gender: GENDERS[n % GENDERS.length] ?? "unisex",
      segment: SEGMENTS[n % SEGMENTS.length] ?? "arabe",
      family: `Eau de Parfum · ${FAMILIES[n % FAMILIES.length]}`,
      image: null,
      imageAlt: `Perfume de muestra ${String(n).padStart(2, "0")}`,
      description: "Producto de muestra para pruebas automáticas. No es un producto real.",
      variants: [
        {
          id: `${slug}-decant-3`,
          format: "decant",
          label: "Decant 3 ml",
          volumeMl: 3,
          pricePyg: String(price - 8000),
          pricePerMlPyg: String(Math.trunc((price - 8000) / 3)),
          availability: state(3),
        },
        {
          id: `${slug}-decant-5`,
          format: "decant",
          label: "Decant 5 ml",
          volumeMl: 5,
          pricePyg: String(price),
          pricePerMlPyg: String(Math.trunc(price / 5)),
          availability: state(0),
        },
        {
          id: `${slug}-decant-10`,
          format: "decant",
          label: "Decant 10 ml",
          volumeMl: 10,
          pricePyg: String(price * 2 - 5000),
          pricePerMlPyg: String(Math.trunc((price * 2 - 5000) / 10)),
          availability: state(1),
        },
        {
          id: `${slug}-sealed-100`,
          format: "sealed",
          label: "Sellado 100 ml",
          volumeMl: 100,
          pricePyg: String(price * 12),
          pricePerMlPyg: String(Math.trunc((price * 12) / 100)),
          availability: state(2),
        },
      ],
    };
    products.push(perfume);
  }
  for (let n = 1; n <= 8; n += 1) {
    const slug = `${SAMPLE_PREFIX}reloj-${String(n).padStart(2, "0")}`;
    if (n % 4 !== 0) withPhoto.add(slug);
    const watch: Watch = {
      id: slug,
      slug,
      kind: "watch",
      name: `Reloj de muestra ${String(n).padStart(2, "0")}`,
      brand: "Marca de muestra D",
      image: null,
      imageAlt: `Reloj de muestra ${String(n).padStart(2, "0")}`,
      description: "Producto de muestra para pruebas automáticas. No es un producto real.",
      pricePyg: String(250000 + n * 15000),
      availability: AVAILABILITY[n % AVAILABILITY.length] ?? "available",
    };
    products.push(watch);
  }
  // Un sellado con el slug y el «antes» de una oferta de la campaña (WP-S25): sin él, el CI no ejercita
  // precios rebajados. El nombre, la marca y la foto siguen siendo de muestra.
  withPhoto.add(SAMPLE_OFFER_SLUG);
  products.push({
    id: `${SAMPLE_PREFIX}oferta`,
    slug: SAMPLE_OFFER_SLUG,
    kind: "perfume",
    name: "Perfume de muestra en oferta",
    brand: "Marca de muestra A",
    gender: "unisex",
    segment: "arabe",
    family: "Eau de Parfum · Floral",
    image: null,
    imageAlt: "Perfume de muestra en oferta",
    description: "Producto de muestra para pruebas automáticas. No es un producto real.",
    variants: [
      {
        id: `${SAMPLE_PREFIX}oferta-sealed-100`,
        format: "sealed",
        label: "Sellado 100 ml",
        volumeMl: 100,
        pricePyg: "235000",
        pricePerMlPyg: "2350",
        availability: "available",
      },
    ],
  });
  // Los perfumes que piden algunos combos (WP-S25): sin ellos el CI no muestra ninguna tarjeta de combo.
  const comboSlugs = COMBOS.filter((combo) => SAMPLE_COMBOS.includes(combo.id)).flatMap((combo) =>
    combo.items.map((item) => item.slug),
  );
  comboSlugs.forEach((slug, index) => {
    const name = `Perfume de muestra de combo ${index + 1}`;
    withPhoto.add(slug);
    products.push({
      id: `${SAMPLE_PREFIX}combo-${index + 1}`,
      slug,
      kind: "perfume",
      name,
      brand: "Marca de muestra B",
      gender: "unisex",
      segment: "arabe",
      family: "Eau de Parfum · Floral",
      image: null,
      imageAlt: name,
      description: "Producto de muestra para pruebas automáticas. No es un producto real.",
      // Caros a propósito: el combo tiene que salir más barato que por separado.
      variants: [comboDecant(index + 1, 5), comboDecant(index + 1, 10)],
    });
  });
  const top = (kind: Product["kind"]) =>
    products
      .filter((product) => product.kind === kind)
      .slice(0, 8)
      .map((product) => product.slug);
  const bestSellers = { perfumes: top("perfume"), decants: top("perfume"), watches: top("watch") };
  return { catalog: { products, bestSellers }, withPhoto };
}

export async function withSyntheticImages(
  catalog: Catalog,
  withPhoto: Set<string>,
  imageDir: string,
): Promise<Catalog> {
  const products: Product[] = [];
  let seed = 0;
  for (const product of catalog.products) {
    seed += 1;
    products.push(
      withPhoto.has(product.slug)
        ? {
            ...product,
            image: await writeImageVariants({
              slug: product.slug,
              bytes: await syntheticPhoto(seed),
              outDir: imageDir,
              publicBase: "/catalog-img",
            }),
          }
        : product,
    );
  }
  return { ...catalog, products };
}

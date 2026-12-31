// La campaña de ofertas vigente (WP-S12): textos, imágenes y productos. Para la próxima campaña se
// cambia este archivo, el slide y la vigencia de `config/home.ts` y las fotos
// (`pnpm --filter @joda/storefront home-images`).
// `pnpm --filter @joda/storefront campaign-check` dice qué ofertas se aplican y por qué no las demás.
//
// «Antes» y «ahora» son los de la lista de la campaña, en guaraníes enteros como string. Una oferta
// se aplica solo si su `target` coincide EXACTO con el catálogo (slug, formato, tamaño y, si la lista
// la dice, concentración) y el precio de catálogo es mayor que el «ahora». Al vencer vuelve el precio
// de catálogo, que en estos productos es el «antes» (`config/static-products.ts`, WP-S22: la lista le
// gana al v2). `target: null` = sin producto: no se aplica.
import { CHRISTMAS_WINDOW, type ScheduleWindow } from "./home";

export type OfferFormat = "decant" | "sealed" | "tester" | "watch";

export type Concentration = "Eau de Parfum" | "Eau de Toilette" | "Parfum";

export type OfferTarget = {
  slug: string;
  format: OfferFormat;
  /** 0 en relojes, sets y formatos cuyo tamaño la lista no dice. */
  volumeMl: number;
  /** Solo cuando la lista la dice: el catálogo tiene que decir la misma. */
  concentration?: Concentration;
};

export type OfferEntry = {
  /** Clave estable: nombra la foto (`/images/ofertas/<key>.webp`). */
  key: string;
  /** Como figura en la lista de la campaña. */
  name: string;
  beforePyg: string;
  offerPyg: string;
  target: OfferTarget | null;
  /** Archivo en `joda-images/Campaña Navidad/productos`; lo convierte `home-images`. */
  photo: string | null;
};

export type Campaign = {
  id: string;
  /** Entrada del menú; desaparece al vencer. */
  navLabel: string;
  window: ScheduleWindow;
  banner: {
    /** Primera línea del título; la segunda es «hasta N % menos», calculada de las ofertas. */
    title: string;
    copy: string;
    /** Nombre de la cuenta regresiva para el lector de pantalla. */
    countdownLabel: string;
    /** Lleva a `/catalogo?ofertas=1`. */
    button: string;
    listTitle: string;
    image: { desktop: string; mobile: string };
  };
  /** Lo que ve quien llega a `#ofertas` con la campaña terminada (`DsOfertas`). */
  ended: { title: string; copy: string; button: string };
  /** De qué archivos de `joda-images` salen las imágenes; solo lo lee `home-images`. */
  sources: { banner: string; photos: string };
  offers: readonly OfferEntry[];
};

export const OFFER_BANNER_SIZE = {
  desktop: { width: 1536, height: 640 },
  mobile: { width: 896, height: 1600 },
} as const;

function sealed(slug: string, volumeMl: number, concentration?: Concentration): OfferTarget {
  return { slug, format: "sealed", volumeMl, ...(concentration ? { concentration } : {}) };
}

function tester(slug: string, volumeMl: number, concentration?: Concentration): OfferTarget {
  return { slug, format: "tester", volumeMl, ...(concentration ? { concentration } : {}) };
}

/** `[clave, nombre, antes, ahora, destino, foto]` */
type Row = [string, string, string, string, OfferTarget | null, string | null];

const EDP = "Eau de Parfum";
const EDT = "Eau de Toilette";

// Lista «JODA Ofertas de Navidad 2026», en su orden (32).
const ROWS: readonly Row[] = [
  [
    "cdn-urban-man-elixir",
    "Armaf Club de Nuit Urban Man Elixir 105 ml sellado",
    "240000",
    "204000",
    sealed("armaf-club-de-nuit-urban-man-elixir", 105),
    "club de nuit urban man elixir sellado.jpeg",
  ],
  [
    "odyssey-aqua",
    "Armaf Odyssey Aqua EDP sellado",
    "250000",
    "207000",
    sealed("armaf-odyssey-aqua-edp", 100, EDP),
    "odyssey aqua.webp",
  ],
  [
    "odyssey-bahamas",
    "Armaf Odyssey Bahamas sellado",
    "220000",
    "126000",
    sealed("armaf-odyssey-bahamas", 100),
    "Odyssey Bahamas.jpg",
  ],
  [
    "odyssey-candee",
    "Armaf Odyssey Candee 100 ml sellado",
    "160000",
    "112000",
    sealed("armaf-odyssey-candee", 100),
    "Odyssey Candee.jpeg",
  ],
  [
    "odyssey-limoni",
    "Armaf Odyssey Limoni EDP sellado",
    "180000",
    "122000",
    sealed("armaf-odyssey-limoni", 0, EDP),
    "Odyssey Limoni.jpg",
  ],
  [
    "odyssey-mandarin-sky-elixir",
    "Armaf Odyssey Mandarin Sky Elixir sellado",
    "255000",
    "205000",
    sealed("armaf-odyssey-mandarin-sky-elixir", 100),
    "mandarin sky elixir.jpeg",
  ],
  [
    "odyssey-pink-pop",
    "Armaf Odyssey Pink Pop EDP sellado",
    "200000",
    "146000",
    sealed("armaf-odyssey-pink-pop", 0, EDP),
    "ODYSSEYPINKPOPEDP-1.avif",
  ],
  [
    "burberry-her",
    "Burberry Her EDP sellado",
    "610000",
    "525000",
    sealed("burberry-her-edp", 100, EDP),
    "burberry her edp.png",
  ],
  [
    "212-men-nyc",
    "Carolina Herrera 212 Men NYC EDT 100 ml",
    "460000",
    "407000",
    sealed("carolina-herrera-212-nyc-men-edt", 100, EDT),
    "212 nyc man.jpeg",
  ],
  [
    "212-men-nyc-tester",
    "Carolina Herrera 212 Men NYC EDT 100 ml tester",
    "400000",
    "350000",
    tester("carolina-herrera-212-nyc-men-edt", 100, EDT),
    "212 Nyc men tester",
  ],
  [
    "212-vip-black-tester",
    "Carolina Herrera 212 VIP Black EDP 100 ml tester",
    "440000",
    "385000",
    tester("carolina-herrera-tester-212-vip-black-edp", 100, EDP),
    "tester 212 vip black.jpeg",
  ],
  [
    "212-vip-rose-elixir-tester",
    "Carolina Herrera 212 VIP Rosé Elixir 80 ml tester",
    "440000",
    "390000",
    tester("carolina-herrera-212-vip-rose-elixir", 80),
    "212 vip rose elixir 80 ml tester.jpeg",
  ],
  [
    "good-girl-blush-tester",
    "Carolina Herrera Good Girl Blush EDP 80 ml tester",
    "560000",
    "485000",
    tester("carolina-herrera-good-girl-blush-edp-80-ml", 80, EDP),
    "tester Blush.jpeg",
  ],
  [
    "good-girl-blush-elixir-tester",
    "Carolina Herrera Good Girl Blush Elixir 80 ml tester",
    "555000",
    "479000",
    tester("carolina-herrera-good-girl-blush-elixir", 80),
    "tester blush elixir.webp",
  ],
  [
    "kit-light-blue",
    "Dolce & Gabbana Kit Light Blue EDT (set de 3 piezas)",
    "580000",
    "455000",
    sealed("dolce-y-gabbana-kit-light-blue-fem-100-ml-10-ml-10-ml", 0, EDT),
    "KIT Light Blue EDT 100 ML + 10 ML + BL.jpeg",
  ],
  [
    "acqua-di-gioia",
    "Giorgio Armani Acqua di Gioia EDP sellado",
    "605000",
    "530000",
    sealed("giorgio-armani-acqua-di-gioia", 0, EDP),
    "acqua di gioia femenino.jpg",
  ],
  [
    "set-acqua-di-gio",
    "Giorgio Armani Set Acqua di Giò EDT",
    "780000",
    "655000",
    sealed("giorgio-armani-set-acqua-di-gio-edt", 0, EDT),
    "Set Acqua Di Gio EDT.webp",
  ],
  [
    "halloween-man-tester",
    "J. del Pozo Halloween Man EDT tester",
    "200000",
    "169000",
    tester("halloween-tester-halloween-man-edt-125-ml", 125, EDT),
    "halloween man edt tester.jpeg",
  ],
  [
    "i-want-choo",
    "Jimmy Choo I Want Choo Le Parfum 100 ml",
    "670000",
    "570000",
    sealed("jimmy-choo-i-want-choo-le-parfum", 100),
    null,
  ],
  [
    "jouri",
    "Lattafa Jouri EDP 100 ml sellado",
    "195000",
    "153000",
    sealed("lattafa-jouri-edp", 100, EDP),
    "lattafa jouri edp.jpg",
  ],
  [
    "rave-now-women",
    "Lattafa Rave Now Women EDP sellado",
    "170000",
    "129000",
    sealed("lattafa-rave-now-women", 0, EDP),
    "lattafa rave now woman.webp",
  ],
  [
    "yara-candy",
    "Lattafa Yara Candy 100 ml sellado",
    "195000",
    "155000",
    sealed("lattafa-yara-candy-edp", 100),
    "yara candy.jpg",
  ],
  [
    "yara-elixir",
    "Lattafa Yara Elixir 100 ml sellado",
    "205000",
    "155000",
    sealed("lattafa-yara-elixir", 100),
    "lattafa yara elixir.webp",
  ],
  [
    "lady-million",
    "Paco Rabanne Lady Million EDP 80 ml sellado",
    "620000",
    "482000",
    sealed("paco-rabanne-lady-million-edp", 80, EDP),
    "Lady Million EDP 80 ML.jpeg",
  ],
  [
    "one-million-lucky-tester",
    "Paco Rabanne One Million Lucky EDT tester",
    "485000",
    "397000",
    tester("paco-rabanne-tester-one-million-lucky-100-ml", 100, EDT),
    "one million lucky tester.jpeg",
  ],
  [
    "hawas-diva",
    "Rasasi Hawas Diva 100 ml sellado",
    "270000",
    "210000",
    sealed("rasasi-hawas-diva", 100),
    "hawas dia.png",
  ],
  [
    "hawas-ice",
    "Rasasi Hawas Ice 100 ml sellado",
    "235000",
    "162000",
    sealed("rasasi-hawas-ice", 100),
    "hawas ice.jpg",
  ],
  [
    "hawas-kobra",
    "Rasasi Hawas Kobra 100 ml sellado",
    "230000",
    "170000",
    sealed("rasasi-hawas-kobra", 100),
    "hawas kobra.jpg",
  ],
  [
    "hawas-tropical",
    "Rasasi Hawas Tropical 100 ml sellado",
    "225000",
    "165000",
    sealed("rasasi-hawas-tropical", 100),
    "hawas tropical.jpg",
  ],
  [
    "hawas-verde",
    "Rasasi Hawas Verde 100 ml sellado",
    "265000",
    "205000",
    sealed("rasasi-hawas-verde", 100),
    "Hawas Verde.jpeg",
  ],
  [
    "donna-born-in-roma",
    "Valentino Donna Born in Roma EDP sellado",
    "785000",
    "660000",
    sealed("valentino-donna-born-in-roma-edp", 100, EDP),
    "Valentino Donna Born in Roma EDP.webp",
  ],
  [
    "erba-pura-tester",
    "Xerjoff Erba Pura EDP tester",
    "880000",
    "780000",
    tester("xerjoff-tester-erba-pura", 100, EDP),
    "Xerjoff Erba Pura tester.webp",
  ],
];

export const ACTIVE_CAMPAIGN: Campaign = {
  id: "navidad-2026",
  navLabel: "Navidad",
  window: CHRISTMAS_WINDOW,
  banner: {
    title: "Ofertas de Navidad",
    copy: "Perfumes con precio navideño hasta el 1 de enero. Envíos a todo el país.",
    countdownLabel: "Tiempo que queda de la oferta",
    button: "Ver todas las ofertas",
    listTitle: "En oferta ahora",
    image: {
      desktop: "/images/banners/oferta-desktop.webp",
      mobile: "/images/banners/oferta-mobile.webp",
    },
  },
  ended: {
    title: "Las ofertas de Navidad terminaron",
    copy: "Los productos siguen disponibles a precio normal.",
    button: "Ver el catálogo",
  },
  sources: {
    banner: "01-web/banners/navidad-oferta.webp",
    photos: "Campaña Navidad/productos",
  },
  offers: ROWS.map(([key, name, beforePyg, offerPyg, target, photo]) => ({
    key,
    name,
    beforePyg,
    offerPyg,
    target,
    photo,
  })),
};

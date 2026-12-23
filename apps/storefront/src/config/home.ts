// Configuración del inicio (WP-S11), según la maqueta `joda-images/03-maqueta`: rutas de imagen,
// títulos, orden y fechas viven acá y no en los componentes. Las imágenes las genera
// `pnpm --filter @joda/storefront home-images`.
//
// Un enlace con `href: null` todavía no tiene destino y NO se dibuja (Combos y Navidad llegan con
// WP-S12). La fecha de fin de la campaña la manda José: 31/12/2026 23:59, hora de Paraguay.

export type ScheduleWindow = {
  /** ISO 8601 con zona; `null` = sin límite. */
  startsAt: string | null;
  endsAt: string | null;
};

export type ActionLink = { label: string; href: string | null };

export type HeroSlide = ScheduleWindow & {
  id: "navidad" | "decants" | "relojes";
  eyebrow: string;
  title: string;
  /** Segunda parte del título, resaltada. */
  accent?: string;
  copy: string;
  /** Formatos de decant como accesos directos (ml). */
  formats?: readonly number[];
  primary: ActionLink;
  secondary?: ActionLink;
  /** Botón que se muestra si ninguno de los anteriores tiene destino todavía. */
  fallback?: ActionLink;
  image: { desktop: string; mobile: string };
  /** `light`: texto claro sobre foto oscura; `dark`: texto oscuro sobre foto clara. */
  tone: "light" | "dark";
  /** Color del fondo de la foto bajo el texto: se ve mientras carga. */
  surface: string;
  /** Solo si hay al menos un reloj en el catálogo. */
  requiresWatches?: boolean;
};

export const HERO_IMAGE_SIZE = {
  desktop: { width: 1536, height: 640 },
  mobile: { width: 896, height: 1120 },
} as const;

/** Fin de la campaña de Navidad (manda José, no la maqueta, que decía 24/12). */
export const CHRISTMAS_WINDOW: ScheduleWindow = {
  startsAt: "2026-12-21T00:00:00-03:00",
  endsAt: "2026-12-31T23:59:59-03:00",
};

export const HERO_SLIDES: readonly HeroSlide[] = [
  {
    id: "navidad",
    ...CHRISTMAS_WINDOW,
    eyebrow: "Navidad",
    title: "Regalá perfume",
    accent: "esta Navidad.",
    // Combos y ofertas todavía no existen en la tienda: WP-S12 vuelve al texto de la maqueta.
    copy: "Perfumes, decants y relojes para regalar.",
    primary: { label: "Ver ofertas de Navidad", href: null },
    secondary: { label: "Armar un combo", href: null },
    fallback: { label: "Ver el catálogo", href: "/catalogo" },
    image: {
      desktop: "/images/banners/navidad-desktop.webp",
      mobile: "/images/banners/navidad-mobile.webp",
    },
    tone: "light",
    surface: "#9c2f32",
  },
  {
    id: "decants",
    startsAt: null,
    endsAt: null,
    eyebrow: "Decants · 3 · 5 · 10 ml",
    title: "Tu próximo perfume.",
    accent: "A tu medida.",
    copy: "Probá una fragancia en decant o elegí el frasco completo.",
    formats: [3, 5, 10],
    primary: { label: "Encontrar mi decant", href: "/catalogo?categoria=decants" },
    secondary: { label: "Ver perfumes", href: "/catalogo?categoria=perfumes" },
    image: {
      desktop: "/images/banners/decants-desktop.webp",
      mobile: "/images/banners/decants-mobile.webp",
    },
    tone: "dark",
    surface: "#c9c2b6",
  },
  {
    id: "relojes",
    startsAt: null,
    endsAt: null,
    eyebrow: "Relojes Casio",
    title: "Un reloj para",
    accent: "todos los días.",
    copy: "Conocé la colección de relojes Casio.",
    primary: { label: "Ver relojes", href: "/catalogo?categoria=relojes" },
    image: {
      desktop: "/images/banners/relojes-desktop.webp",
      mobile: "/images/banners/relojes-mobile.webp",
    },
    tone: "light",
    surface: "#64472a",
    requiresWatches: true,
  },
];

/** Cada cuánto avanza solo el slider (no avanza si se pide menos movimiento). */
export const HERO_AUTOPLAY_MS = 6000;

/** Menú principal, en el orden de la maqueta. */
export const MAIN_NAV: readonly ActionLink[] = [
  { label: "Perfumes", href: "/catalogo?categoria=perfumes" },
  { label: "Decants", href: "/catalogo?categoria=decants" },
  { label: "Relojes", href: "/catalogo?categoria=relojes" },
  { label: "Combos", href: null },
  { label: "Navidad", href: null },
];

export const hasHref = (link: ActionLink): link is { label: string; href: string } =>
  link.href !== null;

export const TRUST_POINTS = [
  { title: "Perfumes originales", detail: "Sellados y decants" },
  { title: "Decants desde 3 ml", detail: "Probá antes de comprar" },
  { title: "Envíos a todo el país", detail: "Delivery o transportadora" },
  { title: "Pedí por WhatsApp", detail: "Te asesoramos" },
] as const;

export const PRODUCT_COVERS = {
  title: "Conocé todos nuestros productos",
  subtitle: "Tres formas de elegir: el frasco completo, un decant para probar o un reloj.",
  width: 1248,
  height: 832,
  items: [
    {
      title: "Perfumes enteros",
      subtitle: "Frascos sellados",
      href: "/catalogo?categoria=perfumes",
      image: "/images/portadas/perfumes-enteros.webp",
    },
    {
      title: "Decants",
      subtitle: "3, 5 y 10 ml",
      href: "/catalogo?categoria=decants",
      image: "/images/portadas/decants.webp",
    },
    {
      title: "Relojes",
      subtitle: "Casio originales",
      href: "/catalogo?categoria=relojes",
      image: "/images/portadas/relojes.webp",
    },
  ],
} as const;

export const STYLE_COVERS = {
  title: "Elegí tu estilo",
  subtitle: "Para él, para ella o por tipo de perfume.",
  /** Cada portada es `<base>-<ancho>.webp`, 4:5. */
  widths: [480, 800, 1200],
  items: [
    {
      title: "Masculinos",
      href: "/catalogo?genero=masculino",
      base: "/images/categorias/masculinos",
    },
    { title: "Femeninos", href: "/catalogo?genero=femenino", base: "/images/categorias/femeninos" },
    { title: "Nicho", href: "/catalogo?tipo=nicho", base: "/images/categorias/nicho" },
    { title: "Diseñador", href: "/catalogo?tipo=disenador", base: "/images/categorias/disenador" },
    { title: "Árabe", href: "/catalogo?tipo=arabe", base: "/images/categorias/arabe" },
  ],
} as const;

export const BEST_SELLERS = {
  title: "Los más vendidos",
  tabs: [
    { id: "perfumes", label: "Perfumes", href: "/catalogo?categoria=perfumes" },
    { id: "decants", label: "Decants", href: "/catalogo?categoria=decants" },
    { id: "watches", label: "Relojes", href: "/catalogo?categoria=relojes" },
  ],
} as const;

export const HOME_WATCHES = {
  title: "Relojes",
  subtitle: "Completá el regalo o el estilo.",
  href: "/catalogo?categoria=relojes",
  slugs: [
    "casio-b650wc-5adf",
    "casio-mdv-107d-1a1vdf",
    "casio-mtp-b190l-2b",
    "casio-mtp-m305l-1a2vdf",
  ],
} as const;

export const DECANTS_GUIDE = {
  title: "Probá antes de comprar el frasco",
  copy: "Un decant es una porción del perfume original, en 3, 5 o 10 ml.",
  link: { label: "Cómo funcionan", href: "/como-funcionan-los-decants" },
  steps: [
    { title: "Elegí el perfume", detail: "Cualquiera del catálogo." },
    { title: "Elegí el formato", mobileTitle: "Elegí 3, 5 o 10 ml", detail: "3, 5 o 10 ml." },
    {
      title: "Recibilo",
      mobileTitle: "Recibilo o retiralo",
      detail: "Envío o retiro, vos elegís.",
    },
  ],
} as const;

export type Review = { text: string; author: string; city: string };
export type InstagramPost = { image: string; alt: string; url: string };

/** SOLO contenido real y con permiso: con las dos listas vacías la sección no se muestra. */
export const REVIEWS: readonly Review[] = [];
export const INSTAGRAM_POSTS: readonly InstagramPost[] = [];

export const CLOSING = {
  title: "¿No sabés cuál elegir?",
  copy: "Te asesoramos por WhatsApp y armamos tu pedido.",
  button: "Escribinos por WhatsApp",
  mobileButton: "Pedir por WhatsApp",
} as const;

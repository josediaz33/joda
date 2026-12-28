// Combos de decants (WP-S12). Precios CONFIRMADOS por José (se pueden cambiar acá); `visible: false`
// oculta un combo. «Por separado» y el ahorro se calculan con el catálogo, nunca se escriben a mano.
// Un tamaño no se muestra si algún perfume no lo tiene o si el combo no resulta más barato.

export const COMBO_SIZES_ML = [5, 10] as const;
export type ComboSize = (typeof COMBO_SIZES_ML)[number];

export type ComboConfig = {
  /** Estable: la bolsa guardada usa `combo-<id>-<ml>` y la foto es `/images/combos/<id>.webp`. */
  id: string;
  name: string;
  visible: boolean;
  pricesPyg: Record<ComboSize, string>;
  items: readonly { slug: string; label: string }[];
};

export const COMBOS_TEXT = {
  title: "Combos de decants",
  subtitle: "Varios perfumes para probar o regalar, a mejor precio que por separado.",
  badge: "Combo",
  button: "Pedir",
  separate: "Por separado:",
} as const;

export const COMBOS: readonly ComboConfig[] = [
  {
    id: "clasicos-caballeros",
    name: "Clásicos Caballeros",
    visible: true,
    pricesPyg: { 5: "235000", 10: "415000" },
    items: [
      { slug: "dior-sauvage-edt", label: "Sauvage EDT" },
      { slug: "giorgio-armani-acqua-di-gio-parfum", label: "Acqua di Giò Parfum" },
      { slug: "chanel-bleu-de-chanel-edt", label: "Bleu de Chanel EDT" },
      { slug: "paco-rabanne-invictus-parfum", label: "Invictus Parfum" },
    ],
  },
  {
    id: "arabes-mas-pedidos",
    name: "Árabes más pedidos",
    visible: true,
    pricesPyg: { 5: "130000", 10: "195000" },
    items: [
      { slug: "lattafa-khamrah-qahwa-edp", label: "Khamrah Qahwa" },
      { slug: "rasasi-hawas-ice", label: "Hawas Ice" },
      { slug: "afnan-9pm-night-out", label: "9PM Night Out" },
      { slug: "armaf-club-de-nuit-urban-man-elixir", label: "CDN Urban Man Elixir" },
    ],
  },
  {
    id: "dulces-para-ella",
    name: "Dulces para Ella",
    visible: true,
    pricesPyg: { 5: "115000", 10: "170000" },
    items: [
      { slug: "lattafa-yara-candy-edp", label: "Yara Candy" },
      { slug: "lattafa-eclaire-edp", label: "Eclaire" },
      { slug: "lattafa-yara-rosa-edp", label: "Yara Rosa" },
      { slug: "sabrina-carpenter-sweeth-tooth-edp-75-ml", label: "Sweet Tooth" },
    ],
  },
  {
    id: "noche-y-citas",
    name: "Noche y Citas",
    visible: true,
    pricesPyg: { 5: "245000", 10: "445000" },
    items: [
      {
        slug: "emporio-armani-stronger-with-you-intensely",
        label: "Stronger With You Intensely",
      },
      { slug: "jean-paul-gaultier-le-male-elixir-parfum", label: "Le Male Elixir" },
      { slug: "azzaro-the-most-wanted-parfum", label: "The Most Wanted Parfum" },
      { slug: "valentino-born-in-roma-intense", label: "Born in Roma Intense" },
    ],
  },
  {
    id: "elegantes-para-ella",
    name: "Elegantes para Ella",
    visible: true,
    pricesPyg: { 5: "240000", 10: "440000" },
    items: [
      { slug: "yves-saint-laurent-libre-edp", label: "Libre EDP" },
      { slug: "dior-miss-dior-parfum", label: "Miss Dior Parfum" },
      { slug: "carolina-herrera-good-girl-blush-elixir", label: "Good Girl Blush Elixir" },
      { slug: "valentino-donna-born-in-roma-edp", label: "Donna Born in Roma" },
    ],
  },
  {
    id: "frescos-de-verano",
    name: "Frescos de Verano",
    visible: true,
    pricesPyg: { 5: "140000", 10: "220000" },
    items: [
      { slug: "rasasi-hawas-tropical", label: "Hawas Tropical" },
      { slug: "issey-miyake-l-eau-d-issey-pour-homme-edt-125-ml", label: "L'Eau d'Issey" },
      { slug: "dolce-y-gabbana-light-blue-edt-100-ml", label: "Light Blue" },
      { slug: "armaf-odyssey-aqua-edp", label: "Odyssey Aqua" },
    ],
  },
  {
    id: "nicho-descubrimiento",
    name: "Nicho para Descubrir",
    visible: true,
    pricesPyg: { 5: "445000", 10: "785000" },
    items: [
      { slug: "parfums-de-marly-layton", label: "Layton" },
      { slug: "xerjoff-naxos", label: "Naxos" },
      { slug: "creed-aventus-edp", label: "Aventus" },
      { slug: "xerjoff-tester-erba-pura", label: "Erba Pura" },
    ],
  },
  {
    id: "el-y-ella",
    name: "Él y Ella",
    visible: true,
    pricesPyg: { 5: "110000", 10: "200000" },
    items: [
      { slug: "jean-paul-gaultier-le-male-le-parfum", label: "Le Male Le Parfum" },
      { slug: "jean-paul-gaultier-la-belle-le-parfum", label: "La Belle Le Parfum" },
    ],
  },
];

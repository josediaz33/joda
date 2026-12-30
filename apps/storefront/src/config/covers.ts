// Correspondencia portada → slug (WP-S10). Rutas relativas a la carpeta `joda-images`, que es de
// José y no se versiona. `pnpm storefront:covers` las convierte en `apps/storefront/covers/*.webp`,
// que sí se versionan: el CI y la publicación no necesitan `joda-images`.
//
// - `decant`: portada con el frasco y los tres decants. Solo se usa si el producto vende decants.
// - `sealed`: foto del sellado o tester, si el producto NO vende decants.
// - `bottle`: foto del frasco solo que muestra «Perfumes» (WP-S19); el script la compone centrada en
//   el molde. Si apunta a la misma portada que `decant`, se recorta el frasco de ella. Sin `bottle`,
//   «Perfumes» usa la foto `sealed`; y si el producto vende decants, el marcador «JODA».
//
// Una versión (EDT, EDP, Elixir, Parfum) que el archivo o la etiqueta no confirman NO va acá: va a
// `PENDING_COVERS` con la pregunta.

export type CoverKind = "decant" | "sealed" | "bottle";

export type Covers = Readonly<Record<string, Partial<Record<CoverKind, string>>>>;

/** Portada compuesta o dudosa: está en `joda-images/Catalogo/_nuevas/<slug>.png`. */
/** `item` es su número en la hoja de contacto: no se reutiliza ni se renumera. */
export type PendingCover = { item: number; kind: CoverKind; note: string };

export type PendingCovers = Readonly<Record<string, PendingCover>>;

/**
 * APROBACIÓN DE JOSÉ: agregá acá el slug de cada portada pendiente que apruebes (una por línea) y
 * corré `pnpm storefront:covers`. Lo que no está en esta lista sale con placeholder.
 */
export const APPROVED_COVERS: readonly string[] = [
  "ariana-grande-cloud-edp",
  "armaf-shk-saoud-alkaabi-2",
  "azzaro-chrome-parfum",
  "bharara-king-edp",
  "carolina-herrera-good-girl-edp-80-ml",
  "dior-addict-peachy-glow-edp-100-ml",
  "dior-addict-purple-glow-edp-100-ml",
  "dior-addict-rosy-glow-edp-100-ml",
  "dumont-paris-nitro-red-edp-100-ml",
  "lattafa-hayaati-black",
  "lattafa-khamrah-edp",
  "lorenzo-pazzaglia-tropikalys-karma",
  "maison-alhambra-jean-lowe-vibe",
  "rasasi-hawas-black",
  "xerjoff-coro-edp",
  "yves-saint-laurent-myslf-l-absolut-parfum",
  "ariana-grande-moonlight",
  // Testers con su caja (ítems 28 y 31).
  "antonio-banderas-tester-blue-seduction-edt-100-ml",
  "antonio-banderas-tester-power-of-seduction-edt-100-ml",
  // WP-S23 (ítems 33 a 50, sin el 44): aprobadas por criterio del pedido, sin que José las haya visto.
  "armaf-club-de-nuit-iconic-edp",
  "armaf-odyssey-artisto",
  "armaf-odyssey-limoni",
  "armaf-odyssey-mandarin-sky-elixir",
  "armaf-odyssey-pink-pop",
  "carolina-herrera-212-vip-rose-elixir",
  "carolina-herrera-good-girl-blush-edp-80-ml",
  "dolce-y-gabbana-kit-light-blue-fem-100-ml-10-ml-10-ml",
  "giorgio-armani-acqua-di-gioia",
  "giorgio-armani-set-acqua-di-gio-edt",
  "jimmy-choo-i-want-choo-le-parfum",
  "lattafa-asad-elixir",
  "lattafa-jouri-edp",
  "lattafa-khamrah-waha",
  "lattafa-rave-now-women",
  "lattafa-yara-elixir",
  "maison-alhambra-your-touch-intense",
];

const UNSEEN = "Aprobada por criterio del pedido; José no la vio.";

export const PENDING_COVERS: PendingCovers = {
  "ariana-grande-cloud-edp": {
    item: 3,
    kind: "sealed",
    note: "Compuesta, frasco solo (internet).",
  },
  "armaf-shk-saoud-alkaabi-2": {
    item: 4,
    kind: "sealed",
    note: "Compuesta, frasco solo (internet: SHK II).",
  },
  "azzaro-chrome-parfum": { item: 5, kind: "decant", note: "Compuesta (frasco de internet)." },
  "bharara-king-edp": { item: 7, kind: "decant", note: "Compuesta (frasco de internet)." },
  "carolina-herrera-good-girl-edp-80-ml": {
    item: 8,
    kind: "sealed",
    note: "Compuesta, frasco solo (internet).",
  },
  "dior-addict-peachy-glow-edp-100-ml": {
    item: 10,
    kind: "sealed",
    note: "Compuesta, frasco solo (internet).",
  },
  "dior-addict-purple-glow-edp-100-ml": {
    item: 11,
    kind: "sealed",
    note: "Compuesta, frasco solo (internet).",
  },
  "dior-addict-rosy-glow-edp-100-ml": {
    item: 12,
    kind: "sealed",
    note: "Compuesta, frasco solo (internet).",
  },
  "dumont-paris-nitro-red-edp-100-ml": {
    item: 15,
    kind: "sealed",
    note: "Compuesta, frasco solo (internet).",
  },
  "lattafa-hayaati-black": { item: 17, kind: "decant", note: "Compuesta (frasco de internet)." },
  "lattafa-khamrah-edp": {
    item: 18,
    kind: "sealed",
    note: "Compuesta con la foto de frasco y caja de «Fotos Catalogo Joda».",
  },
  "lorenzo-pazzaglia-tropikalys-karma": {
    item: 19,
    kind: "decant",
    note: "Compuesta (frasco de internet).",
  },
  "maison-alhambra-jean-lowe-vibe": {
    item: 20,
    kind: "sealed",
    note: "Compuesta, frasco solo (internet).",
  },
  "rasasi-hawas-black": { item: 21, kind: "sealed", note: "Compuesta, frasco solo (internet)." },
  "xerjoff-coro-edp": { item: 23, kind: "decant", note: "Compuesta." },
  "yves-saint-laurent-myslf-l-absolut-parfum": { item: 25, kind: "decant", note: "Compuesta." },
  "ariana-grande-moonlight": {
    item: 26,
    kind: "decant",
    note: "Compuesta: «Ariana Grande Moonlight.png» de Catalogo sale con el pompón cortado.",
  },
  "antonio-banderas-tester-power-of-seduction-edt-100-ml": {
    item: 28,
    kind: "sealed",
    note: "Frasco y caja tester juntos (internet). La foto es chica.",
  },
  "antonio-banderas-tester-blue-seduction-edt-100-ml": {
    item: 31,
    kind: "sealed",
    note: "Frasco con tapa, de frente, y la caja tester real (dos fotos de internet).",
  },
  "armaf-club-de-nuit-iconic-edp": {
    item: 33,
    kind: "decant",
    note: `Compuesta (Fotos Catalogo Joda). ${UNSEEN}`,
  },
  "armaf-odyssey-artisto": {
    item: 34,
    kind: "decant",
    note: `Compuesta (frasco de internet). ${UNSEEN}`,
  },
  "armaf-odyssey-limoni": {
    item: 35,
    kind: "sealed",
    note: `Frasco solo, recortado de la foto de campaña. ${UNSEEN}`,
  },
  "armaf-odyssey-mandarin-sky-elixir": {
    item: 36,
    kind: "sealed",
    note: `Frasco solo (foto de campaña). ${UNSEEN}`,
  },
  "armaf-odyssey-pink-pop": {
    item: 37,
    kind: "sealed",
    note: `Frasco solo (foto de campaña). ${UNSEEN}`,
  },
  "carolina-herrera-212-vip-rose-elixir": {
    item: 38,
    kind: "sealed",
    note: `Frasco solo, recortado de la foto de campaña. ${UNSEEN}`,
  },
  "carolina-herrera-good-girl-blush-edp-80-ml": {
    item: 39,
    kind: "sealed",
    note: `Frasco solo, recortado de la foto de campaña. ${UNSEEN}`,
  },
  "dolce-y-gabbana-kit-light-blue-fem-100-ml-10-ml-10-ml": {
    item: 40,
    kind: "sealed",
    note: `El set completo (foto de campaña). ${UNSEEN}`,
  },
  "giorgio-armani-acqua-di-gioia": {
    item: 41,
    kind: "sealed",
    note: `Frasco solo (foto de campaña). ${UNSEEN}`,
  },
  "giorgio-armani-set-acqua-di-gio-edt": {
    item: 42,
    kind: "sealed",
    note: `El set completo (foto de campaña). ${UNSEEN}`,
  },
  "jimmy-choo-i-want-choo-le-parfum": {
    item: 43,
    kind: "sealed",
    note: `Frasco solo (internet). ${UNSEEN}`,
  },
  "l-affair-alora-edp": {
    item: 44,
    kind: "decant",
    note: "PENDIENTE: la caja dice Extrait de Parfum y la ficha, EDP. No se publica.",
  },
  "lattafa-asad-elixir": {
    item: 45,
    kind: "decant",
    note: `Compuesta (frasco de internet). ${UNSEEN}`,
  },
  "lattafa-jouri-edp": {
    item: 46,
    kind: "sealed",
    note: `Frasco solo, recortado de la foto de campaña. ${UNSEEN}`,
  },
  "lattafa-khamrah-waha": {
    item: 47,
    kind: "decant",
    note: `Compuesta (frasco de internet). ${UNSEEN}`,
  },
  "lattafa-rave-now-women": {
    item: 48,
    kind: "sealed",
    note: `Frasco solo, recortado de la foto de campaña. ${UNSEEN}`,
  },
  "lattafa-yara-elixir": {
    item: 49,
    kind: "decant",
    note: `Compuesta (frasco de internet). ${UNSEEN}`,
  },
  "maison-alhambra-your-touch-intense": {
    item: 50,
    kind: "decant",
    note: `Compuesta (frasco de internet). ${UNSEEN}`,
  },
};

/** `replacedBy`: la portada se rehízo y ahora es ese ítem. */
export type ResolvedSheetItem = { item: number; slug: string; note: string; replacedBy?: number };

/** Ítems de la hoja de contacto que ya se cerraron sin aprobación: conservan su número. */
export const RESOLVED_SHEET_ITEMS: readonly ResolvedSheetItem[] = [
  {
    item: 6,
    slug: "azzaro-the-most-wanted-edp-intense",
    note: "Publicada «Azzaro The Most Wanted EDP Intense.png».",
  },
  {
    item: 13,
    slug: "dior-sauvage-edt",
    note: "Publicada «DIOR SAUVAGE EDT.png»: el archivo decía EDP por error.",
  },
  {
    item: 16,
    slug: "givenchy-irresistible-edp-80-ml",
    note: "Publicada «Irresistible Givenchy.png»: es el EDP.",
  },
  {
    item: 22,
    slug: "valentino-born-in-roma-intense",
    note: "Publicada «VALENTINO.png»: es Uomo Born in Roma Intense.",
  },
  {
    item: 24,
    slug: "yves-saint-laurent-black-opium-red-velvet",
    note: "Publicada la foto «Over Red»: es ese perfume.",
  },
  {
    item: 1,
    slug: "antonio-banderas-tester-blue-seduction-edt-100-ml",
    note: "Sin caja: se rehízo con la caja tester. Ver el ítem 27.",
    replacedBy: 27,
  },
  {
    item: 2,
    slug: "antonio-banderas-tester-power-of-seduction-edt-100-ml",
    note: "Sin caja: se rehízo con la caja tester. Ver el ítem 28.",
    replacedBy: 28,
  },
  {
    item: 9,
    slug: "carolina-herrera-tester-good-girl-edp-80-ml",
    note: "Sin caja: se rehízo con la caja tester. Ver el ítem 29.",
    replacedBy: 29,
  },
  {
    item: 14,
    slug: "dior-tester-homme-sport-edt-125-ml",
    note: "Sin caja: se rehízo con la caja tester. Ver el ítem 30.",
    replacedBy: 30,
  },
  {
    item: 27,
    slug: "antonio-banderas-tester-blue-seduction-edt-100-ml",
    note: "El frasco salía sin tapa y sin su frente. Ver el ítem 31.",
    replacedBy: 31,
  },
  {
    item: 29,
    slug: "carolina-herrera-tester-good-girl-edp-80-ml",
    note: "La ficha se unió al sellado (WP-S14): ya no se publica aparte.",
  },
  {
    item: 30,
    slug: "dior-tester-homme-sport-edt-125-ml",
    note: "La ficha se unió a la del decant (WP-S14): ya no se publica aparte.",
  },
  {
    item: 32,
    slug: "azzaro-forever-wanted-elixir",
    note: "Verificado (material oficial de Azzaro): se publica «Azzaro forever wanted.png».",
  },
];

export const COVERS: Covers = {
  "afnan-9am-pour-femme-coral": { decant: "Catalogo/9AM Pour Femme.png" },
  "afnan-9pm-black": { decant: "Catalogo/9PM BLACK.png" },
  "afnan-9pm-black-d": { decant: "Catalogo/9PM BLACK.png" },
  "afnan-9pm-elixir": { decant: "Catalogo/9PM Elixir.png" },
  "afnan-9pm-night-out": {
    decant: "Catalogo/9PM Night Out.png",
    bottle: "Fotos Catalogo Joda/9PM Night Out.png",
  },
  "afnan-9pm-rebel": { decant: "Catalogo/9PM Rebel.png" },
  "afnan-9pm-rebel-d": { decant: "Catalogo/9PM Rebel.png" },
  "afnan-supremacy-collectors-edition": {
    decant: "Catalogo/Supremacy Collectors Edition.png",
    bottle: "Fotos Catalogo Joda/Supremacy Collectors Edition.png",
  },
  "afnan-thurati-electric-edp": { decant: "Catalogo/Turathi Electric.png" },
  "al-haramain-amber-oud-aqua-dubai-extrait-de-parfum": {
    decant: "Catalogo/Al Haramain Aqua Dubai.png",
  },
  "al-haramain-amber-oud-dubai-night": {
    decant: "Catalogo/Al Haramain Dubai Night.png",
    bottle: "Fotos Catalogo Joda/Al Haramain Dubai Night.png",
  },
  "al-haramain-amber-oud-gold-edition": {
    decant: "Catalogo/Al Haramain Gold Edition.png",
    bottle: "Fotos Catalogo Joda/Al Haramain Gold Edition.png",
  },
  "armaf-club-de-nuit-maleka-edp": { sealed: "Catalogo/SELLADOS/Club de Nuit Maleka.jpg" },
  "armaf-club-de-nuit-precieux": {
    decant: "Catalogo/PRECIEUX.png",
    bottle: "Fotos Catalogo Joda/Club de Nuit Precieux.png",
  },
  "armaf-club-de-nuit-sillage": { decant: "Catalogo/CLUB DE NUIT SILLAGE.png" },
  "armaf-club-de-nuit-urban-man-elixir": {
    decant: "Catalogo/URBAN MAN ELIXIR.png",
    bottle: "Catalogo/URBAN MAN ELIXIR.png",
  },
  "armaf-eter-arabian-sky": { sealed: "Catalogo/SELLADOS/Armaf Arabian Sky.png" },
  "armaf-kit-odyssey-mandarin-sky": { sealed: "Catalogo/SELLADOS/kit-mandarin.jpg" },
  // Con la ficha del sellado unida (WP-S14), su foto del frasco es la de esta.
  "armaf-odyssey-aqua-edp": {
    decant: "Catalogo/Odyssey Aqua.png",
    bottle: "Fotos Catalogo Joda/Aqua Odyssey.png",
  },
  "armaf-odyssey-bahamas": { sealed: "Campaña Navidad/productos/Odyssey Bahamas.jpg" },
  "armaf-odyssey-candee": {
    sealed: "Catalogo/SELLADOS/Odyssey Candee.png",
    bottle: "Campaña Navidad/productos/Odyssey Candee.jpeg",
  },
  "armaf-odyssey-homme-black": { sealed: "Catalogo/SELLADOS/Odyssey Black.jpg" },
  "armaf-odyssey-mandarin-sky": {
    decant: "Catalogo/MANDARIN SKY.png",
    bottle: "Fotos Catalogo Joda/Odyssey Mandarin Sky.png",
  },
  "armaf-odyssey-mega": { sealed: "Catalogo/SELLADOS/Odyssey Mega.png" },
  // Frasco de base ámbar translúcida: es el del material oficial de Azzaro (WP-S23).
  "azzaro-forever-wanted-elixir": {
    decant: "Catalogo/Azzaro forever wanted.png",
    bottle: "Fotos Catalogo Joda/forever_wanted_elixir-removebg-preview.png",
  },
  "azzaro-the-most-wanted-edp-intense": {
    decant: "Catalogo/Azzaro The Most Wanted EDP Intense.png",
    bottle: "Fotos Catalogo Joda/Azzaro_edp-removebg-preview.png",
  },
  "azzaro-the-most-wanted-parfum": {
    decant: "Catalogo/Azzaro tmw parfum.png",
    bottle: "Fotos Catalogo Joda/Azzaro The Most Wanted Parfum.png",
  },
  "burberry-her-edp": {
    decant: "Catalogo/Burberry Her EDP.png",
    bottle: "Fotos Catalogo Joda/Burberry Her EDP.png",
  },
  "calvin-klein-eternity-moment-fem-100-ml": {
    sealed: "Catalogo/SELLADOS/Eternity Moment Calvin Klein.jpg",
  },
  "carolina-herrera-212-nyc-men-edt": { sealed: "Campaña Navidad/productos/212 nyc man.jpeg" },
  "carolina-herrera-212-vip-black-edp": { decant: "Catalogo/212 Vip Black.png" },
  "carolina-herrera-good-girl-blush-elixir": {
    decant: "Catalogo/CH GOOD GIRL BLUSH ELIXIR.png",
    bottle: "Catalogo/CH GOOD GIRL BLUSH ELIXIR.png",
  },
  "carolina-herrera-la-bomba-edp-80-ml": { decant: "Catalogo/CH La Bomba.png" },
  "carolina-herrera-tester-212-vip-black-edp": {
    sealed: "Catalogo/SELLADOS/tester 212 vip black.jpg",
    bottle: "Fotos Catalogo Joda/212 Vip Black EDP.png",
  },
  "chanel-bleu-de-chanel-edt": { decant: "Catalogo/Bleu de Chanel EDT.png" },
  "creed-aventus-edp": { decant: "Catalogo/Creed Aventus Pura.png" },
  "creed-silver-mountain-water": { decant: "Catalogo/Creed Silver Mountain Water.png" },
  "dior-homme-intense-edp": { decant: "Catalogo/DIOR HOMME INTENSE.png" },
  "dior-homme-sport-edt": {
    decant: "Catalogo/DIOR HOMME SPORT.png",
    bottle: "Fotos Catalogo Joda/Dior Homme Sport.png",
  },
  "dior-miss-dior-parfum": { decant: "Catalogo/MISS DIOR PARFUM.png" },
  "dior-sauvage-edt": { decant: "Catalogo/DIOR SAUVAGE EDT.png" },
  "dior-sauvage-elixir": { decant: "Catalogo/DIOR SAUVAGE ELIXIR.png" },
  "dolce-y-gabbana-light-blue-eau-intense-edp-masc": {
    decant: "Catalogo/DyG Light Blue Eau Intense.png",
  },
  "dolce-y-gabbana-light-blue-edt-100-ml": {
    decant: "Catalogo/Light Blue Fem.png",
    bottle: "Fotos Catalogo Joda/Light Blue EDT.png",
  },
  "emporio-armani-power-of-you-90-ml": { decant: "Catalogo/Power Of You.png" },
  "emporio-armani-stronger-with-you-intensely": {
    decant: "Catalogo/SWY intensely.png",
    bottle: "Fotos Catalogo Joda/Stronger_With_You_Intensely-removebg-preview.png",
  },
  "french-avenue-liquid-brun": { decant: "Catalogo/Liquid Brun.png" },
  "french-avenue-liquid-brun-edp": { decant: "Catalogo/Liquid Brun.png" },
  "french-avenue-vulcan-feu-edp": {
    decant: "Catalogo/Vulcan Feu.png",
    bottle: "Fotos Catalogo Joda/Vulcan Feu.png",
  },
  "giorgio-armani-acqua-di-gio-parfum": { decant: "Catalogo/ADG PARFUM.png" },
  "giorgio-armani-acqua-di-gio-profondo-edp": {
    decant: "Catalogo/ADG PROFONDO EDP.png",
    bottle: "Fotos Catalogo Joda/Acqua Di Gio Profondo EDP.png",
  },
  "giorgio-armani-acqua-di-gio-profondo-parfum": { decant: "Catalogo/ADG PROFONDO PARFUM.png" },
  "givenchy-gentleman-reserve-privee-edp": { decant: "Catalogo/Gentleman Reserve Privee.png" },
  "givenchy-irresistible-edp-80-ml": { decant: "Catalogo/Irresistible Givenchy.png" },
  "halloween-tester-halloween-man-edt-125-ml": {
    sealed: "Campaña Navidad/productos/halloween man edt tester.jpeg",
  },
  "issey-miyake-l-eau-d-issey-pour-homme-edt-125-ml": { decant: "Catalogo/Leau Dissey.png" },
  "jean-paul-gaultier-divine-edp": { decant: "Catalogo/JPG DIVINE EDP.png" },
  "jean-paul-gaultier-la-belle-le-parfum": { decant: "Catalogo/JPG La Belle Le parfum.png" },
  "jean-paul-gaultier-le-beau-le-parfum-intense": { decant: "Catalogo/LE BEAU LE PARFUM.png" },
  "jean-paul-gaultier-le-beau-le-parfum-intense-d": { decant: "Catalogo/LE BEAU LE PARFUM.png" },
  "jean-paul-gaultier-le-beau-paradise-garden": { decant: "Catalogo/LE BEAU PARADISE GARDEN.png" },
  "jean-paul-gaultier-le-male-elixir-absolu-parfum": {
    decant: "Catalogo/Le Male Elixir Absolu.png",
  },
  "jean-paul-gaultier-le-male-elixir-parfum": {
    decant: "Catalogo/LE MALE ELIXIR.png",
    bottle: "Fotos Catalogo Joda/Le Male Elixir.png",
  },
  "jean-paul-gaultier-le-male-le-parfum": {
    decant: "Catalogo/LE MALE LE PARFUM.png",
    bottle: "Fotos Catalogo Joda/Le Male Le Parfum.png",
  },
  "jean-paul-gaultier-scandal-le-parfum": { decant: "Catalogo/SCANDAL LE PARFUM MAS.png" },
  "jean-paul-gaultier-scandal-le-parfum-fem": { decant: "Catalogo/SCANDAL LE PARFUM FEM.png" },
  "jean-paul-gaultier-tester-scandal-le-parfum-m": {
    sealed: "Catalogo/SELLADOS/TESTER JPG Scandal Le Parfum M.jpeg",
    bottle: "Fotos Catalogo Joda/Scandal Le Parfum Mas.png",
  },
  "lattafa-badee-al-oud-honor-y-glory": { decant: "Catalogo/Honor & Glory.png" },
  "lattafa-badee-al-oud-noble-blush-edp": {
    sealed: "Catalogo/SELLADOS/Lattafa Noble Blush EDP.webp",
  },
  "lattafa-eclaire-edp": { decant: "Catalogo/Eclaire Lattafa.png" },
  "lattafa-give-me-gourmand-vanilla-freak-edp-75-ml": {
    sealed: "Catalogo/SELLADOS/vainilla-freak-lattafa.jpg",
  },
  "lattafa-her-confession-edp": { decant: "Catalogo/lattafa her confession.png" },
  "lattafa-khamrah-qahwa": { decant: "Catalogo/Khamrah Qahwa.png" },
  "lattafa-khamrah-qahwa-edp": { decant: "Catalogo/Khamrah Qahwa.png" },
  "lattafa-mayar-edp": {
    decant: "Catalogo/Mayar EDP.png",
    bottle: "Fotos Catalogo Joda/Lattafa Mayar.png",
  },
  "lattafa-musaman-black-intense": {
    decant: "Catalogo/Musaman Black Intense.png",
    bottle: "Fotos Catalogo Joda/Musaman Black Intense.png",
  },
  "lattafa-nebras-elixir-edp": {
    decant: "Catalogo/Lattafa Nebras Elixir.png",
    bottle: "Fotos Catalogo Joda/Lattafa Nebras Elixir.png",
  },
  "lattafa-pride-art-of-universe": { decant: "Catalogo/Lattafa Art Of Universe.png" },
  "lattafa-teriaq-intense-edp-100-ml": { sealed: "Catalogo/SELLADOS/Teriaq Intense Lattafa.jpg" },
  "lattafa-the-kingdom-woman-edp-100-ml": { sealed: "Catalogo/SELLADOS/The Kingdom Woman.jpg" },
  "lattafa-vintage-radio": { decant: "Catalogo/Lattafa Vintage Radio.png" },
  "lattafa-yara-candy-edp": {
    decant: "Catalogo/Yara Candy.png",
    bottle: "Catalogo/Yara Candy.png",
  },
  // Su portada de decants está en `_nuevas` (ítem 49): de ella se recorta el frasco.
  "lattafa-yara-elixir": { bottle: "Catalogo/_nuevas/lattafa-yara-elixir.png" },
  "lattafa-yara-rosa": { decant: "Catalogo/Yara Rosa.png" },
  "lattafa-yara-rosa-edp": { decant: "Catalogo/Yara Rosa.png" },
  "le-babo-santal-33": { decant: "Catalogo/Santal 33.png" },
  "lorenzo-pazzaglia-summer-hammer": { decant: "Catalogo/Summer Hammer.png" },
  "maison-al-hambra-delilah-edp": { decant: "Catalogo/delilah maison.png" },
  "maison-alhambra-spectre-malachite": { decant: "Catalogo/Spectre Malachite.png" },
  "maison-margiela-replica-by-the-fireplace": { decant: "Catalogo/Replica By The Fireplace.png" },
  "montale-arabians-tonka": { decant: "Catalogo/MONTALE ARABIANS TONKA.png" },
  "montblanc-explorer-platinum-edp": {
    sealed: "Catalogo/SELLADOS/Montblanc Explorer Platinum.webp",
  },
  "nautica-voyage-edt": { sealed: "Catalogo/SELLADOS/Nautica Voyage.webp" },
  "paco-rabanne-invictus-parfum": { decant: "Catalogo/Invictus Parfum.png" },
  "paco-rabanne-invictus-victory-elixir": { decant: "Catalogo/Invictus Victory elixir.png" },
  "paco-rabanne-lady-million-edp": {
    sealed: "Campaña Navidad/productos/Lady Million EDP 80 ML.jpeg",
  },
  "paco-rabanne-one-million-black-edp": {
    decant: "Catalogo/One MIllion Black (1).png",
    bottle: "Fotos Catalogo Joda/One Million Black.png",
  },
  "paco-rabanne-tester-one-million-lucky-100-ml": {
    sealed: "Campaña Navidad/productos/one million lucky tester.jpeg",
  },
  "parfums-de-marly-althair": { decant: "Catalogo/Althair.png" },
  "parfums-de-marly-greenley-edp": { decant: "Catalogo/Greenley.png" },
  "parfums-de-marly-layton": { decant: "Catalogo/layton.png" },
  "prada-l-homme-intense": { decant: "Catalogo/PRADA LHOMME INTENSE.png" },
  "rasasi-hawas-diva": { sealed: "Campaña Navidad/productos/hawas dia.png" },
  "rasasi-hawas-fire": {
    decant: "Catalogo/Hawas Fire.png",
    bottle: "Fotos Catalogo Joda/Hawas Fire.png",
  },
  "rasasi-hawas-for-him": { decant: "Catalogo/Hawas For Him.png" },
  "rasasi-hawas-ice": {
    decant: "Catalogo/Hawas Ice.png",
    bottle: "Fotos Catalogo Joda/Hawas Ice.png",
  },
  "rasasi-hawas-kobra": {
    decant: "Catalogo/HAWAS KOBRA.png",
    bottle: "Fotos Catalogo Joda/Hawas Kobra.png",
  },
  "rasasi-hawas-tropical": {
    decant: "Catalogo/Hawas Tropical.png",
    bottle: "Fotos Catalogo Joda/Hawas Tropical.png",
  },
  "rasasi-hawas-verde": { sealed: "Campaña Navidad/productos/Hawas Verde.jpeg" },
  "rayhaan-aquatica": {
    decant: "Catalogo/Rayhaan Aquatica.png",
    bottle: "Fotos Catalogo Joda/Rayhaan Aquatica.png",
  },
  "rayhaan-elixir-edp": { sealed: "Catalogo/SELLADOS/Rayhaan Elixir.jpg" },
  "rayhaan-italia-edp": { sealed: "Catalogo/SELLADOS/rayhaan italia.jpg" },
  "rayhaan-tropical-vibe": {
    decant: "Catalogo/Rayhaan Tropical Vibe.png",
    bottle: "Fotos Catalogo Joda/Rayhaan Tropical Vibe.png",
  },
  "sabrina-carpenter-sweeth-tooth-75-ml": { decant: "Catalogo/sweeth tooth.png" },
  "sabrina-carpenter-sweeth-tooth-edp-75-ml": { decant: "Catalogo/sweeth tooth.png" },
  "tom-ford-ombre-leather-edp-100-ml": { decant: "Catalogo/Tom Ford Ombré Leather.png" },
  "valentino-born-in-roma-extradose": {
    sealed: "Catalogo/SELLADOS/Valentino Born in Roma Extradose.png",
  },
  "valentino-born-in-roma-intense": { decant: "Catalogo/VALENTINO.png" },
  "valentino-coral-fantasy": { decant: "Catalogo/Valentino BIR Coral Fantasy.png" },
  "valentino-donna-born-in-roma-edp": {
    decant: "Fotos Catalogo Joda/Valentino Donna Born in Roma.png",
    bottle: "Fotos Catalogo Joda/Valentino Donna Born in Roma EDP.png",
  },
  "versace-bright-crystal-edt-90-ml": { decant: "Catalogo/Versace Bright Crystal.png" },
  "versace-dylan-blue-edt-masculino": {
    decant: "Catalogo/Versace Dylan Blue.png",
    bottle: "Fotos Catalogo Joda/Versace Dylan Blue.png",
  },
  "versace-eros-energy": { decant: "Catalogo/Versace Eros Energy.png" },
  "versace-eros-flame": { decant: "Catalogo/Versace Eros Flame.png" },
  "versace-eros-najim-parfum": { decant: "Catalogo/Versace Eros Najim.png" },
  "viktor-y-rolf-spicebomb-extreme": { decant: "Catalogo/Spicebomb Extreme.png" },
  "xerjoff-coro-edp": { bottle: "Fotos Catalogo Joda/Xerjoff Coro.avif" },
  "xerjoff-erba-pura-50-ml": { decant: "Catalogo/Erba Pura.png" },
  "xerjoff-naxos": {
    decant: "Catalogo/Xerjoff Naxos.png",
    bottle: "Catalogo/Xerjoff Naxos.png",
  },
  "xerjoff-tester-erba-pura": {
    decant: "Catalogo/Erba Pura.png",
    bottle: "Fotos Catalogo Joda/erba_pura-removebg-preview.png",
  },
  "xerjoff-torino-21-edp": { decant: "Catalogo/Torino 21.png" },
  "yves-saint-laurent-black-opium-red-velvet": { decant: "Catalogo/YSL BLACK OPIUM OVER RED.png" },
  "yves-saint-laurent-libre-edp": { decant: "Catalogo/YSL LIBRE EDP.png" },
  "yves-saint-laurent-libre-edp-90-ml": { decant: "Catalogo/YSL LIBRE EDP.png" },
  "yves-saint-laurent-myslf-edp": { decant: "Catalogo/YSL Myslf.png" },
  "yves-saint-laurent-myslf-le-parfum": { decant: "Catalogo/YSL Myslf Le Parfum.png" },
  "yves-saint-laurent-y-edp": {
    decant: "Catalogo/YSL Y EDP.png",
    bottle: "Fotos Catalogo Joda/ysl y edp.png",
  },
};

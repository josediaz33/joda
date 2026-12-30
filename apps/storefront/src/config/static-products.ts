// Productos cargados a mano (WP-S22): completan el catálogo que sale del snapshot del v2. SOLO datos
// públicos (marca, nombre, concentración, tamaño y precio de venta); nunca costos ni stock.
//
// La clave es el slug de la ficha, el mismo que el v2 arma con marca y nombre: si el producto ya está
// en el v2, se COMPLETA (no se duplica). Dos clases de línea:
//
// - `{ format: "decant", pricePyg: null }`: decant sin precio. La ficha dice «Consultar precio» y
//   abre WhatsApp; no entra a la bolsa, ni al orden o filtro por precio, ni al JSON-LD. Cuando el v2
//   traiga precio de decant, gana el v2 y el comando del catálogo avisa que la línea se puede borrar.
// - `sealed` / `tester` con `pricePyg`: es el «antes» de la lista de ofertas de Navidad. En estos
//   productos la lista le gana al v2 y la disponibilidad es «Disponible». Vencida la campaña quedan
//   en ese precio. Cuando el v2 tenga el mismo precio y stock, el comando avisa que se puede borrar.
//
// `volumeMl: null` = la lista no dice el tamaño: se muestra sin ml ni precio por ml (no se inventa).

export type StaticConcentration = "EDP" | "EDT";

export type StaticFormat =
  | { format: "decant"; pricePyg: null }
  | {
      format: "sealed" | "tester";
      volumeMl: number | null;
      /** Sets y kits: se muestran como «Set», sin precio por ml. */
      label?: "Set";
      pricePyg: string;
    };

export type StaticProduct = {
  brand: string;
  name: string;
  /** Si va, le gana al v2 (la lista de ofertas dice «eau de toilette» y el v2 trae EDP por defecto). */
  concentration?: StaticConcentration;
  formats: readonly StaticFormat[];
};

export type StaticProducts = Readonly<Record<string, StaticProduct>>;

const CONSULT: StaticFormat = { format: "decant", pricePyg: null };

function sealed(volumeMl: number | null, pricePyg: string): StaticFormat {
  return { format: "sealed", volumeMl, pricePyg };
}

function tester(volumeMl: number, pricePyg: string): StaticFormat {
  return { format: "tester", volumeMl, pricePyg };
}

function set(pricePyg: string): StaticFormat {
  return { format: "sealed", volumeMl: null, label: "Set", pricePyg };
}

function product(
  brand: string,
  name: string,
  formats: readonly StaticFormat[],
  concentration?: StaticConcentration,
): StaticProduct {
  return { brand, name, formats, ...(concentration ? { concentration } : {}) };
}

/** «Consultar precio»: solo el decant sin precio. */
const consult = (brand: string, name: string) => product(brand, name, [CONSULT]);

export const STATIC_PRODUCTS: StaticProducts = {
  // --- Ofertas de Navidad 2026 (32 formatos), en el orden de la lista ---
  "armaf-club-de-nuit-urban-man-elixir": product("Armaf", "Club de Nuit Urban Man Elixir", [
    sealed(105, "240000"),
  ]),
  "armaf-odyssey-aqua-edp": product("Armaf", "Odyssey Aqua EDP", [sealed(100, "250000")], "EDP"),
  "armaf-odyssey-bahamas": product("Armaf", "Odyssey Bahamas", [sealed(100, "220000")]),
  "armaf-odyssey-candee": product("Armaf", "Odyssey Candee", [sealed(100, "160000")]),
  "armaf-odyssey-limoni": product("Armaf", "Odyssey Limoni", [sealed(null, "180000")], "EDP"),
  "armaf-odyssey-mandarin-sky-elixir": product("Armaf", "Odyssey Mandarin Sky Elixir", [
    sealed(100, "255000"),
  ]),
  "armaf-odyssey-pink-pop": product("Armaf", "Odyssey Pink Pop", [sealed(null, "200000")], "EDP"),
  "burberry-her-edp": product("Burberry", "Her EDP", [sealed(100, "610000")], "EDP"),
  "carolina-herrera-212-nyc-men-edt": product(
    "Carolina Herrera",
    "212 NYC MEN EDT",
    [sealed(100, "460000"), tester(100, "400000")],
    "EDT",
  ),
  "carolina-herrera-tester-212-vip-black-edp": product(
    "Carolina Herrera",
    "TESTER 212 Vip Black EDP",
    [tester(100, "440000")],
    "EDP",
  ),
  "carolina-herrera-212-vip-rose-elixir": product("Carolina Herrera", "212 VIP Rosé Elixir", [
    tester(80, "440000"),
  ]),
  "carolina-herrera-good-girl-blush-edp-80-ml": product(
    "Carolina Herrera",
    "Good Girl Blush EDP 80 ML",
    [tester(80, "560000")],
    "EDP",
  ),
  "carolina-herrera-good-girl-blush-elixir": product("Carolina Herrera", "Good Girl Blush Elixir", [
    tester(80, "555000"),
  ]),
  "dolce-y-gabbana-kit-light-blue-fem-100-ml-10-ml-10-ml": product(
    "Dolce & Gabbana",
    "Kit Light Blue Fem 100 ML+10 ML+10 ML",
    [set("580000")],
    "EDT",
  ),
  "giorgio-armani-acqua-di-gioia": product(
    "Giorgio Armani",
    "Acqua di Gioia",
    [sealed(null, "605000")],
    "EDP",
  ),
  "giorgio-armani-set-acqua-di-gio-edt": product(
    "Giorgio Armani",
    "Set Acqua di Giò EDT",
    [set("780000")],
    "EDT",
  ),
  "halloween-tester-halloween-man-edt-125-ml": product(
    "Halloween",
    "TESTER Halloween Man EDT 125 ML",
    [tester(125, "200000")],
    "EDT",
  ),
  "jimmy-choo-i-want-choo-le-parfum": product("Jimmy Choo", "I Want Choo Le Parfum", [
    sealed(100, "670000"),
  ]),
  "lattafa-jouri-edp": product("Lattafa", "Jouri EDP", [sealed(100, "195000")], "EDP"),
  "lattafa-rave-now-women": product("Lattafa", "Rave Now Women", [sealed(null, "170000")], "EDP"),
  "lattafa-yara-candy-edp": product("Lattafa", "Yara Candy EDP", [sealed(100, "195000")]),
  "lattafa-yara-elixir": product("Lattafa", "Yara Elixir", [CONSULT, sealed(100, "205000")]),
  "paco-rabanne-lady-million-edp": product(
    "Paco Rabanne",
    "Lady Million EDP",
    [sealed(80, "620000")],
    "EDP",
  ),
  "paco-rabanne-tester-one-million-lucky-100-ml": product(
    "Paco Rabanne",
    "TESTER One Million Lucky 100 ML",
    [tester(100, "485000")],
    "EDT",
  ),
  "rasasi-hawas-diva": product("Rasasi", "Hawas Diva", [sealed(100, "270000")]),
  "rasasi-hawas-ice": product("Rasasi", "Hawas Ice", [sealed(100, "235000")]),
  "rasasi-hawas-kobra": product("Rasasi", "Hawas Kobra", [sealed(100, "230000")]),
  "rasasi-hawas-tropical": product("Rasasi", "Hawas Tropical", [sealed(100, "225000")]),
  "rasasi-hawas-verde": product("Rasasi", "Hawas Verde", [sealed(100, "265000")]),
  "valentino-donna-born-in-roma-edp": product(
    "Valentino",
    "Donna Born in Roma EDP",
    [sealed(100, "785000")],
    "EDP",
  ),
  "xerjoff-tester-erba-pura": product(
    "Xerjoff",
    "TESTER Erba Pura",
    [tester(100, "880000")],
    "EDP",
  ),

  // --- Decants sin precio en la lista de decants (con Yara Elixir, arriba, son 15) ---
  "versace-eros-flame": consult("Versace", "Eros Flame"),
  "rasasi-hawas-for-him": consult("Rasasi", "Hawas For Him"),
  "lattafa-khamrah-waha": consult("Lattafa", "Khamrah Waha"),
  "maison-al-hambra-delilah-edp": consult("Maison Al Hambra", "Delilah EDP"),
  "afnan-9am-pour-femme-coral": consult("Afnan", "9AM Pour Femme Coral"),
  "azzaro-forever-wanted-elixir": consult("Azzaro", "Forever Wanted Elixir"),
  "lattafa-her-confession-edp": consult("Lattafa", "Her Confession EDP"),
  "lattafa-nebras-elixir-edp": consult("Lattafa", "Nebras Elixir EDP"),
  "maison-alhambra-spectre-malachite": consult("Maison Alhambra", "Spectre Malachite"),
  "lattafa-asad-elixir": consult("Lattafa", "Asad Elixir"),
  "l-affair-alora-edp": consult("L'AFFAIR", "ALORA EDP"),
  "armaf-odyssey-artisto": consult("Armaf", "Odyssey Artisto"),
  "maison-alhambra-your-touch-intense": consult("Maison Alhambra", "Your Touch Intense"),
  "armaf-club-de-nuit-iconic-edp": consult("Armaf", "Club de Nuit Iconic EDP"),
};

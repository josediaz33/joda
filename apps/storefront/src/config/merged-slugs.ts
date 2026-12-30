// Fichas unidas (WP-S14): el mismo perfume escrito distinto en el v2 (p. ej. el tester como producto
// aparte) sale en UNA ficha, con el tester como un formato más. Clave: la ficha que desaparece;
// valor: la que queda. Cada línea tiene su redirección en `public/_redirects` (lo vigila un test).
// Versiones distintas (Le Male Elixir y Le Male Elixir Absolu) NO se unen.

export const MERGED_SLUGS: Readonly<Record<string, string>> = {
  "armaf-odyssey-aqua": "armaf-odyssey-aqua-edp",
  "al-haramain-tester-amber-oud-gold-edition": "al-haramain-amber-oud-gold-edition",
  "dior-tester-homme-sport-edt-125-ml": "dior-homme-sport-edt",
  "jean-paul-gaultier-tester-le-male-elixir-parfum": "jean-paul-gaultier-le-male-elixir-parfum",
  "yves-saint-laurent-tester-y-edp": "yves-saint-laurent-y-edp",
  "carolina-herrera-tester-good-girl-edp-80-ml": "carolina-herrera-good-girl-edp-80-ml",
  // Sin ficha publicada antes: se unen para que las ofertas no creen un duplicado nuevo.
  "armaf-club-de-nuit-urban-man-elixir-105-ml": "armaf-club-de-nuit-urban-man-elixir",
  "carolina-herrera-tester-212-nyc-men": "carolina-herrera-212-nyc-men-edt",
  // El decant sin precio de la lista completa una ficha del v2 distinta de la del tester.
  "azzaro-tester-forever-wanted-elixir": "azzaro-forever-wanted-elixir",
};

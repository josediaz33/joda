// `pnpm --filter @joda/storefront campaign-check` (WP-S12): sobre el catálogo generado, qué ofertas de
// la campaña se aplican, por qué no las demás, dónde el catálogo no coincide con el «antes» y qué
// combos se muestran. Solo precios públicos.
import { formatPyg } from "@joda/ui/format/money";
import { ACTIVE_CAMPAIGN } from "../src/config/campaign.ts";
import { COMBOS } from "../src/config/combos.ts";
import { resolveCombos } from "../src/lib/campaign/combos.ts";
import {
  discountPercent,
  maxDiscountPercent,
  resolveOffers,
  type SkipReason,
} from "../src/lib/campaign/offers.ts";
import { getCatalogSource } from "../src/lib/catalog/source.ts";

const REASON: Record<SkipReason, string> = {
  "no-cargado": "no tiene producto cargado",
  "no-publicado": "no está en el catálogo publicado",
  "sin-formato": "el catálogo no tiene ese formato y tamaño",
  concentracion: "la concentración del catálogo no coincide",
  "precio-no-menor": "el precio de catálogo ya es igual o menor",
  "precio-invalido": "antes y ahora no son válidos",
  repetida: "repite un formato ya ofertado",
};

const products = await getCatalogSource().listProducts();
const { applied, skipped, mismatches } = resolveOffers(products, ACTIVE_CAMPAIGN.offers);
const names = new Map(ACTIVE_CAMPAIGN.offers.map((offer) => [offer.key, offer.name]));

console.log(
  `Campaña ${ACTIVE_CAMPAIGN.id}: ${applied.length} de ${ACTIVE_CAMPAIGN.offers.length} ofertas aplicadas, hasta ${maxDiscountPercent(applied)} % OFF.`,
);
for (const offer of applied) {
  console.log(
    `  + ${names.get(offer.key)}: ${formatPyg(offer.offerPyg)} (antes ${formatPyg(offer.beforePyg)}, ${discountPercent(offer.beforePyg, offer.offerPyg)} %; al vencer ${formatPyg(offer.catalogPyg)})`,
  );
}
console.log(`No aplicadas (${skipped.length}):`);
for (const { offer, reason, catalogPyg } of skipped) {
  console.log(
    `  - ${offer.name}: ${REASON[reason]}${catalogPyg ? ` (catálogo ${formatPyg(catalogPyg)}, ahora ${formatPyg(offer.offerPyg)})` : ""}`,
  );
}
console.log(`Precio de catálogo distinto del «antes» (${mismatches.length}):`);
for (const { offer, catalogPyg } of mismatches) {
  console.log(
    `  * ${offer.name}: catálogo ${formatPyg(catalogPyg)}, lista ${formatPyg(offer.beforePyg)}`,
  );
}
const combos = resolveCombos(products, COMBOS);
console.log(`Combos (${combos.shown.length} de ${COMBOS.length}):`);
for (const combo of combos.shown) {
  console.log(
    `  + ${combo.name}: ${combo.sizes.map((size) => `${size.ml} ml ${formatPyg(size.pricePyg)} (por separado ${formatPyg(size.separatePyg)}, ${size.availability})`).join(" · ")}`,
  );
}
for (const skippedCombo of combos.skipped) {
  console.log(
    `  - ${skippedCombo.id}${skippedCombo.ml ? ` ${skippedCombo.ml} ml` : ""}: ${skippedCombo.detail}`,
  );
}

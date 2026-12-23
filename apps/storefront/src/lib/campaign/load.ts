// Lo que la campaña y los combos dan sobre el catálogo generado (WP-S12). Solo en el build.
import { ACTIVE_CAMPAIGN } from "../../config/campaign";
import { COMBOS } from "../../config/combos";
import { getCatalogSource, type CatalogSource } from "../catalog/source";
import { resolveCombos } from "./combos";
import { resolveOffers } from "./offers";

export async function loadCampaign(source: CatalogSource = getCatalogSource()) {
  const products = await source.listProducts();
  return {
    products,
    offers: resolveOffers(products, ACTIVE_CAMPAIGN.offers).applied,
    combos: resolveCombos(products, COMBOS).shown,
  };
}

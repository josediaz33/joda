import type { APIRequestContext } from "@playwright/test";

/**
 * El export se armó con la campaña ya terminada (WP-S30): no trae ofertas, así que las pruebas que
 * las necesitan no corren. Se reconoce por el aviso «Las ofertas terminaron» que sale en su lugar.
 */
export async function builtAfterCampaign(request: APIRequestContext): Promise<boolean> {
  return (await (await request.get("/")).text()).includes("offers-ended");
}

export const NO_OFFERS_REASON = "El export se armó con la campaña terminada: no trae ofertas.";

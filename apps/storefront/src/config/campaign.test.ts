import { statSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { comboImage, COMBO_IMAGE_SIZE } from "../lib/campaign/combos";
import { offerPhoto, OFFER_PHOTO_SIZE } from "../lib/campaign/sections";
import { ACTIVE_CAMPAIGN, OFFER_BANNER_SIZE } from "./campaign";
import { COMBOS } from "./combos";

const publicFile = (path: string) => join(__dirname, "..", "..", "public", path);

async function size(path: string) {
  const { width, height } = await sharp(publicFile(path)).metadata();
  return { width, height, bytes: statSync(publicFile(path)).size };
}

describe("WP-S12 · la campaña de Navidad, como la mandó José", () => {
  it("trae las 32 ofertas, con claves únicas y «ahora» menor que «antes»", () => {
    expect(ACTIVE_CAMPAIGN.offers).toHaveLength(32);
    expect(new Set(ACTIVE_CAMPAIGN.offers.map((offer) => offer.key)).size).toBe(32);
    const inverted = ACTIVE_CAMPAIGN.offers.filter(
      (offer) => BigInt(offer.offerPyg) >= BigInt(offer.beforePyg),
    );
    expect(inverted).toEqual([]);
  });

  it("vence el 31/12/2026 23:59 de Paraguay", () => {
    expect(ACTIVE_CAMPAIGN.window.endsAt).toBe("2026-12-31T23:59:59-03:00");
  });

  // «Por separado» usa precios de catálogo: con un decant de un combo en oferta, el combo diría que
  // ahorra más de lo que ahorra contra comprar suelto.
  it("ninguna oferta baja un decant que forma parte de un combo", () => {
    const inCombos = new Set(COMBOS.flatMap((combo) => combo.items.map((item) => item.slug)));
    const clashes = ACTIVE_CAMPAIGN.offers.filter(
      (offer) => offer.target?.format === "decant" && inCombos.has(offer.target.slug),
    );
    expect(clashes).toEqual([]);
  });

  it("el banner y las fotos de producto existen con la medida declarada", async () => {
    expect(await size(ACTIVE_CAMPAIGN.banner.image.desktop)).toMatchObject(
      OFFER_BANNER_SIZE.desktop,
    );
    expect(await size(ACTIVE_CAMPAIGN.banner.image.mobile)).toMatchObject(OFFER_BANNER_SIZE.mobile);
    const photos = await Promise.all(
      ACTIVE_CAMPAIGN.offers.flatMap((offer) => (offer.photo ? [size(offerPhoto(offer.key))] : [])),
    );
    const wrong = photos.filter(
      (photo) => photo.width !== OFFER_PHOTO_SIZE || photo.bytes > 40 * 1024,
    );
    expect(wrong).toEqual([]);
  });

  it("los ocho combos están visibles, con sus precios confirmados y su foto", async () => {
    expect(COMBOS.filter((combo) => combo.visible)).toHaveLength(8);
    expect(COMBOS.map((combo) => [combo.pricesPyg[5], combo.pricesPyg[10]])).toEqual([
      ["235000", "415000"],
      ["130000", "195000"],
      ["115000", "170000"],
      ["245000", "445000"],
      ["240000", "440000"],
      ["140000", "220000"],
      ["445000", "785000"],
      ["110000", "200000"],
    ]);
    const images = await Promise.all(COMBOS.map((combo) => size(comboImage(combo.id))));
    expect(images.filter((image) => image.width !== COMBO_IMAGE_SIZE)).toEqual([]);
  });
});

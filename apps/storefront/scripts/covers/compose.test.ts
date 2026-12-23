import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { composeCover, contentBox, cutOut, sideBySide, WITH_BOX } from "./compose.ts";

const white = "#ffffff";

/** Frasco sintético: un rectángulo oscuro de 100×200 sobre fondo casi blanco. */
const bottle = () =>
  sharp({ create: { width: 300, height: 300, channels: 3, background: "#f8f8f8" } })
    .composite([
      {
        input: { create: { width: 100, height: 200, channels: 3, background: "#202020" } },
        left: 100,
        top: 50,
      },
    ])
    .png()
    .toBuffer();

/** Portada de referencia: blanca, con una mancha donde van los decants. */
const reference = () =>
  sharp({ create: { width: 1080, height: 1080, channels: 3, background: white } })
    .composite([
      {
        input: { create: { width: 50, height: 100, channels: 3, background: "#000000" } },
        left: 700,
        top: 797,
      },
    ])
    .png()
    .toBuffer();

async function raw(image: Buffer) {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({
    resolveWithObject: true,
  });
  return { data, width: info.width, height: info.height };
}

async function region(image: Buffer, left: number, width: number) {
  const crop = await sharp(image).extract({ left, top: 0, width, height: 1080 }).png().toBuffer();
  return contentBox(await raw(crop));
}

describe("WP-S10 · molde de las portadas", () => {
  it("frasco solo: centrado, apoyado en la línea base y sin el fondo original", async () => {
    const cover = await composeCover(await bottle());
    expect(contentBox(await raw(cover))).toEqual({ left: 344, top: 113, width: 393, height: 785 });
  });

  it("con decants: el frasco va a la izquierda y los decants en su lugar original", async () => {
    const cover = await composeCover(await bottle(), await reference());
    expect(await region(cover, 0, 560)).toEqual({ left: 127, top: 113, width: 393, height: 785 });
    expect(await region(cover, 560, 520)).toEqual({ left: 140, top: 797, width: 50, height: 100 });
  });
});

describe("WP-S10 · tester con su caja", () => {
  it("el recorte deja en blanco todo lo que está fuera de los contornos", async () => {
    const photo = await sharp({
      create: { width: 200, height: 200, channels: 3, background: "#808080" },
    })
      .png()
      .toBuffer();
    const cut = await cutOut(photo, [
      [
        [20, 30],
        [60, 30],
        [60, 130],
        [20, 130],
      ],
    ]);
    expect(contentBox(await raw(cut))).toEqual({ left: 20, top: 30, width: 40, height: 100 });
  });

  it("frasco y caja: centrados, apoyados en la línea base y con más ancho", async () => {
    const pair = await sharp({
      create: { width: 400, height: 300, channels: 3, background: white },
    })
      .composite([
        {
          input: { create: { width: 300, height: 150, channels: 3, background: "#202020" } },
          left: 50,
          top: 100,
        },
      ])
      .png()
      .toBuffer();
    const cover = await composeCover(pair, undefined, WITH_BOX);
    expect(contentBox(await raw(cover))).toEqual({ left: 80, top: 438, width: 920, height: 460 });
  });
});

describe("WP-S10 · frasco y caja de fotos distintas", () => {
  it("quedan lado a lado, sobre la misma base y con su proporción", async () => {
    const block = (width: number, height: number) =>
      sharp({ create: { width: width + 20, height: height + 20, channels: 3, background: white } })
        .composite([
          {
            input: { create: { width, height, channels: 3, background: "#202020" } },
            left: 10,
            top: 10,
          },
        ])
        .png()
        .toBuffer();
    const joined = await sideBySide([
      { photo: await block(100, 200), height: 0.5 },
      { photo: await block(100, 100), height: 1 },
    ]);
    expect(contentBox(await raw(joined))).toEqual({ left: 30, top: 30, width: 1155, height: 900 });
  });
});

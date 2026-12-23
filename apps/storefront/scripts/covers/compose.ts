// Molde de las portadas (WP-S10): lienzo blanco de 1080×1080, el frasco a la izquierda y los tres
// decants JODA a la derecha, medido sobre las portadas que ya existen en `joda-images/Catalogo`.
// No genera frascos: recibe la foto de un frasco real y la ubica.
import sharp, { type OverlayOptions } from "sharp";

export const CANVAS = 1080;
/** Recorte de los tres decants dentro de una portada existente (se pega en la misma posición). */
export const DECANT_STRIP = { left: 560, top: 180, width: 400, height: 730 } as const;
/** Caja del frasco: centrado en `centerX`, apoyado en `baseline`. */
export const WITH_DECANTS = { centerX: 323, baseline: 898, maxWidth: 440, maxHeight: 785 } as const;
export const BOTTLE_ONLY = { centerX: 540, baseline: 898, maxWidth: 700, maxHeight: 785 } as const;

/** Canal mínimo desde el que un píxel pegado al borde se toma como fondo blanco. */
const NEAR_WHITE = 243;

type Raw = { data: Buffer; width: number; height: number };

/** Pinta de blanco puro el fondo casi blanco conectado con el borde (sin tocar el interior). */
export function whitenBackground({ data, width, height }: Raw): void {
  const isBackground = (p: number) =>
    Math.min(data[p * 3] as number, data[p * 3 + 1] as number, data[p * 3 + 2] as number) >=
    NEAR_WHITE;
  const seen = new Uint8Array(width * height);
  const stack: number[] = [];
  const visit = (p: number) => {
    if (seen[p] || !isBackground(p)) return;
    seen[p] = 1;
    stack.push(p);
  };
  for (let x = 0; x < width; x++) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  while (stack.length > 0) {
    const p = stack.pop() as number;
    data.fill(255, p * 3, p * 3 + 3);
    const x = p % width;
    if (x > 0) visit(p - 1);
    if (x < width - 1) visit(p + 1);
    if (p >= width) visit(p - width);
    if (p < width * (height - 1)) visit(p + width);
  }
}

/** Rectángulo que ocupa todo lo que no es blanco puro. */
export function contentBox({ data, width, height }: Raw) {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) throw new Error("La foto del frasco está en blanco.");
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

async function fittedBottle(bottle: Buffer, maxWidth: number, maxHeight: number) {
  const { data, info } = await sharp(bottle)
    .rotate()
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const raw = { data, width: info.width, height: info.height };
  whitenBackground(raw);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .extract(contentBox(raw))
    .resize({ width: maxWidth, height: maxHeight, fit: "inside" })
    .png()
    .toBuffer({ resolveWithObject: true });
}

/**
 * Compone la portada. Con `decantSource` (una portada existente) suma los tres decants; sin él deja
 * el frasco solo, centrado, para un sellado o tester.
 */
export async function composeCover(bottle: Buffer, decantSource?: Buffer): Promise<Buffer> {
  const box = decantSource ? WITH_DECANTS : BOTTLE_ONLY;
  const { data, info } = await fittedBottle(bottle, box.maxWidth, box.maxHeight);
  const layers: OverlayOptions[] = [
    {
      input: data,
      left: Math.round(box.centerX - info.width / 2),
      top: box.baseline - info.height,
    },
  ];
  if (decantSource) {
    layers.unshift({
      input: await sharp(decantSource).extract(DECANT_STRIP).png().toBuffer(),
      left: DECANT_STRIP.left,
      top: DECANT_STRIP.top,
    });
  }
  return sharp({
    create: { width: CANVAS, height: CANVAS, channels: 3, background: "#ffffff" },
  })
    .composite(layers)
    .png()
    .toBuffer();
}

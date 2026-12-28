// `pnpm --filter @joda/storefront home-images` (WP-S11): arma las imágenes del inicio desde
// `joda-images` (carpeta de José, solo lectura) y las deja versionadas en `public/images/`, para que
// el build no dependa de esa carpeta. El banner de relojes se compone con fotos reales de Casio
// (recorte propio del archivo): nada de imágenes generadas.
import { copyFile, mkdir, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp, { type OverlayOptions } from "sharp";
import { resolveImagesDir } from "./covers/paths.ts";

const source = resolveImagesDir(process.argv.slice(2), process.env);
const web = join(source, "01-web");
const out = resolve(dirname(fileURLToPath(import.meta.url)), "..", "public", "images");

const DESKTOP = { width: 1536, height: 640 } as const;
const MOBILE = { width: 896, height: 1120 } as const;

/** WebP que entra en el presupuesto: baja la calidad de a un paso hasta lograrlo. */
async function writeWithin(input: Buffer, file: string, maxBytes: number): Promise<void> {
  for (let quality = 84; quality >= 40; quality -= 4) {
    const bytes = await sharp(input).webp({ quality }).toBuffer();
    if (bytes.length <= maxBytes) {
      await sharp(bytes).toFile(file);
      return;
    }
  }
  throw new Error(`${file}: no entra en ${maxBytes} bytes`);
}

const budget = { desktop: 120 * 1024, mobile: 90 * 1024 };

async function resized(file: string, size: { width: number; height: number }): Promise<Buffer> {
  return sharp(file).resize(size.width, size.height, { fit: "cover" }).png().toBuffer();
}

/** Recorte de la pieza de Navidad (la zona de los productos) con el rojo del piso debajo, para el texto. */
async function christmasMobile(): Promise<Buffer> {
  const file = join(web, "banners", "navidad-hero-desktop.webp");
  const crop = await sharp(file)
    .extract({ left: 640, top: 0, width: 800, height: 640 })
    .resize(MOBILE.width)
    .png()
    .toBuffer();
  const height = (await sharp(crop).metadata()).height;
  const stripe = await sharp(crop)
    .extract({ left: 0, top: height - 12, width: MOBILE.width, height: 12 })
    .stats();
  const [r, g, b] = stripe.channels.map((channel) => Math.trunc(channel.mean));
  const color = `rgb(${r},${g},${b})`;
  const fade = 110;
  const gradient = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MOBILE.width}" height="${fade}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="0"/><stop offset="1" stop-color="${color}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
  );
  console.log(`Color del piso de Navidad: ${color} (config/home.ts, \`surface\`).`);
  return sharp({ create: { ...MOBILE, channels: 3, background: color } })
    .composite([
      { input: crop, left: 0, top: 0 },
      { input: gradient, left: 0, top: height - fade },
    ])
    .png()
    .toBuffer();
}

type Placement = { file: string; height: number; centerX: number; bottom: number };

/** Sombra de apoyo suave bajo cada reloj. */
function shadow(width: number): Buffer {
  const w = Math.trunc(width * 1.2);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="60"><defs><radialGradient id="s"><stop offset="0" stop-color="#1c1008" stop-opacity="0.55"/><stop offset="1" stop-color="#1c1008" stop-opacity="0"/></radialGradient></defs><ellipse cx="50%" cy="50%" rx="50%" ry="50%" fill="url(#s)"/></svg>`,
  );
}

/** Tres Casio reales (fotos con fondo transparente) sobre un fondo cálido. */
async function watchBanner(
  size: { width: number; height: number },
  glow: { x: string; y: string },
  placements: readonly Placement[],
): Promise<Buffer> {
  const background = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}"><defs><radialGradient id="g" cx="${glow.x}" cy="${glow.y}" r="75%"><stop offset="0" stop-color="#a67c52"/><stop offset="0.55" stop-color="#77552f"/><stop offset="1" stop-color="#5d4024"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`,
  );
  const layers: OverlayOptions[] = [];
  for (const placement of placements) {
    const watch = await sharp(join(source, "Relojes", placement.file))
      .trim()
      .resize({ height: placement.height })
      .png()
      .toBuffer();
    const width = (await sharp(watch).metadata()).width;
    const base = shadow(width);
    const baseWidth = (await sharp(base).metadata()).width;
    layers.push(
      {
        input: base,
        left: Math.trunc(placement.centerX - baseWidth / 2),
        top: placement.bottom - 30,
      },
      {
        input: watch,
        left: Math.trunc(placement.centerX - width / 2),
        top: placement.bottom - placement.height,
      },
    );
  }
  return sharp(background).composite(layers).png().toBuffer();
}

const DIVER = "MDV-107D-1A1V.avif";
const GOLD = "MTP V001GL-1B.avif";
const BLUE = "MTP-B145D-2A2V.avif";

await mkdir(join(out, "banners"), { recursive: true });
await mkdir(join(out, "portadas"), { recursive: true });
await mkdir(join(out, "categorias"), { recursive: true });

const banners: [string, Buffer, number][] = [
  [
    "navidad-desktop",
    await resized(join(web, "banners", "navidad-hero-desktop.webp"), DESKTOP),
    budget.desktop,
  ],
  ["navidad-mobile", await christmasMobile(), budget.mobile],
  [
    "decants-desktop",
    await resized(join(web, "banners", "decants-desktop.jpeg"), DESKTOP),
    budget.desktop,
  ],
  [
    "decants-mobile",
    await resized(join(web, "banners", "decants-mobile.jpeg"), MOBILE),
    budget.mobile,
  ],
  [
    "relojes-desktop",
    await watchBanner(DESKTOP, { x: "72%", y: "40%" }, [
      { file: GOLD, height: 430, centerX: 850, bottom: 545 },
      { file: BLUE, height: 430, centerX: 1320, bottom: 545 },
      { file: DIVER, height: 500, centerX: 1085, bottom: 580 },
    ]),
    budget.desktop,
  ],
  [
    "relojes-mobile",
    // Productos en el 60 % superior; el texto va debajo, sobre el fondo libre.
    await watchBanner(MOBILE, { x: "50%", y: "30%" }, [
      { file: GOLD, height: 450, centerX: 190, bottom: 580 },
      { file: BLUE, height: 450, centerX: 706, bottom: 580 },
      { file: DIVER, height: 560, centerX: 448, bottom: 640 },
    ]),
    budget.mobile,
  ],
];

for (const [name, image, max] of banners) {
  const file = join(out, "banners", `${name}.webp`);
  await writeWithin(image, file, max);
  console.log(`${name}.webp ${Math.trunc((await stat(file)).size / 1024)} kB`);
}

for (const name of ["perfumes-enteros", "decants", "relojes"]) {
  await copyFile(join(web, "portadas", `${name}.webp`), join(out, "portadas", `${name}.webp`));
}
for (const name of ["masculinos", "femeninos", "nicho", "disenador", "arabe"]) {
  for (const width of [480, 800, 1200]) {
    const file = `${name}-${width}.webp`;
    await copyFile(join(web, "categorias", file), join(out, "categorias", file));
  }
}
console.log(`Imágenes del inicio en ${out}.`);

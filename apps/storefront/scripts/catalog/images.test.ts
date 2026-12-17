import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeImageVariants } from "./images.ts";

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "joda-s01-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const photo = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#b08d57" } })
    .jpeg()
    .withExif({ IFD0: { Copyright: "CANARIO-EXIF" } })
    .toBuffer();

describe("WP-S01 · imágenes webp responsivas", () => {
  it("genera una variante por ancho y los describe en srcSet", async () => {
    const image = await writeImageVariants({
      slug: "creed-aventus",
      bytes: await photo(1200, 900),
      outDir: dir,
      publicBase: "/catalog-img",
    });
    expect((await readdir(dir)).sort()).toEqual([
      "creed-aventus-240.webp",
      "creed-aventus-480.webp",
      "creed-aventus-800.webp",
    ]);
    expect(image.srcSet).toBe(
      "/catalog-img/creed-aventus-240.webp 240w, /catalog-img/creed-aventus-480.webp 480w, /catalog-img/creed-aventus-800.webp 800w",
    );
    expect(image).toMatchObject({
      src: "/catalog-img/creed-aventus-480.webp",
      width: 480,
      height: 360,
    });
  });

  it("nunca agranda: una foto chica queda con las variantes que le caben", async () => {
    const image = await writeImageVariants({
      slug: "chica",
      bytes: await photo(300, 300),
      outDir: dir,
      publicBase: "/catalog-img",
    });
    expect((await readdir(dir)).sort()).toEqual(["chica-240.webp", "chica-300.webp"]);
    expect(image).toMatchObject({ src: "/catalog-img/chica-300.webp", width: 300, height: 300 });
  });

  it("escribe webp reales y sin metadatos de la foto original", async () => {
    await writeImageVariants({
      slug: "x",
      bytes: await photo(500, 500),
      outDir: dir,
      publicBase: "/catalog-img",
    });
    const bytes = await readFile(join(dir, "x-240.webp"));
    const meta = await sharp(bytes).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(bytes.includes(Buffer.from("CANARIO-EXIF"))).toBe(false);
  });

  it("falla con bytes que no son una imagen (el script lo cuenta y sigue)", async () => {
    await expect(
      writeImageVariants({
        slug: "roto",
        bytes: Buffer.from("no soy una imagen"),
        outDir: dir,
        publicBase: "/catalog-img",
      }),
    ).rejects.toThrow();
  });
});

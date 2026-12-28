import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveCover, type CoverSources } from "./resolve.ts";

const master = (name: string) => join("covers", name);
const pendingFile = join("imagenes", "Catalogo", "_nuevas", "compuesta.png");

function sources(existing: string[], approved: string[] = []): CoverSources {
  return {
    covers: { lista: { decant: "Catalogo/Lista.png" } },
    pending: { compuesta: { item: 1, kind: "decant", note: "Compuesta." } },
    approved,
    imagesDir: "imagenes",
    coversDir: "covers",
    exists: (path) => existing.includes(path),
  };
}

describe("WP-S10 · qué portada se publica", () => {
  it("publica la portada confirmada que está importada", () => {
    expect(resolveCover("lista", "decant", sources([master("lista.webp")]))).toEqual({
      status: "ready",
      file: master("lista.webp"),
    });
  });

  it("no pone la portada con decants en un producto sin decants", () => {
    expect(resolveCover("lista", "sealed", sources([master("lista.webp")]))).toEqual({
      status: "none",
      reason: "la portada configurada es para otro tipo de venta",
    });
    expect(resolveCover("compuesta", "sealed", sources([pendingFile], ["compuesta"]))).toEqual({
      status: "none",
      reason: "la portada configurada es para otro tipo de venta",
    });
  });

  it("distingue un perfume sin ninguna portada configurada", () => {
    expect(resolveCover("otro", "decant", sources([]))).toEqual({
      status: "none",
      reason: "sin portada configurada",
    });
  });

  it("no publica una pendiente sin aprobación, aunque el archivo esté a mano", () => {
    const at = sources([master("compuesta.webp"), pendingFile]);
    expect(resolveCover("compuesta", "decant", at)).toEqual({ status: "pending" });
  });

  it("publica la aprobada con solo agregar su slug a la lista", () => {
    expect(resolveCover("compuesta", "decant", sources([pendingFile], ["compuesta"]))).toEqual({
      status: "ready",
      file: pendingFile,
    });
  });

  it("sin joda-images ni versión importada, la aprobada degrada a placeholder", () => {
    expect(resolveCover("compuesta", "decant", sources([], ["compuesta"]))).toEqual({
      status: "pending",
    });
  });
});

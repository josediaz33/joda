import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CART_STORAGE_KEY,
  browserStorage,
  readLines,
  writeLines,
  type KeyValueStorage,
} from "./storage";

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

const broken: KeyValueStorage = {
  getItem: () => {
    throw new DOMException("bloqueado", "SecurityError");
  },
  setItem: () => {
    throw new DOMException("cuota", "QuotaExceededError");
  },
  removeItem: () => {
    throw new DOMException("bloqueado", "SecurityError");
  },
};

describe("WP-S03 · persistencia del carrito en localStorage (ADR-027)", () => {
  it("guarda solo ids y cantidades y los recupera tras una recarga", () => {
    const storage = memoryStorage();
    expect(writeLines([{ id: "dior-sauvage-decant-5", quantity: 2 }], storage)).toBe(true);
    expect(storage.data[CART_STORAGE_KEY]).toBe('[{"id":"dior-sauvage-decant-5","quantity":2}]');
    expect(readLines(storage)).toEqual([{ id: "dior-sauvage-decant-5", quantity: 2 }]);
  });

  it("un carrito vacío borra la clave", () => {
    const storage = memoryStorage({ [CART_STORAGE_KEY]: "[]" });
    expect(writeLines([], storage)).toBe(true);
    expect(CART_STORAGE_KEY in storage.data).toBe(false);
  });

  it("con el almacenamiento roto (lanza) no se cae: lee vacío y avisa que no pudo guardar", () => {
    expect(readLines(broken)).toEqual([]);
    expect(writeLines([{ id: "a", quantity: 1 }], broken)).toBe(false);
    expect(writeLines([], broken)).toBe(false);
  });

  it("sin almacenamiento (null) tampoco se cae", () => {
    expect(readLines(null)).toEqual([]);
    expect(writeLines([{ id: "a", quantity: 1 }], null)).toBe(false);
  });

  it("un JSON corrupto o ajeno se lee como carrito vacío", () => {
    expect(readLines(memoryStorage({ [CART_STORAGE_KEY]: "{no es json" }))).toEqual([]);
    expect(readLines(memoryStorage({ [CART_STORAGE_KEY]: '{"a":1}' }))).toEqual([]);
  });
});

describe("WP-S03 · acceso al localStorage del navegador (ADR-027)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sin ventana (build) no hay almacenamiento", () => {
    expect(browserStorage()).toBeNull();
  });

  it("si leer window.localStorage lanza (modo privado, cookies bloqueadas), devuelve null", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new DOMException("bloqueado", "SecurityError");
      },
    });
    expect(browserStorage()).toBeNull();
  });

  it("devuelve el localStorage cuando está disponible", () => {
    const fake = memoryStorage();
    vi.stubGlobal("window", { localStorage: fake });
    expect(browserStorage()).toBe(fake);
  });
});

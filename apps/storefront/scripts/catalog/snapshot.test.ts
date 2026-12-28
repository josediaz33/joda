import { describe, expect, it } from "vitest";
import { defaultSnapshotPath, extractSnapshot, resolveSnapshotPath } from "./snapshot.ts";

describe("WP-S01 · origen del snapshot", () => {
  it("el argumento --snapshot gana sobre la variable y sobre la ruta local", () => {
    expect(resolveSnapshotPath(["--snapshot", "a.json"], { LEGACY_SNAPSHOT_PATH: "b.json" })).toBe(
      "a.json",
    );
    expect(resolveSnapshotPath(["--snapshot=c.json"], {})).toBe("c.json");
  });

  it("sin argumento usa LEGACY_SNAPSHOT_PATH y, por último, la ruta local", () => {
    expect(resolveSnapshotPath([], { LEGACY_SNAPSHOT_PATH: "b.json" })).toBe("b.json");
    expect(resolveSnapshotPath([], {})).toBe(defaultSnapshotPath());
    expect(resolveSnapshotPath([], { LEGACY_SNAPSHOT_PATH: "  " })).toBe(defaultSnapshotPath());
  });

  it("--snapshot sin ruta es un error claro", () => {
    expect(() => resolveSnapshotPath(["--snapshot"], {})).toThrow(/--snapshot/);
  });

  it("extrae solo productos, imágenes y lo que ordena las ventas", () => {
    const loaded = extractSnapshot({
      tables: {
        products: [{ name: "x" }],
        categories: [],
        customers: [{ name: "CANARIO-CLIENTE" }],
        images: [{ id: "i1", blob: { type: "image/jpeg", base64: "AAEC" } }, { id: "roto" }],
      },
    });
    expect(Object.keys(loaded).sort()).toEqual(["images", "products", "saleItems", "sales"]);
    expect([...loaded.images.keys()]).toEqual(["i1"]);
    expect(loaded.images.get("i1")).toEqual(Buffer.from([0, 1, 2]));
  });

  it("rechaza un archivo que no es un snapshot", () => {
    expect(() => extractSnapshot({ foo: 1 })).toThrow(/snapshot/);
  });
});

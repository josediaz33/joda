import { describe, expect, it } from "vitest";
import {
  AUTHORIZED_CLAIMS,
  PENDING,
  business,
  findPendingMarkers,
  hasText,
  instagramHref,
  isPending,
  unauthorizedClaims,
  whatsappDigits,
} from "./business";
import { pendingBusiness } from "./business.fixture";

function leafStrings(value: unknown, path = ""): { path: string; value: string }[] {
  if (typeof value === "string") return [{ path, value }];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => leafStrings(item, `${path}.${index}`.replace(/^\./, "")));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) =>
      leafStrings(item, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

describe("WP-S03 · configuración de negocio con marcadores [COMPLETAR: José] (ADR-027)", () => {
  it("el número pendiente no sirve para wa.me: el botón del pedido avisa", () => {
    expect(whatsappDigits({ whatsappNumber: PENDING })).toBeNull();
    expect(whatsappDigits({ whatsappNumber: pendingBusiness.whatsappNumber })).toBeNull();
    expect(whatsappDigits({ whatsappNumber: "" })).toBeNull();
  });

  it("acepta un número internacional con o sin signos", () => {
    expect(whatsappDigits({ whatsappNumber: "+595 981 123 456" })).toBe("595981123456");
    expect(whatsappDigits({ whatsappNumber: "595981123456" })).toBe("595981123456");
  });

  it("las zonas tienen id único (configuración real)", () => {
    const ids = business.deliveryZones.map((zone) => zone.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("WP-S04 · textos de negocio: única fuente y marcadores (ADR-027)", () => {
  it("lista cada valor pendiente con su ruta, para que el build de publicación los muestre", () => {
    expect(findPendingMarkers(pendingBusiness)).toEqual(
      expect.arrayContaining([
        "whatsappNumber",
        "instagramUrl",
        "deliveryZones.0.label",
        "deliveryZones.0.shippingNote",
        "shipping.deliveryTimes",
        "payments.transfer.account",
        "returns.deadline",
        "decants.hygiene",
      ]),
    );
    expect(findPendingMarkers({ name: "JODA", zones: [{ label: "Centro" }] })).toEqual([]);
  });

  it("la configuración de prueba no trae datos reales: todo es un marcador salvo el nombre y el id de zona", () => {
    const notPending = leafStrings(pendingBusiness).filter((leaf) => !isPending(leaf.value));
    expect(notPending.map((leaf) => leaf.path)).toEqual(["name", "deliveryZones.0.id"]);
  });

  it("cada marcador dice qué hay que completar", () => {
    for (const path of findPendingMarkers(pendingBusiness)) {
      const value = path
        .split(".")
        .reduce<unknown>(
          (current, key) => (current as Record<string, unknown>)[key],
          pendingBusiness,
        );
      expect(String(value).replace(PENDING, "").trim().length, path).toBeGreaterThan(5);
    }
  });

  it("el marcador se detecta sin distinguir mayúsculas ni espacios", () => {
    for (const variant of [
      "[COMPLETAR: José]",
      "[completar: José] horarios",
      "[ COMPLETAR : José ]",
      "[Completar: josé]",
      "[\tcompletar]",
    ]) {
      expect(isPending(variant), variant).toBe(true);
      expect(findPendingMarkers({ field: variant }), variant).toEqual(["field"]);
    }
    expect(isPending("Se completa en el local")).toBe(false);
  });

  it("isPending y hasText distinguen marcador, texto real y valor vacío", () => {
    expect(isPending(`${PENDING} horarios`)).toBe(true);
    expect(isPending("Lunes a viernes de 8 a 18")).toBe(false);
    expect(hasText("")).toBe(false);
    expect(hasText("  ")).toBe(false);
    expect(hasText("x")).toBe(true);
  });

  it("el enlace de Instagram solo se arma con un https:// de instagram.com", () => {
    expect(instagramHref({ instagramUrl: pendingBusiness.instagramUrl })).toBeNull();
    expect(instagramHref({ instagramUrl: "https://www.instagram.com/joda/" })).toBe(
      "https://www.instagram.com/joda/",
    );
    expect(instagramHref({ instagramUrl: "http://instagram.com/joda" })).toBeNull();
    expect(instagramHref({ instagramUrl: "https://instagram.com.evil.test/joda" })).toBeNull();
    expect(instagramHref({ instagramUrl: "javascript:alert(1)" })).toBeNull();
    expect(instagramHref({ instagramUrl: "" })).toBeNull();
  });
});

describe("WP-S04 · afirmaciones autorizadas sobre el producto (ADR-027)", () => {
  it("José autorizó «originales» y «100 % originales»", () => {
    expect([...AUTHORIZED_CLAIMS]).toEqual(["originales", "100 % originales"]);
  });

  it("acepta solo las afirmaciones de la lista, con o sin espacios en «100 %»", () => {
    expect(unauthorizedClaims("Todos nuestros perfumes son originales.")).toEqual([]);
    expect(unauthorizedClaims("Se cargan de frascos 100 % originales.")).toEqual([]);
    expect(unauthorizedClaims("Se cargan de frascos 100%  Originales.")).toEqual([]);
    expect(unauthorizedClaims("Sin afirmaciones.")).toEqual([]);
  });

  it("marca originalidad en singular, porcentajes sueltos, plazos y garantías no autorizados", () => {
    expect(unauthorizedClaims("un frasco original")).toEqual(["original"]);
    expect(unauthorizedClaims("pureza 100 %")).toEqual(["100 %"]);
    expect(unauthorizedClaims("dura 12 meses o 2 años")).toEqual(["meses", "años"]);
    expect(unauthorizedClaims("Garantizamos el resultado")).toEqual(["garantizamos"]);
  });

  it("una afirmación se puede autorizar pasando otra lista", () => {
    expect(unauthorizedClaims("dura 12 meses", ["meses"])).toEqual([]);
  });
});

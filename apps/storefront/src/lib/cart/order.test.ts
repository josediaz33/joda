import { describe, expect, it } from "vitest";
import type { BagItem } from "./cart";
import {
  EMPTY_ORDER_FORM,
  buildOrderMessage,
  buildWhatsappUrl,
  normalizeParaguayPhone,
  parseOrderForm,
  shippingCostHint,
  type OrderData,
  type OrderFormValues,
} from "./order";

const ZONES = ["centro", "villa-quiteria"];
const valid: OrderFormValues = {
  name: "  María   Gómez ",
  phone: "0981 123 456",
  fulfillment: "pickup",
  zone: "",
  payment: "transfer",
  notes: "",
};

describe("WP-S03 · teléfono de Paraguay (ADR-027)", () => {
  it.each([
    ["0981 123 456", "+595981123456"],
    ["0981-123-456", "+595981123456"],
    ["+595 981 123 456", "+595981123456"],
    ["595981123456", "+595981123456"],
    ["00595981123456", "+595981123456"],
    ["(0981) 123456", "+595981123456"],
    ["981123456", "+595981123456"],
    ["071 202 345", "+59571202345"],
    ["+595 71 202 3456", "+595712023456"],
  ])("acepta %s", (input, expected) => {
    expect(normalizeParaguayPhone(input)).toBe(expected);
  });

  it.each([
    "",
    "abc",
    "12345",
    "0981 12",
    "+54 9 11 5555 5555",
    "0981 123 4567 89",
    "1234567890",
    "0981x23456",
  ])("rechaza %j", (input) => {
    expect(normalizeParaguayPhone(input)).toBeNull();
  });
});

describe("WP-S03 · validación del formulario del pedido (ADR-027)", () => {
  it("acepta un retiro completo y normaliza nombre y teléfono", () => {
    const result = parseOrderForm(valid, ZONES);
    expect(result).toEqual({
      ok: true,
      data: {
        name: "María Gómez",
        phone: "+595981123456",
        fulfillment: "pickup",
        payment: "transfer",
        notes: "",
      },
    });
  });

  it("el delivery exige una zona de la lista; el retiro la ignora", () => {
    const delivery = { ...valid, fulfillment: "delivery" as const };
    const missing = parseOrderForm(delivery, ZONES);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors.zone).toBe("Elegí tu zona de delivery.");

    expect(parseOrderForm({ ...delivery, zone: "inventada" }, ZONES).ok).toBe(false);
    const ok = parseOrderForm({ ...delivery, zone: "centro" }, ZONES);
    expect(ok.ok && ok.data.zone).toBe("centro");

    const pickup = parseOrderForm({ ...valid, zone: "inventada" }, ZONES);
    expect(pickup.ok && "zone" in pickup.data).toBe(false);
  });

  it("formulario vacío: un error por campo obligatorio y el primero a enfocar es el nombre", () => {
    const result = parseOrderForm(EMPTY_ORDER_FORM, ZONES);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(["fulfillment", "name", "payment", "phone"]);
    expect(result.firstInvalid).toBe("name");
  });

  it("el primer campo inválido sigue el orden del formulario", () => {
    const result = parseOrderForm({ ...valid, phone: "123", payment: "" }, ZONES);
    expect(result.ok || result.firstInvalid).toBe("phone");
  });

  it("delivery sin zona y sin pago: la zona sigue siendo el primer error (va antes en el formulario)", () => {
    const result = parseOrderForm({ ...valid, fulfillment: "delivery", payment: "" }, ZONES);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.firstInvalid).toBe("zone");
    expect(Object.keys(result.errors).sort()).toEqual(["payment", "zone"]);
  });

  it("limita el largo del nombre y de las notas", () => {
    const longName = parseOrderForm({ ...valid, name: "a".repeat(81) }, ZONES);
    const longNotes = parseOrderForm({ ...valid, notes: "x".repeat(501) }, ZONES);
    expect(longName.ok).toBe(false);
    expect(longNotes.ok).toBe(false);
    expect(parseOrderForm({ ...valid, notes: "x".repeat(500) }, ZONES).ok).toBe(true);
  });

  it("ordena las notas: sin espacios de más ni saltos en cadena", () => {
    const result = parseOrderForm({ ...valid, notes: "  Hola \r\n\r\n\r\n\r\nGracias  " }, ZONES);
    expect(result.ok && result.data.notes).toBe("Hola\n\nGracias");
  });

  it("rechaza valores fuera de las opciones", () => {
    const result = parseOrderForm(
      {
        ...valid,
        payment: "tarjeta" as unknown as "cash",
        fulfillment: "envio" as unknown as "pickup",
      },
      ZONES,
    );
    expect(result.ok).toBe(false);
  });
});

const items: BagItem[] = [
  {
    id: "dior-sauvage-decant-5",
    name: "Dior Sauvage",
    label: "Decant 5 ml",
    pricePyg: "85000",
    availability: "available",
    quantity: 2,
  },
  {
    id: "casio-mtp",
    name: "Casio MTP",
    label: "Unidad",
    pricePyg: "450000",
    availability: "consult",
    quantity: 1,
  },
];
const pickup: OrderData = {
  name: "María Gómez",
  phone: "+595981123456",
  fulfillment: "pickup",
  payment: "cash",
  notes: "",
};

describe("WP-S03 · mensaje del pedido (ADR-027)", () => {
  it("lista productos, formato, cantidad, precio y total en guaraníes", () => {
    const message = buildOrderMessage({ businessName: "JODA Parfums", items, order: pickup });
    expect(message).toContain("*Pedido para JODA Parfums*");
    expect(message).toContain("1. Dior Sauvage · Decant 5 ml\n   2 × Gs. 85.000 = Gs. 170.000");
    expect(message).toContain(
      "2. Casio MTP · Unidad (a confirmar)\n   1 × Gs. 450.000 = Gs. 450.000",
    );
    expect(message).toContain("*Total: Gs. 620.000*");
  });

  it("marca como «a confirmar» solo los formatos a consultar y lo explica", () => {
    const message = buildOrderMessage({ businessName: "JODA", items, order: pickup });
    expect(message.match(/\(a confirmar\)/g)).toHaveLength(1);
    expect(message).toContain("«a confirmar»");
    const sinConsulta = buildOrderMessage({
      businessName: "JODA",
      items: [items[0]!],
      order: pickup,
    });
    expect(sinConsulta).not.toContain("a confirmar");
  });

  it("retiro: sin aviso de envío; efectivo se lee «al retirar»", () => {
    const message = buildOrderMessage({ businessName: "JODA", items, order: pickup });
    expect(message).toContain("Entrega: Retiro");
    expect(message).toContain("Pago: Efectivo al retirar");
    expect(message).not.toContain("no incluye el costo de envío");
  });

  it("delivery: nombra la zona y aclara que el total no incluye el envío", () => {
    const message = buildOrderMessage({
      businessName: "JODA",
      items,
      order: { ...pickup, fulfillment: "delivery", zone: "centro", payment: "cash" },
      zoneLabel: "Centro",
    });
    expect(message).toContain("Entrega: Delivery · Zona: Centro");
    expect(message).toContain("Pago: Efectivo contra entrega");
    expect(message).toContain("El total no incluye el costo de envío");
  });

  it("incluye los datos de la clienta, las notas y que no hay stock reservado", () => {
    const message = buildOrderMessage({
      businessName: "JODA",
      items,
      order: { ...pickup, payment: "transfer", notes: "Paso a la tarde." },
    });
    expect(message).toContain("Nombre: María Gómez");
    expect(message).toContain("Teléfono: +595981123456");
    expect(message).toContain("Pago: Transferencia bancaria");
    expect(message).toContain("*Notas*\nPaso a la tarde.");
    expect(message).toContain("se confirma por WhatsApp");
    expect(message).toContain("no hay stock reservado");
  });

  it("con transferencia dice que los datos se envían al confirmar; con efectivo no", () => {
    const notice = "Los datos para transferir se envían por WhatsApp al confirmar el pedido.";
    const transfer: OrderData = { ...pickup, payment: "transfer" };
    expect(buildOrderMessage({ businessName: "JODA", items, order: transfer })).toContain(
      `Pago: Transferencia bancaria\n${notice}`,
    );
    expect(buildOrderMessage({ businessName: "JODA", items, order: pickup })).not.toContain(notice);
  });

  it("sin notas no agrega la sección", () => {
    expect(buildOrderMessage({ businessName: "JODA", items, order: pickup })).not.toContain(
      "*Notas*",
    );
  });

  it("el total del mensaje no pierde exactitud con importes grandes", () => {
    const big: BagItem = { ...items[0]!, pricePyg: "9007199254740993", quantity: 3 };
    const message = buildOrderMessage({ businessName: "JODA", items: [big], order: pickup });
    expect(message).toContain("*Total: Gs. 27.021.597.764.222.979*");
  });
});

describe("WP-S03 · enlace de WhatsApp (ADR-027)", () => {
  it("usa wa.me con el número y el texto codificado", () => {
    const url = buildWhatsappUrl("595981000000", "Hola *JODA*\nÑandú & café 100%");
    expect(url.startsWith("https://wa.me/595981000000?text=")).toBe(true);
    expect(url).not.toMatch(/[\s\n]/);
    const text = new URL(url).searchParams.get("text");
    expect(text).toBe("Hola *JODA*\nÑandú & café 100%");
  });

  it("las notas con #, ?, =, emoji y comillas no rompen la URL ni se recortan", () => {
    const notes = 'Regalo #1 ¿para Ana? ok=sí, 🎁 entrega a las 16:30 "puerta" + timbre';
    const message = buildOrderMessage({
      businessName: "JODA",
      items,
      order: { ...pickup, notes },
    });
    const url = buildWhatsappUrl("595981000000", message);
    // Un `#`, `?` o `=` sin codificar cortaría el texto o crearía otro parámetro.
    const query = url.slice(url.indexOf("?") + 1);
    expect(query.startsWith("text=")).toBe(true);
    expect(query.slice("text=".length)).not.toMatch(/[#?=&+\s"]/);
    expect(url).toContain("%23"); // #
    expect(url).toContain("%F0%9F%8E%81"); // 🎁
    const parsed = new URL(url);
    expect([...parsed.searchParams.keys()]).toEqual(["text"]);
    expect(parsed.hash).toBe("");
    expect(parsed.searchParams.get("text")).toBe(message);
    expect(parsed.searchParams.get("text")).toContain(notes);
  });
});

describe("WP-S02b · ayuda del costo de envío (ADR-027)", () => {
  it("arma la frase con un texto sin punto final", () => {
    expect(shippingCostHint("Gs. 10.000")).toBe(
      "Costo de envío: Gs. 10.000. Lo confirmamos por WhatsApp.",
    );
  });

  it("no duplica el punto si el texto ya termina en «.» (ni deja espacios sobrantes)", () => {
    expect(shippingCostHint("Gs. 10.000 a 20.000.")).toBe(
      "Costo de envío: Gs. 10.000 a 20.000. Lo confirmamos por WhatsApp.",
    );
    expect(shippingCostHint("  A coordinar . ")).toBe(
      "Costo de envío: A coordinar. Lo confirmamos por WhatsApp.",
    );
    expect(shippingCostHint("Gs. 10.000..")).not.toContain("..");
  });
});

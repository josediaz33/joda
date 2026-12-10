import { describe, expect, it } from "vitest";
import {
  PERMISSION_READ_PAIRS,
  WRITE_WITHOUT_READ_EXCEPTIONS,
  findMissingReadPermissions,
} from "./permissionPairs.js";

describe("docs/security-spec.md §3.1 · la trampa de la lectura: un permiso de escritura exige el de lectura de su par (WP-C24)", () => {
  it("la escritura de proveedores sola le falta su lectura", () => {
    expect(findMissingReadPermissions(["market.supplier:write"])).toEqual([
      { write: "market.supplier:write", read: "market.supplier:read" },
    ]);
  });

  it("con su lectura, el par está completo", () => {
    expect(findMissingReadPermissions(["market.supplier:write", "market.supplier:read"])).toEqual(
      [],
    );
  });

  it("escribir órdenes de compra exige leerlas y leer el stock (la devolución al proveedor escribe en el ledger)", () => {
    expect(findMissingReadPermissions(["market.purchase_order:write"])).toEqual([
      { write: "market.purchase_order:write", read: "market.purchase_order:read" },
      { write: "market.purchase_order:write", read: "inventory.stock:read" },
    ]);
  });

  it("aprobar órdenes exige leerlas", () => {
    expect(findMissingReadPermissions(["market.purchase_order:approve"])).toEqual([
      { write: "market.purchase_order:approve", read: "market.purchase_order:read" },
    ]);
  });

  it("los cuatro permisos que escriben lotes exigen leer el stock", () => {
    expect(
      findMissingReadPermissions([
        "market.purchase_order:receive",
        "inventory.decant:execute",
        "sales.order:refund",
        "inventory.stock:adjust",
      ]),
    ).toEqual([
      { write: "market.purchase_order:receive", read: "inventory.stock:read" },
      { write: "inventory.decant:execute", read: "inventory.stock:read" },
      { write: "sales.order:refund", read: "inventory.stock:read" },
      { write: "inventory.stock:adjust", read: "inventory.stock:read" },
    ]);
  });

  it("contabilidad, señas, sourcing y usuarios exigen su lectura", () => {
    expect(
      findMissingReadPermissions([
        "accounting.journal:write",
        "accounting.deposit:write",
        "market.sourcing:write",
        "settings.user:write",
      ]),
    ).toEqual([
      { write: "accounting.journal:write", read: "accounting.journal:read" },
      { write: "accounting.deposit:write", read: "accounting.deposit:read" },
      { write: "market.sourcing:write", read: "market.sourcing:read" },
      { write: "settings.user:write", read: "settings.user:read" },
    ]);
  });

  it("la caja exige leer la caja: escribir movimientos sin ver las sesiones se rechaza en la base sin explicar por qué", () => {
    expect(findMissingReadPermissions(["accounting.cashbox:write"])).toEqual([
      { write: "accounting.cashbox:write", read: "accounting.cashbox:read" },
    ]);
    expect(
      findMissingReadPermissions(["accounting.cashbox:write", "accounting.cashbox:read"]),
    ).toEqual([]);
  });

  it("administrar cuentas exige leerlas y leer el plan de cuentas (WP-T01)", () => {
    expect(findMissingReadPermissions(["accounting.account:write"])).toEqual([
      { write: "accounting.account:write", read: "accounting.account:read" },
      { write: "accounting.account:write", read: "accounting.journal:read" },
    ]);
    expect(
      findMissingReadPermissions([
        "accounting.account:write",
        "accounting.account:read",
        "accounting.journal:read",
      ]),
    ).toEqual([]);
  });

  it("un conjunto vacío o solo de lecturas no tiene pares pendientes", () => {
    expect(findMissingReadPermissions([])).toEqual([]);
    expect(findMissingReadPermissions(["sales.cogs:read", "settings.audit:read"])).toEqual([]);
  });
});

describe("docs/security-spec.md §3.1 · las dos excepciones registradas valen también para un rol personalizado (WP-C15, WP-B11f)", () => {
  it("recibir sin leer órdenes de compra se permite si lee el stock (el depósito carga el borrador sin precios)", () => {
    expect(
      findMissingReadPermissions(["market.purchase_order:receive", "inventory.stock:read"]),
    ).toEqual([]);
  });

  it("vender sin leer el stock se permite (el vendedor registra el movimiento sin RETURNING)", () => {
    expect(findMissingReadPermissions(["sales.order:write"])).toEqual([]);
  });
});

describe("docs/security-spec.md §3.1 · la tabla de excepciones y la de pares no se contradicen (WP-C24)", () => {
  it("ninguna excepción registrada es a la vez un par exigido", () => {
    const required = new Set(PERMISSION_READ_PAIRS.map((pair) => `${pair.write}|${pair.read}`));

    const contradictions = WRITE_WITHOUT_READ_EXCEPTIONS.filter((exception) =>
      required.has(`${exception.write}|${exception.read}`),
    );

    expect(contradictions).toEqual([]);
  });

  it("escribir sin la lectura de una excepción no se reporta como par incompleto", () => {
    for (const exception of WRITE_WITHOUT_READ_EXCEPTIONS) {
      const missing = findMissingReadPermissions([exception.write]);

      expect(missing.map((pair) => pair.read)).not.toContain(exception.read);
    }
  });
});

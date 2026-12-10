import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";
import {
  appError,
  hasSqlState,
  isApiError,
  isPgError,
  isPrismaKnownError,
  mapPgError,
  mapPrismaError,
  sqlStateOfUnknownPrismaError,
  toTRPCError,
} from "./errorMapper.js";

// No hay una RN-XXX que citar: esto es la convención de frontera de
// docs/api-conventions.md §4 (forma del error, familias de código,
// traducción por ERRCODE), no una regla de negocio del dominio — mismo caso
// que ya reconoce .claude/rules/testing.md para packages/contracts (WP-A11).
describe("mapPgError — traducción por ERRCODE (api-conventions.md §4.4)", () => {
  it("23514 (check_violation) es CONFLICT_CHECK_VIOLATION, 409, en español", () => {
    const result = mapPgError({ code: "23514", message: "violates check constraint" });

    expect(result).toEqual({
      code: "CONFLICT_CHECK_VIOLATION",
      httpStatus: 409,
      message: "Los datos no cumplen una restricción del sistema.",
    });
  });

  it("23505 (unique_violation) es CONFLICT_DUPLICATE, 409", () => {
    const result = mapPgError({ code: "23505", message: "duplicate key value" });

    expect(result).toEqual({
      code: "CONFLICT_DUPLICATE",
      httpStatus: 409,
      message: "Ya existe un registro con esos datos.",
    });
  });

  it("23503 (foreign_key_violation) es CONFLICT_FOREIGN_KEY, 409", () => {
    const result = mapPgError({ code: "23503", message: "violates foreign key constraint" });

    expect(result).toEqual({
      code: "CONFLICT_FOREIGN_KEY",
      httpStatus: 409,
      message: "El registro referenciado no existe o fue eliminado.",
    });
  });

  // WP-B11d (0034): borrar un pedido con una seña enganchada rompe la FK
  // RESTRICT, y el mensaje tiene que decir qué hacer, no que "el registro
  // referenciado no existe".
  it("23503 sobre customer_deposits_sale_order_id_fkey es CONFLICT_ORDER_HAS_DEPOSIT, 409, y dice que hay que desvincular la seña", () => {
    const result = mapPgError({
      code: "23503",
      message: "update or delete on table sale_orders violates foreign key constraint",
      constraint: "customer_deposits_sale_order_id_fkey",
    });

    expect(result).toEqual({
      code: "CONFLICT_ORDER_HAS_DEPOSIT",
      httpStatus: 409,
      message:
        "No se puede borrar el pedido porque tiene una seña asociada. Desvinculá la seña del pedido y volvé a intentarlo.",
    });
  });

  it("23503 sobre otra restricción sigue siendo el CONFLICT_FOREIGN_KEY genérico", () => {
    const result = mapPgError({
      code: "23503",
      message: "violates foreign key constraint",
      constraint: "sale_order_lines_variant_id_fkey",
    });

    expect(result.code).toBe("CONFLICT_FOREIGN_KEY");
  });

  it("2F004 (ledger inmutable) es CONFLICT_IMMUTABLE_LEDGER, 409", () => {
    const result = mapPgError({ code: "2F004", message: "reading sql-data not permitted" });

    expect(result).toEqual({
      code: "CONFLICT_IMMUTABLE_LEDGER",
      httpStatus: 409,
      message: "Este registro es de solo lectura y no se puede modificar.",
    });
  });

  it("un ERRCODE sin mapeo explícito cae a INTERNAL, 500, sin filtrar el mensaje de Postgres", () => {
    const result = mapPgError({ code: "53200", message: "out of memory" });

    expect(result.code).toBe("INTERNAL");
    expect(result.httpStatus).toBe(500);
    expect(result.message).not.toContain("out of memory");
  });

  it("sin código (no es un error de Postgres) también cae a INTERNAL, 500", () => {
    const result = mapPgError({ message: "algo raro" });

    expect(result.code).toBe("INTERNAL");
    expect(result.httpStatus).toBe(500);
  });
});

describe("isPgError — reconoce la forma de DatabaseError de `pg` (api-conventions.md §4.4)", () => {
  it("acepta un ERRCODE (SQLSTATE) de cinco caracteres", () => {
    expect(isPgError({ code: "23514", message: "x" })).toBe(true);
  });

  it("rechaza un error sin código", () => {
    expect(isPgError(new Error("boom"))).toBe(false);
  });

  it.each(["EPERM", "EBUSY", "EPIPE", "ECONNRESET"])(
    "rechaza el error de sistema de Node %s: son cinco mayúsculas pero ninguna clase de SQLSTATE empieza con E",
    (code) => {
      expect(isPgError({ code })).toBe(false);
    },
  );

  it("rechaza un código que no tiene forma de SQLSTATE", () => {
    expect(isPgError({ code: "NOT_FOUND" })).toBe(false);
  });

  it("rechaza valores que no son objetos", () => {
    expect(isPgError("23514")).toBe(false);
    expect(isPgError(null)).toBe(false);
  });
});

describe("WP-C08c · errores Prisma de restricción (api-conventions.md §4.4)", () => {
  it("P2002 se traduce a 409 CONFLICT_DUPLICATE sin filtrar detalles", () => {
    const error = {
      name: "PrismaClientKnownRequestError" as const,
      code: "P2002",
      message: "Unique constraint failed",
    };
    expect(isPrismaKnownError(error)).toBe(true);
    expect(isPgError(error)).toBe(false);
    expect(mapPrismaError(error)).toEqual({
      code: "CONFLICT_DUPLICATE",
      httpStatus: 409,
      message: "Ya existe un registro con esos datos.",
    });
  });

  it("P2010 conserva el SQLSTATE del error crudo y detecta 23001", () => {
    const error = {
      name: "PrismaClientKnownRequestError" as const,
      code: "P2010",
      meta: { code: "23001" },
    };
    expect(hasSqlState(error, "23001")).toBe(true);
    expect(hasSqlState(error, "23505")).toBe(false);
  });

  // La forma `{ code: "P2003", meta: { constraint } }` es la que Prisma entrega
  // de verdad: errorMapper.integration.test.ts la comprueba borrando un pedido
  // con seña contra Postgres real. Estas pruebas cubren el resto de las
  // restricciones sin una base.
  it("P2003 sin nombre de restricción es el 409 genérico de una FK rota, no un 500", () => {
    const error = { name: "PrismaClientKnownRequestError" as const, code: "P2003", meta: {} };

    expect(mapPrismaError(error)).toEqual({
      code: "CONFLICT_FOREIGN_KEY",
      httpStatus: 409,
      message: "El registro referenciado no existe o fue eliminado.",
    });
  });

  it("P2003 sobre otra restricción es el 409 genérico", () => {
    const error = {
      name: "PrismaClientKnownRequestError" as const,
      code: "P2003",
      meta: { constraint: "sale_order_lines_variant_id_fkey" },
    };

    expect(mapPrismaError(error).code).toBe("CONFLICT_FOREIGN_KEY");
  });

  it("P2003 sobre decant_wo_order_fk dice que el pedido tiene órdenes de fraccionamiento", () => {
    const error = {
      name: "PrismaClientKnownRequestError" as const,
      code: "P2003",
      meta: { constraint: "decant_wo_order_fk" },
    };

    expect(mapPrismaError(error)).toEqual({
      code: "CONFLICT_ORDER_HAS_DECANT_ORDERS",
      httpStatus: 409,
      message: "No se puede borrar el pedido porque tiene órdenes de fraccionamiento asociadas.",
    });
  });
});

describe("appError / isApiError — forma del ApiError (api-conventions.md §4.1)", () => {
  it("appError arma el objeto sin `details` cuando no se pasan", () => {
    expect(appError("CONFLICT_DUPLICATE", 409, "Ya existe.")).toEqual({
      code: "CONFLICT_DUPLICATE",
      httpStatus: 409,
      message: "Ya existe.",
    });
  });

  it("appError incluye `details` cuando se pasan", () => {
    const result = appError("CONFLICT_DUPLICATE", 409, "Ya existe.", { field: "sku" });

    expect(result.details).toEqual({ field: "sku" });
  });

  it("isApiError distingue un ApiError de un error cualquiera", () => {
    expect(isApiError(appError("INTERNAL", 500, "x"))).toBe(true);
    expect(isApiError(new Error("boom"))).toBe(false);
    expect(isApiError(null)).toBe(false);
  });
});

describe("toTRPCError — httpStatus del ApiError al código nativo de tRPC (api-conventions.md §4.2)", () => {
  it("409 se convierte en CONFLICT, con el ApiError reconocible en cause", () => {
    const apiError = mapPgError({ code: "23514", message: "x" });
    const trpcError = toTRPCError(apiError);

    // TRPCError envuelve un `cause` que no es instancia de Error en un
    // UnknownCauseError propio (@trpc/server, getCauseFromUnknown) — copia
    // las propiedades, no la referencia. `isApiError` (duck typing) es lo
    // que el errorFormatter de trpc.ts usa para reconocerlo igual.
    expect(trpcError).toBeInstanceOf(TRPCError);
    expect(trpcError.code).toBe("CONFLICT");
    expect(trpcError.message).toBe(apiError.message);
    expect(isApiError(trpcError.cause)).toBe(true);
    expect(trpcError.cause).toMatchObject(apiError);
  });

  it("500 (sin mapeo conocido) se convierte en INTERNAL_SERVER_ERROR", () => {
    const trpcError = toTRPCError(appError("INTERNAL", 500, "x"));

    expect(trpcError.code).toBe("INTERNAL_SERVER_ERROR");
  });
});

describe("WP-C24 · docs/security-spec.md §3.1 · el 42501 de escribir sin leer", () => {
  it("42501 (insufficient_privilege) es 403 FORBIDDEN_INSUFFICIENT_PERMISSION, en español y sin el texto de la base", () => {
    const result = mapPgError({
      code: "42501",
      message: `new row violates row-level security policy for table "suppliers"`,
    });

    expect(result.code).toBe("FORBIDDEN_INSUFFICIENT_PERMISSION");
    expect(result.httpStatus).toBe(403);
    expect(result.message).toContain("permiso de lectura");
    expect(result.message).not.toContain("suppliers");
  });

  it("lee el SQLSTATE del error sin clasificar del cliente tipado de Prisma", () => {
    const error = {
      name: "PrismaClientUnknownRequestError",
      message: `Error occurred during query execution:
ConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "42501", message: "new row violates row-level security policy for table \\"suppliers\\"" }) })`,
    };

    expect(sqlStateOfUnknownPrismaError(error)).toBe("42501");
  });

  it("no inventa un código para otros errores", () => {
    expect(sqlStateOfUnknownPrismaError(new Error('PostgresError { code: "42501" }'))).toBe(
      undefined,
    );
    expect(
      sqlStateOfUnknownPrismaError({
        name: "PrismaClientUnknownRequestError",
        message: "otra cosa",
      }),
    ).toBe(undefined);
    expect(sqlStateOfUnknownPrismaError(null)).toBe(undefined);
    expect(
      sqlStateOfUnknownPrismaError({ name: "PrismaClientUnknownRequestError", message: 42 }),
    ).toBe(undefined);
  });
});

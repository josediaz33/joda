import {
  DEFAULT_PAGE_SIZE,
  MAX_CUSTOMER_SEARCH_RESULTS,
  type ListAvailableSerialUnitsInput,
  type ListAvailableSerialUnitsOutput,
  type SearchSaleCustomersInput,
  type SearchSaleCustomersOutput,
} from "@joda/contracts";
import type { PrismaClient } from "@joda/db";
import { decodeCursor, encodeCursor } from "../../db/cursor.js";
import { withTenantTx, type TenantTxContext } from "../../db/withTenantTx.js";
import { appError, toTRPCError } from "../../middleware/errorMapper.js";
import * as pickerRepo from "./pickerRepository.js";

// Lo que elige quien arma un pedido (WP-E08c): el cliente, por buscador, y la unidad serializada,
// de una lista de las vendibles. El permiso es `sales.order:write` (en el router): el vendedor lo
// tiene y no tiene `inventory.stock:read`, por eso estas lecturas no devuelven lote ni costo.

const INVALID_CURSOR = appError(
  "VALIDATION_INVALID_CURSOR",
  400,
  "El cursor de paginación no es válido.",
);

/** Hasta cuántos resultados devuelve la búsqueda si no se pide otro número. */
const DEFAULT_CUSTOMER_RESULTS = 10;

export async function searchCustomers(
  db: PrismaClient,
  ctx: TenantTxContext,
  input: SearchSaleCustomersInput,
): Promise<SearchSaleCustomersOutput> {
  const limit = Math.min(input.limit ?? DEFAULT_CUSTOMER_RESULTS, MAX_CUSTOMER_SEARCH_RESULTS);
  return withTenantTx(db, ctx, async (tx) => {
    const rows = await pickerRepo.searchActiveCustomers(tx, ctx.tenantId, input.query, limit);
    return {
      items: rows.map((row) => ({
        id: row.id,
        fullName: row.full_name,
        docType: row.doc_type,
        docNumber: row.doc_number,
      })),
    };
  });
}

export async function listAvailableSerialUnits(
  db: PrismaClient,
  ctx: TenantTxContext,
  input: ListAvailableSerialUnitsInput,
): Promise<ListAvailableSerialUnitsOutput> {
  const limit = input.limit ?? DEFAULT_PAGE_SIZE;
  let afterId: string | undefined;
  if (input.cursor !== undefined) {
    const decoded = decodeCursor(input.cursor);
    if (decoded === null) throw toTRPCError(INVALID_CURSOR);
    afterId = decoded;
  }
  return withTenantTx(db, ctx, async (tx) => {
    // El cursor tiene que nombrar una unidad de esta variante y de este tenant (otro tenant o
    // otra variante no son un punto de partida). Sin esto la página saldría vacía en silencio.
    if (
      afterId !== undefined &&
      !(await pickerRepo.isSerialUnitOfVariant(tx, ctx.tenantId, input.variantId, afterId))
    ) {
      throw toTRPCError(INVALID_CURSOR);
    }
    const rows = await pickerRepo.listAvailableSerialUnits(
      tx,
      ctx.tenantId,
      input.variantId,
      afterId,
      limit + 1,
    );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => ({
        id: row.id,
        serialNumber: row.serial_number,
        // `date` de Postgres llega como medianoche UTC: AAAA-MM-DD sin correr de día.
        warrantyUntil: row.warranty_until?.toISOString().slice(0, 10) ?? null,
      })),
      nextCursor: rows.length > limit && last ? encodeCursor(last.id) : null,
    };
  });
}

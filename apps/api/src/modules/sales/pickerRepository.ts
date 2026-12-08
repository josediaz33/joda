import type { TenantTx } from "../../db/withTenantTx.js";

// Lecturas de quien arma el pedido (WP-E08c). Seleccionan columnas a mano, nunca la fila entera:
// el lote de la unidad (y con él el costo) y el correo o el teléfono del cliente no salen de esta
// capa aunque alguien agregue un campo al DTO por descuido. Conservan el predicado `tenant_id`
// además de RLS, igual que el resto del módulo.

export interface CustomerOptionRow {
  readonly id: string;
  readonly full_name: string;
  readonly doc_type: string | null;
  readonly doc_number: string | null;
}

/**
 * El carácter de escape de los patrones de `ILIKE` (`ESCAPE '!'` en la consulta). Es `!` y no la
 * barra invertida para que ni el literal de JavaScript ni el de SQL tengan que escaparlo.
 */
const LIKE_ESCAPE = "!";

/** El texto buscado como patrón de `ILIKE`: `%`, `_` y `!` del usuario son literales, no comodines. */
export function containsPattern(text: string): string {
  return `%${text.replace(/[!%_]/g, (char) => `${LIKE_ESCAPE}${char}`)}%`;
}

/** Clientes ACTIVOS cuyo nombre o documento contiene el texto. Orden estable por nombre. */
export async function searchActiveCustomers(
  tx: TenantTx,
  tenantId: string,
  text: string,
  limit: number,
): Promise<CustomerOptionRow[]> {
  const pattern = containsPattern(text);
  return tx.$queryRaw<CustomerOptionRow[]>`
    SELECT c.id, c.full_name, c.doc_type, c.doc_number
      FROM app.customers c
     WHERE c.tenant_id = ${tenantId}::uuid
       AND c.is_active
       AND (c.full_name ILIKE ${pattern} ESCAPE '!' OR c.doc_number ILIKE ${pattern} ESCAPE '!')
     ORDER BY c.full_name, c.id
     LIMIT ${limit}`;
}

/**
 * Si la unidad del cursor es de ESTA variante y de este tenant. Un cursor de otra variante o de otro
 * tenant no es un punto de partida: el servicio lo rechaza en vez de devolver una página vacía.
 */
export async function isSerialUnitOfVariant(
  tx: TenantTx,
  tenantId: string,
  variantId: string,
  unitId: string,
): Promise<boolean> {
  const found = await tx.serialized_units.findFirst({
    where: { id: unitId, tenant_id: tenantId, variant_id: variantId },
    select: { id: true },
  });
  return found !== null;
}

export interface SerialUnitOptionRow {
  readonly id: string;
  readonly serial_number: string;
  readonly warranty_until: Date | null;
}

/**
 * Las unidades vendibles de una variante: `available` y sin una reserva viva de NADIE (sin liberar
 * y sin vencer, con el `now()` de la base, RN-RES-03: el mismo criterio que la reserva usa para
 * rechazarla). Paginado por `(serial_number, id)`; `afterId` es la última unidad de la página
 * anterior. Si esa unidad ya no está disponible, la comparación sigue usando su número de serie.
 */
export async function listAvailableSerialUnits(
  tx: TenantTx,
  tenantId: string,
  variantId: string,
  afterId: string | undefined,
  take: number,
): Promise<SerialUnitOptionRow[]> {
  return tx.$queryRaw<SerialUnitOptionRow[]>`
    SELECT u.id, u.serial_number, u.warranty_until
      FROM app.serialized_units u
     WHERE u.tenant_id = ${tenantId}::uuid
       AND u.variant_id = ${variantId}::uuid
       AND u.status = 'available'
       AND NOT EXISTS (
             SELECT 1
               FROM app.stock_reservations r
              WHERE r.tenant_id = u.tenant_id
                AND r.serial_unit_id = u.id
                AND r.released_at IS NULL
                AND r.expires_at > now())
       AND (${afterId ?? null}::uuid IS NULL
            OR (u.serial_number, u.id) > (SELECT a.serial_number, a.id
                                            FROM app.serialized_units a
                                           WHERE a.tenant_id = ${tenantId}::uuid
                                             AND a.id = ${afterId ?? null}::uuid))
     ORDER BY u.serial_number, u.id
     LIMIT ${take}`;
}

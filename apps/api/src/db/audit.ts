import type { Prisma } from "@joda/db";
import type { Audience } from "../trpc/context.js";
import type { TenantTx } from "./withTenantTx.js";

/**
 * Campos fijos (docs/api-conventions.md §10, docs/security-spec.md §7) —
 * ningún módulo agrega ni quita uno por conveniencia propia. `action` usa el
 * MISMO nombre que el procedimiento tRPC que la originó ("sales.order.confirm",
 * nunca una descripción libre): es lo que permite cruzar `audit_log` con
 * métricas de uso más adelante. `before`/`after` tienen que llegar ya
 * JSON-seguros — `Prisma.InputJsonValue` (a diferencia de `unknown`) rechaza
 * en tiempo de compilación un `bigint` (el `Money` de packages/domain) suelto
 * en cualquier nivel de anidamiento: convertilo a `string` antes de llamar
 * acá, no adentro.
 */
export interface AuditEntry {
  /** Tiene que coincidir con el `tenantId` del `ctx` de la `withTenantTx` que envuelve esta llamada — RLS (`tenant_isolation`) lo hace cumplir igual: pasar otro valor tira, no queda mal atribuido en silencio. */
  readonly tenantId: string;
  /**
   * Tiene que coincidir con el `userId`/`audience` del `ctx` de la
   * `withTenantTx` que envuelve esta llamada — a diferencia de `tenantId`,
   * NADA lo hace cumplir (ni RLS ni una constraint): un valor que no
   * corresponda queda mal atribuido en `audit_log` en silencio, sin que
   * nada lo rechace. Responsabilidad del caller, no de esta función.
   */
  readonly actorId: string | null;
  readonly audience: Audience;
  readonly action: string;
  readonly entity: string;
  readonly entityId: string | null;
  readonly before: Prisma.InputJsonValue | null;
  readonly after: Prisma.InputJsonValue | null;
  readonly ip: string | null;
  readonly userAgent: string | null;
  readonly requestId: string | null;
}

/**
 * Escribe en `audit_log` (docs/security-spec.md §7: append-only e inmutable
 * — `joda_api` no tiene UPDATE/DELETE sobre ella desde
 * packages/db/migrations/0010_security_rls.sql, ni siquiera para corregir un
 * error propio). SIEMPRE con el `tx` de la transacción que produce el efecto
 * auditado — nunca en un paso aparte que pueda quedar desincronizado si el
 * resto de la transacción hace rollback: cada módulo (inventario,
 * contabilidad, compras, precios, permisos, configuración fiscal) la llama
 * desde dentro de su propio `withTenantTx`.
 *
 * `before`/`after` son `Json?` en el esquema: pasarles un `null` de JS tal
 * cual no compila (Prisma exige el centinela `Prisma.DbNull`/`Prisma.JsonNull`
 * para un campo Json, porque ahí un `null` es ambiguo entre "sin valor" y el
 * literal JSON `null` — y `@joda/db` no reexporta esos centinelas en tiempo
 * de ejecución). Acá "sin estado antes/después" siempre quiere decir SQL
 * NULL (docs/api-conventions.md §10, el `before: null` del ejemplo), así que
 * directamente se omite la clave cuando el valor es `null`: la columna no
 * tiene DEFAULT, así que Postgres la deja NULL igual.
 *
 * El ejemplo de docs/api-conventions.md §10 la escribe como `repo.audit(tx,
 * {...})` — acá es una función libre, no un método de un objeto `repo`,
 * porque ese objeto no existe en este código base (cada módulo de
 * `apps/api/src/modules/*` exporta funciones sueltas desde su propio
 * `repository.ts`, ver `modules/auth/repository.ts`). Cada módulo futuro
 * importa `recordAuditEntry` igual que importa cualquier otra función de
 * `apps/api/src/db/`, junto a `withTenantTx`.
 */
export async function recordAuditEntry(tx: TenantTx, entry: AuditEntry): Promise<void> {
  const { before, after } = entry;
  // `createMany` y no `create`: Prisma emite `INSERT ... RETURNING` en todo `create`, y con
  // RLS el `RETURNING` evalúa la política de lectura. Desde 0053 (WP-B11g) la bitácora la lee
  // solo `settings.audit:read` (sus snapshots traen costos): quien audita no la lee.
  await tx.audit_log.createMany({
    data: [
      {
        tenant_id: entry.tenantId,
        actor_id: entry.actorId,
        audience: entry.audience,
        action: entry.action,
        entity: entry.entity,
        entity_id: entry.entityId,
        ...(before !== null && { before }),
        ...(after !== null && { after }),
        ip: entry.ip,
        user_agent: entry.userAgent,
        request_id: entry.requestId,
      },
    ],
  });
}

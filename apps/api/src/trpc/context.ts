import type { StaffMfaStatus } from "@joda/domain";
import type { CreateFastifyContextOptions } from "@trpc/server/adapters/fastify";
import type { FastifyReply, FastifyRequest } from "fastify";
import { toTRPCError } from "../middleware/errorMapper.js";
import { attachRequestId, bindActorToRequestLog } from "../requestLog.js";
import { readStaffSessionCookie } from "../modules/auth/cookie.js";
import {
  CSRF_REJECTED_ERROR,
  isCsrfRequestValid,
  issueCsrfCookieIfMissing,
} from "../modules/auth/csrf.js";
import { resolveRequestSession, type AuthServiceDeps } from "../modules/auth/service.js";

// GLOSARIO.md "Audiencia (audience)" y el enum real de Postgres
// (packages/db/migrations/0001_foundation.sql, `actor_audience`) — no
// "public": ese nombre es el de `publicProcedure` (docs/api-conventions.md
// §9, un tipo de procedimiento tRPC), un concepto distinto de qué actor
// corre la transacción. `app.current_audience()` hace `::actor_audience`
// sobre este valor (vía `withTenantTx`, WP-C02) — un valor fuera del enum
// no falla al compilar, falla en Postgres en tiempo de ejecución.
export type Audience = "staff" | "customer" | "system";

// El contexto de petición (docs/api-conventions.md §1, §8.1, §9).
//
// - `requestId` es `req.id`: un UUID que genera siempre el servidor; el
//   `x-request-id` que mande el cliente se ignora (requestLog.ts, WP-C25). Es el
//   mismo de la bitácora.
// - `userId`/`tenantId`/`audience`/`sessionId` salen de la cookie de
//   personal `__Host-joda_a` (WP-C03, docs/security-spec.md §4) — nunca de
//   un header sin verificar: `resolveRequestSession`
//   (modules/auth/service.ts) es quien valida la firma de la cookie y, si
//   hace falta, el token de refresco contra Postgres. Sin cookie válida,
//   los cinco quedan en `null`: la audiencia "customer" (clientes,
//   ADR-015) todavía no tiene sesión propia — llega con otro WP, fuera del
//   bloque C de personal.
// - `mfaStatus` (WP-C04, docs/security-spec.md §4.3) es `null` cuando no
//   aplica (sin sesión de personal) y, con sesión, el estado explícito que
//   packages/domain/src/security/totp.ts (`resolveStaffMfaStatus`) calcula.
//   `trpc/trpc.ts` (`enforceMfaGate`) es el único lugar que lo lee para
//   decidir si bloquea el procedimiento — ningún caso de uso de negocio
//   debería tener que consultarlo.
// - `grantedPermissions` (WP-C05, docs/security-spec.md §3.2) es `null` en
//   los mismos casos que `mfaStatus` (sin sesión de personal) y, con
//   sesión, el set de códigos que `modules/auth/service.ts`
//   (`resolveRequestSession`) resuelve con SU PROPIO caché de Redis de 60 s
//   (permissionCache.ts) — nunca a partir del caché de sesión de 15 min.
//   `trpc/trpc.ts` (`enforcePermissionGate`) es el único lugar que lo lee.
// - `req`/`res` son la petición/respuesta cruda de Fastify: auth.session.*
//   (modules/auth/router.ts) los necesita para leer y escribir la cookie.
//   Ningún caso de uso de negocio debería necesitar tocarlos — reciben
//   userId/tenantId/audience ya resueltos.
export interface RequestContext {
  requestId: string;
  userId: string | null;
  tenantId: string | null;
  audience: Audience | null;
  sessionId: string | null;
  mfaStatus: StaffMfaStatus | null;
  grantedPermissions: ReadonlySet<string> | null;
  req: FastifyRequest;
  res: FastifyReply;
}

/**
 * Factory en vez de una función suelta: `createContext` necesita el cliente
 * de Postgres, el de Redis y el reloj para resolver la sesión, y
 * `fastifyTRPCPlugin` solo acepta `(opts) => context`, no un cuarto
 * parámetro. `deps: null` (usado por apps/api/src/trpc/router.test.ts, que
 * no levanta Postgres ni Redis) resuelve todo request como no autenticado,
 * sin tocar ninguno de los dos — ningún procedimiento que no sea de
 * auth.session.* lo necesita para existir.
 *
 * El parámetro pide solo `req`/`res` (`Pick`, no el
 * `CreateFastifyContextOptions` completo que exige tRPC — ese también trae
 * `info`, que esta función nunca lee) para que modules/media/httpRoutes.ts
 * (WP-C09, docs/api-conventions.md §1, excepción documentada) pueda
 * resolver la misma sesión de personal por fuera de tRPC, con un `{req,
 * res}` de Fastify plano.
 */
export function buildCreateContext(deps: AuthServiceDeps | null) {
  return async function createContext(
    options: Pick<CreateFastifyContextOptions, "req" | "res">,
  ): Promise<RequestContext> {
    try {
      return await resolveContext(options);
    } catch (error) {
      // WP-C25: el error que sale de acá (CSRF, sesión) llega al `errorFormatter` sin contexto;
      // el id de la petición va colgado para que `error.data.requestId` no salga en `null`.
      throw attachRequestId(error, options.req.id);
    }
  };

  async function resolveContext({
    req,
    res,
  }: Pick<CreateFastifyContextOptions, "req" | "res">): Promise<RequestContext> {
    // WP-C26 (docs/security-spec.md §5): el token de doble envío se exige acá,
    // antes de resolver la sesión y sin depender de `deps`, porque es el único
    // paso por el que pasan TODAS las peticiones que escriben: las mutaciones
    // de tRPC (incluidos login y segundo factor) y la subida de medios
    // (modules/media/httpRoutes.ts arma su contexto con esta misma función).
    // Primero se deja la cookie si falta, así el rechazo ya trae el token.
    issueCsrfCookieIfMissing(req, res);
    if (!isCsrfRequestValid(req)) throw toTRPCError(CSRF_REJECTED_ERROR);

    const base: RequestContext = {
      requestId: req.id,
      userId: null,
      tenantId: null,
      audience: null,
      sessionId: null,
      mfaStatus: null,
      grantedPermissions: null,
      req,
      res,
    };

    if (deps === null) return base;

    const cookie = readStaffSessionCookie(req);
    if (!cookie) return base;

    const session = await resolveRequestSession(deps, cookie);
    if (!session) return base;

    // RNF-OBS-02 (WP-C25): desde acá la bitácora de esta petición lleva el actor y el tenant.
    bindActorToRequestLog(req, res, session);

    return {
      ...base,
      userId: session.userId,
      tenantId: session.tenantId,
      audience: session.audience,
      sessionId: session.sessionId,
      mfaStatus: session.mfaStatus,
      grantedPermissions: session.grantedPermissions,
    };
  }
}

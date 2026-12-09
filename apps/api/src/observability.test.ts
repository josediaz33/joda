import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { TRPCError } from "@trpc/server";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import Fastify, { type RouteHandlerMethod } from "fastify";
import { DatabaseError } from "pg";
import { describe, expect, it } from "vitest";
import { reportInternalTrpcError, reportProcessLevelErrors } from "./errorLog.js";
import { buildServer } from "./index.js";
import { REDACTED } from "./logRedaction.js";
import { buildMediaServer } from "./mediaServer.js";
import {
  REQUEST_ID_HEADER,
  apiLoggerOptions,
  apiServerLogOptions,
  bindActorToRequestLog,
  exposeRequestId,
  notFoundWithoutQuery,
  serializeRequestForLog,
} from "./requestLog.js";
import type { RequestContext } from "./trpc/context.js";
import { withCsrf } from "./trpc/testCsrf.js";
import { t } from "./trpc/trpc.js";

// WP-C25: lo que la bitácora de la API registra de cada petición. Las líneas se leen como JSON,
// igual que las leería quien consulte la bitácora.

function captureLog() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(...String(chunk).split("\n").filter(Boolean));
      done();
    },
  });
  return {
    stream,
    text: () => lines.join("\n"),
    entries: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Un error de `pg` con la forma real: `name: "error"`, SQLSTATE, y el valor de la fila en el mensaje y en `detail`. */
function realPgError(): DatabaseError {
  const error = new DatabaseError('duplicate key value "Benítez 4567890"', 0, "error");
  error.code = "23505";
  error.constraint = "customers_document_key";
  error.detail = "Key (document)=(4567890) already exists.";
  return error;
}

describe("RNF-OBS-01 · toda petición lleva un id de correlación, en la respuesta y en cada línea de su bitácora", () => {
  it("la API genera un UUID, lo devuelve y lo registra como requestId en cada línea de la petición", async () => {
    const log = captureLog();
    const app = buildServer(null, null, undefined, log.stream);
    try {
      const response = await app.inject({ method: "GET", url: "/" });
      const requestId = response.headers[REQUEST_ID_HEADER];

      expect(requestId).toMatch(UUID);
      const lines = log.entries().filter((entry) => entry.requestId === requestId);
      expect(lines.map((entry) => entry.msg)).toEqual(["incoming request", "request completed"]);
    } finally {
      await app.close();
    }
  });

  it("un x-request-id que llega de afuera se ignora: el id lo genera siempre el servidor", async () => {
    const log = captureLog();
    const app = buildServer(null, null, undefined, log.stream);
    try {
      const response = await app.inject({
        method: "GET",
        url: "/",
        headers: { [REQUEST_ID_HEADER]: "admin-7f3a9c21_b" },
      });

      expect(response.headers[REQUEST_ID_HEADER]).toMatch(UUID);
    } finally {
      await app.close();
    }

    expect(log.text()).not.toContain("admin-7f3a9c21_b");
  });

  it("un error de tRPC trae el mismo id que la cabecera, para que el admin lo cite", async () => {
    const app = buildServer(null, null, undefined, captureLog().stream);
    try {
      const response = await app.inject({ method: "GET", url: "/trpc/no.existe" });

      expect(response.json()).toMatchObject({
        error: { data: { requestId: response.headers[REQUEST_ID_HEADER] } },
      });
    } finally {
      await app.close();
    }
  });

  it("también cuando el error sale de createContext (el token CSRF faltante): requestId no es null", async () => {
    const app = buildServer(null, null, undefined, captureLog().stream);
    try {
      const response = await app.inject({
        method: "POST",
        url: "/trpc/example.ping.failWithBug",
        payload: {},
      });

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        error: {
          data: { appCode: "FORBIDDEN_CSRF", requestId: response.headers[REQUEST_ID_HEADER] },
        },
      });
    } finally {
      await app.close();
    }
  });
});

describe("docs/security-spec.md §9 · la bitácora tacha lo sensible a cualquier nivel y sin importar mayúsculas", () => {
  it("las cabeceras de sesión de una petición no aparecen en ninguna línea", async () => {
    const log = captureLog();
    const app = buildServer(null, null, undefined, log.stream);
    try {
      await app.inject({
        method: "GET",
        url: "/",
        headers: {
          cookie: "__Host-joda_a=cookie-secreta-de-sesion",
          authorization: "Bearer token-secreto",
          "x-csrf-token": "csrf-secreto",
        },
      });
    } finally {
      await app.close();
    }

    for (const secret of ["cookie-secreta-de-sesion", "token-secreto", "csrf-secreto"]) {
      expect(log.text()).not.toContain(secret);
    }
  });

  // Una prueba por clave: si alguien la quita de la lista, la suya falla.
  it.each([
    "cookie",
    "Cookie",
    "set-cookie",
    "Set-Cookie",
    "authorization",
    "Authorization",
    "x-csrf-token",
    "X-CSRF-Token",
    "password",
    "Password",
    "secret",
    "mfaSecret",
    "otpauthUri",
    "otpAuthUri",
    "code",
    "totpCode",
    "token",
    "accessToken",
    "refreshToken",
    "RefreshToken",
    "proxy-authorization",
    "csrfToken",
    "x-api-key",
    "apiKey",
    "sessionId",
    "userPassword",
  ])("la clave %s sale tachada, sola y anidada en objetos y arreglos", async (key) => {
    const log = captureLog();
    const app = buildServer(null, null, undefined, log.stream);
    try {
      app.log.info({ [key]: "valor-secreto-1" }, "arriba");
      app.log.info({ contexto: { headers: [{ [key]: "valor-secreto-2" }] } }, "anidada");
    } finally {
      await app.close();
    }

    expect(log.text()).not.toContain("valor-secreto");
    expect(log.entries().find((entry) => entry.msg === "arriba")).toMatchObject({
      [key]: REDACTED,
    });
    expect(log.entries().find((entry) => entry.msg === "anidada")).toMatchObject({
      contexto: { headers: [{ [key]: REDACTED }] },
    });
  });

  it("un error de la base registrado bajo cualquier clave (no solo err) tampoco lleva su mensaje ni detail", async () => {
    const log = captureLog();
    const app = buildServer(null, null, undefined, log.stream);
    try {
      app.log.error({ error: realPgError(), otros: [realPgError()] }, "falló");
    } finally {
      await app.close();
    }

    expect(log.text()).not.toContain("4567890");
    expect(log.text()).toContain("customers_document_key");
  });

  it("la línea de una petición no lleva la IP de origen ni falla si el objeto de petición no trae url", () => {
    const logged = serializeRequestForLog({ method: "GET", url: "/a?b=1", host: "h" });

    expect(logged).toEqual({ method: "GET", url: "/a", host: "h" });
    expect(() => serializeRequestForLog({})).not.toThrow();
  });
});

describe("docs/security-spec.md §9 · el mensaje de la línea tampoco lleva la URL cruda ni el mensaje de la base (reply.js y LogController de Fastify)", () => {
  async function runRoute(
    handler: RouteHandlerMethod,
    url: string,
  ): Promise<{ log: ReturnType<typeof captureLog>; statusCode: number }> {
    const log = captureLog();
    const app = Fastify(apiServerLogOptions(log.stream));
    app.get("/ruta/:id", handler);
    try {
      const response = await app.inject({ method: "GET", url });
      return { log, statusCode: response.statusCode };
    } finally {
      await app.close();
    }
  }

  it("un doble reply.send (FST_ERR_REP_ALREADY_SENT, reply.js:162, que loguea { err } sin texto) no deja el query string ni en msg ni en err", async () => {
    const { log } = await runRoute(async (_request, reply) => {
      void reply.send("uno");
      void reply.send("dos");
      return reply;
    }, "/ruta/1?input=Ben%C3%ADtez%204567890");

    const line = log
      .entries()
      .find((entry) => (entry.err as { code?: string })?.code === "FST_ERR_REP_ALREADY_SENT");
    expect(line?.msg).toBe(
      'Reply was already sent, did you forget to "return reply" in "/ruta/1" (GET)?',
    );
    expect(log.text()).not.toContain("4567890");
  });

  // reply.js:589 (`safeWriteHead`) solo se alcanza con una respuesta cuyos encabezados ya salieron
  // sin terminar; Fastify deja entonces una promesa rechazada que no se puede atrapar desde una
  // prueba (el fallbackErrorHandler vuelve a escribir encabezados). Por eso acá se reproduce con
  // EXACTAMENTE su cadena, a través del logger real de la petición: es lo que prueba el gancho.
  it('el texto de reply.js:589 («in the "<url>" route») pasa por el logger de la petición sin el query string', async () => {
    const { log } = await runRoute(async (request) => {
      const { url, method } = request.raw;
      request.log.warn(
        `Reply was already sent, did you forget to "return reply" in the "${url}" (${method}) route?`,
      );
      return "ok";
    }, "/ruta/1?input=Ben%C3%ADtez%204567890");

    const line = log
      .entries()
      .find((entry) => String(entry.msg).startsWith("Reply was already sent"));
    expect(line).toMatchObject({
      level: 40,
      msg: 'Reply was already sent, did you forget to "return reply" in the "/ruta/1" (GET) route?',
    });
    expect(log.text()).not.toContain("4567890");
  });

  it("una ruta que lanza un error de pg real: ni la línea del error ni su msg llevan el mensaje, detail ni el valor de la fila", async () => {
    const { log, statusCode } = await runRoute(async () => {
      throw realPgError();
    }, "/ruta/1");

    expect(statusCode).toBe(500);
    expect(log.entries().some((entry) => entry.level === 50)).toBe(true);
    expect(log.text()).not.toContain("4567890");
    expect(log.text()).not.toContain("Benítez");
    expect(log.text()).not.toContain("detail");
  });

  it("un aviso de texto con una URL cruda pierde el query string, también con comillas simples (O'Brien)", async () => {
    const log = captureLog();
    const app = Fastify(apiServerLogOptions(log.stream));
    try {
      app.log.warn("falló /trpc/sales.customer.search?input=O'Brien%204567890 otra vez");
    } finally {
      await app.close();
    }

    expect(log.text()).toContain("falló /trpc/sales.customer.search otra vez");
    expect(log.text()).not.toContain("Brien");
  });
});

describe("docs/security-spec.md §9 · el 404 sin query string no depende de una sola defensa", () => {
  // El serializador por defecto de Fastify también escribe la URL cruda en «incoming request»: lo
  // que se compara acá es solo el texto de la línea del 404.
  function notFoundLine(log: ReturnType<typeof captureLog>): string {
    return String(log.entries().find((entry) => String(entry.msg).endsWith("not found"))?.msg);
  }

  async function notFoundLog(setup: (app: ReturnType<typeof Fastify>) => void) {
    const log = captureLog();
    // El manejador solo se prueba con un logger SIN el gancho, el gancho solo con el 404 de Fastify.
    const app = Fastify({ logger: { stream: log.stream, level: "info" } });
    setup(app);
    try {
      await app.inject({ method: "GET", url: "/no-existe?input=Ben%C3%ADtez%204567890" });
    } finally {
      await app.close();
    }
    return log;
  }

  it("el manejador de 404 solo, con el logger por defecto de Fastify (sin el gancho)", async () => {
    const log = await notFoundLog((app) => app.setNotFoundHandler(notFoundWithoutQuery));

    expect(notFoundLine(log)).toBe("Route GET:/no-existe not found");
  });

  it("el gancho solo, con el 404 por defecto de Fastify (que registra la URL cruda)", async () => {
    const log = captureLog();
    const app = Fastify({ logger: apiLoggerOptions(log.stream) });
    try {
      await app.inject({ method: "GET", url: "/no-existe?input=Ben%C3%ADtez%204567890" });
    } finally {
      await app.close();
    }

    expect(notFoundLine(log)).toBe("Route GET:/no-existe not found");
  });

  it("una ruta cruda de 15.000 barras sin autenticar no frena a la API: el 404 y su línea salen en una fracción de segundo", async () => {
    const log = captureLog();
    const app = buildServer(null, null, undefined, log.stream);
    const start = performance.now();
    try {
      const response = await app.inject({ method: "GET", url: `/${"/".repeat(15_000)}?input=x` });
      expect(response.statusCode).toBe(404);
    } finally {
      await app.close();
    }

    expect(performance.now() - start).toBeLessThan(1000);
    expect(log.text()).toContain("not found");
  });

  it("sin ninguna de las dos defensas Fastify sí registra el query string (la prueba de que las otras sirven)", async () => {
    const log = await notFoundLog(() => undefined);

    expect(notFoundLine(log)).toContain("4567890");
  });
});

describe("RNF-OBS-04 · un error 5xx de tRPC se reporta con traza y contexto, sin datos de la base ni la entrada", () => {
  it("un error de pg traducido a 500 por el middleware real (catchDatabaseErrors) se reporta con su SQLSTATE original", async () => {
    const log = captureLog();
    const app = withCsrf(buildServer(null, null, undefined, log.stream));
    let requestId: unknown;
    try {
      const response = await app.inject({
        method: "POST",
        url: "/trpc/example.ping.failWithUnmappedDbError?input=Ben%C3%ADtez%204567890",
        payload: {},
      });
      requestId = response.headers[REQUEST_ID_HEADER];
      expect(response.statusCode).toBe(500);
      expect(response.json()).toMatchObject({
        error: { data: { appCode: "INTERNAL", requestId } },
      });
    } finally {
      await app.close();
    }

    const report = log.entries().find((entry) => entry.msg === "error no controlado");
    expect(report).toMatchObject({
      level: 50,
      requestId,
      procedure: "example.ping.failWithUnmappedDbError",
      kind: "mutation",
      err: { type: "error", code: "XX001", constraint: "customers_document_key" },
    });
    expect(String((report?.err as { stack: string }).stack)).toContain("at ");
    for (const leaked of ["4567890", "Benítez", "detail", "duplicate key", "input"]) {
      expect(log.text()).not.toContain(leaked);
    }
  });

  it("un error de Prisma sin mapeo traducido a 500 (la otra rama de catchDatabaseErrors) se reporta con su código y sin el mensaje, que lleva los argumentos de la consulta", async () => {
    const log = captureLog();
    const app = withCsrf(buildServer(null, null, undefined, log.stream));
    try {
      const response = await app.inject({
        method: "POST",
        url: "/trpc/example.ping.failWithUnmappedPrismaError",
        payload: {},
      });
      expect(response.statusCode).toBe(500);
    } finally {
      await app.close();
    }

    const report = log.entries().find((entry) => entry.msg === "error no controlado");
    expect(report).toMatchObject({
      procedure: "example.ping.failWithUnmappedPrismaError",
      err: { type: "PrismaClientKnownRequestError", code: "P9999" },
    });
    expect(log.text()).not.toContain("Benítez");
  });

  it("un bug cualquiera (500) se reporta; un 409 previsto no", async () => {
    const log = captureLog();
    const app = withCsrf(buildServer(null, null, undefined, log.stream));
    try {
      await app.inject({ method: "POST", url: "/trpc/example.ping.failWithBug", payload: {} });
      await app.inject({
        method: "POST",
        url: "/trpc/example.ping.failWithCheckViolation",
        payload: {},
      });
    } finally {
      await app.close();
    }

    const reports = log.entries().filter((entry) => entry.msg === "error no controlado");
    expect(reports.map((entry) => entry.procedure)).toEqual(["example.ping.failWithBug"]);
  });

  it.each([
    ["BAD_GATEWAY", 502, 1],
    ["SERVICE_UNAVAILABLE", 503, 1],
    ["GATEWAY_TIMEOUT", 504, 1],
    ["TIMEOUT", 408, 0],
  ] as const)(
    "el código %s (HTTP %i) se reporta %i vez: todo 5xx sí, un 4xx no",
    async (code, status, reports) => {
      const log = captureLog();
      const app = Fastify(apiServerLogOptions(log.stream));
      app.register(fastifyTRPCPlugin, {
        prefix: "/trpc",
        trpcOptions: {
          router: t.router({
            proveedor: t.procedure.query(() => {
              throw new TRPCError({ code });
            }),
          }),
          createContext: ({ req }: { req: { id: string } }) =>
            ({ requestId: req.id }) as unknown as RequestContext,
          onError: reportInternalTrpcError,
        },
      });
      try {
        const response = await app.inject({ method: "GET", url: "/trpc/proveedor" });
        expect(response.statusCode).toBe(status);
      } finally {
        await app.close();
      }

      expect(log.entries().filter((entry) => entry.msg === "error no controlado")).toHaveLength(
        reports,
      );
    },
  );

  it("lo que escapa a todo manejador (uncaughtExceptionMonitor) se reporta con su origen", () => {
    const reports: Record<string, unknown>[] = [];
    const processLike = new EventEmitter();
    reportProcessLevelErrors({ error: (details) => reports.push(details) }, processLike);

    processLike.emit("uncaughtExceptionMonitor", new Error("se cayó"), "unhandledRejection");

    expect(reports).toMatchObject([{ origin: "unhandledRejection", err: { message: "se cayó" } }]);
  });
});

describe("docs/security-spec.md §9 · el servidor de medios usa la misma bitácora que la API", () => {
  it("registra la ruta sin query string, con requestId, y su 404 tampoco deja el query string", async () => {
    const log = captureLog();
    const dir = await mkdtemp(join(tmpdir(), "joda-media-log-"));
    const media = buildMediaServer(dir, log.stream);
    try {
      const response = await media.inject({
        method: "GET",
        url: "/catalog/no-existe/320.avif?token=Benitez4567890",
      });
      expect(response.statusCode).toBe(404);
      expect(response.headers[REQUEST_ID_HEADER]).toMatch(UUID);
    } finally {
      await media.close();
      await rm(dir, { recursive: true, force: true });
    }

    expect(log.text()).toContain('"url":"/catalog/no-existe/320.avif"');
    expect(log.text()).toContain('"requestId":"');
    expect(log.text()).not.toContain("4567890");
  });
});

describe("RNF-OBS-02 · con sesión, la bitácora de la petición se consulta por actor y tenant", () => {
  it("las líneas posteriores a resolver la sesión, el cierre incluido, llevan actorId y tenantId; no el nombre", async () => {
    const log = captureLog();
    const app = Fastify(apiServerLogOptions(log.stream));
    app.addHook("onRequest", exposeRequestId);
    app.get("/con-sesion", async (request, reply) => {
      // Lo mismo que hace trpc/context.ts al resolver la sesión (con sesión real, en
      // observability.integration.test.ts).
      bindActorToRequestLog(request, reply, { userId: "usuario-1", tenantId: "tenant-1" });
      request.log.info("dentro del caso de uso");
      return { ok: true };
    });
    try {
      await app.inject({ method: "GET", url: "/con-sesion" });
    } finally {
      await app.close();
    }

    const byMessage = new Map(log.entries().map((entry) => [entry.msg, entry]));
    expect(byMessage.get("incoming request")).not.toHaveProperty("actorId");
    for (const msg of ["dentro del caso de uso", "request completed"]) {
      expect(byMessage.get(msg)).toMatchObject({ actorId: "usuario-1", tenantId: "tenant-1" });
    }
  });
});

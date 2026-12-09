import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { DATABASE_MESSAGE_OMITTED, reportInternalTrpcError } from "./errorLog.js";
import { buildServer } from "./index.js";
import { buildMediaServer } from "./mediaServer.js";
import {
  REDACTED,
  REQUEST_ID_HEADER,
  bindActorToRequestLog,
  apiServerLogOptions,
  exposeRequestId,
  requestIdFor,
} from "./requestLog.js";
import type { RequestContext } from "./trpc/context.js";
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

describe("RNF-OBS-01 · toda petición lleva un id de correlación, en la respuesta y en cada línea de su bitácora", () => {
  it("sin cabecera, la API genera un UUID, lo devuelve y lo registra como requestId", async () => {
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

  it("un id de afuera con el formato permitido se usa tal cual", async () => {
    const log = captureLog();
    const app = buildServer(null, null, undefined, log.stream);
    try {
      const response = await app.inject({
        method: "GET",
        url: "/",
        headers: { [REQUEST_ID_HEADER]: "admin-7f3a9c21_b" },
      });

      expect(response.headers[REQUEST_ID_HEADER]).toBe("admin-7f3a9c21_b");
      expect(log.entries().every((entry) => entry.requestId === "admin-7f3a9c21_b")).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("un id de afuera fuera de formato (corto, largo, con espacios, saltos de línea u otros signos) se reemplaza", () => {
    const fixed = () => "generado";
    expect(requestIdFor("abc1234", fixed)).toBe("generado");
    expect(requestIdFor("a".repeat(65), fixed)).toBe("generado");
    expect(requestIdFor("id con espacios", fixed)).toBe("generado");
    expect(requestIdFor('abcdefgh\n{"level":60}', fixed)).toBe("generado");
    expect(requestIdFor("abcdefgh;rm", fixed)).toBe("generado");
    expect(requestIdFor(["abcdefgh1", "abcdefgh2"], fixed)).toBe("generado");
    expect(requestIdFor(undefined, fixed)).toBe("generado");
    expect(requestIdFor("a".repeat(64), fixed)).toBe("a".repeat(64));
  });

  it("el error de tRPC lleva el mismo id que la cabecera, para que el admin lo cite", async () => {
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
});

describe("docs/security-spec.md §9 · la bitácora no registra cookies, Authorization ni el token CSRF", () => {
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

  it("si alguien registra las cabeceras a mano, salen tachadas", async () => {
    const log = captureLog();
    const app = buildServer(null, null, undefined, log.stream);
    try {
      app.log.info(
        {
          headers: {
            cookie: "cookie-secreta",
            authorization: "Bearer token-secreto",
            "x-csrf-token": "csrf-secreto",
            "set-cookie": "nueva-cookie",
          },
          password: "clave-secreta",
        },
        "registro a mano",
      );
    } finally {
      await app.close();
    }

    const entry = log.entries().find((line) => line.msg === "registro a mano");
    expect(entry).toMatchObject({
      headers: {
        cookie: REDACTED,
        authorization: REDACTED,
        "x-csrf-token": REDACTED,
        "set-cookie": REDACTED,
      },
      password: REDACTED,
    });
  });

  it("un mensaje de texto con una URL cruda pierde el query string (las vías de reply.js de Fastify)", async () => {
    const log = captureLog();
    const app = buildServer(null, null, undefined, log.stream);
    try {
      app.log.warn(
        'Reply was already sent, did you forget to "return reply" in the "/trpc/sales.customer.search?input=Ben%C3%ADtez%204567890" (GET) route?',
      );
    } finally {
      await app.close();
    }

    expect(log.text()).toContain('in the \\"/trpc/sales.customer.search\\" (GET) route?');
    expect(log.text()).not.toContain("4567890");
  });
});

describe("RNF-OBS-04 · un error no controlado de tRPC se reporta con traza y contexto, sin datos de la base ni la entrada", () => {
  function serverThatFails(log: ReturnType<typeof captureLog>) {
    // Un error de `pg` con la forma real: el mensaje y `detail` llevan el dato de la fila.
    const pgError = Object.assign(new Error('duplicate key value "Benítez 4567890"'), {
      code: "23505",
      constraint: "customers_document_key",
      detail: "Key (document)=(4567890) already exists.",
    });
    const appRouter = t.router({
      falla: t.procedure.query(() => {
        throw pgError;
      }),
    });
    const app = Fastify(apiServerLogOptions(log.stream));
    app.addHook("onRequest", exposeRequestId);
    app.register(fastifyTRPCPlugin, {
      prefix: "/trpc",
      trpcOptions: {
        router: appRouter,
        createContext: ({ req }: { req: { id: string } }) =>
          ({ requestId: req.id }) as unknown as RequestContext,
        onError: reportInternalTrpcError,
      },
    });
    return app;
  }

  it("el reporte lleva el id de la petición, el procedimiento, el SQLSTATE y la traza; no el mensaje, ni detail, ni la entrada", async () => {
    const log = captureLog();
    const app = serverThatFails(log);
    let requestId: unknown;
    try {
      const input = encodeURIComponent(JSON.stringify({ query: "Benítez 4567890" }));
      const response = await app.inject({ method: "GET", url: `/trpc/falla?input=${input}` });
      requestId = response.headers[REQUEST_ID_HEADER];
      expect(response.statusCode).toBe(500);
    } finally {
      await app.close();
    }

    const report = log.entries().find((entry) => entry.msg === "error no controlado");
    expect(report).toMatchObject({
      level: 50,
      requestId,
      procedure: "falla",
      kind: "query",
      err: {
        type: "TRPCError",
        message: DATABASE_MESSAGE_OMITTED,
        cause: { code: "23505", constraint: "customers_document_key" },
      },
    });
    expect(String((report?.err as { stack: string }).stack)).toContain("at ");
    for (const leaked of ["4567890", "Ben", "detail", "input"]) {
      expect(log.text()).not.toContain(leaked);
    }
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
    app.get("/con-sesion", async (request, reply) => {
      // Lo mismo que hace trpc/context.ts al resolver la sesión.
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

import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { auditExport } from "../export/audit.ts";
import {
  buildEnv,
  createProjectStep,
  deployLimitProblems,
  forbiddenDeployEntries,
  formatPreflight,
  KNOWN_JSON,
  parsePublishArgs,
  preflight,
  describeSnapshot,
  publishSteps,
  resolvePublishSnapshot,
  SNAPSHOT_STALE_DAYS,
  DEPLOY_MESSAGE,
  type Env,
  type Step,
} from "./plan.ts";
import { runPublish, type PublishDeps } from "./run.ts";

// WP-S06 · ADR-027: la publicación solo sube un sitio completo, auditado y sin secretos en los logs.

const SECRET = "token-secreto-de-prueba-123";
const ACCOUNT = "cuenta-secreta-456";
const GOOD_ENV: Env = {
  SITE_URL: "https://joda.com.py",
  CLOUDFLARE_API_TOKEN: SECRET,
  CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
  PATH: "/bin",
};

const DEFAULT_SNAPSHOT = "C:/datos/snapshot.json";
const NOW = Date.parse("2026-12-20T12:00:00Z");

function deps(overrides: Partial<PublishDeps> = {}) {
  const steps: Step[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const value: PublishDeps = {
    env: GOOD_ENV,
    run: async (step) => {
      steps.push(step);
      return 0;
    },
    pendingBusiness: () => [],
    defaultSnapshotPath: () => DEFAULT_SNAPSHOT,
    fileExists: async () => true,
    snapshotInfo: async () => null,
    now: () => NOW,
    listOut: async () => [{ path: "index.html", bytes: 100 }],
    cleanOut: async () => {},
    log: (line) => out.push(line),
    error: (line) => err.push(line),
    ...overrides,
  };
  return { value, steps, out, err };
}

describe("WP-S06 · argumentos", () => {
  it("reconoce las opciones y marca lo desconocido", () => {
    expect(parsePublishArgs(["--dry-run", "--preview", "--snapshot=x.json", "--raro"])).toEqual({
      dryRun: true,
      preview: true,
      createProject: false,
      help: false,
      snapshot: "x.json",
      unknown: ["--raro"],
    });
    expect(parsePublishArgs(["--snapshot", "y.json"]).snapshot).toBe("y.json");
  });
});

describe("WP-S06 · precondiciones", () => {
  const base = {
    env: GOOD_ENV,
    options: parsePublishArgs([]),
    pendingBusiness: [],
    snapshotPath: "s.json",
    snapshotExists: true,
  };

  it("con todo en orden no hay pendientes", () => {
    expect(preflight(base)).toEqual([]);
  });

  it("lista todo lo que falta junto: textos, SITE_URL, snapshot y credenciales", () => {
    const problems = preflight({
      ...base,
      env: {},
      pendingBusiness: ["whatsappNumber: completar el número", "address: completar la dirección"],
      snapshotExists: false,
    });
    const areas = problems.map((problem) => problem.area);
    expect(areas.filter((area) => area === "negocio")).toHaveLength(2);
    expect(areas).toEqual(expect.arrayContaining(["sitio", "catálogo", "cloudflare"]));
    expect(problems.filter((problem) => problem.area === "cloudflare")).toHaveLength(2);
  });

  it("rechaza SITE_URL con host de relleno, http o ruta", () => {
    for (const url of ["http://joda.com.py", "https://joda.com.py/tienda", "https://x.invalid"]) {
      const problems = preflight({ ...base, env: { ...GOOD_ENV, SITE_URL: url } });
      expect(problems.some((problem) => problem.area === "sitio")).toBe(true);
    }
  });

  it("en ensayo las credenciales avisan pero no frenan; lo demás sí", () => {
    const problems = preflight({
      ...base,
      options: parsePublishArgs(["--dry-run"]),
      env: { SITE_URL: "https://joda.com.py" },
      pendingBusiness: ["x: completar"],
    });
    const cloudflare = problems.filter((problem) => problem.area === "cloudflare");
    expect(cloudflare).toHaveLength(2);
    expect(cloudflare.every((problem) => !problem.blocksDryRun)).toBe(true);
    expect(problems.find((problem) => problem.area === "negocio")?.blocksDryRun).toBe(true);
  });

  it("rechaza un nombre de proyecto que podría romper el comando", () => {
    const problems = preflight({
      ...base,
      env: { ...GOOD_ENV, CLOUDFLARE_PAGES_PROJECT: "a; rm -rf /" },
    });
    expect(problems.some((problem) => problem.message.includes("nombre de proyecto"))).toBe(true);
  });

  it("el informe no contiene valores de variables", () => {
    const report = formatPreflight(
      preflight({ ...base, env: { ...GOOD_ENV, SITE_URL: `http://${SECRET}` } }),
      false,
    );
    expect(report).not.toContain(SECRET);
    expect(report).not.toContain(ACCOUNT);
  });
});

describe("WP-S06 · pasos y entorno", () => {
  const steps = publishSteps(GOOD_ENV, parsePublishArgs([]), DEFAULT_SNAPSHOT);

  it("el orden es catálogo, build, auditoría y despliegue", () => {
    expect(steps.map((step) => step.id)).toEqual(["catalog", "build", "audit", "deploy"]);
    expect(steps[2]?.args).toEqual(["storefront:check-export", "--publish"]);
  });

  it("el build lleva las tres exigencias y la dirección pública", () => {
    const env = buildEnv({ ...GOOD_ENV, SITE_URL: "https://joda.com.py/" });
    expect(env).toMatchObject({
      NODE_ENV: "production",
      STOREFRONT_ENFORCE_BUSINESS: "1",
      CATALOG_REQUIRED: "1",
      SITE_URL: "https://joda.com.py",
    });
  });

  it("solo el paso que sube recibe las credenciales", () => {
    for (const step of steps) {
      const hasToken = "CLOUDFLARE_API_TOKEN" in step.env;
      expect(hasToken).toBe(step.id === "deploy");
    }
  });

  it("sube únicamente out/, con el wrangler fijado en el lockfile, mensaje fijo y a producción por defecto", () => {
    const deploy = steps[3] as Step;
    expect(deploy.args).toEqual([
      "exec",
      "wrangler",
      "pages",
      "deploy",
      "out",
      "--project-name",
      "joda-parfums",
      "--branch",
      "main",
      "--commit-dirty=true",
      `--commit-message=${DEPLOY_MESSAGE}`,
    ]);
    const preview = publishSteps(
      GOOD_ENV,
      parsePublishArgs(["--preview"]),
      DEFAULT_SNAPSHOT,
    )[3] as Step;
    expect(preview.args).toContain("preview");
  });

  it("la ruta del snapshot llega solo al paso del catálogo", () => {
    const steps = publishSteps(GOOD_ENV, parsePublishArgs([]), "z.json");
    expect(steps[0]?.env.LEGACY_SNAPSHOT_PATH).toBe("z.json");
    expect(steps[1]?.env.LEGACY_SNAPSHOT_PATH).toBeUndefined();
  });
});

describe("WP-S06 · snapshot: una sola ruta para el chequeo y para el catálogo", () => {
  async function catalogSnapshot(argv: string[], env: Env) {
    const { value, steps } = deps({ env: { ...GOOD_ENV, ...env } });
    expect(await runPublish(argv, value)).toBe(0);
    return steps.find((step) => step.id === "catalog")?.env.LEGACY_SNAPSHOT_PATH;
  }

  it("solo la variable de entorno: el catálogo usa esa ruta (no la de por defecto)", async () => {
    expect(await catalogSnapshot([], { LEGACY_SNAPSHOT_PATH: "C:/viejo/env.json" })).toBe(
      "C:/viejo/env.json",
    );
  });

  it("solo --snapshot", async () => {
    expect(await catalogSnapshot(["--snapshot", "C:/nuevo/opcion.json"], {})).toBe(
      "C:/nuevo/opcion.json",
    );
  });

  it("ambas: gana --snapshot", async () => {
    expect(
      await catalogSnapshot(["--snapshot=C:/nuevo/opcion.json"], {
        LEGACY_SNAPSHOT_PATH: "C:/viejo/env.json",
      }),
    ).toBe("C:/nuevo/opcion.json");
  });

  it("ninguna: la ruta por defecto, y es la misma que se validó", async () => {
    const checked: string[] = [];
    const { value, steps } = deps({
      fileExists: async (path) => {
        checked.push(path);
        return true;
      },
    });
    expect(await runPublish([], value)).toBe(0);
    expect(checked).toEqual([DEFAULT_SNAPSHOT]);
    expect(steps[0]?.env.LEGACY_SNAPSHOT_PATH).toBe(DEFAULT_SNAPSHOT);
  });

  it("ruta inexistente (venga de donde venga): no corre ningún paso", async () => {
    const { value, steps, err } = deps({
      env: { ...GOOD_ENV, LEGACY_SNAPSHOT_PATH: "C:/no/existe.json" },
      fileExists: async () => false,
    });
    expect(await runPublish([], value)).toBe(1);
    expect(steps).toEqual([]);
    expect(err.join("\n")).toContain("C:/no/existe.json");
  });

  it("la variable en blanco cuenta como ausente", () => {
    expect(resolvePublishSnapshot(null, { LEGACY_SNAPSHOT_PATH: "  " }, () => "d.json")).toBe(
      "d.json",
    );
  });

  it("imprime qué snapshot usa (nombre y fechas, sin la ruta)", async () => {
    const { value, out } = deps({
      snapshotInfo: async () => ({
        fileName: "snapshot-20261217.json",
        exportedAt: "2026-12-17T11:09:26.045Z",
        modifiedMs: Date.parse("2026-12-17T12:00:00Z"),
      }),
    });
    expect(await runPublish([], value)).toBe(0);
    const log = out.join("\n");
    expect(log).toContain("Snapshot: snapshot-20261217.json (modificado 2026-12-17");
    expect(log).toContain("exportado 2026-12-17T11:09:26.045Z");
    expect(log).not.toContain("AVISO");
    expect(log).not.toContain("C:/datos");
  });

  it("avisa sin frenar si tiene más de 7 días", async () => {
    const { value, out, steps } = deps({
      now: () => Date.parse("2026-12-30T12:00:00Z"),
      snapshotInfo: async () => ({
        fileName: "snapshot-20261217.json",
        exportedAt: "2026-12-17T11:09:26.045Z",
        modifiedMs: Date.parse("2026-12-29T00:00:00Z"),
      }),
    });
    expect(await runPublish([], value)).toBe(0);
    expect(out.join("\n")).toContain("AVISO: el snapshot tiene 13 días");
    expect(steps.map((step) => step.id)).toContain("deploy");
  });

  it("describeSnapshot: el límite es exclusivo y sin exportedAt usa la fecha del archivo", () => {
    const base = { fileName: "s.json", exportedAt: null };
    const day = 86_400_000;
    const modifiedMs = Date.parse("2026-12-01T00:00:00Z");
    expect(
      describeSnapshot({ ...base, modifiedMs }, modifiedMs + SNAPSHOT_STALE_DAYS * day),
    ).toHaveLength(1);
    expect(
      describeSnapshot({ ...base, modifiedMs }, modifiedMs + (SNAPSHOT_STALE_DAYS + 1) * day),
    ).toHaveLength(2);
  });
});

describe("WP-S06 · flujo completo", () => {
  it("publica: corre los cuatro pasos en orden", async () => {
    const { value, steps, err } = deps();
    expect(await runPublish([], value)).toBe(0);
    expect(steps.map((step) => step.id)).toEqual(["catalog", "build", "audit", "deploy"]);
    expect(err).toEqual([]);
  });

  it("--dry-run no sube ni exige credenciales", async () => {
    const { value, steps, out } = deps({ env: { SITE_URL: "https://joda.com.py" } });
    expect(await runPublish(["--dry-run"], value)).toBe(0);
    expect(steps.map((step) => step.id)).toEqual(["catalog", "build", "audit"]);
    expect(out.join("\n")).toContain("No se subió nada");
  });

  it("con textos [COMPLETAR] pendientes no construye ni sube, y los lista", async () => {
    const { value, steps, err } = deps({
      pendingBusiness: () => [
        "whatsappNumber: completar el número",
        "address: completar la dirección",
      ],
    });
    expect(await runPublish(["--dry-run"], value)).toBe(1);
    expect(steps).toEqual([]);
    expect(err.join("\n")).toContain("whatsappNumber");
    expect(err.join("\n")).toContain("address");
  });

  it("sin credenciales y sin --dry-run frena antes de construir", async () => {
    const { value, steps, err } = deps({ env: { SITE_URL: "https://joda.com.py" } });
    expect(await runPublish([], value)).toBe(1);
    expect(steps).toEqual([]);
    expect(err.join("\n")).toContain("CLOUDFLARE_API_TOKEN");
  });

  it("si falla un paso, corta y no sube", async () => {
    const ran: string[] = [];
    const { value } = deps({
      run: async (step) => {
        ran.push(step.id);
        return step.id === "audit" ? 1 : 0;
      },
    });
    expect(await runPublish([], value)).toBe(1);
    expect(ran).toEqual(["catalog", "build", "audit"]);
  });

  it("no sube si out/ trae el snapshot o algo generado", async () => {
    const { value, steps, err } = deps({
      listOut: async () => [
        { path: "index.html", bytes: 10 },
        { path: "snapshot-20261217.json", bytes: 10 },
      ],
    });
    expect(await runPublish([], value)).toBe(1);
    expect(steps.map((step) => step.id)).toEqual(["catalog", "build", "audit"]);
    expect(err.join("\n")).toContain("snapshot-20261217.json");
  });

  it("nunca imprime el token ni la cuenta", async () => {
    const { value, out, err } = deps();
    await runPublish([], value);
    const all = [...out, ...err].join("\n");
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain(ACCOUNT);
  });

  it("--create-project solo crea el proyecto", async () => {
    const { value, steps } = deps({ pendingBusiness: () => ["x: completar"] });
    expect(await runPublish(["--create-project"], value)).toBe(0);
    expect(steps.map((step) => step.id)).toEqual(["create-project"]);
  });

  it("borra out/ antes de construir", async () => {
    const order: string[] = [];
    const { value } = deps({
      cleanOut: async () => void order.push("clean"),
      run: async (step) => {
        order.push(step.id);
        return 0;
      },
    });
    await runPublish([], value);
    expect(order.slice(0, 3)).toEqual(["catalog", "clean", "build"]);
  });
});

const file = (path: string, bytes = 100) => ({ path, bytes });

const filesUnder = (relative: string) =>
  readdirSync(fileURLToPath(new URL(relative, import.meta.url)), {
    recursive: true,
    encoding: "utf8",
  }).map((path) => path.replaceAll("\\", "/"));

/** Los `.json` que el build deja en `out/`: rutas `x.json/route.ts` y archivos de `public/`. */
function generatedJson(): string[] {
  const routes = filesUnder("../../src/app")
    .filter((path) => /\.json\/route\.tsx?$/.test(path))
    .map((path) => path.replace(/\/route\.tsx?$/, ""));
  const assets = filesUnder("../../public").filter((path) => path.endsWith(".json"));
  return [...routes, ...assets].sort();
}

describe("WP-S06 · lo que nunca se sube", () => {
  it("detecta snapshot, generado, secretos, git, sqlite, mapas y muestra", () => {
    const bad = [
      "snapshot-1.json",
      ".generated/catalog.json",
      ".env.local",
      "x/.git/config",
      "datos.sqlite",
      "clave.pem",
      "_next/static/chunks/a.js.map",
      "muestra-perfume.webp",
      "catalog-img/muestra-1/x.webp",
      "clientes.csv",
    ];
    expect(forbiddenDeployEntries(bad.map((path) => file(path)))).toHaveLength(bad.length);
  });

  it("rechaza un .json desconocido, aunque parezca inocente, y el conocido si engorda", () => {
    expect(forbiddenDeployEntries([file("datos.json"), file("a/b.json")])).toHaveLength(2);
    expect(forbiddenDeployEntries([file("catalogo-index.json", 900 * 1024)])).toHaveLength(1);
    expect(forbiddenDeployEntries([file("catalogo-index.json", 32_000)])).toEqual([]);
  });

  it("deja pasar el índice del buscador (WP-S13) y lo rechaza si engorda", () => {
    expect(forbiddenDeployEntries([file("buscador-index.json", 117_000)])).toEqual([]);
    expect(forbiddenDeployEntries([file("buscador-index.json", 900 * 1024)])).toHaveLength(1);
  });

  it("permite exactamente los .json que el build genera", () => {
    expect(generatedJson()).toEqual(Object.keys(KNOWN_JSON).sort());
  });

  it.each(Object.keys(KNOWN_JSON))("audita %s con la lista blanca de claves", (path) => {
    const problems = auditExport(new Map([[path, '{"campoFuturo":1}']]));
    expect(problems).toContainEqual(expect.objectContaining({ file: path, rule: "lista-blanca" }));
  });

  it("deja pasar los archivos normales del sitio", () => {
    expect(
      forbiddenDeployEntries(
        [
          "index.html",
          "catalogo-index.json",
          "_next/static/chunks/a.js",
          "catalog-img/perfume-x-800.webp",
          "sitemap.xml",
          "_headers",
        ].map((path) => file(path)),
      ),
    ).toEqual([]);
  });

  it("respeta los límites de Cloudflare Pages", () => {
    expect(deployLimitProblems([{ path: "a", bytes: 26 * 1024 * 1024 }])).toHaveLength(1);
    expect(deployLimitProblems([{ path: "a", bytes: 1 }])).toEqual([]);
  });
});

describe("WP-S06 · entorno de cada paso (lista blanca)", () => {
  const dirty: Env = {
    ...GOOD_ENV,
    Path: "C:/Windows",
    USERPROFILE: "C:/Users/x",
    DATABASE_URL: "postgres://usuario:clave@host/db",
    STRIPE_SECRET: "sk_ajeno",
    CLOUDFLARE_PAGES_PROJECT: "joda-parfums",
  };

  it("ningún paso recibe variables ajenas, y el sistema mínimo sí", () => {
    for (const step of [
      ...publishSteps(dirty, parsePublishArgs([]), DEFAULT_SNAPSHOT),
      createProjectStep(dirty),
    ]) {
      expect(step.env).not.toHaveProperty("DATABASE_URL");
      expect(step.env).not.toHaveProperty("STRIPE_SECRET");
      expect(step.env.Path).toBe("C:/Windows");
      expect(step.env.USERPROFILE).toBe("C:/Users/x");
    }
  });

  it("wrangler recibe el token y la cuenta, sin telemetría", () => {
    const deploy = publishSteps(dirty, parsePublishArgs([]), DEFAULT_SNAPSHOT)[3] as Step;
    expect(deploy.env.CLOUDFLARE_API_TOKEN).toBe(SECRET);
    expect(deploy.env.CLOUDFLARE_ACCOUNT_ID).toBe(ACCOUNT);
    expect(deploy.env.WRANGLER_SEND_METRICS).toBe("false");
    expect(createProjectStep(dirty).env.CLOUDFLARE_API_TOKEN).toBe(SECRET);
  });
});

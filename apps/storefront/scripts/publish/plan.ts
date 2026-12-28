// Lógica pura de `pnpm storefront:publish` (WP-S06, ADR-027): argumentos, precondiciones, entorno
// de cada paso y comando de despliegue. No toca disco ni red: la orquestación vive en `run.ts` y
// los efectos (procesos, archivos) se le inyectan, así se prueba sin publicar nada.
//
// Proveedor elegido: Cloudflare Pages por subida directa (`wrangler pages deploy`). El porqué, la
// alternativa (Vercel) y cómo revertir están en `docs/decisiones/WP-S06.md`.
import { publishableSiteUrl, SITE_URL_VARIABLE } from "../../src/lib/seo/site.ts";

/** Nombre de proyecto de Cloudflare Pages si no se define `CLOUDFLARE_PAGES_PROJECT`. */
export const DEFAULT_PROJECT = "joda-parfums";

export const TOKEN_VARIABLE = "CLOUDFLARE_API_TOKEN";
export const ACCOUNT_VARIABLE = "CLOUDFLARE_ACCOUNT_ID";
export const PROJECT_VARIABLE = "CLOUDFLARE_PAGES_PROJECT";

/** Archivo local (ignorado por git: `.env*.local`) donde se pueden dejar las variables en vez de la consola. */
export const LOCAL_ENV_FILE = "apps/storefront/.env.publish.local";

/** Rama de producción de Cloudflare Pages; `--preview` sube a otra para ensayar sin tocar el sitio real. */
export const PRODUCTION_BRANCH = "main";
export const PREVIEW_BRANCH = "preview";

/** Mensaje fijo del despliegue: wrangler no manda a Cloudflare el de un commit cualquiera. */
export const DEPLOY_MESSAGE = "publicacion-tienda-de-temporada";

export type Env = Readonly<Record<string, string | undefined>>;

export type PublishOptions = {
  dryRun: boolean;
  preview: boolean;
  createProject: boolean;
  help: boolean;
  snapshot: string | null;
  unknown: string[];
};

export function parsePublishArgs(argv: readonly string[]): PublishOptions {
  const options: PublishOptions = {
    dryRun: false,
    preview: false,
    createProject: false,
    help: false,
    snapshot: null,
    unknown: [],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--preview") options.preview = true;
    else if (arg === "--create-project") options.createProject = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--snapshot") {
      options.snapshot = argv[index + 1] ?? "";
      index += 1;
    } else if (arg.startsWith("--snapshot=")) options.snapshot = arg.slice("--snapshot=".length);
    else options.unknown.push(arg);
  }
  return options;
}

export const USAGE = [
  "Uso: pnpm storefront:publish [--dry-run] [--preview] [--create-project] [--snapshot <ruta>]",
  "",
  "  (sin opciones)     genera el catálogo, construye con las exigencias de producción, audita y despliega",
  "  --dry-run          hace todo menos subir: no necesita las credenciales de Cloudflare",
  "  --preview          sube a la rama «preview» de Cloudflare Pages (ensayo; no toca el sitio real)",
  "  --create-project   crea el proyecto en Cloudflare Pages (se hace una sola vez) y termina",
  "  --snapshot <ruta>  snapshot del v2 (si no, LEGACY_SNAPSHOT_PATH o la copia local de joda-datos)",
  "",
  "Guía: docs/runbooks/publicar-tienda.md",
].join("\n");

/** Nombre de proyecto de Cloudflare Pages: minúsculas, números y guiones (también protege el comando). */
const PROJECT_NAME = /^[a-z0-9][a-z0-9-]{0,56}[a-z0-9]$/;

export function projectName(env: Env): string {
  return (env[PROJECT_VARIABLE] ?? "").trim() || DEFAULT_PROJECT;
}

export type PreflightProblem = {
  /** Agrupa en el informe. */
  area: "negocio" | "sitio" | "catálogo" | "cloudflare" | "uso";
  message: string;
  /** Las credenciales no frenan un `--dry-run`: se avisan y se exigirán al subir. */
  blocksDryRun: boolean;
};

export type PreflightInput = {
  env: Env;
  options: PublishOptions;
  /** Hallazgos de `businessProblems()` ya formateados («campo: completar …»). */
  pendingBusiness: readonly string[];
  snapshotPath: string;
  snapshotExists: boolean;
};

/** Todo lo que falta antes de publicar, junto: se listan todos los pendientes de una vez. */
export function preflight(input: PreflightInput): PreflightProblem[] {
  const { env, options } = input;
  const problems: PreflightProblem[] = [];
  for (const arg of options.unknown) {
    problems.push({ area: "uso", message: `Opción desconocida: ${arg}`, blocksDryRun: true });
  }
  if (options.snapshot === "") {
    problems.push({
      area: "uso",
      message: "Falta la ruta después de --snapshot.",
      blocksDryRun: true,
    });
  }
  if (options.dryRun && options.createProject) {
    problems.push({
      area: "uso",
      message: "--dry-run y --create-project no se combinan.",
      blocksDryRun: true,
    });
  }
  if (options.createProject) {
    // Crear el proyecto no construye nada: solo exige las credenciales.
    problems.push(...cloudflareProblems(env, true));
    return problems;
  }
  for (const line of input.pendingBusiness) {
    problems.push({ area: "negocio", message: line, blocksDryRun: true });
  }
  if (!publishableSiteUrl(env[SITE_URL_VARIABLE])) {
    problems.push({
      area: "sitio",
      message: `${SITE_URL_VARIABLE}: la dirección pública, https:// sin ruta y con dominio real (p. ej. https://joda.com.py)${
        (env[SITE_URL_VARIABLE] ?? "").trim() ? "; la actual no sirve" : "; no está definida"
      }.`,
      blocksDryRun: true,
    });
  }
  if (!input.snapshotExists) {
    problems.push({
      area: "catálogo",
      message: `No existe el snapshot del v2 en ${input.snapshotPath}. Pasá --snapshot <ruta> o definí LEGACY_SNAPSHOT_PATH.`,
      blocksDryRun: true,
    });
  }
  problems.push(...cloudflareProblems(env, !options.dryRun));
  return problems;
}

function cloudflareProblems(env: Env, blocks: boolean): PreflightProblem[] {
  const problems: PreflightProblem[] = [];
  if (!(env[TOKEN_VARIABLE] ?? "").trim()) {
    problems.push({
      area: "cloudflare",
      message: `${TOKEN_VARIABLE}: el token de Cloudflare con permiso «Cloudflare Pages: Edit» (variable de entorno o ${LOCAL_ENV_FILE}; nunca en el repo).`,
      blocksDryRun: blocks,
    });
  }
  if (!(env[ACCOUNT_VARIABLE] ?? "").trim()) {
    problems.push({
      area: "cloudflare",
      message: `${ACCOUNT_VARIABLE}: el identificador de la cuenta de Cloudflare.`,
      blocksDryRun: blocks,
    });
  }
  if (!PROJECT_NAME.test(projectName(env))) {
    problems.push({
      area: "cloudflare",
      message: `${PROJECT_VARIABLE}: nombre de proyecto inválido (minúsculas, números y guiones; mínimo 2 caracteres).`,
      blocksDryRun: true,
    });
  }
  return problems;
}

const AREA_TITLES: Record<PreflightProblem["area"], string> = {
  negocio: "Textos de negocio sin completar (docs/runbooks/storefront-textos-de-negocio.md)",
  sitio: "Dirección pública del sitio",
  catálogo: "Catálogo",
  cloudflare: "Cuenta de Cloudflare (docs/runbooks/publicar-tienda.md)",
  uso: "Uso",
};

/** Informe de los pendientes, agrupado por área. Nunca imprime valores de variables. */
export function formatPreflight(problems: readonly PreflightProblem[], dryRun: boolean): string {
  const lines: string[] = [];
  for (const area of Object.keys(AREA_TITLES) as PreflightProblem["area"][]) {
    const inArea = problems.filter((problem) => problem.area === area);
    if (inArea.length === 0) continue;
    lines.push(`${AREA_TITLES[area]} (${inArea.length}):`);
    for (const problem of inArea) {
      lines.push(
        `  - ${problem.message}${dryRun && !problem.blocksDryRun ? " [no frena el ensayo; se exige al subir]" : ""}`,
      );
    }
  }
  return lines.join("\n");
}

export type Step = {
  id: "catalog" | "build" | "audit" | "deploy" | "create-project";
  title: string;
  command: string;
  args: string[];
  /** Directorio desde el que corre: la raíz del repo o `apps/storefront`. */
  cwd: "root" | "storefront";
  env: Record<string, string | undefined>;
};

/**
 * Lista blanca del entorno de cada paso: el sistema mínimo para que Node, pnpm y wrangler corran en
 * Windows, Linux o macOS. Nada más pasa (ni `DATABASE_URL` ni otros secretos de la consola). Los
 * nombres se comparan sin distinguir mayúsculas (en Windows es `Path`, no `PATH`).
 */
const SYSTEM_VARIABLES = new Set(
  [
    "path",
    "pathext",
    "home",
    "homedrive",
    "homepath",
    "userprofile",
    "username",
    "appdata",
    "localappdata",
    "programdata",
    "programfiles",
    "programfiles(x86)",
    "programw6432",
    "commonprogramfiles",
    "commonprogramfiles(x86)",
    "commonprogramw6432",
    "temp",
    "tmp",
    "tmpdir",
    "systemroot",
    "systemdrive",
    "windir",
    "comspec",
    "os",
    "computername",
    "processor_architecture",
    "number_of_processors",
    "lang",
    "lc_all",
    "term",
    "shell",
    "pnpm_home",
    "xdg_config_home",
    "xdg_cache_home",
    "http_proxy",
    "https_proxy",
    "no_proxy",
    "node_extra_ca_certs",
  ].map((name) => name.toLowerCase()),
);

function systemEnv(env: Env): Record<string, string | undefined> {
  const kept: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(env)) {
    if (SYSTEM_VARIABLES.has(name.toLowerCase())) kept[name] = value;
  }
  return kept;
}

/** Entorno del build de publicación: las tres exigencias más la dirección pública normalizada. */
export function buildEnv(env: Env): Record<string, string | undefined> {
  return {
    ...systemEnv(env),
    NODE_ENV: "production",
    STOREFRONT_ENFORCE_BUSINESS: "1",
    CATALOG_REQUIRED: "1",
    [SITE_URL_VARIABLE]: publishableSiteUrl(env[SITE_URL_VARIABLE]) ?? undefined,
  };
}

/** wrangler está fijado en `apps/storefront/package.json` y en el lockfile (integridad verificada al instalar). */
function wranglerArgs(...rest: string[]): string[] {
  return ["exec", "wrangler", ...rest];
}

/**
 * Entorno de wrangler: el sistema mínimo y solo las credenciales de Cloudflare (solo el paso que
 * sube las recibe), sin telemetría.
 */
function wranglerEnv(env: Env): Record<string, string | undefined> {
  return {
    ...systemEnv(env),
    [TOKEN_VARIABLE]: env[TOKEN_VARIABLE],
    [ACCOUNT_VARIABLE]: env[ACCOUNT_VARIABLE],
    WRANGLER_SEND_METRICS: "false",
    CI: "1",
  };
}

export function createProjectStep(env: Env): Step {
  return {
    id: "create-project",
    title: "Crear el proyecto en Cloudflare Pages",
    command: "pnpm",
    args: wranglerArgs(
      "pages",
      "project",
      "create",
      projectName(env),
      "--production-branch",
      PRODUCTION_BRANCH,
    ),
    cwd: "storefront",
    env: wranglerEnv(env),
  };
}

/** Variable con la ruta del snapshot (la lee también `build-catalog.ts`). */
export const SNAPSHOT_VARIABLE = "LEGACY_SNAPSHOT_PATH";

/** Avisa (sin frenar) si el snapshot tiene más de tantos días: el catálogo saldría con datos viejos. */
export const SNAPSHOT_STALE_DAYS = 7;

/**
 * Ruta del snapshot, una sola para el chequeo previo y para el paso del catálogo:
 * `--snapshot` > `LEGACY_SNAPSHOT_PATH` > la copia local de joda-datos.
 */
export function resolvePublishSnapshot(
  explicit: string | null,
  env: Env,
  fallback: () => string,
): string {
  if (explicit !== null) return explicit;
  return (env[SNAPSHOT_VARIABLE] ?? "").trim() || fallback();
}

export type SnapshotInfo = {
  /** Solo el nombre del archivo, no la ruta (puede llevar el usuario de Windows). */
  fileName: string;
  /** `exportedAt` declarado dentro del archivo, si se pudo leer. */
  exportedAt: string | null;
  /** Fecha de modificación del archivo, en milisegundos. */
  modifiedMs: number;
};

/** Líneas para el log: qué snapshot se usa y, si es viejo, el aviso. Sin datos del contenido. */
export function describeSnapshot(
  info: SnapshotInfo,
  nowMs: number,
  maxDays: number = SNAPSHOT_STALE_DAYS,
): string[] {
  const modified = new Date(info.modifiedMs).toISOString().slice(0, 10);
  const exported = info.exportedAt ? `, exportado ${info.exportedAt}` : "";
  const lines = [`Snapshot: ${info.fileName} (modificado ${modified}${exported}).`];
  const exportedMs = info.exportedAt ? Date.parse(info.exportedAt) : Number.NaN;
  const referenceMs = Number.isNaN(exportedMs) ? info.modifiedMs : exportedMs;
  const days = Math.floor((nowMs - referenceMs) / 86_400_000);
  if (days > maxDays) {
    lines.push(
      `AVISO: el snapshot tiene ${days} días (más de ${maxDays}). Si cambiaron precios o stock, exportá uno nuevo y pasalo con --snapshot.`,
    );
  }
  return lines;
}

/**
 * Los pasos de la publicación, en orden. El último (`deploy`) no corre con `--dry-run`.
 * El paso `catalog` recibe SIEMPRE la ruta ya resuelta (la misma que validó el chequeo previo).
 */
export function publishSteps(env: Env, options: PublishOptions, snapshotPath: string): Step[] {
  const base = systemEnv(env);
  const catalogEnv = { ...base, [SNAPSHOT_VARIABLE]: snapshotPath };
  return [
    {
      id: "catalog",
      title: "Generar el catálogo desde el snapshot",
      command: "pnpm",
      args: ["storefront:catalog"],
      cwd: "root",
      env: catalogEnv,
    },
    {
      id: "build",
      title: "Construir el sitio (producción, textos de negocio y catálogo exigidos)",
      command: "pnpm",
      args: ["--filter", "@joda/storefront", "build"],
      cwd: "root",
      env: buildEnv(env),
    },
    {
      id: "audit",
      title: "Auditar el export (modo publicación)",
      command: "pnpm",
      args: ["storefront:check-export", "--publish"],
      cwd: "root",
      env: buildEnv(env),
    },
    {
      id: "deploy",
      title: `Subir out/ a Cloudflare Pages (${options.preview ? PREVIEW_BRANCH : PRODUCTION_BRANCH})`,
      command: "pnpm",
      args: wranglerArgs(
        "pages",
        "deploy",
        "out",
        "--project-name",
        projectName(env),
        "--branch",
        options.preview ? PREVIEW_BRANCH : PRODUCTION_BRANCH,
        "--commit-dirty=true",
        `--commit-message=${DEPLOY_MESSAGE}`,
      ),
      cwd: "storefront",
      env: wranglerEnv(env),
    },
  ];
}

/**
 * Entradas de `out/` que jamás se suben: el snapshot, lo generado, secretos, mapas de código y
 * metadatos de git. El deploy sube solo `out/`; esto cubre que alguien copie algo ahí por error.
 */
const NEVER_DEPLOY = [
  /(^|\/)snapshot[^/]*\.json$/i,
  /(^|\/)\.generated(\/|$)/,
  /(^|\/)\.env/i,
  /(^|\/)\.git(\/|$)/,
  /(^|\/)\.tmp(\/|$)/,
  /(^|\/)\.wrangler(\/|$)/,
  /(^|\/)(catalog|catalogo)\.json$/i,
  /(^|\/)muestra-[^/]*(\/|$)/,
  /\.map$/i,
  /\.(sql|sqlite|db|pem|key|csv|xlsx|zip|bak)$/i,
];

/**
 * Los únicos `.json` que el sitio publica y el tamaño máximo de cada uno (con el catálogo real, el
 * del carrito pesa ~54 KB y el del buscador ~114 KB).
 */
export const KNOWN_JSON: Readonly<Record<string, number>> = {
  "catalogo-index.json": 512 * 1024,
  "buscador-index.json": 512 * 1024,
};

export type OutFile = { path: string; bytes: number };

/** Motivo por el que un archivo de `out/` no se sube, o `null` si puede ir. */
export function forbiddenReason(file: OutFile): string | null {
  if (NEVER_DEPLOY.some((rule) => rule.test(file.path))) {
    return "snapshot, generado, secreto, mapa de código o muestra";
  }
  if (/\.json$/i.test(file.path)) {
    const limit = KNOWN_JSON[file.path];
    if (limit === undefined) return "un .json que el sitio no publica (¿datos del v2?)";
    if (file.bytes > limit) return `pesa ${file.bytes} bytes; el máximo esperado es ${limit}`;
  }
  return null;
}

export function forbiddenDeployEntries(files: readonly OutFile[]): string[] {
  return files.flatMap((file) => {
    const reason = forbiddenReason(file);
    return reason ? [`${file.path}: ${reason}`] : [];
  });
}

/** Límites de Cloudflare Pages (subida directa): 20 000 archivos por sitio y 25 MiB por archivo. */
export const PAGES_MAX_FILES = 20_000;
export const PAGES_MAX_FILE_BYTES = 25 * 1024 * 1024;

export function deployLimitProblems(files: readonly { path: string; bytes: number }[]): string[] {
  const problems: string[] = [];
  if (files.length > PAGES_MAX_FILES) {
    problems.push(
      `out/ tiene ${files.length} archivos; Cloudflare Pages admite ${PAGES_MAX_FILES}.`,
    );
  }
  for (const file of files) {
    if (file.bytes > PAGES_MAX_FILE_BYTES) {
      problems.push(`${file.path} pesa más de 25 MiB (límite de Cloudflare Pages).`);
    }
  }
  return problems;
}

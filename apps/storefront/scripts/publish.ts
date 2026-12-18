// `pnpm storefront:publish` (WP-S06): catálogo → build de producción → auditoría → despliegue a
// Cloudflare Pages. Con `--dry-run` hace todo menos subir. Guía: docs/runbooks/publicar-tienda.md.
// Corre con Node (no con bash): sirve igual en Windows. Nunca imprime variables de entorno.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { access, open, readdir, rm, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { publicationProblems } from "../src/config/enforce.ts";
import { defaultSnapshotPath } from "./catalog/snapshot.ts";
import { LOCAL_ENV_FILE, type SnapshotInfo, type Step } from "./publish/plan.ts";
import { runPublish } from "./publish/run.ts";

const storefrontRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(storefrontRoot, "..", "..");

// Variables guardadas en un archivo local ignorado por git. Las ya definidas en la consola ganan.
const localEnv = join(repoRoot, LOCAL_ENV_FILE);
if (existsSync(localEnv)) process.loadEnvFile(localEnv);

async function walk(dir: string): Promise<{ path: string; bytes: number }[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      return [
        {
          path: relative(join(storefrontRoot, "out"), full).split("\\").join("/"),
          bytes: (await stat(full)).size,
        },
      ];
    }),
  );
  return nested.flat();
}

/** Nombre, fecha y `exportedAt` (está al comienzo del archivo: se leen solo los primeros bytes). */
async function snapshotInfo(path: string): Promise<SnapshotInfo | null> {
  try {
    const modifiedMs = (await stat(path)).mtimeMs;
    const handle = await open(path, "r");
    let head = "";
    try {
      const buffer = Buffer.alloc(4096);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      head = buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
    const exportedAt = /"exportedAt"\s*:\s*"([^"]{1,40})"/.exec(head)?.[1] ?? null;
    return { fileName: basename(path), exportedAt, modifiedMs };
  } catch {
    return null;
  }
}

function runStep(step: Step): Promise<number> {
  return new Promise((done) => {
    // `shell: true` hace falta en Windows para `pnpm.cmd`. Los argumentos son constantes del script
    // (el nombre del proyecto se valida contra una lista blanca en `plan.ts`).
    const child = spawn([step.command, ...step.args].join(" "), {
      cwd: step.cwd === "root" ? repoRoot : storefrontRoot,
      env: Object.fromEntries(
        Object.entries(step.env).filter(([, value]) => value !== undefined),
      ) as NodeJS.ProcessEnv,
      stdio: "inherit",
      shell: true,
    });
    child.on("error", () => done(1));
    child.on("close", (code) => done(code ?? 1));
  });
}

const code = await runPublish(process.argv.slice(2), {
  env: process.env,
  run: runStep,
  pendingBusiness: () =>
    publicationProblems().map(
      (problem) =>
        `${problem.path}: ${problem.kind === "pending" ? "completar" : "corregir"} ${problem.detail}`,
    ),
  defaultSnapshotPath,
  snapshotInfo,
  now: () => Date.now(),
  fileExists: (path) =>
    access(path).then(
      () => true,
      () => false,
    ),
  listOut: () => walk(join(storefrontRoot, "out")).catch(() => null),
  cleanOut: () => rm(join(storefrontRoot, "out"), { recursive: true, force: true }),
  log: (line) => console.log(line),
  error: (line) => console.error(line),
});
process.exitCode = code;

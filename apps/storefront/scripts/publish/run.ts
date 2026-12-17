// Orquestación de `pnpm storefront:publish` (WP-S06). Los efectos (procesos, archivos, salida) se
// inyectan, así los tests recorren el flujo completo sin construir ni subir nada. `scripts/publish.ts`
// es la conexión real.
import {
  createProjectStep,
  deployLimitProblems,
  forbiddenDeployEntries,
  formatPreflight,
  describeSnapshot,
  parsePublishArgs,
  preflight,
  resolvePublishSnapshot,
  publishSteps,
  USAGE,
  type Env,
  type SnapshotInfo,
  type Step,
} from "./plan.ts";

export type PublishDeps = {
  env: Env;
  /** Corre un paso (proceso hijo) y devuelve su código de salida. */
  run: (step: Step) => Promise<number>;
  /** Hallazgos de `businessProblems()`, ya como texto. */
  pendingBusiness: () => string[];
  /** Ruta de último recurso (la copia local de joda-datos). */
  defaultSnapshotPath: () => string;
  fileExists: (path: string) => Promise<boolean>;
  /** Nombre, `exportedAt` y fecha del snapshot, o `null` si no se puede leer. */
  snapshotInfo: (path: string) => Promise<SnapshotInfo | null>;
  /** Reloj inyectado (milisegundos). */
  now: () => number;
  /** Archivos de `out/` (ruta relativa con `/` y tamaño), o `null` si no existe. */
  listOut: () => Promise<{ path: string; bytes: number }[] | null>;
  /** Borra `out/` para que el build parta de cero (nada viejo, ni de muestra, llega al deploy). */
  cleanOut: () => Promise<void>;
  log: (line: string) => void;
  error: (line: string) => void;
};

/** Devuelve el código de salida del proceso. */
export async function runPublish(argv: readonly string[], deps: PublishDeps): Promise<number> {
  const options = parsePublishArgs(argv);
  if (options.help) {
    deps.log(USAGE);
    return 0;
  }

  const snapshotPath = resolvePublishSnapshot(options.snapshot, deps.env, deps.defaultSnapshotPath);
  const problems = preflight({
    env: deps.env,
    options,
    pendingBusiness: options.createProject ? [] : deps.pendingBusiness(),
    snapshotPath,
    snapshotExists: options.createProject ? true : await deps.fileExists(snapshotPath),
  });
  const blocking = problems.filter((problem) => !options.dryRun || problem.blocksDryRun);
  if (problems.length > 0) {
    const report = formatPreflight(problems, options.dryRun);
    (blocking.length > 0 ? deps.error : deps.log)(
      blocking.length > 0
        ? `No se puede ${options.dryRun ? "ensayar la" : ""} publicación todavía. Falta:\n${report}`
        : `Avisos:\n${report}`,
    );
  }
  if (blocking.length > 0) {
    deps.error("No se construyó ni se subió nada.");
    return 1;
  }

  if (options.createProject) {
    deps.log("Creando el proyecto en Cloudflare Pages (se hace una sola vez)...");
    return deps.run(createProjectStep(deps.env));
  }

  const info = await deps.snapshotInfo(snapshotPath);
  if (info) for (const line of describeSnapshot(info, deps.now())) deps.log(line);
  const steps = publishSteps(deps.env, options, snapshotPath);
  const toRun = options.dryRun ? steps.filter((step) => step.id !== "deploy") : steps;
  for (const [index, step] of toRun.entries()) {
    deps.log(`\n[${index + 1}/${steps.length}] ${step.title}`);
    if (step.id === "build") await deps.cleanOut();
    const code = await deps.run(step);
    if (code !== 0) {
      deps.error(`\nFalló el paso «${step.title}» (código ${code}). No se subió nada.`);
      return code;
    }
    if (step.id === "audit") {
      const guard = await guardDeployDirectory(deps);
      if (guard.length > 0) {
        deps.error(
          `\nout/ no se puede subir:\n${guard.map((line) => `  - ${line}`).join("\n")}\nNo se subió nada.`,
        );
        return 1;
      }
    }
  }

  if (options.dryRun) {
    deps.log(
      "\nEnsayo terminado: el sitio se construyó y el export pasó la auditoría. No se subió nada.\nPara publicar de verdad: pnpm storefront:publish",
    );
  } else {
    deps.log(
      "\nPublicado. Siguiente: la checklist de verificación de docs/runbooks/publicar-tienda.md (pnpm storefront:verify-live https://<tu-dominio>).",
    );
  }
  return 0;
}

async function guardDeployDirectory(deps: PublishDeps): Promise<string[]> {
  const files = await deps.listOut();
  if (files === null) return ["No existe out/: el build no lo generó."];
  return [...forbiddenDeployEntries(files), ...deployLimitProblems(files)];
}

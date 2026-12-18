// `pnpm storefront:business-check`: chequeo de publicación sobre la configuración REAL
// (`src/config/business.ts`, WP-S04): sin marcadores pendientes, WhatsApp válido para wa.me,
// transferencia completa (alias incluido), solo afirmaciones autorizadas y SITE_URL con https.
// Lee `.env.publish.local` igual que `pnpm storefront:publish` (las variables de la consola ganan).
// Sale con 1 si hay algo que corregir.
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatBusinessReport, publicationProblems, siteUrlProblems } from "../src/config/enforce";
import { LOCAL_ENV_FILE } from "./publish/plan";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const localEnv = join(repoRoot, LOCAL_ENV_FILE);
if (existsSync(localEnv)) process.loadEnvFile(localEnv);

const problems = [...publicationProblems(), ...siteUrlProblems()];
if (problems.length === 0) {
  console.log("Datos de negocio completos: la tienda se puede publicar.");
} else {
  console.error(formatBusinessReport(problems));
  process.exitCode = 1;
}

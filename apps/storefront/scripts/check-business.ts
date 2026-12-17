// `pnpm storefront:business-check`: lista lo que falta completar en
// `src/config/business.ts` (WP-S04). Sale con 1 si hay pendientes.
import { businessProblems, formatBusinessReport, siteUrlProblems } from "../src/config/enforce";

const problems = [...businessProblems(), ...siteUrlProblems()];
if (problems.length === 0) {
  console.log("Datos de negocio completos: la tienda se puede publicar.");
} else {
  console.error(formatBusinessReport(problems));
  process.exitCode = 1;
}

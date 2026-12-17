// `pnpm storefront:verify-live https://<dominio>` (WP-S06): comprueba el sitio ya publicado.
import { publishableSiteUrl } from "../src/lib/seo/site.ts";
import { formatLive, verifyLive } from "./publish/live.ts";

const origin = publishableSiteUrl(process.argv[2]);
if (!origin) {
  console.error(
    "Uso: pnpm storefront:verify-live https://<tu-dominio>  (https:// y sin ruta, p. ej. https://joda.com.py)",
  );
  process.exit(1);
}
const checks = await verifyLive(origin, (url, init) => fetch(url, init));
console.log(formatLive(checks));
const failed = checks.filter((item) => !item.ok).length;
console.log(
  failed === 0
    ? "\nTodo en orden. Falta lo manual: pedido por WhatsApp con el número real y Search Console."
    : `\n${failed} comprobación(es) fallaron: revisá docs/runbooks/publicar-tienda.md, sección «Si algo falla».`,
);
process.exitCode = failed === 0 ? 0 : 1;

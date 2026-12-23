# WP-S06 — Publicación y runbook

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S03–S05 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

`pnpm storefront:publish` y runbook de publicación.

## Criterio de aceptación

- `pnpm storefront:publish`: genera el catálogo, hace el build y despliega.
- Debe construir con `NODE_ENV=production` y `STOREFRONT_ENFORCE_BUSINESS=1` (y `CATALOG_REQUIRED=1`): el build falla si queda un `[COMPLETAR: José]` en `config/business.ts` (WP-S04; checklist en `docs/runbooks/storefront-textos-de-negocio.md`).
- `docs/runbooks/publicar-tienda.md` para Windows, con dominio propio y HTTPS; elegir Cloudflare Pages o Vercel y dejarlo justificado.
- La cuenta de hosting y el dominio de José son la **única parada dura**: se deja todo listo y documentado.

- Heredado de WP-S05: la publicación exige además `SITE_URL=https://<dominio>` (sin ruta; el build corta si falta) y, después del build, corre `pnpm storefront:check-export` con `STOREFRONT_ENFORCE_BUSINESS=1` (modo publicación: además rechaza URL con host de relleno o `localhost` y cualquier rastro del catálogo de muestra; sin campos prohibidos, sin marcadores en metadata/JSON-LD/sitemap, `noindex` en el pedido). **Antes de publicar, medir `pnpm storefront:lighthouse --serve` con el catálogo real**: el inicio es la página con menos margen (~97 con el real, 90–99 según la carga de la máquina; su TBT es el costo de hidratar React). Con el dominio real, enviar `sitemap.xml` a Search Console. Detalle: [storefront-seo-rendimiento.md](../../runbooks/storefront-seo-rendimiento.md).

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../../adr/027-storefront-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.

## Resolución

- `pnpm storefront:publish` (Node, sirve en Windows): precondiciones juntas (textos [COMPLETAR], `SITE_URL`, snapshot, credenciales), catálogo, build con `NODE_ENV=production` + `STOREFRONT_ENFORCE_BUSINESS=1` + `CATALOG_REQUIRED=1` + `SITE_URL`, `check-export --publish`, guarda de `out/` (nunca snapshot, generado, secretos, `.map`, `muestra-*` ni `.json` ajenos al catálogo) y subida con `wrangler pages deploy out` (wrangler fijado en el lockfile, mensaje de despliegue fijo). `--dry-run` hace todo menos subir y no exige credenciales; `--preview` ensaya en otra rama; `--create-project` crea el proyecto una vez.
- Cada paso corre con una lista blanca de variables; solo el que sube recibe las credenciales de Cloudflare (variables de entorno o `apps/storefront/.env.publish.local`, ignorado por git); el script nunca las imprime.
- `pnpm storefront:verify-live https://<dominio>`: HTTPS, CSP y `nosniff`, caché de `/_next/static`, canónica, robots, sitemap, páginas limpias, `noindex` del pedido, 404 y que `/.env` y los snapshot no se sirvan.
- Hosting: Cloudflare Pages (gratis, HTTPS y dominio propio; Vercel Hobby no permite uso comercial). `public/_headers` con CSP, seguridad y caché (el servidor de las pruebas lo aplica y `csp.spec.ts` verifica que ninguna pantalla viole la CSP). Decisiones: [decisiones/WP-S06.md](../../decisiones/WP-S06.md).
- Runbook: [publicar-tienda.md](../../runbooks/publicar-tienda.md), con los pasos que requieren credenciales de José marcados.
- Corregido de paso: `check-export --publish` tomaba `--publish` por la carpeta del export (S05).
- Ensayo con el catálogo real (109 productos, 595 archivos de texto, 896 en total): con los textos sin completar falla con los 29 marcadores (correcto); con textos de prueba temporales el flujo entero pasa. Lighthouse móvil real: inicio 92, catálogo 99, ficha 91, pedido 100; accesibilidad 100.
- Parada dura del bloque: falta la cuenta de Cloudflare, el token y el dominio de José (runbook, pasos 2 a 4 y 9).
- PR: [#179](https://github.com/josediaz33/joda/pull/179).
- Corrección tras la auditoría de cierre (rama `fix/s06b-auditoria-cierre`, PR [#180](https://github.com/josediaz33/joda/pull/180)): el paso `catalog` recibía `LEGACY_SNAPSHOT_PATH` solo con `--snapshot` (la lista blanca descartaba la variable) y generaba el catálogo desde la ruta por defecto con datos viejos. Ahora hay una sola ruta resuelta (`--snapshot` > variable > `joda-datos`) para el chequeo y para el catálogo; el comando imprime el nombre y las fechas del snapshot (no la ruta) y avisa, sin frenar, si tiene más de 7 días. Tests de los cinco casos.
- Misma corrección: PR enlazados en la resolución de S00 a S05, deudas de G01 copiadas a `WP-G01.md`, excepción de ADR-027 en `AGENTS.md`, textos obsoletos de S03 y S00 quitados.

# WP-C26 — CSRF de doble envío en mutaciones del admin

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C03, C04 · [Índice](../../backlog.md)

## Paquete

CSRF de doble envío en mutaciones del admin

## Criterio de aceptación

La API valida un token de doble envío en las mutaciones del admin y conserva cookies `SameSite`; pruebas de integración rechazan token ausente o distinto. Implementar en una sesión de Claude (`docs/security-spec.md` §5).

## Resolución

**Resolución (C26, 2026-12-08, CRÍTICO: auth).**

- La API deja `__Host-joda_csrf` (256 bits, Secure, `SameSite=Strict`, Path=/, sin HttpOnly) y exige en toda petición que no sea `GET`/`HEAD`/`OPTIONS` el mismo valor en `X-CSRF-Token`, comparado en tiempo constante (SHA-256 + `timingSafeEqual`). Rechazo: 403 `FORBIDDEN_CSRF`, antes de resolver la sesión.
- tRPC se valida en `createContext` (el rechazo sale con la forma de tRPC, también en lotes); las demás rutas (subida de medios y cualquier futura) en un gancho `preParsing` de `buildServer`, que exceptúa solo la ruta exacta `/trpc/:path`. Login y segundo factor incluidos. La cookie de sesión conserva `SameSite=Strict`.
- Admin: `apps/admin/src/csrf.ts` copia la cookie a la cabecera en cada escritura (tRPC y medios); si falta, la pide con una sola lectura compartida. Todos los mapeadores de errores de escritura muestran «recargá la página» ante `FORBIDDEN_CSRF`. `scripts/dev/lib/trpcClient.mjs` (siembra y humo e2e) hace lo mismo. Nombres en `packages/contracts` (`CSRF_COOKIE_NAME`, `CSRF_HEADER_NAME`).
- Pruebas: `csrf.integration.test.ts` (Postgres + Redis reales) rechaza token ausente, distinto, solo en cabecera, repetido o mal formado, en login, en una mutación de negocio (sin escribir nada), en un lote y en medios. Las suites que arman `buildServer` usan `buildTestServer` (`trpc/testCsrf.ts`), que manda el token de verdad: la exigencia no se apaga en pruebas.
- El storefront no llama a la API (lee vistas): no cambia. Decisiones en `docs/decisiones/WP-C26.md` (5 filas). **Exige admin y API en el mismo origen** (`/trpc` y `/media/products` reenviados desde el host del admin): escrito en `security-spec.md` §4.1, la nota del ADR de topología y el criterio de WP-F02; G11–G13 anotan que un `POST` sin token (webhook, retorno de pago) necesita una excepción explícita por configuración de ruta.
- Fuera de alcance: WP-C26b (un `POST` multipart a `/trpc/*` da 500; reproducido en `main`).

**PRs:** [#153](https://github.com/josediaz33/joda/pull/153)

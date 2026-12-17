# WP-S00 — Prototipo en el storefront y ADR-027

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** — · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Traer el prototipo de diseño aprobado a `apps/storefront` como base del storefront estático de temporada y registrar la decisión en [ADR-027](../../adr/027-storefront-temporada.md).

## Resolución

- ADR-027 y su fila en el índice de ADR; `AGENTS.md` pasa a 27 decisiones; bloque S (WP-S00 a WP-S07) en el índice y WP-G01 reencuadrado para reutilizar URLs, componentes y diseño.
- `apps/storefront`: portada, cabecera, catálogo con filtros, tarjetas con selector de formato, bolsa en memoria, guía de decants y pie, más `DESIGN.md` y `PRODUCT.md` de origen.
- `next.config.ts` con `output: "export"`, `images.unoptimized` y `transpilePackages`; `agentRules: false` intacto. `pnpm --filter @joda/storefront build` genera `out/`.
- Tokens en `packages/ui/src/styles/storefront-tokens.css` (export `@joda/ui/storefront-tokens.css`); `tokens.css` del admin sin cambios. Guaraníes desde `@joda/ui/format/money`.
- Tipografía Manrope autoalojada en `public/fonts`; logo reducido a 256 px.
- Sin fixtures: tipos mínimos y `CatalogSource` vacío (`src/lib/catalog`); la portada renderiza sin datos reales con un estado «Estamos preparando la colección».
- Fuera del repo a propósito: las fotos conceptuales del prototipo y la página `/sistema`.
- Pendiente de pulido (S02/S05): contraste y objetivos táctiles de 44 px o más; `DESIGN.md` no certifica accesibilidad.
- Decisiones provisionales: [decisiones/WP-S00.md](../../decisiones/WP-S00.md).
- PR: [#173](https://github.com/josediaz33/joda/pull/173) (rama `feat/s00-prototipo-storefront`).

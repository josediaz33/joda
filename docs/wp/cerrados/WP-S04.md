# WP-S04 — Contenido y textos de negocio

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S02 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Páginas de contenido y archivo de configuración con los textos de negocio.

## Criterio de aceptación

- Cómo funcionan los decants, envíos y pagos, cambios y devoluciones, contacto e Instagram.
- Los textos de negocio (políticas, zonas, costos de envío, datos bancarios, número de WhatsApp) viven en un archivo de configuración como `[COMPLETAR: José]`; no se inventa ninguno.
- **El build de producción falla si queda algún marcador.**

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../../adr/027-storefront-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.

## Resolución

- Páginas estáticas `/como-funcionan-los-decants`, `/envios-y-pagos`, `/cambios-y-devoluciones` y `/contacto`, con enlaces en encabezado, menú móvil, pie y preguntas frecuentes (`content/faq.ts`, reemplazan las del prototipo). Un `h1`, sin saltos de nivel, objetivos ≥ 44 px; verificado con Playwright en 390 y 1280 px.
- Única fuente de textos: `config/business.ts` (contacto, Instagram, retiro, zonas, pagos, bancos, cambios, garantía, higiene, origen, lote, duración), todo `[COMPLETAR: José]` con qué escribir. Sobre decants solo se afirma lo que PRODUCT.md y el dominio autorizan.
- `config/enforce.ts` + `next.config.ts`: con `NODE_ENV=production` y `STOREFRONT_ENFORCE_BUSINESS=1` el build falla y lista cada campo pendiente (también un WhatsApp o Instagram inválido). El build normal y el de CI siguen en verde. `pnpm storefront:business-check` lista sin construir. **WP-S06 debe poner la variable en `pnpm storefront:publish`.**
- Checklist para José (archivo, campo y dónde se ve): [storefront-textos-de-negocio.md](../../runbooks/storefront-textos-de-negocio.md). Incluye la **prueba del flujo completo de `/pedido` con el número real**, pendiente de la revisión de WP-S03 (no se puede probar con el marcador).
- Baja de S03: test de `wa.me` con `#`, `?`, `=`, emoji y comillas en las notas.
- Decisiones: [decisiones/WP-S04.md](../../decisiones/WP-S04.md).
- PR: [#177](https://github.com/josediaz33/joda/pull/177).

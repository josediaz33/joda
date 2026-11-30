# WP-C09 — Módulo catálogo: medios, subida con validación por…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08 · [Índice](../../backlog.md)

## Paquete

Módulo catálogo: medios, subida con validación por bytes mágicos y derivados

## Criterio de aceptación

RF-CAT-08; un archivo con extensión falsa se rechaza

## Resolución (resumen)

**Resolución (C09, 2026-09-22, PR #48).** RF-CAT-08: subida de imágenes de producto con validación por bytes mágicos (`file-type`, nunca `Content-Type` ni extensión) y derivados AVIF/WebP en 320/640/1024/1600px (`sharp`, sin `.withMetadata()` — elimina EXIF/ICC/XMP y cargas embebidas). Dedup por […]

- **Puerto `ObjectStorage`** (`packages/domain/src/ports/storage.ts`) ya especificado en `docs/domain-contracts.md` §5 antes de este WP — se implementó tal cual. Adaptador real hoy: disco local (`apps/api/src/adapters/storage/localDiskStorage.ts`), que no arranca con `NODE_ENV=production` (mismo […]

Verificado con Postgres/Redis reales (Testcontainers, `apps/api/src/modules/media/media.integration.test.ts`, HTTP real vía `app.inject`): el criterio de aceptación exacto (un `.exe` renombrado a `.jpg` con `Content-Type: image/jpeg` declarado se rechaza por la firma real de bytes), límite de […]

**Revisión cruzada de C09 (2026-09-22).** Encontró una violación real y grave de la regla no negociable de aislamiento por tenant: `product_media` (`packages/db/migrations/0003_catalog.sql`) no tiene `tenant_id`, así que queda fuera del bucle que habilita RLS automáticamente en […]

Corregido en la misma rama: `productExistsForTenant`/`variantBelongsToProduct` (`modules/media/repository.ts`), lecturas tenant-scoped dentro de `withTenantTx`, ANTES de generar derivados — mismo patrón que C08. Dos tests de integración nuevos (productId de otro tenant; variantId real pero de otro […]

**PRs:** #48

_Texto completo (5 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 844–856._

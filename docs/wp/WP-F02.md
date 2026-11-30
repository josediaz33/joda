# WP-F02 — Guion de corte con orden, verificaciones y plan de…

**Estado:** ☐ pendiente · **Bloque:** F · **Depende de:** D08, E09 · [Índice](../backlog.md)

## Paquete

Guion de corte con orden, verificaciones y plan de reversión

## Criterio de aceptación

Ensayado en staging con datos reales anonimizados; configurar y comprobar el reenvío de `/trpc` desde el host del admin hacia la API según el ADR de topología pendiente. **El guion corre `SELECT app.seed_roles('<tenant>')` por cada tenant existente (hallazgo de WP-B11):** `seed_roles` es `ON CONFLICT DO NOTHING` y `pnpm db:seed` no lo invoca por tenant, así que un tenant ya creado no recibe `accounting.deposit:read` para el vendedor, y sin él no puede registrar una seña. Verificar después que el rol `vendedor` de cada tenant tiene ese permiso. **Antes de `seed_roles`, volver a correr `pnpm db:seed`:** el catálogo `permissions` y la definición de `seed_roles` viven en el seed, y sin ellos un permiso nuevo no existe todavía. **Verificar también `inventory.decant:plan`** (WP-B18) en `vendedor`, `deposito`, `owner` y `manager` de cada tenant

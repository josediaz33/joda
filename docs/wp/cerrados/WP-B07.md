# WP-B07 — docker-compose.yml con Postgres y Redis para desarrollo…

**Estado:** ☑ hecho · **Bloque:** B · **Depende de:** B01 · [Índice](../../backlog.md)

## Paquete

`docker-compose.yml` con Postgres y Redis para desarrollo local

## Criterio de aceptación

Arranque completo desde cero en menos de 15 min

## Resolución (resumen)

**Resolución (B07, 2026-09-18, PR #32).** `infra/docker/docker-compose.yml` levanta Postgres 16 (misma versión que valida el esquema y usa CI, nunca `latest`) y Redis 7, con volúmenes con nombre y `name: joda` fijado como nombre de proyecto de Compose. El puerto de host de Postgres es **55432, no […]

**Revisión cruzada de B07 (2026-09-18).** La primera verificación del PR medía un tramo demasiado angosto (`docker compose up -d` → `pnpm db:test`, con imágenes ya cacheadas, sin `git clone` ni `pnpm install`, sin llegar a `pnpm dev`) y la presentaba como si cumpliera el criterio de "menos de 15 […]

**PRs:** #32

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 155–157._

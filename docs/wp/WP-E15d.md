# WP-E15d — Lint: prohibir `$queryRawUnsafe`

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** — · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

`AGENTS.md` dice que `$queryRawUnsafe` está prohibido y que el lint falla el build, pero ninguna regla de `packages/config/eslint` lo comprueba (hallado en la revisión de [WP-E15](cerrados/WP-E15.md)). Hoy ningún código de runtime lo usa.

## Criterio de aceptación

- El lint falla ante `$queryRawUnsafe`, `$executeRawUnsafe` y `Prisma.raw` en `apps/*` y `packages/*`; las excepciones de pruebas, si hacen falta, quedan declaradas.
- Un test de `packages/config/test` prueba que la regla dispara.

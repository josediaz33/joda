# WP-E05d — Decidir con José si la variante de un reloj serializado…

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** E05c · [Índice](../../backlog.md)

## Paquete

Decidir con José si la variante de un reloj serializado nace con `allocation_policy = serial`

## Criterio de aceptación

Resuelto el 2026-11-01 (PR #116): sí, la variante de un reloj con `requires_serial` NACE `serial`, derivada del producto junto a `is_serialized` (esa es la decisión de José). El rechazo de lo que la contradice (400 `VALIDATION_ALLOCATION_POLICY_INHERITED`), la comprobación en `updateVariant` y la propagación de C08h son provisionales: `docs/decisiones-provisionales.md`. Las variantes anteriores no se reescriben: WP-E05h. Ver la resolución de E05d abajo

## Resolución (resumen)

**Resolución (E05d, 2026-11-01, PR #116).** **Decisión de José: la variante de un reloj con `requires_serial` NACE con `allocation_policy = 'serial'`** (RN-LOT-05: la unidad se elige explícitamente). Es lo único que José decidió. Todo lo demás de este PR es una interpretación provisional del desarrollador, registrada en `docs/decisiones-provisionales.md` y marcada acá. Se implementó como la herencia de […]

- **Al crear (nace `serial`: decidido; el rechazo: provisional).** Un reloj con serie: la política es `serial`, se mande o no. Provisional: mandar otra (`fifo`, `fefo`, `manual`) se rechaza con 400 `VALIDATION_ALLOCATION_POLICY_INHERITED` y no crea la variante; en un reloj sin serie `serial` […]

**PRs:** #116

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 1114–1121._

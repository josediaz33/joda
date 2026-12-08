# WP-C08u — Pulido de WP-C08i: hallazgos no bloqueantes de la…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08i · [Índice](../../backlog.md)

## Paquete

Pulido de WP-C08i: hallazgos no bloqueantes de la revisión de #103

## Criterio de aceptación

(a) Precisar el alcance en `domain-rules.md` (RN-SER-02) y en el comentario de `resolveIsSerialized`: el 400 `VALIDATION_SERIALIZED_REQUIRES_UNIT` vale para `updateVariant` y para el alta de un reloj con serie; en el alta de otro producto con `isSerialized: true` explícito responde antes el refine de Zod (400 `BAD_REQUEST`), y la rama nueva del servicio es defensa en profundidad. (b) Una prueba que guarde el caso legítimo: un reloj sin serie con una variante en ml se sigue aceptando. (c) Separar el `for` sobre `[bulk, decant]` de la prueba de C08i en dos casos, para que un fallo diga cuál variante falló. (d) La resolución de C08f dice «un accesorio o un perfume no heredan nada: lo que se manda se respeta»; ya no es exacto para una variante en ml

## Resolución

**Resolución (C08u, 2026-12-08, pulido sin cambio de comportamiento).**

- (a) `docs/domain-rules.md` (RN-SER-02) y el comentario de `serializedRequiresUnitError` (`service.ts`) dicen dónde sale el 400 `VALIDATION_SERIALIZED_REQUIRES_UNIT`: en `updateVariant` y en el alta de una variante en ml de un reloj con serie; en el alta de otro producto con `isSerialized: true` explícito responde antes el refine de Zod (400 `BAD_REQUEST`) y la rama del servicio es defensa en profundidad.
- (b) Prueba nueva: una variante en ml de un reloj sin serie se acepta y nace sin serie.
- (c) La prueba de C08i se separó en tres casos (granel, decant y el control en unidades), con un ayudante que arma el perfume.
- (d) La resolución cerrada de C08f ya no tiene esa frase; la que quedaba estaba en los títulos de dos pruebas de accesorios, que ahora dicen «variantes en unidades».

**PRs:** [#PRNUM](https://github.com/josediaz33/joda/pull/PRNUM)

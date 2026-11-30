# WP-C08u — Pulido de WP-C08i: hallazgos no bloqueantes de la…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08i · [Índice](../backlog.md)

## Paquete

Pulido de WP-C08i: hallazgos no bloqueantes de la revisión de #103

## Criterio de aceptación

(a) Precisar el alcance en `domain-rules.md` (RN-SER-02) y en el comentario de `resolveIsSerialized`: el 400 `VALIDATION_SERIALIZED_REQUIRES_UNIT` vale para `updateVariant` y para el alta de un reloj con serie; en el alta de otro producto con `isSerialized: true` explícito responde antes el refine de Zod (400 `BAD_REQUEST`), y la rama nueva del servicio es defensa en profundidad. (b) Una prueba que guarde el caso legítimo: un reloj sin serie con una variante en ml se sigue aceptando. (c) Separar el `for` sobre `[bulk, decant]` de la prueba de C08i en dos casos, para que un fallo diga cuál variante falló. (d) La resolución de C08f dice «un accesorio o un perfume no heredan nada: lo que se manda se respeta»; ya no es exacto para una variante en ml

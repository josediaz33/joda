# WP-C08t — Marcar la procedencia de las reglas de las decisiones…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08k, C08n, C08m, C08o · [Índice](../../backlog.md)

## Paquete

Marcar la procedencia de las reglas de las decisiones del 2026-10-12

## Criterio de aceptación

Hallazgos no bloqueantes de la revisión de #102, solo redacción: (a) RN-CAT-05 no tiene párrafo «Procedencia»: «cambiar = cambiar el valor», `position` y `seo` en `write`, el 403 sin cambios parciales y el control del admin son del desarrollo, no de José. (b) RN-CAT-06 atribuye a José «distinta de la propia», que viene del hallazgo de #96. (c) El backlog pone todo bajo «Decidido por José», códigos 409 incluidos; separar lo decidido de lo derivado como hace `domain-rules.md`. (d) «Las dos condiciones en la misma variante» (RN-CAT-03) es una lectura, no dicha. (e) El «por qué» de RN-SER-02 mezcla la garantía de 12 meses (de José) con «se perdería a quién se le vendió» y «un reloj sin unidades sí se puede cambiar» (del desarrollo). (h) El título de RN-CAT-03, «Publicar es independiente del estado interno», queda acotado por «no archivado». (m) El título largo de WP-C08r ensancha la columna y reformatea toda la tabla. (n) El ítem 3 de WP-C08s habla de un comentario de código que no existe; es solo el mensaje del commit

## Resolución

**Resolución (C08t, 2026-12-08, solo redacción).**

- (a) RN-CAT-05 tiene su «Procedencia»: de José, mostrar u ocultar con `publish` y renombrar o mover con `write`; del desarrollo, «cambiar = cambiar el valor», `position` y `seo` en `write`, el 403 sin cambios parciales, no escribir `is_visible` (ítem 5 de WP-C08w), el alta y el control del admin.
- (b) RN-CAT-06: «distinta de la propia» viene del hallazgo de #96, y los códigos son del desarrollo.
- (c) Los criterios de C08k, C08m, C08n y C08o (en `docs/wp/cerrados/`, donde quedó el texto del backlog anterior) separan lo que decidió José de lo derivado.
- (d) RN-CAT-03: «las dos condiciones en la misma variante» figura como lectura del desarrollo.
- (e) RN-SER-02: el «por qué» separa la garantía de 12 meses y la corrección creando otro producto (de José) de lo demás (del desarrollo).
- (h) El título de RN-CAT-03 dice «salvo el archivado».
- (m) Ya resuelto por WP-M31: el índice acorta los títulos, y el de WP-C08r no ensancha la columna.
- (n) El ítem 3 de WP-C08s aclara que es solo el mensaje del commit.

**PRs:** [#PRNUM](https://github.com/josediaz33/joda/pull/PRNUM)

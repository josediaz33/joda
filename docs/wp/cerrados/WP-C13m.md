# WP-C13m — Bajas de la revisión de #129: pruebas y notas de C13j

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C13e · [Índice](../../backlog.md)

## Paquete

Bajas de la revisión de WP-C13e (#129) que quedaron sin corregir: una prueba que no probaba lo que decía, una defensa sin prueba y la redacción de las notas de WP-C13j

## Criterio de aceptación

(a) La prueba «un producto sin perfume_details no tiene umbral…» de `decant.integration.test.ts` siembra el granel de modo que, con el umbral del escenario (2 ml), el frasco sí se cerraría: así solo la falta del dato lo deja abierto. (b) El `throw` de `closeBulkLotIfAtResidue` (`apps/api/src/modules/decant/service.ts`) que reemplazó a `?? 0` tiene una prueba o, si no es viable, un comentario que diga por qué es inalcanzable. (c) `docs/wp/WP-C13j.md` no usa las etiquetas «(B2)», «(B3)», «(B6)» de una revisión que no está en el repo. (d) El «Verificable» de WP-C13j incluye el ajuste positivo sobre un lote `depleted` (a decidir por José) y la prueba concurrente de ejecutar contra planificar o cancelar.

## Resolución

**Resolución (C13m, 2026-12-08, pruebas y documentación sin cambio de comportamiento).**

- (a) El granel se siembra con 12 ml en vez de 12,5: quedan 1,8 ml, por debajo de los 2 ml del escenario, y la prueba sigue esperando el frasco abierto.
- (b) Comentario «defensa sin prueba»: el trigger `app.init_lot_balance` (0018) crea la fila de `inventory_balances` al dar de alta el lote, y una prueba unitaria exigiría simular Prisma, que `.claude/rules/testing.md` prohíbe.
- (c) y (d) `docs/wp/WP-C13j.md` reescrito: notas sin siglas y el «Verificable» suma el job de reservas vencidas, la prueba concurrente y el ajuste positivo sobre un lote `depleted` (a decidir por José).

**PRs:** [rama chore/b3-liviano-pruebas-api](https://github.com/josediaz33/joda/pulls?q=head%3Achore%2Fb3-liviano-pruebas-api)

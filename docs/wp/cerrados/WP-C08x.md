# WP-C08x — Pulido de WP-C08n: hallazgos no bloqueantes de la…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08n · [Índice](../../backlog.md)

## Paquete

Pulido de WP-C08n: hallazgos no bloqueantes de la revisión de #106

## Criterio de aceptación

(1) El docstring de `publishProductRow` (`repository.ts`) sigue diciendo «condicional (`published_at IS NULL`)» y no menciona la exclusión de archivados; solo lo dice el comentario de la línea siguiente. (2) La relectura de `publishProduct` infiere «archivado» desde `published_at === null` tras una escritura sin cambios: vale con dos actores, y con tres (publicar, despublicar, publicar) en una ventana de un viaje a la base da un 409 con mensaje equivocado que se arregla reintentando; dejar escrito el supuesto en un comentario, o bloquear la fila al inicio (`FOR NO KEY UPDATE`). (3) La prueba «misma variante» junta el rechazo y el éxito en un `it`, y la de archivados itera con `for`: separarlas para que un fallo diga cuál

## Resolución

**Resolución (C08x, 2026-12-08, pulido sin cambio de comportamiento).**

- (1) El docstring de `publishProductRow` (`repository.ts`) dice que la condición es `published_at IS NULL` y `status` distinto de `archived`, y por qué; el comentario suelto de la línea siguiente se absorbió en él.
- (2) Se tomó la primera de las dos opciones del criterio: el supuesto de dos actores quedó escrito en `publishProduct` (`service.ts`), con el caso de tres actores (409 «archivado» equivocado que se arregla reintentando) y la salida de verdad (`FOR NO KEY UPDATE` al inicio). No se cambió la concurrencia: el bloqueo es un cambio de nivel CRÍTICO y no hace falta para cumplir el criterio.
- (3) «Misma variante» quedó en dos casos (el rechazo, que además comprueba que sigue sin publicar, y el éxito sin imagen) y la de archivados en otros dos (nunca publicado y publicado que conservó la fecha), sin `for`.

**PRs:** [#PRNUM](https://github.com/josediaz33/joda/pull/PRNUM)

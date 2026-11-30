# WP-C08x — Pulido de WP-C08n: hallazgos no bloqueantes de la…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C08n · [Índice](../backlog.md)

## Paquete

Pulido de WP-C08n: hallazgos no bloqueantes de la revisión de #106

## Criterio de aceptación

(1) El docstring de `publishProductRow` (`repository.ts`) sigue diciendo «condicional (`published_at IS NULL`)» y no menciona la exclusión de archivados; solo lo dice el comentario de la línea siguiente. (2) La relectura de `publishProduct` infiere «archivado» desde `published_at === null` tras una escritura sin cambios: vale con dos actores, y con tres (publicar, despublicar, publicar) en una ventana de un viaje a la base da un 409 con mensaje equivocado que se arregla reintentando; dejar escrito el supuesto en un comentario, o bloquear la fila al inicio (`FOR NO KEY UPDATE`). (3) La prueba «misma variante» junta el rechazo y el éxito en un `it`, y la de archivados itera con `for`: separarlas para que un fallo diga cuál

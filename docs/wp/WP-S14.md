# WP-S14 — Fichas duplicadas por nombre

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S09 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

El catálogo agrupa por marca y nombre exactos: el mismo perfume escrito distinto en el v2 (p. ej. «9PM Black» y «9PM Black D») sale en dos fichas, y el stock sellado de una no cuenta para el decant de la otra. También parte las ventas en «Los más vendidos».

## Criterio de aceptación

- Lista de los pares detectados, revisada por José (no se unifica a ojo: puede haber versiones distintas).
- Unificación corregida en el v2 o declarada en una tabla de equivalencias del generador, con test.
- Los slugs que desaparezcan no rompen `covers.ts` ni `perfume-categories.ts`.

## Contexto del bloque

Respeta [ADR-027](../adr/027-storefront-temporada.md) (sitio estático, repo público: sin datos personales, costos ni cantidades) y la maqueta `joda-images/03-maqueta` (estructura; colores y tipografía: `apps/storefront/DESIGN.md`).

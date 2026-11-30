# WP-E09 — Módulo compras y sourcing en el admin

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** C14–C16, E04 · [Índice](../backlog.md)

## Paquete

Módulo compras y sourcing en el admin

## Criterio de aceptación

Costo puesto y margen recalculados **en vivo** al cargar flete, antes de confirmar. **La parte de sourcing ya tiene un cimiento:** `apps/admin/src/routes/Sourcing.tsx` (WP-C16) es una vista previa standalone, sin persistencia, con el mismo cálculo en el cliente que este WP necesita. E09 la integra contra la API real de WP-C16b (habilita Guardar/Convertir) en vez de reescribirla desde cero — no la descarta.

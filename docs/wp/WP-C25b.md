# WP-C25b — Alertas de negocio (las seis de RNF-OBS-03)

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C25 · [Índice](../backlog.md)

## Paquete

Las seis alertas de negocio de RNF-OBS-03 (`docs/especificacion-software.md` §3.6), partidas de WP-C25 por presupuesto (lo pidió José).

## Criterio de aceptación

Una tarea periódica (`apps/api/src/jobs/scheduler.ts`, con su `runId`) evalúa y emite, por tenant, una línea de bitácora de nivel `warn` o `error` con un código estable por alerta, cuando hay: **saldo negativo** (un lote con saldo < 0), **deriva de proyección** (`v_balance_drift` con filas), **asiento descuadrado**, **evento sin postear con más de 24 h**, **notificación de pago fallida** y **margen negativo** (venta confirmada con costo mayor que el precio neto). Cada alerta tiene una prueba de integración que la dispara y otra que no. La alerta no lleva datos personales (`docs/security-spec.md` §9): ids y montos, no nombres.

## Notas

- Cómo se leen sin `service_role`: igual que la liberación de reservas (WP-C18b), una función `SECURITY DEFINER` acotada o una lectura por tenant como `joda_api`. Si hace falta una migración, el WP pasa a CRÍTICO.
- Algunas fuentes pueden no existir todavía (notificaciones de pago: bloque G; eventos de contabilidad: verificar el estado de los WPs de asientos). La que no exista queda anotada con el WP que la habilita, no inventada.
- El destino de la alerta (correo, canal) depende de WP-C25c o de una decisión de José; mientras tanto, la bitácora estructurada.

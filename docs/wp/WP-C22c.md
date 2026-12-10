# WP-C22c — Administrar el plan de cuentas

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C22 · [Índice](../backlog.md)

## Paquete

C22 reusó `chart_of_accounts` tal como lo siembra el seed y sumó solo las dos cuentas que la caja necesita. Falta lo que RF-CTB-01 pide del plan de cuentas: listarlo, crear y desactivar cuentas (`accounting.journal:write`, política de B11), con su jerarquía y el tipo de cada una.

## Criterio de aceptación

Procedimientos de lectura y escritura con permisos 404/403 según §4.3, contrato Zod `.strict()`, sin borrar una cuenta usada por un asiento o una regla de posteo, y la pantalla en E10.

**Pendiente de validación:** el plan de cuentas del seed (y las dos cuentas que sumó C22, `5.1.02.002` y `5.3.02.001`) es una base razonable, no una verdad revelada: hay que validarlo con el contador antes de administrarlo en producción (pendiente 2 de `AGENTS.md`).

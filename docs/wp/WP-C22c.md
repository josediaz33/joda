# WP-C22c — Administrar el plan de cuentas

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C22 · [Índice](../backlog.md)

## Paquete

C22 reusó `chart_of_accounts` tal como lo siembra el seed y sumó solo las dos cuentas que la caja necesita. Falta lo que RF-CTB-01 pide del plan de cuentas: listarlo, crear y desactivar cuentas (`accounting.journal:write`, política de B11), con su jerarquía y el tipo de cada una.

## Criterio de aceptación

Procedimientos de lectura y escritura con permisos 404/403 según §4.3, contrato Zod `.strict()`, sin borrar una cuenta usada por un asiento o una regla de posteo, y la pantalla en E10.

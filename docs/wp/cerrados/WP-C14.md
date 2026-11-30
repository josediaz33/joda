# WP-C14 — Módulo compras: proveedores, órdenes, máquina de estados

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C02, A08 · [Índice](../../backlog.md)

## Paquete

Módulo compras: proveedores, órdenes, máquina de estados

## Criterio de aceptación

RF-MKT-01…03; transición inválida rechazada con mensaje claro

## Resolución (resumen)

**Resolución de C14 (2026-10-01).** La API crea cada OC en `draft` sin insertar `null → draft`; la creación queda en `audit_log`. Un borrador sin historial se borra y audita. Si pasó a aprobación y volvió a `draft`, la transición append-only bloquea la cascada con `23001`; la API responde 409 en […]

**Revisión cruzada de C14 (2026-10-02).** Se cerraron tres hallazgos con reproducciones contra Postgres real: el borrado comprueba que `DELETE` afectó exactamente una fila antes de auditar (RLS puede ocultarla si se revocó `:write`), la actualización de estado usa SQL parametrizado para conservar […]

_Texto completo (2 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 543–545._

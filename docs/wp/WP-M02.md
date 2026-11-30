# WP-M02 — Desambiguar el login de personal cuando haya más de un…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** — · [Índice](../backlog.md)

## Paquete

Desambiguar el login de personal cuando haya más de un tenant

## Criterio de aceptación

`staff_users` tiene `UNIQUE (tenant_id, email)`, no email global — con un solo tenant el login resuelve por email; con varios va a necesitar un identificador de tenant en el formulario o subdominios por tenant

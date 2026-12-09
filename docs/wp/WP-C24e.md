# WP-C24e — Unicidad global del correo del personal

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C24 · [Índice](../backlog.md)

## Paquete

Unicidad global del correo del personal

## Criterio de aceptación

`staff_users` es único por `(tenant_id, email)`, pero el login busca por correo antes de conocer el tenant (`app.find_staff_login_by_email`). Con el mismo correo en dos tenants WP-C24 falla cerrado (nadie entra). Decidir con José si una persona puede trabajar en dos negocios: si no, índice único global sobre `email` (migración nueva, con el chequeo de duplicados previos y su prueba en `invariants.sql`); si sí, el login tiene que pedir el tenant. Carril DB.

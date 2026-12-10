# WP-C24e — Unicidad global del correo del personal

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C24 · [Índice](../backlog.md)

## Paquete

Unicidad global del correo del personal

## Criterio de aceptación

`staff_users` es único por `(tenant_id, email)`, pero el login busca por correo antes de conocer el tenant (`app.find_staff_login_by_email`). WP-C24 elige, entre las filas con ese correo, la del `auth_subject` que verificó el proveedor; con ninguna o más de una, nadie entra. Queda abierto: (a) si una persona puede trabajar en dos negocios con la misma identidad (hoy no: `auth_subject` es único en toda la base); (b) si el correo debe ser único en toda la base, para que un negocio no pueda cargar el de una persona ajena (índice único global, con el chequeo de duplicados previos y su prueba en `invariants.sql`); (c) quién puede vincular un `auth_subject` que todavía no tiene fila (un negocio podría reclamarlo antes que su dueño; se cierra con la invitación de WP-C24c). Decidir con José. Carril DB.

# WP-C24f — Paridad entre los pares de permisos y las políticas de lectura

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C24 · [Índice](../backlog.md)

## Paquete

Paridad entre los pares de permisos y las políticas de lectura

## Criterio de aceptación

`PERMISSION_READ_PAIRS` (`packages/domain/src/security/permissionPairs.ts`) se mantiene a mano: un permiso de escritura nuevo cuya tabla tenga política de lectura propia puede entrar sin su par y la administración de roles lo dejaría asignar solo (la trampa de la lectura). Prueba de paridad que recorra las políticas de `pg_policies` (SELECT con `app.has_permission`) y los permisos de escritura del catálogo, y falle si una tabla con lectura propia no tiene su fila en la tabla de pares ni está en `WRITE_WITHOUT_READ_EXCEPTIONS`. Hallazgo de la revisión de WP-C24 (cajas: `accounting.cashbox:write` → `accounting.cashbox:read`). Carril DB y dominio.

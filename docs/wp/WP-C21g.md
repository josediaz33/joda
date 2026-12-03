# WP-C21g — Sacar una unidad de quarantine, damaged o refurbished

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21d · [Índice](../backlog.md)

## Paquete

Un procedimiento para que una unidad serializada en `quarantine`, `damaged` o `refurbished` vuelva a `available` (o pase de uno a otro)

## Criterio de aceptación

WP-C21d solo libera una unidad `returned`; los otros tres estados no tienen salida (decisión provisional). **Criterio:** decidir con José las transiciones válidas (¿`quarantine → available` tras la revisión del proveedor?, ¿`refurbished → available`, con qué garantía?, ¿`damaged` es terminal?) y quién las hace; implementarlas con motivo y auditoría, el mismo orden de bloqueo (RN-RES-07), y el disparador de 0049 ensanchado solo hasta donde lo pida la regla. Una unidad que vuelve a `available` suma otra vez al disponible. Verificable: una prueba por transición permitida y por cada rechazada.

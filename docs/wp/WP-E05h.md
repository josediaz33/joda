# WP-E05h — Variantes de relojes con serie anteriores a E05d

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E05d · [Índice](../backlog.md)

## Paquete

Variantes de relojes con serie anteriores a E05d: `allocation_policy` distinta de `serial`

## Criterio de aceptación

**BLOQUEADO por el carril DB** (migración de datos). Hoy se reparan de a una mandando `allocationPolicy: "serial"` a `catalog.variant.update`; E05d decidió no reescribir lo que ya existe. Provisional: esperar a que haya datos reales. Aceptación y detalle: «Resolución (E05d)» abajo

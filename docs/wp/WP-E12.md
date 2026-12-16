# WP-E12 — Accesibilidad del admin: foco visible, navegación por…

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E04 · [Índice](../backlog.md)

## Paquete

Accesibilidad del admin: foco visible, navegación por teclado, paleta de comandos con cmdk

## Criterio de aceptación

Operaciones frecuentes sin mouse; la inscripción de MFA muestra un código QR y conserva la clave manual como alternativa accesible

## Avance (WP-E18)

[WP-E18](cerrados/WP-E18.md) dejó resuelta la parte de **foco y teclado de las pantallas existentes** (foco visible, orden de Tab en diálogos y pies, `Escape` y «Cerrar» siempre alcanzables, etiqueta del menú contraído al enfocar). **Falta, y por eso este WP sigue abierto:**

- La paleta de comandos (cmdk) para ir a una pantalla o ejecutar una acción frecuente sin mouse.
- El código QR de la inscripción de MFA (`apps/admin/src/routes/Enroll.tsx`), que conserva la clave manual como alternativa accesible.

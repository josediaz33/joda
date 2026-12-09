# Notas del bloque F (sin WP asociado)

[Índice](../backlog.md)

**ADR pendiente — topología admin/API (sesión de Claude).** Definir la publicación del admin y la API, incluido el reenvío de `/trpc`, el origen de las peticiones y el comportamiento de la cookie `__Host-joda_a` en producción. WP-F02 implementa y prueba la topología que cierre ese ADR. **Restricción de WP-C26:** el token CSRF (`__Host-joda_csrf`) lo lee el admin con `document.cookie`, así que la API tiene que servirse desde el mismo origen que el admin (`/trpc` y `/media/products` reenviados desde el host del admin). Una API en `api.*` deja al admin sin poder leer la cookie y rompe toda escritura; si el ADR elige esa topología, primero cambia el diseño de C26 (`docs/decisiones/WP-C26.md`).

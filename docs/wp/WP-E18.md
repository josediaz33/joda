# WP-E18 — Pulido del admin: estados, formatos y foco

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E15, E16, E17, E17b, E17c · [Índice](../backlog.md)

## Paquete

Coherencia entre pantallas una vez hechas las anteriores.

## Criterio de aceptación

- Estados vacío, cargando y error iguales en todas las pantallas, con acción de reintento donde aplique.
- Montos, cantidades y fechas solo desde `packages/ui/format`, con el mismo criterio en todas las pantallas.
- Foco visible y recorrido completo con teclado en las operaciones frecuentes (`docs/frontend-spec.md` §7).
- Relación con [WP-E12](WP-E12.md): E18 cubre foco y teclado de las pantallas existentes; la paleta de comandos (cmdk) y el código QR de la inscripción de MFA siguen siendo de E12. Si E18 deja resuelta la parte de foco y teclado de E12, anotarlo allá.
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.

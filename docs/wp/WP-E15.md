# WP-E15 — Dashboard por rol

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E14 · [Índice](../backlog.md)

## Paquete

Inicio del admin como tablero de trabajo según el rol, con la estructura del Dashboard del ERP v2 (sin sus colores). Reemplaza las tarjetas de acceso de `routes/Home.tsx`: el menú lateral de WP-E14 ya cumple esa función.

## Criterio de aceptación

- Alertas de stock bajo, decants por preparar, pedidos esperando pago y ventas cobradas sin entrega.
- Ventas de los últimos 7 días y últimas ventas.
- Un espacio para «saldos por cuenta», que completa el Bloque T.
- Cada bloque se muestra solo si el rol tiene el permiso de lo que muestra; el vendedor no ve costos ni márgenes (`docs/security-spec.md` §3).
- En la API, solo procedimientos de lectura, con permiso propio y DTO sin campos de costo para quien no puede verlos. Sin migraciones ni cambios de permisos.
- Nivel CRÍTICO (permisos y dinero). El admin se usa desde el celular y la computadora: responsivo de 360 px a escritorio, tablas que pasan a tarjetas en pantallas angostas, objetivos táctiles de 44 px como mínimo, formularios de una columna en el celular y sin scroll horizontal de página (`docs/frontend-spec.md` §3.4 y §7).
- El PR trae capturas antes y después a 360 px y a 1280 px (en una rama `capturas/`, no en la del PR), solo con datos de muestra.

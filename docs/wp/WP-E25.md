# WP-E25 — Datos del negocio y cotización

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E04 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

La configuración del v2 que no tiene lugar en el sistema nuevo (`settings` solo administra usuarios y roles). Requiere migración o columnas nuevas sobre `tenants`.

## Criterio de aceptación

Piso del v2 (`src/pages/Configuracion.tsx`, `AppConfig`, `ExchangeRate`):

- Nombre, teléfono o WhatsApp, dirección y **logo**: los usan el presupuesto, el catálogo y la etiqueta.
- **Cotización USD/PYG vigente**, cargada a mano (el v2 además la trae de un servicio externo), propuesta como valor inicial en compras, sourcing y caja. No reemplaza el snapshot de cada operación.
- Porcentajes de reparto de [WP-E21](WP-E21.md).
- Escritura solo para quien administra el negocio, con auditoría (relacionado: WP-B21).

## Preguntas abiertas

- ¿Se necesita la cotización automática (servicio externo)?
- ¿Se conserva el color de la interfaz y el emoji y color de las categorías, o se descartan?
- Respaldo: el v2 exporta e importa todo en un JSON. ¿Alcanza con la recuperación de WP-F01 o hace falta una exportación a pedido?

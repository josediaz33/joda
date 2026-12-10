# WP-E24 — Catálogo para compartir (PDF y enlace)

**Estado:** ☐ pendiente · **Bloque:** E · **Depende de:** E05 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

El v2 genera el catálogo que se manda a los clientes. El storefront (Bloque G) llega después del corte: sin este WP, el corte deja al negocio sin catálogo.

## Criterio de aceptación

Piso del v2 (`src/pages/Catalogo.tsx`):

- Vista de catálogo con imagen, marca, nombre y precio, y filtros (disponibilidad, tipo, familia, categoría, rango de precio, texto).
- **PDF** en grilla con imágenes, logo y contacto, de lo filtrado o completo.
- **Página HTML** autocontenida con pedido por WhatsApp.
- Enlace publicado para copiar y compartir (el v2 publica en GitHub Pages con un token del usuario).
- Datos públicos solamente: sin costos, proveedores ni márgenes; stock como estado, nunca cantidad.

## Preguntas abiertas

- ¿Alcanza el PDF hasta el storefront, o hacen falta también el HTML y el enlace publicado? Publicar con un token de GitHub guardado en el sistema es manejo de secretos: no se copia sin decisión de José.
- ¿Se muestran productos agotados?

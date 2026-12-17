# WP-S03 — Carrito y pedido por WhatsApp

**Estado:** ☐ pendiente · **Bloque:** S · **Depende de:** S02 · **Nivel:** NORMAL · [Índice](../backlog.md)

## Paquete

Carrito local y «Finalizar pedido» por WhatsApp.

## Criterio de aceptación

- Carrito en `localStorage` con `try/catch` (el almacenamiento puede estar bloqueado).
- «Finalizar pedido»: nombre, teléfono, retiro o delivery (con zona), pago por transferencia o efectivo contra entrega y notas.
- Arma un mensaje legible y abre WhatsApp; pantalla de confirmación con los próximos pasos.
- Nada va a ningún servidor ni se guarda el dato del cliente fuera del navegador.
- El número de WhatsApp, las zonas y los costos de envío son marcadores `[COMPLETAR: José]` (WP-S04).

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../adr/027-storefront-estatico-de-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.

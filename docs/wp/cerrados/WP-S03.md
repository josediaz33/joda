# WP-S03 — Carrito y pedido por WhatsApp

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S02 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Carrito local y «Finalizar pedido» por WhatsApp.

## Criterio de aceptación

- Carrito en `localStorage` con `try/catch` (el almacenamiento puede estar bloqueado).
- «Finalizar pedido»: nombre, teléfono, retiro o delivery (con zona), pago por transferencia o efectivo contra entrega y notas.
- Arma un mensaje legible y abre WhatsApp; pantalla de confirmación con los próximos pasos.
- Nada va a ningún servidor ni se guarda el dato del cliente fuera del navegador.
- El número de WhatsApp, las zonas y los costos de envío son marcadores `[COMPLETAR: José]` (WP-S04).

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../../adr/027-storefront-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.

## Resolución

- Carrito en `localStorage` (`joda.bag.v1`) siempre con `try/catch`: guarda solo ids y cantidades, se sanea al leer y se reconcilia con el catálogo vigente (`/catalogo-index.json`, archivo estático del build que el navegador pide solo si hay carrito guardado). Lo que ya no existe se descarta con aviso; si el navegador no deja guardar, la bolsa funciona en memoria y avisa.
- «Finalizar pedido» (habilitado en la bolsa) lleva a `/pedido`: nombre, teléfono de Paraguay (09xx/fijo, con o sin +595), retiro o delivery con zona, pago (transferencia o efectivo contra entrega) y notas. Zod local estricto (`lib/cart/order.ts`), errores con `aria-describedby` y foco al primer error.
- Arma el mensaje (productos, formato, cantidad, precio, total en guaraníes con BigInt y `formatPyg`, datos, modalidad, pago, notas; «a confirmar» en los formatos a consultar; el total no incluye el envío en delivery; sin stock reservado) y abre `wa.me/<número>?text=…`. Nada se envía ni se guarda; el enlace del último pedido vive solo en memoria.
- `/pedido/confirmacion`: próximos pasos, «Abrir WhatsApp de nuevo» y «Vaciar mi bolsa».
- `config/business.ts` (marcadores `[COMPLETAR: José]`: número, zonas, costo de envío). Sin número el botón se deshabilita y avisa. **Pendiente para WP-S04:** completar los valores y hacer fallar el build de producción con `findPendingMarkers`.
- Verificado con Playwright en 390 y 1280 px (flujo agregar → bolsa → pedido → WhatsApp interceptado → confirmación → vaciar; recarga, reconciliación y `localStorage` bloqueado): 0 objetivos táctiles menores de 44 px y 0 contrastes bajo AA en las pantallas nuevas.
- Decisiones: [decisiones/WP-S03.md](../../decisiones/WP-S03.md). PR: [#176](https://github.com/josediaz33/joda/pull/176) (rama `feat/s03-carrito-whatsapp`).

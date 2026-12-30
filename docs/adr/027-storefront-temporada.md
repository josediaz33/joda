# ADR-027 — Storefront estático de temporada

- **Estado:** Aceptada
- **Fecha:** 2026-12-17
- **Ámbito:** Frontend / Storefront
- **Relación:** no reemplaza a ADR-003 ni a ADR-023: agrega una **fase previa** al storefront del bloque G. Difiere (no revierte) la lectura por vistas `v_catalog_*` y el checkout real.

---

## Contexto

La tienda pública tiene que salir **antes de Reyes** (temporada alta de regalos). El storefront del bloque G depende de la API, de la migración de datos (F03) y de un checkout real; nada de eso llega a tiempo. Mientras tanto, el catálogo vigente vive en el ERP v2 (Dexie), que sigue siendo la fuente de verdad hasta el bloque F.

Lo que el negocio necesita para esta temporada es modesto y concreto: que el cliente que llega desde Instagram vea el catálogo real con precios y formatos (sellado y decants), compare, arme un pedido y lo mande por WhatsApp, donde hoy ya se cierran las ventas.

## Decisión

**Se publica una tienda 100 % estática, generada desde un snapshot del v2, con el pedido por WhatsApp.**

- **Export estático de Next.js** (`output: "export"`): el build deja HTML, JS y CSS que se sirven desde un hosting estático con CDN. Sin servidor Node, sin rutas dinámicas en runtime y sin API routes.
- **Catálogo generado desde un snapshot del v2** (WP-S01): un script lee el snapshot, emite **solo lo público** (nombre, marca, descripción, categorías, formatos con precio, precio por ml, disponibilidad booleana, imágenes) y lo deja fuera de git. _Addendum (WP-S01): la disponibilidad pública se emite como estado (Disponible / Últimas unidades / Consultar disponibilidad), no como booleano; sigue sin exponer cantidades._ Costos, proveedores, clientes y stock exacto no pasan por el script hacia el sitio. _Addendum (WP-S11): el catálogo publica además el orden de «Los más vendidos», derivado de las ventas del snapshot: solo listas de productos. Nunca cantidades, importes, fechas ni clientes (`privacy-rules` lo verifica)._ _Addendum (WP-S09): las categorías del v2 ya no se publican; el catálogo lleva género y tipo, tomados de la configuración de la tienda (`apps/storefront/src/config/perfume-categories.ts`)._
- **Pedido por WhatsApp**: el carrito vive en el navegador (`localStorage`, con `try/catch`) y «Finalizar pedido» arma un mensaje legible y abre WhatsApp. **Nada se envía a ningún servidor.**
- **Sin base de datos, sin pagos online, sin reserva de stock y sin guardar datos de clientes.** Un dato de cliente que no se recibe no se puede filtrar.
- El diseño parte del prototipo aprobado por José (ecommerce con búsqueda, categorías y tarjetas con selector de formato). Sus tokens viven en `packages/ui/src/styles/storefront-tokens.css`; los de `tokens.css` (admin) no se tocan.

## Consecuencias

**Positivas.** Sale a tiempo con superficie de ataque mínima: no hay servidor, base ni credenciales en runtime que proteger, y el costo de hosting es casi nulo. El SEO de ADR-003 se conserva porque el HTML sale pre-renderizado en el build. Es reversible y no toca migraciones, `apps/api` ni `packages/db`.

**Negativas.** El catálogo es tan fresco como el último `pnpm storefront:catalog` + publicación: cambiar un precio o agotar un formato exige republicar. La disponibilidad es una foto y no hay reserva, así que dos clientes pueden pedir el último frasco; WhatsApp es el punto donde se confirma. Sin `next/image` optimizado en runtime, las variantes responsivas se generan en el script del catálogo. Los pedidos no quedan en el ERP: se re-cargan a mano.

**Se pierde a propósito:** el checkout, el stock reservado y la lectura desde `joda_readonly`. Nada de eso se ofrece hasta la Fase 2.

## Camino a la Fase 2 (bloque G)

Lo que se construye ahora se **reutiliza**, no se tira:

- **URLs** (`/`, `/perfumes/<slug>`, `/relojes/<slug>`), **componentes y diseño** se mantienen.
- **La fuente de datos cambia**: la interfaz `CatalogSource` (`apps/storefront/src/lib/catalog/source.ts`) pasa de `SnapshotSource` a `ApiSource`, que lee las vistas públicas de la API (DTO de `@joda/contracts`). Las páginas no se enteran.
- **El pedido cambia**: «Finalizar pedido» pasa de WhatsApp a un checkout real con pago hospedado y reserva de stock; el carrito local se convierte en el carrito del servidor.
- Se retoma entonces WP-G01 (base del storefront con lectura por vistas, `next/font/local` y límite de tasa) sobre esta base, y el sitio deja de ser estático solo si hace falta ISR.

## Alternativas descartadas

- **Esperar al bloque G.** No llega antes de Reyes.
- **Tienda hospedada de terceros (Shopify, Tiendanube).** Otro catálogo que mantener a mano, cuota mensual y diseño ajeno; se pierde el trabajo de diseño ya aprobado.
- **Next con servidor y la API actual.** Exige desplegar y operar API, base y secretos para una tienda que solo lee un snapshot.

## Addendum (2026-12-29)

El catálogo público suma productos cargados a mano en el repo (`config/static-products.ts`) y decants sin precio, que se muestran como «Consultar precio» con un enlace a WhatsApp. Sigue siendo lectura de un snapshot, sin base de datos.

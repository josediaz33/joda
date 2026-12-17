# WP-S02 — Páginas: inicio, catálogo y ficha

**Estado:** ☑ hecho · **Bloque:** S · **Depende de:** S01 · **Nivel:** NORMAL · [Índice](../../backlog.md)

## Paquete

Páginas del storefront sobre el catálogo generado.

## Criterio de aceptación

- Inicio; catálogo con filtros (perfumes, decants, relojes, familia olfativa, marca, rango de precio, orden) y búsqueda sin acentos.
- Ficha `/perfumes/<slug>` y `/relojes/<slug>` con selector de formato y fotos; placeholder neutro cuando no hay foto real.
- Mobile-first de 360 px a escritorio, WCAG 2.1 AA, objetivos táctiles de 44 px o más.
- Estático: rutas generadas en el build, sin `searchParams` del servidor (hoy los filtros de la portada se leen en el cliente en `CatalogRoute`).
- Pulir cada pantalla con las skills de diseño disponibles.

## Contexto del bloque

Todo el bloque S respeta [ADR-027](../../adr/027-storefront-temporada.md): sitio 100 % estático, sin servidor, sin base de datos, sin pagos online y sin guardar datos de clientes. No toca migraciones, `apps/api`, `packages/db` ni `packages/domain`. El snapshot del v2 (clientes, costos, proveedores) **nunca** se commitea ni llega al sitio: cualquier costo, proveedor, cliente, stock exacto o campo interno en el build exportado es bloqueante.

## Notas heredadas de S00

- **Pulido pendiente de accesibilidad:** revisar contraste y objetivos táctiles de 44 px o más en cada pantalla (en S00 solo se corrigió `.shopping-guide a`). `DESIGN.md` (línea 190) **no** certifica accesibilidad: es la intención del prototipo, no un resultado medido.
- La disponibilidad pública se expone como **estado** (Disponible / Últimas unidades / Agotado), nunca como cantidad exacta (`.claude/rules/frontend.md`); el catálogo de S01 solo trae un booleano, así que las «Últimas unidades» exigen decidir el umbral sin publicar el stock.
- **Deuda para G01:** la fuente `/fonts/manrope-latin.woff2` es una ruta absoluta (no funciona bajo un `basePath`) y los componentes de catálogo son cliente (`"use client"`) con todo el catálogo serializado en el HTML; G01 los pasa a `next/font/local` y a componentes de servidor.

## Resolución

- Rutas estáticas: `/` (destacados reales), `/catalogo`, `/perfumes/<slug>` y `/relojes/<slug>` (`generateStaticParams` desde `CatalogSource`; con catálogo vacío se genera una ruta de relleno que responde 404, porque el export exige al menos una).
- Filtros en la URL (`?categoria=&q=&familia=&marca=&precio=&volumen=&orden=`): `lib/catalog/filters.ts` (puro, BigInt, búsqueda sin acentos) y la isla `catalog-browser.tsx` con `useSearchParams` en un `Suspense`; el `fallback` es el catálogo completo en HTML. `CatalogRoute` y la lógica de «100 ml sellado por defecto» desaparecen; el modal de producto se reemplaza por la ficha.
- Ficha: selector de formato como tarjetas (precio, precio por ml y estado de cada formato), foto con `srcSet`, `width`/`height` y `object-fit: contain` (las no cuadradas no se recortan), placeholder neutro sin foto, relacionados y migas de pan.
- Disponibilidad solo como estado (texto + ícono); «Consultar disponibilidad» se puede agregar y se confirma por WhatsApp (decisiones/WP-S02.md).
- Accesibilidad medida con Playwright en 390 y 1280 px sobre el catálogo real: 0 objetivos táctiles menores de 44 px, 0 contrastes bajo AA, textos mínimos de 12 px (salvo el lema del logo). Se corrigieron navegación, pie y tarjetas del prototipo.
- Pruebas: unitarias nuevas (filtros, búsqueda sin acentos, orden, rangos de precio, URL, destacados y relacionados). Sin catálogo generado el build sigue funcionando.
- Visto al verificar: la prefetch de `next/link` pide `__next.catalogo.__PAGE__.txt`, pero el export (probado en Windows) escribe `__next.catalogo/__PAGE__.txt` (404 en consola). Todos los `Link` del sitio llevan `prefetch={false}`; para S05/S06, confirmar en Linux/hosting si se puede volver a activar.
- Deuda a G01 (sin cambios): fuente `/fonts/...` absoluta y catálogo serializado al cliente (`catalogo.html` pesa ~440 KB por el fallback y los props); PR: [#175](https://github.com/josediaz33/joda/pull/175) (rama `feat/s02-paginas`).
- Corrección posterior (ensayo de cierre del bloque S, [#181](https://github.com/josediaz33/joda/pull/181)): las facetas (marca, familia, tamaño, precio) se calculan sobre lo que dejan los demás filtros y solo ofrecen opciones con resultados (`catalogFacets`; la elegida se conserva en 0); los filtros actualizan la URL con `history.replaceState` (sin petición RSC); el marco de la foto toma su fondo muestreado por el script (`image.background`); el texto del costo de envío no duplica el punto.

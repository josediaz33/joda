---
name: "JODA Parfums"
description: "Tienda de selección y formatos: claridad para descubrir, comparar y elegir."
colors:
  ink: "#19171c"
  bronze: "#8e7149"
  gold: "#c59d60"
  champagne: "#f6c381"
  porcelain: "#fbfaf7"
  stone: "#f0ede7"
  pine: "#153d31"
  pine-dark: "#0d2b22"
  mint: "#dce8dd"
  line: "#d6ccc0"
  muted: "#6b6058"
  on-dark: "#cfc4b8"
  accent-text: "#745837"
  surface-highlight: "#fffefa"
typography:
  display:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "clamp(2rem, 3.6vw, 3.5rem)"
    fontWeight: 750
    lineHeight: 1.08
    letterSpacing: "-0.04em"
  headline:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "clamp(1.5rem, 2.4vw, 2rem)"
    fontWeight: 750
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  title:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "15px"
    lineHeight: 1.6
  label:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "0.8125rem"
    fontWeight: 650
    lineHeight: 1.6
  button:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.6
  price:
    fontFamily: '"Manrope", system-ui, sans-serif'
    fontSize: "1.0625rem"
    fontWeight: 750
    lineHeight: 1.4
rounded:
  compact: "4px"
  control: "6px"
  search: "7px"
  section: "8px"
  card: "10px"
  media: "12px"
spacing:
  "1": "0.25rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "6": "1.5rem"
  "8": "2rem"
  "12": "3rem"
  "16": "4rem"
  page-gutter: "clamp(1rem, 4vw, 3rem)"
  section-space: "clamp(2.5rem, 4vw, 3.5rem)"
components:
  button-primary:
    backgroundColor: "{colors.pine}"
    textColor: "{colors.porcelain}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0.75rem 1.25rem"
  button-primary-hover:
    backgroundColor: "{colors.pine-dark}"
  button-primary-active:
    backgroundColor: "{colors.ink}"
  button-disabled:
    backgroundColor: "{colors.stone}"
    textColor: "{colors.muted}"
  button-gold:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0.75rem 1.25rem"
  button-gold-hover:
    backgroundColor: "{colors.champagne}"
  button-gold-active:
    backgroundColor: "{colors.bronze}"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.pine}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0.75rem 1.25rem"
  button-outline-hover:
    backgroundColor: "{colors.mint}"
  text-link:
    textColor: "{colors.pine}"
    typography: "{typography.label}"
    padding: "0.5rem 0"
  input-search:
    backgroundColor: "{colors.stone}"
    textColor: "{colors.ink}"
    rounded: "{rounded.search}"
    height: "48px"
  navigation-category:
    textColor: "{colors.muted}"
  navigation-category-selected:
    textColor: "{colors.pine}"
  filter-chip:
    backgroundColor: "{colors.mint}"
    textColor: "{colors.pine}"
    rounded: "{rounded.control}"
    padding: "0.25rem 0.75rem"
  card-media:
    backgroundColor: "{colors.stone}"
    rounded: "{rounded.card}"
  card-information:
    padding: "0.75rem 0.125rem 0"
  card-format:
    textColor: "{colors.muted}"
    rounded: "{rounded.compact}"
  card-format-selected:
    backgroundColor: "{colors.mint}"
    textColor: "{colors.pine}"
  card-format-unavailable:
    backgroundColor: "{colors.stone}"
    textColor: "{colors.muted}"
  card-add:
    backgroundColor: "{colors.surface-highlight}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    width: "100%"
  card-add-hover:
    backgroundColor: "{colors.pine}"
    textColor: "{colors.porcelain}"
  card-add-added:
    backgroundColor: "{colors.mint}"
    textColor: "{colors.pine}"
  detail-format:
    backgroundColor: "transparent"
    rounded: "{rounded.control}"
    padding: "0.6rem 0.8rem"
  detail-format-selected:
    backgroundColor: "{colors.pine}"
    textColor: "{colors.porcelain}"
  detail-format-unavailable:
    backgroundColor: "{colors.stone}"
    textColor: "{colors.muted}"
  quantity-control:
    rounded: "{rounded.control}"
  product-dialog:
    backgroundColor: "{colors.porcelain}"
    rounded: "{rounded.media}"
    width: "min(940px, calc(100% - 3rem))"
  bag-panel:
    backgroundColor: "{colors.porcelain}"
    padding: "2rem"
    width: "min(100%, 480px)"
---

# Design System: JODA Parfums

## Overview

**Creative North Star: "Tienda de selección y formatos"**

JODA presenta perfume y relojería con una estructura de compra reconocible: superficies claras tintadas, fotografía de producto, jerarquía sans compacta y controles visibles. La identidad combina carbón y oro derivados del logo con el verde bosque de la referencia comercial aportada por el usuario. La densidad permite comparar productos y formatos sin ocultar las acciones.

La elección de volumen es parte de la tarjeta y continúa en el detalle, el precio mostrado y el ordenamiento. La fotografía distingue familias; los espacios separan tareas, sin convertir el recorrido en una portada editorial. La corrección explícita del usuario sustituye la primera propuesta oscura con serif y grandes vacíos.

**Key Characteristics:**

- Manrope en titulares, contenido y controles.
- Porcelana y piedra para superficies; verde bosque para acciones y selección.
- Oro y carbón conservan el vínculo con el logo original.
- Formato, precio total y precio por mililitro juntos.
- Fotografía diferenciada, densidad comercial y estados visibles.

Este documento captura el código vigente al 16/09/2026. Fuentes normativas de implementación: `packages/ui/src/styles/tokens.css`, `src/app/globals.css` y `src/components`; contexto factual: `PRODUCT.md`. La estrategia específica de la portada permanece en `docs/storefront-v2-brief.md`. Las capturas V2 consultadas fueron `.impeccable/review/desktop.png`, `desktop-catalog.png` y `mobile.png`. La revisión independiente V2 emitió `fix`; sus cinco correcciones están presentes y fueron comprobadas en la tarea principal. El pase independiente de veredicto se interrumpió por límite de uso; el alcance y la sustitución se registran en `.impeccable/review/finish-verdict-v2.md`. Esto no constituye aprobación visual del usuario ni certificación de accesibilidad.

## Colors

La paleta es cálida y tintada: el bosque concentra la acción, los metales vinculan la marca y las superficies claras dejan leer el producto.

### Primary

- **Verde bosque** (`pine`): campaña, botones principales, enlaces de compra, categorías activas y texto de selección.
- **Bosque profundo** (`pine-dark`): hover del botón principal.
- **Menta suave** (`mint`): selección de volumen en tarjeta, filtros activos, confirmación de agregado y hover de controles secundarios.

### Secondary

- **Oro de marca** (`gold`): CTA sobre campaña, contadores y selección de texto.
- **Champán** (`champagne`): énfasis de titular sobre bosque, hover del CTA dorado y foco en la campaña.
- **Bronce** (`bronze`): bordes de campo y hover de formatos disponibles.
- **Bronce para texto** (`accent-text`): enlaces en hover, detalles y foco general sobre claro.

### Neutral

- **Carbón ciruela** (`ink`): texto principal, franja utilitaria y pie.
- **Porcelana** (`porcelain`): fondo de página, detalle, bolsa y texto sobre bosque.
- **Piedra cálida** (`stone`): búsqueda, módulos auxiliares, medios de producto y estados no disponibles.
- **Blanco cálido de superficie** (`surface-highlight`): cabecera, pie de categoría fotográfica y botón de agregado en reposo; valor recurrente extraído de estilos globales.
- **Línea arena** (`line`): divisores y bordes de controles.
- **Texto tierra** (`muted`): descripciones, unidades y metadatos.
- **Texto sobre carbón** (`on-dark`): información secundaria del pie y franja superior.

**The Identidad verificable Rule.** Oro, champán, bronce y carbón provienen del muestreo del logo; bosque y menta provienen de la nueva dirección comercial. No atribuir el verde al logo ni una fuente exacta a su raster.

**The Oro legible Rule.** Sobre las superficies claras, usar carbón, bosque o bronce para texto; reservar el oro para fondos, acentos y contextos oscuros como los implementados.

Los tokens declarados pero sin papel recurrente en estos componentes, como éxito, error y superficie oscura elevada, no crean nuevos patrones documentados. No se documenta un sistema de validación de formularios que todavía no existe. Las rampas del sidecar son muestras tonales sintetizadas para el panel, no nuevos tokens de producción.

## Typography

**Display Font:** Manrope, con system-ui y sans-serif de respaldo.  
**Body Font:** Manrope, con la misma pila.  
**Character:** sans de proporciones abiertas, titulares densos y lectura directa. El peso diferencia las tareas; no se introduce una serif editorial.

La fuente variable se autoaloja en `public/fonts/manrope-latin.woff2`, con rango declarado de pesos 200–800 y `font-display: swap`. La representación tipográfica de JODA en la cabecera es una adaptación de interfaz; no identifica la tipografía del archivo de logo.

### Hierarchy

- **Display:** titular de campaña; usa la escala fluida del frontmatter y dos líneas de mensaje. En ≤1000 px pasa a 2.5rem; en ≤700 px a `clamp(1.875rem, 6.6vw, 2.75rem)`; en ≤380 px a 1.75rem.
- **Headline:** títulos de sección. En móvil, el encabezado de sección observado baja a 1.375rem.
- **Title:** nombre del producto en tarjeta. En móvil usa 0.875rem, conservando el peso; el control del nombre mantiene área de interacción.
- **Body:** base real de página de 15px; párrafos limitados a 65ch. La descripción de campaña se limita a 39ch.
- **Label:** acciones y metadatos compactos; las variantes específicas usan tamaños de 0.6875rem a 0.875rem según jerarquía.
- **Price:** importe principal destacado; precio por mililitro debajo en 0.6875rem. En móvil son 0.9375rem y 0.625rem. El detalle usa 1.5rem para el importe.
- **Cifras:** precios y cantidades emplean números tabulares para estabilizar comparaciones. PYG se presenta mediante el formateador compartido, no concatenando precios en componentes.

**The Comparación primero Rule.** Nombre, formato elegido, importe y precio/ml deben poder leerse como una misma decisión. La información auxiliar no debe competir con el importe principal.

## Layout

El contenedor general tiene ancho máximo de 1320px, centrado, con margen interior fluido y separación vertical de sección definidos en el frontmatter. La base espacial procede de pasos de un cuarto de rem; las composiciones combinan esos pasos con ajustes locales documentados por el código. El pie limita sus filas internas a 1224px.

- **Catálogo:** cuatro columnas iguales por encima de 700px, con separación de 1.25rem; en ≤1000px la separación es 1rem. En ≤700px son dos columnas, con 1.5rem entre filas y 0.75rem entre columnas.
- **Categorías fotográficas:** cuatro columnas en escritorio y dos en móvil. No extender esa cuadrícula a formularios o paneles que tienen otra función.
- **Tarjeta:** fotografía cuadrada; información debajo, selector de volumen, precio y agregado a ancho completo. Los formatos (decants de 3, 5 y 10 ml y el frasco) van en una fila que envuelve cuando no entra.
- **Cabecera:** búsqueda visible de hasta 580px; en ≤700px pasa a una segunda fila completa. Menú, favoritos y bolsa disponen de áreas mínimas de 44×44px. La navegación horizontal permanece accesible; el menú móvil amplía sus enlaces a 48px de alto.
- **Campaña actual:** el hero es la imagen a todo el ancho del contenido (`object-fit: cover`) con el texto HTML encima, a la izquierda; no hay columnas separadas para texto y foto. Radio de medios y altura mínima `clamp(23rem, 41.6vw - 2rem, 32rem)`, la proporción de la foto (1536 × 640). En ≤1000px quedan la línea superior, el título y el botón principal. En ≤700px la foto es 4:5, el texto va sobre su zona libre (abajo; en decants, arriba) y se ocultan las flechas.
- **Detalle:** dos columnas 45%/55%, ancho limitado y altura máxima de 90dvh con desplazamiento propio. En ≤700px se apila, usa `calc(100% - 2rem)` de ancho y fotografía de 210px con `object-fit: contain`.
- **Bolsa:** panel lateral derecho de ancho limitado, altura de ventana y desplazamiento vertical. El padding se reduce a 1.5rem en móvil.
- **Filtros y orden:** filtros a un clic, ver «Catalog filters». El orden es un selector nativo junto a la cantidad de productos; en móvil las categorías ocupan la primera fila.

**Escala de 8 puntos (WP-S19).** En todo lo nuevo o modificado, espaciados y tamaños salen de 8, 16, 24, 32, 40, 48, 64 u 80px; 4px solo para ajustes internos (halos, separaciones dentro de un control). Lo existente no se reescribe por este motivo.

**Entre secciones** hay un solo espacio, `section-space`: el de arriba de la siguiente. Una `.section` seguida de otra no lleva relleno inferior, así que ninguna unión queda pegada ni doble, también cuando la campaña vencida se oculta.

Soporte objetivo desde 360px, conforme a PRODUCT.md. Los puntos de adaptación observados son 1000px, 700px y 380px; no sustituirlos por un sistema de breakpoints genérico sin revisar las composiciones.

## Elevation & Depth

Las superficies están planas en reposo. La jerarquía procede de fotografía, cambios tonales, bordes finos y espacio. No hay elevación de tarjeta ni transformaciones de producto al pasar el cursor. El relieve se reserva para capas superpuestas.

### Shadow Vocabulary

- **Panel lateral:** `-12px 0 48px #19171c26`, sombra difusa de la bolsa sobre la página.
- **Menú móvil:** `0 12px 24px #19171c1c`, separa el menú desplegado de su contenido.
- **Fondo modal:** velo `#19171ca6`; bolsa y detalle conservan porcelana como superficie. La capa del velo usa z-index 30, detalle 35 y bolsa 40.

**The Capas con propósito Rule.** Reservar sombras para paneles que se superponen; mantener planas las tarjetas de catálogo y los módulos informativos.

Las transiciones de color, fondo y borde duran 160ms; el resto del movimiento está en «Live search and motion». La bolsa entra desde la derecha durante 360ms con `cubic-bezier(0.16, 1, 0.3, 1)`. No añadir animaciones de entrada a todas las tarjetas. Con `prefers-reduced-motion: reduce`, el código elimina transiciones y animaciones y mantiene desplazamiento inmediato; la página ya usa scroll automático por defecto.

## Shapes

Controles levemente redondeados; medios y contenedores amplios reciben más radio. Las medidas normativas están en el frontmatter: formato compacto, control, búsqueda, sección, tarjeta y medio corresponden a usos distintos, no a una escala decorativa libre.

Los medios de producto usan radio de tarjeta en escritorio y de sección en móvil. Campaña y detalle usan radio de medio, reducido a tarjeta en móvil. Los controles de cantidad comparten radio de control; favoritos y contadores son circulares. Las líneas son de 1px salvo el indicador activo de navegación y el foco. Los botones evitan forma de píldora.

La imagen original del logo se conserva; el monograma se encuadra mediante recorte CSS. No redibujar el símbolo ni presentar ese recorte como un nuevo archivo de identidad.

## Components

### Buttons

Controles compactos, firmes y con etiqueta explícita.

- **Principal:** bosque con texto porcelana, borde del mismo color, radio de control, altura mínima de 48px. Hover en bosque profundo y active en carbón.
- **Dorado:** oro con texto carbón para acción de campaña; hover en champán y active en bronce.
- **Contorno:** fondo transparente y texto/borde bosque; hover menta. Hereda la estructura del principal.
- **Enlace de acción:** subrayado fino, separación de 5px y área mínima de 44px; hover bronce para texto.
- **Deshabilitado principal:** piedra, texto tierra y línea arena. La bolsa lo usa para “Compra no habilitada”; no sugiere un checkout funcional.
- **Icono:** área mínima de 44×44px, fondo transparente y hover piedra.
- **Foco:** contorno de 2px en bronce para texto, separado 4px del control. Sobre campaña cambia a champán; sobre pie, a oro.

### Chips and format controls

La selección es visible y conserva semántica nativa.

- **Filtro activo:** menta con texto bosque, radio de control e icono de quitar; altura mínima de 48px en táctil (≤1000px o puntero grueso) y 40px en escritorio. «Limpiar todo» quita la búsqueda y los filtros, no la categoría.
- **Volumen de tarjeta:** radios nativos dentro de etiquetas, altura mínima de 44px. Disponible: borde arena y texto tierra; hover cambia el borde a bronce. Seleccionado: menta, texto y borde bosque, peso 750. Foco visible en la etiqueta con separación de 3px. No disponible: piedra, texto tachado y radio deshabilitado.
- **Volumen de detalle:** mínimo 48px, borde bronce y radio de control. Seleccionado: bosque, porcelana y check. Hover de opción disponible no seleccionada: menta. No disponible: piedra, texto tierra, rótulo “Agotado”, radio deshabilitado y cursor no permitido. Foco separado 4px.
- **Continuidad:** `Catalog` mantiene una variante por producto; `PerfumeCard` y `VariantSelector` reciben ese mismo estado. Abrir/cerrar detalle conserva la elección. “Menor precio” y “Mayor precio” comparan el importe de esa variante; reordenar no reinicia el formato. La bolsa incorpora el id, etiqueta e importe de la variante seleccionada.

### Cards / Containers

La tarjeta deja que fotografía y decisión compartan la misma columna.

- **Perfume:** nombre y familia; etiqueta “Sellado + decant” o “Decant”; formatos, importe, precio/ml y agregado directo. La imagen y el nombre abren el detalle.
- **Reloj:** conserva estructura y altura comercial, pero muestra movimiento, diámetro, especificaciones e importe por unidad. No simular volúmenes ni precio/ml para relojería.
- **Favorito:** corazón de 44px; `aria-pressed` y nombre accesible describen guardar/quitar. Seleccionado se rellena y toma bosque; hover menta. En móvil el fondo del control es transparente.
- **Agregado:** el botón completo tiene mínimo 44px, borde arena y fondo blanco cálido. Hover bosque con porcelana; confirmación menta, icono check y texto “Agregado”. En perfume, cambiar formato reinicia esa confirmación.
- **Categoría fotográfica:** medio recortado y descriptor claro; al hover la base pasa a menta. Son accesos de navegación, no tarjetas de producto con precio.

### Inputs / Fields

Búsqueda visible y controles comprensibles.

- **Búsqueda:** campo sobre piedra, borde transparente en reposo. El foco se dibuja en el contenedor, con su mismo radio: borde bronce y un halo suave de 4px; el `<input>` no lleva contorno propio. El botón de buscar conserva su foco. Icono y acción de búsqueda acompañan una etiqueta accesible.
- **Móvil:** búsqueda de 44px de alto, texto de entrada de 16px y placeholder de 0.75rem. No usar el tamaño pequeño del placeholder para el texto que escribe la persona.
- **Selectores:** ordenamiento nativo de 44px con flecha decorativa. «Buscar marca»: borde bronce y porcelana, 40px en la columna y 48px (texto de 16px) en el panel móvil.
- **Sin resultados:** explica la ausencia y ofrece ver todos los productos o quitar el filtro activo. Los términos de búsqueda incluyen producto, familia, categoría y formato.
- **Validación:** el patrón de campo con error es el del pedido (ver «Checkout»): borde de error, mensaje con ícono bajo el campo y `aria-describedby`.

### Navigation

La cabecera mantiene marca, búsqueda, categorías, favoritos y bolsa. Los iconos conservan nombre accesible al ocultar sus etiquetas en anchos intermedios. Los contadores usan oro y carbón.

En el catálogo, la categoría seleccionada combina color bosque, peso 750, borde inferior de 2px y `aria-current="page"`; el hover cambia el texto a bosque. Los enlaces de cabecera usan bronce para texto en hover. El menú móvil comunica `aria-expanded`, se cierra al navegar y devuelve el foco al disparador al pulsar Escape desde el menú. Conservar el enlace de salto al contenido.

### Detail and bag

Detalle y bolsa usan Radix Dialog, título y descripción accesibles, cierre por icono y devolución del foco al disparador. El detalle presenta las mismas variantes que la tarjeta; el importe anuncia cambios con `aria-live="polite"`.

La bolsa muestra nombre, formato, cantidad e importe de línea. Los controles de cantidad son 44×44px, con rango demostrativo de 1 a 9; el extremo deshabilitado reduce opacidad. Agregados de la misma variante se acumulan por id. Un estado accesible anuncia el agregado. Los precios y el subtotal se calculan con strings PYG y BigInt mediante el módulo compartido.

Estas interacciones son de demostración en memoria. La interfaz mantiene avisos de producto/precio ilustrativo en catálogo, detalle y bolsa, y no presenta compra o reserva real como disponible.

## Catalog filters (WP-S20)

Cada opción es un botón con su cantidad (`aria-pressed`): un clic aplica y otro quita. La cantidad es la de productos que se ven al aplicarla con los demás filtros; lo que daría cero no se ofrece. Orden: Género, Tipo, Tamaño, Precio, Familia olfativa y Marca (las 8 con más productos, «Ver más» y un campo para buscar). En Relojes quedan solo Precio y Marca.

- **Opción:** borde arena, radio de control, cantidad en texto tierra. Elegida: menta, texto y borde bosque de 2px (sin cambiar el peso, para que la fila no se reacomode). Alto 40px en la columna y 48px en móvil; relleno 16px (8px en las opciones en fila de la columna).
- **Escritorio (>1000px):** columna de 240px a la izquierda, a 32px de la grilla, fija a 16px del borde y con desplazamiento propio. Sin botón ni desplegables. Grilla de cuatro columnas desde 1200px y tres debajo.
- **Móvil y tableta (≤1000px):** fila deslizable (Más filtros, Masculino, Femenino, Unisex, Árabe, Diseñador, Nicho, 3, 5 y 10 ml) que se fija al llegar arriba, por debajo de la cabecera y del menú. «Más filtros» abre un panel inferior (diálogo, 85dvh, radio de medio) con los mismos grupos y «Ver N productos».
- **Foco:** si el control usado desaparece, el foco pasa a la etiqueta siguiente, al título de su grupo o a la cantidad de productos; nunca queda en el documento. El buscador de marca se reinicia al cambiar de categoría.
- **Estabilidad:** al filtrar desde abajo se vuelve al comienzo de la lista; el catálogo no usa anclaje de desplazamiento, para que las etiquetas nuevas no muevan la página.
- **Sin JavaScript:** la columna y la fila no se muestran (`scripting: none`).

## Home page (WP-S11)

La maqueta `joda-images/03-maqueta` define qué secciones tiene el inicio, en qué orden y con qué textos e imágenes; el diseño es el de este documento y los componentes ya existentes (decisión de José). Textos, imágenes y fechas viven en `src/config/home.ts`.

- **Slider:** la foto ocupa todo el hero y el texto HTML va encima, sin caja ni panel de color (un degradado suave cuando la foto es oscura; texto oscuro en la de decants). Avanza cada 4,5 s, sin botón de pausa (pedido de José, WP-S19); se frena con el mouse encima, con foco de teclado o mientras se toca, y no avanza con `prefers-reduced-motion`. En celular la foto es 4:5 y el texto va sobre su zona libre.
- **Secciones:** reusan franja, galería de categorías, tarjeta de producto, banner de decants y preguntas; las variantes están al final de `globals.css`.
- **«Elegí tu estilo»:** cinco portadas 4:5 con el título en vertical (de abajo hacia arriba, mayúsculas, porcelana) sobre el costado izquierdo y un degradado lateral carbón para leerlo. Sin texto ni flecha debajo. 24px en escritorio y 16px en celular.
- **«Los más vendidos» › Perfumes:** solo sellados y testers, ordenados por esas ventas.
- **Vigencias:** lo vencido del HTML estático lo oculta un script que Next pone en `<head>` al renderizar en el servidor (`ScheduleGuard`); React no lleva ningún `<script>`.
- **Filas de productos:** una sola línea (flechas en escritorio, deslizar en móvil), con `scroll-snap`. En móvil hay una barra fija de WhatsApp.

## Live search and motion (WP-S13)

Decisión de José: la tienda suma un buscador en vivo y movimiento, sin cambiar tamaños, colores ni disposición.

**Librerías permitidas:** Embla para carruseles, MiniSearch para la búsqueda y Motion con `LazyMotion`. Primero CSS y View Transitions. Se usan MiniSearch (diferido, al enfocar) y Embla (solo el slider, después de pintar); las filas siguen con `scroll-snap` y Motion no hizo falta.

- **Buscador:** combobox accesible (flechas, Enter, Escape, Tab). Al enfocar, los más pedidos y accesos; al escribir, hasta 8 productos con foto, marca, nombre y precio vigente. Tolera tildes y errores de tipeo. Lo escrito no sale del navegador ni se guarda. Panel: porcelana, borde arena, radio de tarjeta y la sombra del menú móvil; opción activa en menta. En ≤700px es a pantalla completa, un diálogo que solo se cierra con «Cancelar», Escape, «atrás» (sin salir de la página) o al elegir un resultado.
- **Slider:** vuelta sin rebobinar y arrastre con el mouse.
- **Formato:** el precio entra de abajo en 220ms. Ningún producto tiene hoy más de una foto, así que la foto no cambia.
- **Agregado y bolsa:** el check aparece con un rebote corto y el contador pulsa al sumar.
- **Secciones del inicio:** las que todavía no se ven aparecen al llegar (480ms, una vez). Es pedido de José y es la única aparición: las tarjetas no animan entrada.
- **Tarjeta → ficha:** la foto viaja hasta su lugar (View Transitions, 320ms); sin soporte, cambia de página como siempre.

Todo se apaga con `prefers-reduced-motion`.

## Product covers

Portada de perfume (WP-S10): lienzo blanco de 1080×1080, frasco real a la izquierda y los tres decants JODA (10, 5 y 3 ml) a la derecha, apoyados en la misma línea base. Un sellado o tester sin decants no usa ese molde: un sellado lleva su foto o el frasco solo, centrado; un tester, el frasco junto a su caja tester real (misma versión y concentración), nunca la caja comercial. Nunca frascos generados con IA. Los relojes conservan su foto.

«Perfumes» (catálogo y más vendidos) muestra el frasco solo, sin fondo ni caja y centrado en el mismo molde (WP-S19), también para sellados y testers cuya foto de siempre trae la caja; la ficha, el buscador y «Todos» conservan esa foto. Sin original del frasco solo, un sellado o tester sigue con su foto y quien vende decants lleva el marcador «JODA», nunca la portada con decants.

## Checkout (WP-S21)

`/pedido` tiene tres pasos (Entrega, Pago, Revisar y enviar) con los mismos colores, tipografía y radios del resto. **Escala de 8 puntos:** separaciones y medidas en 8, 16, 24, 32, 40, 48, 64 u 80px; 4 solo para ajustes internos.

- **Progreso:** tres tramos con barra de 4px (línea arena; bosque en el actual y los hechos), número en círculo de 24px (check en los hechos) y nombre del paso.
- **Tarjetas de opción:** radio nativo dentro de la tarjeta, ícono de 24px, título y una línea de explicación; 80px de alto mínimo. Seleccionada: menta con borde bosque. Las zonas son tarjetas compactas de 48px (hasta 4; con más, una lista).
- **Resumen:** miniatura de 64px por producto. En ≥960px es una columna fija de 384px; debajo se pliega y deja el total a la vista.
- **Acciones:** en ≤700px van en una barra fija abajo (total, botón principal de 48px y «Volver» como ícono), y `scroll-padding-bottom` evita que tape el campo con foco.
- **Pasos e historial:** «atrás» del navegador vuelve al paso anterior; al cambiar de paso el foco va a su título. En el navegador no se guarda ningún dato personal.

## Do's and Don'ts

### Do:

- **Do** conservar Manrope y jerarquías compactas en todos los componentes.
- **Do** mostrar el formato vigente junto con precio y precio/ml, y reutilizar esa elección en tarjeta, detalle, ordenamiento y bolsa.
- **Do** mantener cuatro productos por fila en escritorio y dos en móvil.
- **Do** conservar áreas táctiles de al menos 44×44px en iconos y controles móviles, foco visible y movimiento reducido.
- **Do** usar fotografías distintas para categorías y productos, con recortes que mantengan reconocible el artículo.
- **Do** mantener visibles los avisos de demostración junto a los productos y al intento de compra.

### Don't:

- **Don't** volver a la portada editorial oscura con serif y grandes vacíos rechazada por el usuario.
- **Don't** atribuir el verde bosque al logo ni identificar su tipografía exacta a partir del PNG.
- **Don't** ocultar el precio/ml detrás del detalle ni ordenar perfumes con un precio diferente del visible.
- **Don't** comunicar selección o agregado solo con una variación sutil de color; conservar peso, borde, check, etiqueta o semántica según el control.
- **Don't** convertir cada tarjeta en una superficie elevada o introducir efectos decorativos ajenos al sistema.
- **Don't** inventar promociones, reseñas, garantías, cantidades de stock o condiciones comerciales.

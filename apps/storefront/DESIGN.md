---
name: "JODA Parfums"
description: "Tienda de selección y formatos: claridad para descubrir, comparar y elegir."
colors:
  page: "#ffffff"
  surface: "#f5f5f5"
  line: "#e6e6e6"
  line-strong: "#8b8b93"
  ink: "#18181b"
  muted: "#5f5f66"
  on-dark: "#d4d4d8"
  success-on-dark: "#7fd6a6"
  pine: "#153d31"
  pine-dark: "#0d2b22"
  pine-soft: "#e7f1ea"
  gold: "#c59d60"
  champagne: "#f6c381"
  orange: "#ff8a1f"
  sale: "#b4151c"
  sale-strong: "#8f1a15"
  sale-soft: "#fdecea"
  success: "#17693f"
  success-soft: "#e8f5ee"
  warning: "#8a4b00"
  warning-soft: "#fff2dc"
  error: "#a8201a"
  error-strong: "#7d1813"
  error-soft: "#fdecea"
  info: "#1b5793"
  info-soft: "#e9f1fb"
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
icons:
  library: "lucide (importado por nombre)"
  strokeWidth: 1.75
  sizes: "16px junto a texto chico, 20px en botones y avisos, 24px en el encabezado"
components:
  button-primary:
    backgroundColor: "{colors.pine}"
    textColor: "{colors.page}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0.75rem 1.25rem"
  button-primary-hover:
    backgroundColor: "{colors.pine-dark}"
  button-primary-active:
    backgroundColor: "{colors.ink}"
  button-disabled:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
  button-light:
    backgroundColor: "{colors.page}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
  button-light-hover:
    backgroundColor: "{colors.surface}"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.pine}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "0.75rem 1.25rem"
  button-outline-hover:
    backgroundColor: "{colors.pine-soft}"
  button-danger:
    backgroundColor: "{colors.error}"
    textColor: "{colors.page}"
    rounded: "{rounded.control}"
  text-link:
    textColor: "{colors.pine}"
    typography: "{typography.label}"
    padding: "0.5rem 0"
  input-search:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.search}"
    height: "48px"
  navigation-category:
    textColor: "{colors.muted}"
  navigation-category-selected:
    textColor: "{colors.pine}"
  filter-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "999px"
    padding: "0.25rem 0.75rem"
  notice:
    rounded: "{rounded.section}"
    padding: "1rem"
  card-media:
    backgroundColor: "{colors.page}"
    rounded: "{rounded.card}"
  card-information:
    padding: "0.75rem 0.125rem 0"
  card-format:
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
  card-format-selected:
    backgroundColor: "{colors.pine-soft}"
    textColor: "{colors.pine}"
  card-format-unavailable:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
  card-add:
    backgroundColor: "{colors.pine}"
    textColor: "{colors.page}"
    rounded: "{rounded.control}"
    width: "100%"
  card-add-hover:
    backgroundColor: "{colors.pine-dark}"
  card-add-added:
    backgroundColor: "{colors.pine-soft}"
    textColor: "{colors.pine}"
  detail-format:
    backgroundColor: "{colors.page}"
    rounded: "{rounded.section}"
    padding: "0.75rem 0.875rem"
  detail-format-selected:
    backgroundColor: "{colors.pine-soft}"
    textColor: "{colors.ink}"
  quantity-control:
    rounded: "{rounded.control}"
  bag-panel:
    backgroundColor: "{colors.page}"
    padding: "2rem"
    width: "min(100%, 480px)"
---

# Design System: JODA Parfums

## Overview

**Creative North Star: "Tienda de selección y formatos"**

JODA presenta perfume y relojería con una estructura de compra reconocible: fondo blanco, grises neutros, fotografía de producto, jerarquía sans compacta y controles visibles. La identidad combina el verde bosque de la acción con el dorado del logo, usado solo como detalle. La densidad permite comparar productos y formatos sin ocultar las acciones.

La elección de volumen es parte de la tarjeta y continúa en la ficha, el precio mostrado y el ordenamiento. La fotografía distingue familias; los espacios separan tareas, sin convertir el recorrido en una portada editorial. La corrección explícita del usuario sustituye la primera propuesta oscura con serif y grandes vacíos.

**Key Characteristics:**

- Manrope en titulares, contenido y controles.
- Blanco y grises neutros para superficies (nada de crema ni beige); verde bosque para acciones y selección.
- Color de acento con un solo significado: dorado (detalle), champagne (banner), naranja (más vendidos), rojo (precio rebajado).
- Formato, precio total y precio por mililitro juntos.
- Todo tiene que verse bien con campaña y sin campaña.

Fuentes normativas: `packages/ui/src/styles/storefront-tokens.css` (solo la tienda; el admin usa `tokens.css`), `src/app/globals.css` y `src/components`; contexto factual: `PRODUCT.md`; diseño aprobado: `joda-images/03-maqueta/MEJORAS-UI.md` (30/12/2026). `src/app/design-tokens.test.ts` comprueba el contraste AA y que no vuelvan los colores anteriores.

El diseño aprobado está completo en el código (WP-S24 a S30); no quedan piezas pendientes. No se implementan la página «Propuestas» ni la tarjeta que se eleva (descartadas por José).

## Colors

### Neutral

- **Fondo** (`page`): página, bolsa, fichas y texto sobre bosque.
- **Superficie** (`surface`): bloques, búsqueda, módulos auxiliares, medios sin foto y estados no disponibles.
- **Línea** (`line`): divisores y bordes de tarjetas, formatos y opciones con texto.
- **Borde de campo** (`line-strong`): el borde de un campo es lo único que lo delimita, así que llega a 3:1 (WCAG 1.4.11).
- **Texto** (`ink`): títulos y cuerpo; franja utilitaria y pie.
- **Texto suave** (`muted`): marcas, unidades y datos secundarios.
- **Texto sobre oscuro** (`on-dark`): pie y franja superior.

### Acción

- **Verde bosque** (`pine`): botones principales, enlaces de compra, categoría activa, foco y texto de selección.
- **Bosque profundo** (`pine-dark`): hover del botón principal y fondo del banner de ofertas.
- **Bosque suave** (`pine-soft`): fondo de lo elegido (formato, filtro, opción de pago), agregado confirmado y hover de controles secundarios.

### Acentos

- **Dorado** (`gold`): solo detalles (selección de texto, barra de carga). **Nunca** como texto sobre blanco ni como fondo de botón.
- **Champagne** (`champagne`): énfasis del titular sobre un banner oscuro.
- **Naranja** (`orange`): solo los puestos de «Los más vendidos», con texto oscuro.
- **Rojo de oferta** (`sale`): solo precios rebajados (precio y etiqueta `-N%`); el precio anterior va tachado en gris. El «Ahorrás» va en `sale-strong` sobre `sale-soft`.

### Estados

Los avisos usan su texto sobre su fondo: éxito (`success` / `success-soft`), atención (`warning` / `warning-soft`), error (`error` / `error-soft`) e información (`info` / `info-soft`), todos de 6:1 o más. El color nunca es la única señal: siempre van con ícono y texto. El rojo en botones es solo para borrar.

## Iconography

Lucide, importado por nombre. Un solo trazo, 1,75 (lo fija `.lucide` en `globals.css`), y tres tamaños: 16px junto a texto chico, 20px en botones y avisos, 24px en el encabezado y los paneles. Todo botón de solo ícono tiene nombre accesible; el ícono junto a un texto lleva `aria-hidden`.

Correspondencia: buscar `search`, bolsa `shopping-bag`, favoritos `heart`, menú `menu`, cerrar `x`, filtros `sliders-horizontal`, desplegar `chevron-down`, anterior y siguiente `chevron-left` y `chevron-right`, sumar y restar `plus` y `minus`, quitar `trash-2`, elegido `check`, WhatsApp `message-circle`, envío `truck`, retiro `store`, ubicación `map-pin`, efectivo `banknote`, transferencia `landmark`, original `package-check`, decants `droplets`, relojes `watch`, combos `gift`, oferta `tag`, más vendido `flame`, tiempo `clock`, éxito `circle-check`, atención `triangle-alert`, error `circle-x`, información `info`.

## Typography

**Display y cuerpo:** Manrope, con system-ui y sans-serif de respaldo, autoalojada en `public/fonts/manrope-latin.woff2` (pesos 200–800, `font-display: swap`). El peso diferencia las tareas; no se introduce una serif editorial.

### Hierarchy

- **Display:** titular de campaña; escala fluida y dos líneas de mensaje. En ≤1000 px pasa a 2.5rem; en ≤700 px a `clamp(1.875rem, 6.6vw, 2.75rem)`; en ≤380 px a 1.75rem.
- **Headline:** títulos de sección. En móvil baja a 1.375rem.
- **Title:** nombre del producto en tarjeta (0.875rem en móvil).
- **Body:** base de 15px; párrafos hasta 65ch.
- **Label:** acciones y metadatos compactos, de 0.6875rem a 0.875rem.
- **Price:** importe destacado, con el precio por mililitro debajo. La ficha usa 1.75rem para el importe.
- **Cifras:** números tabulares en precios y cantidades. PYG sale del formateador compartido.

**The Comparación primero Rule.** Nombre, formato elegido, importe y precio/ml se leen como una misma decisión.

## Layout

Contenedor de 1320px como máximo, con margen interior fluido y separación de sección definidos en el frontmatter. El pie limita sus filas internas a 1224px.

- **Catálogo:** cuatro columnas desde 1200px y tres por debajo, hasta 700px, separadas 16px. En ≤700px, dos columnas con 12px entre filas y 8px entre columnas.
- **Categorías fotográficas:** tres en escritorio y una en móvil («Conocé todos nuestros productos»), con borde `line`.
- **Tarjeta:** fotografía cuadrada; información debajo, selector de volumen, precio y agregado a ancho completo.
- **Cabecera (WP-S26):** ver «Header».
- **Campaña:** banner a todo el ancho, sin esquinas, con el texto HTML encima y alineado al contenido; altura mínima `clamp(30rem, 44.4vw, 46rem)`. En ≤1000px quedan la línea superior, el título y el botón, y la foto va bajo el encabezado. En ≤700px la foto es 4:5.
- **Sin campaña:** el slider empieza por decants, no hay enlace ni sección de ofertas (salvo el aviso de «Offers» a quien llega a `#ofertas`) y todos los precios son los de catálogo; nada deja un hueco.
- **Ficha:** dos columnas iguales; en ≤760px se apila con la foto 5:4.
- **Bolsa:** panel lateral derecho, altura de ventana; padding 1.5rem en móvil.

**Escala de 8 puntos.** En todo lo nuevo o modificado, espaciados y tamaños salen de 8, 16, 24, 32, 40, 48, 64 u 80px; 4px solo para ajustes internos.

**Entre secciones** hay un solo espacio, `section-space`: el de arriba de la siguiente.

Soporte desde 360px. Puntos de adaptación: 1000px, 700px y 380px.

## Elevation & Depth

Superficies planas en reposo: la jerarquía sale de la fotografía, los bordes `line` y el espacio. Sin elevación de tarjeta al pasar el cursor (descartado por José). El relieve se reserva para capas superpuestas.

- **Panel lateral:** `-12px 0 48px #18181b26`.
- **Menú móvil y panel del buscador:** `0 12px 24px #18181b1c`.
- **Fondo modal:** velo `#18181ba6`.

Las transiciones de color, fondo y borde duran 160ms; el resto del movimiento está en «Live search and motion». La bolsa entra desde la derecha en 360ms con `cubic-bezier(0.16, 1, 0.3, 1)`. Con `prefers-reduced-motion: reduce` no hay transiciones ni animaciones.

## Shapes

Controles levemente redondeados; medios y contenedores amplios, más radio. Líneas de 1px salvo el indicador activo de navegación y el foco. Los botones no tienen forma de píldora, salvo las etiquetas de filtro, que son la excepción; favoritos y contadores son circulares.

La imagen original del logo se conserva; el monograma se encuadra con recorte CSS. No redibujar el símbolo.

## Components

### Buttons

- **Principal:** bosque con texto blanco, altura mínima de 48px. Hover en bosque profundo y active en carbón. Es la acción sobre fondos claros, incluido el cierre por WhatsApp y el slide de decants.
- **Claro** (`button-light`): blanco con texto oscuro, para ir sobre una foto oscura o de color (banners). No hay botón dorado.
- **Contorno:** transparente con texto y borde bosque; hover bosque suave.
- **Borrar** (`button-danger`): rojo con texto blanco y `trash-2`; hover `error-strong`. Es el único uso del rojo en botones.
- **Enlace de acción:** subrayado fino, área mínima de 44px; hover bosque profundo.
- **Deshabilitado:** superficie, texto suave y línea.
- **Icono:** área mínima de 44×44px, fondo transparente y hover superficie.
- **Foco:** 2px bosque, separado 4px. Sobre un banner, champagne; sobre el pie, blanco.

### Notices and field errors

- **Aviso** (`components/notice.tsx`): tonos `success`, `warning`, `error` e `info`, con ícono de 20px (`circle-check`, `triangle-alert`, `circle-x`, `info`), título opcional en el color del tono, texto `ink` y, si hace falta, una acción. `role="alert"` para lo urgente y `status` para el resto.
- **Error de campo:** borde de 2px `error`, mensaje en negrita con `circle-alert` debajo y `aria-describedby`.

### Chips and format controls

- **Filtro activo (WP-S29):** pastilla `surface` con borde `line`, texto carbón e icono de quitar; 44px en táctil y 40px en escritorio.
- **Acceso rápido (celular):** pastilla de 44px; elegido en bosque suave con texto y borde bosque. «Filtros (n)» va en carbón.
- **Volumen de tarjeta:** radios nativos dentro de etiquetas, 44px. Borde `line`; elegido en bosque suave con borde bosque y peso 750.
- **Volumen de ficha (WP-S27):** recuadros de radio 10px con formato, precio, anterior, precio por ml y, si no es «Disponible», el estado; las filas alineadas con `subgrid`. La marca del elegido (bosque suave, borde de 2px) se desliza en 280ms. Cuatro por fila; en columna angosta tres, o dos si son cuatro o si la columna baja de 328px. Ningún precio se parte. Entre filas, 16px (la etiqueta sobresale 12px). La leyenda va en gris. La oferta lleva `-N%` en rojo en la esquina y el precio en rojo.
- **Foto de la ficha:** marco con borde `line`, radio de 12px y 16px de aire (8px en celular).
- **Estado en la ficha:** siempre bajo el precio grande, también «Disponible».
- **Continuidad:** la tarjeta y la ficha comparten la variante elegida; ordenar no reinicia el formato.

### Cards / Containers

- **Tarjeta (WP-S25):** borde `line`, radio de 10px y padding de 16px (8px en ≤700px). Foto, marca, nombre (dos líneas reservadas), tamaño, precio y agregar. Sin elevación al pasar el cursor.
- **Alineación entre tarjetas (regla de José, 30/12/2026):** en una misma fila, cada dato empieza a la misma altura: foto, marca o lista del combo, nombre, tamaño, precio, detalle, «Por separado», ahorro, disponibilidad y botón. Las tarjetas comparten las pistas de la fila con CSS `subgrid` (diez pistas); lo que a una le falta deja su hueco y lo que le ocupa más empuja a todas. Un dato nuevo en la tarjeta va en su pista, nunca suelto. Lo verifica `e2e/storefront/alineacion.spec.ts`. Vale para cualquier fila o grilla de la tienda: componentes vecinos, alineados.
- **Perfume:** el precio por ml va debajo del precio («Gs. … por ml»). La familia queda en la ficha.
- **Reloj:** marca, modelo y precio (decisión del 30/12/2026, `frontend-spec.md` §8.3).
- **Tamaños:** con varios formatos, selector (44px) que cambia precio y precio por ml; con uno solo, un chip sin selección con tamaño y formato («100 ml, sellado»).
- **Etiqueta:** una sola sobre la foto, arriba a la izquierda. La oferta (`-N%`, rojo, calculado del precio vigente) gana sobre el puesto. Puestos solo en «Los más vendidos»: #1 a #3 naranja con llama (#1 dice «más vendido» en escritorio), #4 en adelante con borde.
- **Oferta:** precio en rojo, anterior tachado al lado y «Ahorrás Gs. …» debajo (`sale-strong` sobre `sale-soft`).
- **Disponibilidad:** en la tarjeta solo «Últimas unidades» (etiqueta de atención), «Consultar disponibilidad» (gris, chico) y «Consultar precio»; la ficha muestra siempre el estado, como etiqueta sobre `success-soft`, `warning-soft` o `surface`.
- **Favorito:** corazón en un círculo gris de 36px con 44px de toque; `aria-pressed` y nombre accesible. Elegido se rellena en bosque.
- **Agregado:** botón bosque a ancho completo; confirmación en bosque suave con check y «Agregado». «Consultar precio» va con contorno.
- **Carga de fotos (Mj5):** silueta del mismo tamaño hasta que llega la foto, con un brillo que corre solo mientras está a la vista; fuera de la pantalla, además, fundido escalonado de izquierda a derecha. Nada en lo ya cargado, sin fundido en lo prioritario o visible al entrar ni con menos movimiento; sin JavaScript las fotos se ven.
- **Categoría fotográfica:** medio recortado y descriptor con borde `line`; al hover la base pasa a bosque suave.

### Inputs / Fields

- **Búsqueda:** campo sobre superficie, borde transparente en reposo; con foco, borde bosque y halo de 4px en el contenedor.
- **Móvil:** 44px de alto y texto de 16px.
- **Selectores y campos:** borde `line-strong`, fondo blanco.
- **Sin resultados:** explica la ausencia y ofrece quitar el filtro o ver todo.

### Header

- **Alto:** 88px (80px en ≤1000px; dos filas de 104px en ≤700px) y 64px al bajar. El alto en la página no cambia: compacta la barra de adentro. Sobre ella, el aviso de 32px, que sube con la página.
- **Sobre el banner (solo el inicio):** transparente, con texto blanco o carbón según la diapositiva (`html[data-hero-tone]`) y un velo del color contrario que da AA también a mitad del cambio. El color cambia sin transición. Con el menú o el buscador abiertos, sólido.
- **Al bajar y en las demás páginas:** fijo, blanco, con borde `line` y sombra `0 6px 20px #0000000f`. Sin JavaScript, sólido y arriba del banner.
- **Contenido:** monograma de 40px y «JODA», categorías, buscador en píldora, favoritos y bolsa. En ≤1000px las categorías van al menú; en ≤700px el buscador va en una segunda fila y al bajar pasa a la única fila, sin la palabra «JODA».
- **Lo pegado arriba** (filtros, columna, foto de la ficha, resumen) se ubica bajo la cabecera compacta. Para que no tape anclas ni foco, el contenido lleva `scroll-margin-top`; la página no usa `scroll-padding-top` (haría saltar al enfocar la propia cabecera).
- **Eje:** marca, buscador, texto del banner, puntos y títulos arrancan en `--page-gutter`; la insignia de la bolsa termina en él. En celular y tableta (≤1000px) lo que cae en el eje es el trazo del ícono de menú, y la marca arranca después; no se corre al compactar.

### Navigation

El contador de la bolsa es un círculo carbón con número blanco (invertido sobre fondo oscuro). En el catálogo, la categoría elegida combina color bosque, peso 750, borde inferior de 2px y `aria-current="page"`. El menú móvil comunica `aria-expanded`, se cierra al navegar y devuelve el foco con Escape. Conservar el enlace de salto al contenido.

### Bag

Muestra nombre, formato, cantidad e importe de línea. Los controles de cantidad son de 44×44px. Un estado accesible anuncia el agregado. Importes y subtotal se calculan con strings PYG y BigInt.

### Buy bar (WP-S27)

Solo en la ficha: sube desde abajo cuando el botón principal ya quedó arriba de la pantalla. Foto, nombre, formato elegido, precio y «Agregar a la bolsa» (en ≤700px, «Agregar» y el precio bajo el nombre); «Consultar precio» abre WhatsApp. Comparte el estado «Agregado». Fondo blanco con borde `line`, área segura abajo. Alto fijo (73px; 81px en ≤700px, donde el precio anterior va bajo el vigente) y el precio nunca se parte; la página suma ese alto al final para no tapar el pie.

### Added feedback (WP-S27)

- **Botón:** se hunde (0,95 en 240ms).
- **Vuelo:** copia decorativa de la foto hasta el ícono de la bolsa (600ms); el contador salta al llegar.
- **Aviso:** carbón con check verde claro, «Agregado a tu bolsa» y «Ver bolsa». Bajo la cabecera (derecha en escritorio, a lo ancho en celular y bajo los filtros fijos del catálogo), dura 4s, espera con mouse o foco, no roba el foco ni se anuncia: lo dice el `role="status"` de la tienda. Uno solo. Se va al abrir la bolsa.
- **«Ver bolsa» y teclado:** el aviso vive en la cabecera, al principio del orden de foco, y dura 4s: desde una tarjeta no se alcanza a tiempo con Tab. No es el único camino (el botón de la bolsa de la cabecera y «Ver mi bolsa» en la ficha); con el foco o el mouse encima espera.
- Al cerrar la bolsa, el foco vuelve a donde se abrió sin mover la página; si ese botón no está o no tuvo foco, al de la bolsa de la cabecera.
- Con menos movimiento no se hunde ni vuela; quedan el estado y el aviso.

## Catalog filters (WP-S20, WP-S29)

Casillas en grupos plegables; el precio, con botones de opción (uno solo, y el marcado se quita con otro clic). Dentro de un grupo lo elegido suma y entre grupos se cruza. La cantidad de cada opción es la que se ve con ella como única elegida de su grupo y los demás filtros; lo que daría cero no se ofrece. Orden: «Solo ofertas» (interruptor, solo con campaña; apagado en `line-strong`, más oscuro que en la maqueta para llegar a 3:1), Género, Tipo (Diseñador, Árabe, Nicho), Tamaño, Precio, Marca (las 8 con más productos, «Ver más» y un campo para buscar) y Familia olfativa (las de más productos primero). En Relojes quedan «Solo ofertas», Precio y Marca.

- **Escritorio (>1000px):** columna de 264px, fija a 16px debajo de la cabecera compacta, sin barra de desplazamiento visible. Abiertos al entrar Género, Tipo y Precio, y todo grupo con algo elegido. Filas de 32px; encabezados de 48px. Arriba de las tarjetas, las etiquetas de lo aplicado y «Limpiar todo», o «Sin filtros aplicados» (la fila no desaparece). Grilla de cuatro columnas desde 1200px y tres debajo.
- **Móvil y tableta (≤1000px):** fila deslizable fija al llegar arriba con «Filtros (n)» y los accesos rápidos. Las etiquetas van en una línea, con «Limpiar todo» siempre a la vista. Ambas filas se desvanecen en los últimos 48px cuando hay más para deslizar.
- **Panel inferior:** 85dvh fijos, entra desde abajo; filas de 44px, «Limpiar» y «Ver N productos». Lo elegido se aplica al tocarlo. Atrapa el foco, traba el desplazamiento y se cierra con la X, Escape, el fondo o «atrás»; cerrarlo no mueve la página. Con menos movimiento no se anima.
- **URL:** cada valor repite su parámetro (`genero=masculino&genero=unisex`); «Solo ofertas» es `ofertas=1`. Precio, tamaño, ofertas y dos o más facetas llevan `noindex`.
- **Foco:** si el control usado desaparece, el foco pasa a la etiqueta siguiente, al botón de su grupo, a «Filtros» o a la cantidad de productos.
- **Sin JavaScript:** la columna, la fila y las etiquetas no se muestran.

## Home page (WP-S11)

La maqueta `joda-images/03-maqueta` define qué secciones tiene el inicio, en qué orden y con qué textos e imágenes; el diseño es el de este documento. Textos, imágenes y fechas viven en `src/config/home.ts`.

- **Slider:** la foto ocupa todo el hero y el texto HTML va encima (degradado suave sobre foto oscura; texto oscuro sobre la de decants). Titular blanco en las oscuras, línea superior en mayúsculas, flechas circulares. Avanza cada 4,5 s; se frena con el mouse, el foco o al tocar, y no avanza con `prefers-reduced-motion`.
- **Puntos del banner:** sobre una pastilla (clara o carbón según la diapositiva) para dar 3:1 sobre cualquier foto.
- **Franja de confianza:** cuatro textos centrados sin íconos, con borde inferior `line`; dos por fila en celular.
- **«Elegí tu estilo»:** cinco portadas 4:5 con el título en vertical y un degradado lateral.
- **«Los más vendidos» › Perfumes:** solo sellados y testers, ordenados por ventas reales; muestra los puestos.
- **Vigencias:** lo vencido del HTML estático lo oculta un script en `<head>` (`ScheduleGuard`).
- **Filas de productos:** una sola línea, sin barra de desplazamiento visible (flechas circulares en escritorio; en móvil se desliza y la fila llega al borde de la pantalla). En móvil hay una barra fija de WhatsApp.
- **Barra de WhatsApp y foco:** el contenido lleva `scroll-margin-bottom` para que lo enfocado no quede detrás.

## Offers (WP-S30, `DsOfertas`)

- **Banner:** 420px de alto, radio de 12px, foto a todo el ancho; «Ofertas de Navidad» y «hasta N % menos» en champagne (N sale de las ofertas vigentes), texto, cuenta regresiva (cuatro recuadros blancos de 64px, sin anuncios por segundo) y «Ver todas las ofertas» (`button-light`, a `/catalogo?ofertas=1`). En ≤700px la foto va arriba (280px), con los bordes fundidos sobre `pine-dark`, y el texto debajo.
- **Fila:** «En oferta ahora», con flechas; las tarjetas del catálogo con `-N%`, precio en rojo, anterior tachado y «Ahorrás».
- **Terminada:** quien llega a `#ofertas`, o la estaba mirando cuando venció, ve «Las ofertas de Navidad terminaron» (bloque `surface`, reloj, «Ver el catálogo»). Al entrar al inicio sin más no se muestra nada. En un export armado después sale en el HTML y se muestra con `:target`, también sin JavaScript.

## Order confirmation (WP-S30, `AyConfirmacion`)

Columna centrada de 520px: check de 96px que se dibuja (500ms el círculo, 350ms la tilde; quieto con menos movimiento), «Tu pedido está armado», tres pasos numerados en un recuadro (el primero en bosque) y botones de 48px del mismo ancho: «Abrir WhatsApp de nuevo», «Seguir explorando» (contorno gris) y «Vaciar mi bolsa» (rojo).

## Live search and motion (WP-S13)

**Librerías permitidas:** Embla para carruseles y MiniSearch para la búsqueda. Primero CSS, Web Animations y View Transitions.

- **Buscador (WP-S28, `Mj4`):** combobox accesible (flechas, Enter, Escape, Tab). Al enfocar, los más pedidos y accesos; al escribir, hasta 8 productos y, al pie, la salida al catálogo como botón con borde. El panel baja (200ms) desde el borde de la cabecera, sin borde, esquinas de abajo de 12px, y el resto de la página se oscurece (velo fijo, que no alarga la página; tocarlo cierra, también en táctil). En ≤700px es un diálogo a pantalla completa.
  - **Fila:** 80px fijos; foto de 64px, nombre (hasta dos líneas), «marca, familia» y precio vigente con «Desde» en perfumes; oferta en rojo con el anterior tachado. Panel ancho: texto y precio (columna de 144px, con el tachado encima) centrados con la foto. Panel angosto: el precio es la tercera línea y el texto, seguido, se apoya en el pie de la foto, así precio y línea secundaria quedan a la misma altura en todas las filas.
  - **Coincidencia:** `mark` en bosque suave sobre el comienzo de las palabras que coinciden; un error tolerado no se resalta.
  - **Carga:** siluetas con la forma de la fila solo si el índice tarda más de 250ms. Resultados en cascada (40ms entre filas, el último a 240ms como mucho) una vez por apertura para lo sugerido y una para los resultados, no con cada letra.
- **Formato:** el precio entra de abajo en 220ms.
- **Agregado y bolsa:** el check aparece con un rebote corto y el contador pulsa al sumar.
- **Secciones del inicio:** las que todavía no se ven aparecen al llegar (480ms, una vez).
- **Tarjeta → ficha:** la foto viaja hasta su lugar (View Transitions, 320ms).

Todo se apaga con `prefers-reduced-motion`.

## Product covers

Portada de perfume (WP-S10): lienzo blanco de 1080×1080, frasco real a la izquierda y los tres decants JODA (10, 5 y 3 ml) a la derecha, sobre la misma línea base. Un sellado o tester sin decants no usa ese molde: un sellado lleva su foto o el frasco solo; un tester, el frasco junto a su caja tester real, nunca la caja comercial. Nunca frascos generados con IA. Los relojes conservan su foto.

«Perfumes» (catálogo y más vendidos) muestra el frasco solo, centrado en el mismo molde (WP-S19); la ficha, el buscador y «Todos» conservan la otra foto.

## Checkout (WP-S21)

`/pedido` tiene tres pasos (Entrega, Pago, Revisar y enviar). Escala de 8 puntos.

- **Progreso:** tres tramos con barra de 4px (`line`; bosque en el actual y los hechos), número en círculo de 24px y nombre del paso.
- **Tarjetas de opción:** radio nativo dentro de la tarjeta, ícono de 24px, título y explicación; 80px de alto mínimo. Seleccionada: bosque suave con borde bosque.
- **Resumen:** miniatura de 64px por producto. En ≥960px es una columna fija de 384px; debajo, va arriba de los pasos con el mismo ancho que el formulario (640px como máximo).
- **Acciones:** en ≤700px van en una barra fija abajo.
- **Pasos e historial:** «atrás» vuelve al paso anterior. No se guarda ningún dato personal en el navegador.

## Do's and Don'ts

### Do:

- **Do** usar los tokens de `storefront-tokens.css`; un color nuevo se agrega ahí.
- **Do** mostrar el formato vigente junto con precio y precio/ml.
- **Do** conservar áreas táctiles de al menos 44×44px, foco visible y movimiento reducido.
- **Do** usar íconos Lucide con el trazo y los tamaños de «Iconography».
- **Do** probar cada cambio con campaña y sin campaña.

### Don't:

- **Don't** volver a los fondos crema o beige ni a la portada editorial oscura con serif.
- **Don't** usar el dorado como texto ni el rojo fuera de precios rebajados, errores y borrado.
- **Don't** ocultar el precio/ml en tarjeta o ficha.
- **Don't** comunicar selección, estado o error solo con color.
- **Don't** elevar tarjetas al pasar el cursor.
- **Don't** inventar promociones, reseñas, garantías, cantidades de stock o condiciones comerciales.

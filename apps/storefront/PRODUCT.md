# JODA Parfums

<!-- impeccable:product-schema 1 -->

## Platform

web

## Product Purpose

Tienda de perfumes y relojes. Este proyecto de diseño prepara la página de inicio y una base modular integrable con el ecommerce en curso.

## Users

Compradores de perfumes y relojes. Según la documentación del proyecto relacionado, el storefront recibe visitantes desde Instagram y atiende el mercado de Encarnación, Paraguay. Segmentación, alcance de envíos y prioridades comerciales pendientes de confirmación.

## Operating Context

Referencia técnica: `../JODA Parfums ERP Ecomm/docs/frontend-spec.md`. El monorepo prevé Next.js App Router, React, TypeScript, Tailwind CSS v4 y primitivas Radix. Su storefront actualmente contiene un esqueleto. La base de diseño se desarrolla en esta carpeta y no está conectada a la operación del ERP.

## Capabilities and Constraints

- Confirmado por el usuario: perfumes y relojes; página de inicio mobile-first; componentes modulares y estados interactivos claros.
- Documentado en el proyecto relacionado: perfumes sellados y decants; variantes por volumen; precio por mililitro; tarjetas distintas para perfumes y relojes; importes en PYG como strings; disponibilidad como estado, nunca cantidad exacta.
- Backend, catálogo real, precios, fotos comerciales, pagos y entregas: no conectados a esta base. Los ejemplos de interfaz deben distinguirse del catálogo real.
- Los datos operativos se integrarán mediante los contratos y la API existentes. No duplicar reglas contables ni inventar servicios comerciales.

## Brand Commitments

- Nombre: JODA Parfums. Logotipo suministrado: `C:/Users/jose.diaz.ITAPUA/Downloads/JodaLogo.png`.
- Dirección explícita del usuario: Luxury Minimalism, paleta sobria y tintada, sin negro absoluto ni grises puros, tipografía cuidada y espacio generoso.
- Conservar el logotipo original; no atribuirle una fuente exacta sin el archivo tipográfico de origen.
- Interfaz en español, siguiendo el proyecto relacionado.
- Corrección explícita del usuario (16/09/2026): rechaza la primera estética de portada editorial oscura con serif y grandes vacíos. Su referencia ShopEase prioriza estructura de ecommerce, categorías fotográficas, catálogo más denso, acciones comerciales visibles y variedad de módulos. Esta corrección prevalece sobre la interpretación inicial de Luxury Minimalism. Conservar los colores del logo, pero no volver a la primera estética.

## Evidence on Hand

Logo raster de 900 × 900 px. Documentación de arquitectura, frontend y glosario en el monorepo relacionado. No se entregaron catálogo exportado, precios vigentes, fotografías de productos, testimonios ni políticas comerciales.

## Product Principles

- Hacer comprensible la diferencia entre perfume sellado y decant.
- Ayudar a elegir por formato y atributos propios de cada vertical.
- Conservar la identidad del logo y priorizar el producto sobre la decoración.
- Mantener clara la diferencia entre una demostración de diseño y una compra real.

## Accessibility & Inclusion

Mobile-first; el proyecto relacionado exige soporte desde 360 px, WCAG 2.1 AA, foco visible, navegación por teclado, objetivos táctiles de 44 px y respeto por movimiento reducido.

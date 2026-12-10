# WP-C33 — Precio libre, descuento por línea y venta parcial

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C19 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Hoy el precio de cada línea sale de la variante, en el servidor, y solo hay descuento por pedido (`createSaleOrderInput`). En el v2 el vendedor escribe el precio y puede vender los mililitros que quedan de un frasco.

## Criterio de aceptación

- Precio de línea distinto del de la variante y **descuento por línea** (RF-VTA-10), con registro de quién lo otorgó.
- **Venta parcial:** cantidad libre de ml de un frasco abierto, con precio propio (`SaleItemType = 'partial'` del v2), descontando el granel y su costo.
- El total, el IVA y el redondeo siguen saliendo del servidor y del dominio.

## Preguntas abiertas

Son decisiones de negocio; sin José se toma la más restrictiva.

- ¿Quién puede cambiar un precio o descontar (`vendedor`)? ¿Hay tope o piso (costo)?
- Venta parcial: ¿línea propia, variante de ml libre o decant de tamaño variable? ¿Lleva merma y frasco (insumo)?
- ¿Se admite precio cero (regalo, muestra)?

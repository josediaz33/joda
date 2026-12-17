# WP-C31 — Tablero de entregas

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13l, T04 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

## Paquete

Seguir un pedido desde que se carga hasta que se entrega. Hoy un pedido cobrado queda en `paid`: **ningún procedimiento lo pasa a `preparing`, `ready`, `shipped` ni `delivered`** (`transitionSaleOrderInput` solo admite `awaiting_payment` y `cancelled`), el envío no se puede cargar al crear el pedido y no hay pantalla.

## Criterio de aceptación

Piso del v2 (`src/pages/Logistica.tsx`, `LocalOrder`):

- Tablero con contadores y filtro por estado (pendiente, en preparación, listo, entregado) y avance con un toque desde el celular.
- Datos de entrega: dirección, teléfono, fecha estimada y notas (`shipping_address` o `shipments`).
- **Costo de envío** y quién lo paga (cliente o negocio); si lo paga el negocio, es un egreso de categoría envíos ([WP-T05](cerrados/WP-T05.md)).
- Insumos de empaque usados en el pedido (descuentan inventario y suman al costo).
- **Pre-pedido** sin stock: se carga igual y se valida al preparar, con el detalle de lo que falta.
- Señas visibles en la tarjeta, saldo pendiente y cobro al entregar ([WP-T04](cerrados/WP-T04.md)).
- Editar un pedido pendiente; volver atrás una preparación o una entrega por reversión, sin borrar.

## Preguntas abiertas

- ¿La entrega puede ocurrir antes del cobro total? En el v2 se cobra al entregar; hoy el inventario se consume al confirmar el pago (RN-VTA-02).
- ¿Los estados del v2 se mapean tal cual, y cuándo se usa `shipped`?
- Pre-pedido: ¿estado propio o un pedido en `draft`? ¿Puede recibir seña antes de reservar stock?
- ¿Quién avanza los estados (`vendedor`, `deposito`)?
- ¿Editar las líneas de un pedido que ya reservó stock?

# WP-C11c — Alta de lote por ajuste con costo declarado

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C11b · [Índice](../backlog.md)

## Paquete

Alta de un lote por ajuste para mercadería hallada sin origen (conteo físico que encuentra frascos que el sistema no tiene), con el costo declarado por quien ajusta.

## Criterio de aceptación

**Sin decidir, a resolver con José antes de tomarlo:** quién puede declarar un costo (¿un permiso de costos propio, o `inventory.stock:adjust`?), con qué tope o aprobación, y qué asiento genera el valor que entra sin compra. C11b dejó el alta solo para corregir una apertura (hereda el costo del frasco abierto) justamente para que un ajuste no invente valor. Si se aprueba, el contrato gana el costo (los cuatro campos de moneda extranjera cuando aplique) y el plan de dominio una variante sin lote de origen; el test de C11b que prueba «el cliente no declara costo» pasa a probar lo nuevo.

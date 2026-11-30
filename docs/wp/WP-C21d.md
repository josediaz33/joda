# WP-C21d — Liberar una unidad serializada devuelta tras inspección

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C21 · [Índice](../backlog.md)

## Paquete

Procedimiento para pasar una unidad serializada de `returned` a `available` (o a otro destino) después de la inspección; y devolución a un lote que no se vende

## Criterio de aceptación

Anular una venta deja el reloj en `returned` (caso borde 14: vuelve con su serial y el destino lo decide la inspección). Hoy ningún procedimiento la libera: queda fuera de la venta, mientras el saldo de su lote ya se repuso. **Criterio:** `inventory.serial.release` (permiso a decidir con José: quien inspecciona) pasa `returned → available`, y también a `quarantine`, `damaged` o `refurbished` según el resultado, deja motivo y auditoría, y respeta el orden de bloqueo de RN-RES-07. **Preguntas que se resuelven acá:** (1) el saldo del lote cuenta a la unidad `returned` como disponible para el cálculo de stock (`v_stock_available` suma `inventory_balances`, no mira el estado de la unidad): ¿se descuenta mientras no se libera o se acepta? (2) una devolución a un lote en `quarantine`, `damaged` o `depleted` hoy repone su saldo sin mirar el estado (la base solo rechaza un sellado abierto para decantar): ¿se rechaza, o la mercadería vuelve a otro lote? Con prueba como `joda_api` de cada destino y de que una unidad `returned` no se puede elegir para una venta.

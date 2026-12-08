# WP-C08o — Las unidades registradas bloquean pasar requiresSerial…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C08h · [Índice](../../backlog.md)

## Paquete

Las unidades registradas bloquean pasar `requiresSerial` a «no»

## Criterio de aceptación

**Cerrado (decisión de José, 2026-10-12): se mantiene el comportamiento actual.** Cualquier unidad registrada (en stock, vendida o devuelta) impide pasar `requires_serial` a «no», porque la garantía de 12 meses se rastrea por serie; con una variante en ml no se pasa a «sí». Un error de carga se corrige creando otro producto. No hay cambio de código. **De José** la regla y la forma de corregir; los códigos 409 (`CONFLICT_REQUIRES_SERIAL_*`) ya existían y son del desarrollo (WP-C08t). Regla en `domain-rules.md` (RN-SER-02)

# WP-T05b — Adjunto del comprobante de un gasto o de un pago

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T05 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

**Cuándo:** después del corte; hasta entonces el comprobante es texto (confirmado por José, 2026-12-23).

## Paquete

WP-T05 guarda el comprobante de un egreso o de un pago a proveedor como una **referencia de texto** (número de factura, ticket o enlace; `account_movements.reference` y `supplier_payments.reference`). Falta subir el archivo (PDF o imagen) y verlo después.

## Criterio de aceptación

- Un adjunto por egreso o pago (o varios), con formato, tamaño máximo y dónde se guarda **decididos antes de tomarlo** (el almacenamiento de WP-C09 es para imágenes de producto: el comprobante es un dato del negocio, no público; nunca se sirve sin sesión de personal con `accounting.account:read`).
- Se puede adjuntar después de registrar el egreso, sin editar el movimiento (el ledger es solo de agregar: el adjunto es una fila aparte con su tenant, RLS y autor).
- Quien no lee cuentas (el `vendedor`) no ve ni descarga adjuntos.
- Migración nueva (tabla de adjuntos con `tenant_id` y RLS), contratos y API; la pantalla es de [WP-T06](cerrados/WP-T06.md).

## Preguntas abiertas

- ¿Formatos y tamaño? ¿Dónde se guarda (bucket privado con URL firmada)? ¿Cuánto tiempo se conserva?
- ¿Se admite adjuntar a un movimiento anulado?

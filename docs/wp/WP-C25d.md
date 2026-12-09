# WP-C25d — Admin: mostrar el id de la petición en los errores

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C25 · [Índice](../backlog.md)

## Paquete

Desde WP-C25 todo error de tRPC trae `error.data.requestId` (y toda respuesta la cabecera `x-request-id`), el mismo valor de la bitácora y de `audit_log.request_id`. El admin todavía no lo muestra.

## Criterio de aceptación

Ante un error interno (`appCode: "INTERNAL"`), el mensaje del admin agrega «Código para soporte: <id>» en un formato que se pueda copiar, en un solo lugar compartido por los mapeadores de errores de cada módulo (`apps/admin/src/components/*/…Errors.ts`), no repetido en cada uno. Prueba del componente o del mapeador. Los demás errores (409, 404…) no cambian.

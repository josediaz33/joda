# WP-C20g — Replay de deposit.refund y permiso del rol

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C20 · [Índice](../backlog.md)

## Paquete

Replay de deposit.refund sin permiso y 404 o 403 (decisión)

## Criterio de aceptación

**Nivel: CRÍTICO** (permisos y dinero: devolución de una seña).

Origen: revisión de #126 (PR de C20).

(a) Baja 3. El replay de idempotencia de `deposit.refund` (`apps/api/src/modules/sales/depositService.ts`, ~446-448) devuelve el DTO guardado a quien repite la misma clave y el mismo cuerpo, sin volver a verificar `accounting.deposit:write`. Un rol sin ese permiso que conozca la clave recibe la devolución ya hecha. Verificar el permiso antes del replay, o ligar la clave al usuario o al procedimiento; la elección la hace `desarrollo`. Prueba: un rol sin `accounting.deposit:write` que repite la clave recibe el rechazo que corresponda, no el DTO.

**Mismo defecto en `market.sourcing.convert` (revisión de #143, WP-C16b):** el replay de `withIdempotentTx` devuelve la orden ya creada sin volver a verificar los permisos que el servicio pide (`market.sourcing:read`, `market.purchase_order:write`/`:read`, `market.supplier:read`); el gate sí corre. Entra en el alcance de (a): la corrección y su prueba cubren los dos procedimientos.

(d) ~~Baja 4.~~ **Resuelta por decisión de José (2026-12-02): se acepta el 403.** Un rol con `sales.order:refund` y sin ningún `accounting.deposit:*` recibe 403 en `deposit.refund`. La regla quedó en `docs/api-conventions.md` §9.2 (404 si el rol no tiene NINGÚN permiso de los módulos que el procedimiento exige, 403 si tiene alguno). No hay código que cambiar para (d). **Queda abierta solo la parte (a).**

## Decisiones y notas

- El mecánico no decidió (a) ni (d): solo registró el hallazgo.
- Si se corrige (a) con una migración, es nueva (expand/contract); no se edita una aplicada.
- Relacionado: WP-C20h (trigger de tenant y prueba de FK de señas), WP-C20i (traducción de errores de cancelar).

# WP-C20i — Cancelar pedido con señas: traducción de 23514 y código de error

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C20 · [Índice](../backlog.md)

## Paquete

Cancelar pedido con señas: traducción de 23514 y código de error

## Criterio de aceptación

**Nivel: NORMAL** (API de error, sin dinero, permisos ni base de datos nuevos; el disparador existente no cambia).

Origen: revisión de #126 (PR de C20), nota N2.

(e) `apps/api/src/modules/sales/service.ts` traduce todo `23514` del `UPDATE` de cancelar a `CONFLICT_ORDER_HAS_DEPOSIT_APPLICATIONS`, y eso es demasiado ancho: cualquier otra violación de check de ese `UPDATE` sale con el mismo código. Acotar la traducción al disparador `trg_so_no_exit_with_deposits` (por nombre o por mensaje) y dejar lo demás como error genérico. Además, `CONFLICT_ORDER_NOT_DRAFT` se reutiliza para pedidos ya cancelados: darle un código propio o documentar la reutilización, a elección de `desarrollo` y según lo que digan `docs/api-conventions.md`. Prueba: cancelar un pedido con señas aplicadas devuelve el código de señas; una violación ajena no lo devuelve; cancelar un pedido ya cancelado devuelve el código que corresponda.

## Decisiones y notas

- El disparador en sí se revisa en WP-C20c/C21c; este WP solo toca la traducción del error.
- No se toca `docs/security-spec.md` ni permisos.

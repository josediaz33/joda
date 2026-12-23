# WP-T07 — Conciliación con el extracto

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T06 · **Nivel:** CRÍTICO · [Índice](../backlog.md)

**Cuándo:** después del corte (confirmado por José, 2026-12-23).

## Paquete

Conciliar los movimientos de una cuenta contra el extracto del banco, la billetera o la tarjeta. En el Bloque T se hace **solo si sobra presupuesto**. El v2 no lo tiene: **no es compuerta del corte**.

## Criterio de aceptación

- Marcar movimientos como conciliados sin editarlos (el movimiento sigue siendo append-only).
- Para un período, comparar el saldo del extracto con el del sistema y listar lo pendiente de cada lado.
- Una conciliación cerrada queda registrada con quién y cuándo.
- Permisos de `owner`/`manager` en la base, auditoría en la misma transacción.

## Preguntas abiertas

- ¿Marcado a mano o importación del extracto (qué bancos y en qué formato)?
- ¿Se puede reabrir una conciliación cerrada?
- ¿La diferencia se ajusta desde la conciliación o con el ajuste común de [WP-T06](cerrados/WP-T06.md)?

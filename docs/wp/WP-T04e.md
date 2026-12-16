# WP-T04e — Test inestable de transferencias (concepto de la caja)

**Estado:** ☐ pendiente · **Bloque:** T · **Depende de:** T03 · **Nivel:** LIVIANO · [Índice](../backlog.md)

## Paquete

`transfers.integration.test.ts` → «la pata de la caja no nombra la cuenta de enfrente; la de la cuenta sí» falla de forma intermitente (visto en WP-T04, ~1 de cada 2 corridas, también sin los cambios de T04): busca la primera transferencia del extracto de la caja con `.find(kind === 'transfer')`, y con el reloj fijo las patas de la caja de pruebas anteriores empatan en `occurred_at`, así que el desempate por `id` aleatorio decide cuál sale primero.

## Criterio de aceptación

La prueba identifica su propia pata (por `transferId` del resultado) en vez de tomar la primera, y deja de depender del orden. Sin cambios de código de producción.

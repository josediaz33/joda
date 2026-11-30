# WP-M13 — Cabos documentales de la ronda 2 de la revisión cruzada…

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** B11f · [Índice](../backlog.md)

## Paquete

Cabos documentales de la ronda 2 de la revisión cruzada de #92

## Criterio de aceptación

Hallazgos **no bloqueantes** de la ronda 2 (2026-10-08, revisor en sesión limpia, acotada a los commits posteriores a la ronda 1), registrados acá por la regla de cierre: no frenan el merge. Todos son de documentación. (1) **Media:** la fila de C19 no dice que va después de WP-B11e (el cierre de la prueba por igualdad sobre un movimiento ajeno); solo lo dicen B11e y B11g. Agregar una frase a la celda de descripción de C19, sin tocar su columna «Depende de» (ensancharla re-alinea las 26 filas de la tabla C y choca con #89). (2) La cabecera de `0037` y `security-spec` §3.1 dicen «queda la igualdad» sin la precondición (SQL arbitrario con la sesión del vendedor, no una ruta de la API) ni el orden de magnitud: el revisor recuperó 1.496.500 a unos 2.100 candidatos por segundo (el backlog dice ~4.000), minutos para un rango de siete cifras. (3) El ejemplo de `movements_read` de `security-spec` §3.1 (el bloque SQL) quedó sin el `(SELECT …)` que lleva la política real: quien lo copie para otra tabla grande evalúa por fila (6,3 s contra 69 ms). (4) El pie de `0037` dice «no cambia columnas ni datos» sin decir que reemplaza `assert_cost_allocation_matches` (solo su mensaje), y el «(3) El» de su cabecera tiene un salto de línea suelto. (5) El requisito de C15 sobre recepciones (lectura con `:read` o `:receive`; el vendedor, ninguno) no trae criterio de verificación: el vendedor obtiene cero filas en `goods_receipts` y `goods_receipt_lines`, el depósito y quien tiene `:read` las ven, y un invariante por texto como el 128; va en `security-spec` §3.1 o en la resolución de B11f, **no** en la celda de C15, que es la más ancha de su tabla. **Nota:** (2) y (4) son comentarios de `0037`, que ya no se edita una vez fusionada: la aclaración va en `security-spec` y en un comentario de la próxima migración que toque estas políticas

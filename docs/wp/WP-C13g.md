# WP-C13g — Seguimiento de la 3.ª revisión cruzada de C13

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C13 · [Índice](../backlog.md)

## Paquete

Seguimiento de la 3.ª revisión cruzada de C13: `Quantity`, pruebas y cola

## Criterio de aceptación

Bajas B1–B6 de la tercera revisión, detalle en la resolución de WP-C13. (B1) `compare` cuantiza a milésimas, no tolera: precisar `domain-contracts.md` §3.2 y probar el borde de 0,0005. (B2) `Quantity.times` no se lleva a la grilla (`ml(0.7).times(3)` da 2.0999999999999996; con `Money.times` desvía 1 Gs). (B3) El redondeo a milésimas está en cinco lugares y `.claude/rules/domain.md` dice que el redondeo vive solo en `money.ts`: unificar o aclarar la regla. **Son seis desde WP-C16:** `sourcing/scenario.ts::round3` redondea el margen proyectado a milésimas de punto porcentual, mismo criterio de desempate que `round_pyg` pero sobre un porcentaje, no un importe — quien resuelva B3 tiene que decidir si esto entra en la unificación o es una categoría aparte ("milésimas de ml" vs. "milésimas de %"). (B4) `Quantity.ml()` rechaza valores válidos desde 16.384,005 ml por el épsilon absoluto (preexistente: un 500 al leer un lote de insumo de más de 16 L). (B5) La prueba de elección entre dos graneles usa ids aleatorios y no ejercita el desempate por id ni la carrera de cuarentena de un insumo. (B6) `committedMl` subestima cuando la cola se filtra por estado. Cada arreglo, con una prueba que falle sin él

# WP-C16 — Módulo sourcing: escenarios y comparación

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C14, A05 · [Índice](../../backlog.md)

## Paquete

Módulo sourcing: escenarios y comparación — cálculo puro y contratos

## Criterio de aceptación

**Cerrado el 2026-10-23, decisión de José.** El alcance acordado era dominio, contratos y vista previa en el admin, y está fusionado (#95). Lo que falta del requisito, guardar escenarios y convertirlos en orden de compra (RF-SRC-05), es WP-C16b, que sigue abierto. **Qué no cierra, y por eso va a C16b:** RF-SRC-01/02 en su sentido literal (crear y comparar escenarios **guardados**: hoy no se puede guardar ninguno). Lo que sí cierra: el cálculo que RF-SRC-01/02 necesitan (`packages/domain/src/sourcing/scenario.ts`, RN-SRC-01…03) y los DTO de todo el módulo contract-first (`packages/contracts/src/sourcing.ts`); vista previa en vivo en `apps/admin` sin persistencia (RF-SRC-04, por ausencia de escritura — garantía arquitectónica, no un camino probado). **RF-SRC-05 queda fuera**, es escritura y pertenece a `apps/api`: WP-C16b, fila nueva. Corrección de la revisión cruzada: una versión anterior de esta fila decía "RF-SRC-01…04 cerrados", que sobrestimaba el alcance. **Resuelto en la segunda revisión cruzada (2026-10-11):** el criterio de "mejor opción" al comparar (RN-SRC-04) es mayor GANANCIA ABSOLUTA por unidad, decisión de José — el margen % se muestra como dato auxiliar, no decide. Ver domain-rules.md.

**PRs:** #95

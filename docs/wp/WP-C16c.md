# WP-C16c — Pulido de la vista previa de sourcing

**Estado:** ☐ pendiente · **Bloque:** C · **Depende de:** C16 · [Índice](../backlog.md)

## Paquete

Pulido de la vista previa de sourcing: tres hallazgos no bloqueantes de la ronda 2 de #95

## Criterio de aceptación

(1) **Nota de WP-C16b imprecisa:** dice que ni `createSourcingScenarioLineInput` ni `projectScenarioLines` imponen por su cuenta las validaciones de negocio; en realidad el dominio sí las impone, pero como excepción (`assertPositivePrice`, `Quantity.units` con fracción, descalce de moneda, `InvalidSourcingInputError`). Lo que falta es que el contrato las exprese y que haya un mensaje de validación: reformular la nota para que quien implemente C16b no concluya que el dominio acepta esas entradas. (2) **Mensaje del flete vacío:** `freightTotalMinor` arranca en "" y `nonnegativeMinor` (`^d+$`) rechaza "", así que quien no tiene flete tiene que escribir "0" y mientras tanto ve el genérico «Los supuestos del escenario no son válidos.»; decir «Ingresá el flete total (0 si no hay)». (3) **Comentario sin verificar:** el de `Sourcing.tsx` sobre que un `<input type="number">` «sanitiza los ceros a la izquierda al escribir» no se comprobó en un navegador real, solo en jsdom; matizarlo o sacarlo.

**Nota de WP-C16b (2026-12-04):** el punto (1) quedó resuelto: la nota imprecisa está solo en `docs/wp/cerrados/WP-C16b.md` (criterio, texto histórico) y las reglas entre campos (precio positivo, moneda extranjera, flete en la misma moneda) ya están en `createSourcingScenarioInput` de `packages/contracts`.

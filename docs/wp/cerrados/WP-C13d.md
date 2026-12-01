# WP-C13d — Disponibilidad de una variante bajo pedido por API

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C13, A07 · [Índice](../../backlog.md)

## Paquete

Disponibilidad de una variante bajo pedido por API (RF-FRA-08)

## Criterio de aceptación

Sobre `decantAvailability` de A07 (RN-FRA-06: granel 114,65 ml, decant de 10 ml al 2 %, 99 viales, 99 atomizadores y 199 etiquetas dan 11). MVP: antes del corte. **Decidir al tomarlo qué es «granel disponible»:** `plan` exige UN frasco que alcance solo, así que sumar todos los frascos abiertos sobreestima. Los insumos cuentan solo los lotes en `available`

## Resolución (resumen)

**Resolución (C13d, 2026-11-30, sin migraciones; PR #128).** RF-FRA-08, RN-FRA-06; reglas en `docs/domain-rules.md` (RN-FRA-06, «Qué cumple hoy el código»).

- **`inventory.decant.availability`** (`inventory.decant:plan`, la lee el vendedor sin `inventory.stock:read`): `availableUnits`, `byLiquid`, `bySupplies`, `limitedBy`, `bulkAvailableMl` y `state`. Solo lee, sin costos; no bloquea ni reserva (es una estimación, `plan` revalida).
- **«Granel disponible» = el frasco abierto con más libre, no la suma** (`largestBulkAvailable`): `plan` exige que UN frasco alcance, así que dos de 6 ml no dan un decant de 10 ml. El ejemplo de la regla (114,65 ml, 99/99/199) da 11 por la API.
- **Los insumos cuentan solo los lotes `available`**, con el mismo cálculo que `plan` (`loadBomAvailability`, extraído de `createPlannedWorkOrder`). Lo reservado por otras órdenes no se ofrece, y cancelar lo devuelve.
- **Dominio:** `decantAvailabilityBreakdown`, `largestBulkAvailable` y `availabilityState` (cobertura 100 %); `decantAvailability` de A07 delega sin cambiar su comportamiento.
- **Contratos:** `adminDecantAvailabilitySchema` y `publicDecantAvailabilitySchema` (solo `variantId` y `state`, con test de claves prohibidas). Todavía no hay procedimiento público: el storefront lo consumirá cuando exista.
- **Decisiones provisionales** (granel, permiso, qué variantes): `docs/decisiones-provisionales.md`.
- **Fuera de alcance:** vista de catálogo con la disponibilidad para el storefront, y decants para stock (C13b).

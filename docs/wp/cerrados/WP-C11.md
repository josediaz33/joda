# WP-C11 — Módulo inventario: apertura de frasco

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C10, A07 · [Índice](../../backlog.md)

## Paquete

Módulo inventario: apertura de frasco

## Criterio de aceptación

RF-INV-08; abrir dos veces el mismo lote se rechaza. **Trampa, caso borde 21 de `docs/domain-rules.md`:** un lote sellado puede tener más de una unidad (una recepción de tres frascos iguales). Si la apertura marca el lote entero como `open_for_decant`, los frascos que siguen cerrados quedan sin poder venderse como sellados (RN-LOT-03; que se extienda a cualquier movimiento, no solo `sale`, lo decidió José el 2026-09-25 y lo implementa WP-B08c, todavía sin fusionar al escribir esto). La apertura separa primero la unidad que se abre en su propio lote de una unidad, y recién abre ese. **Hasta WP-C11 `lotOpening.ts` (WP-A13) no lo hacía** (verificado 2026-09-25): `SealedLotSnapshot` no trae `qty_initial` ni saldo, emite `transfer_out −1` sobre el lote original y devuelve `sealedLotStatusAfter: open_for_decant` para ese mismo lote, sin importar cuántas unidades tenga. C11 agrega la separación en el dominio, no en el endpoint, con un test de un lote de `qty_initial` 3: después de abrir, el original sigue `available` con 2 frascos vendibles como sellados

## Resolución (resumen)

**Resolución (C11, 2026-09-29, rama `feat/c11-c12-lot-opening-serials`).** RF-INV-08: `inventory.lot.open`, la conversión de RN-LOT-02 (ADR-009) sobre `openLot` de `packages/domain`, con la separación previa del caso borde 21. Permiso: **`inventory.decant:execute`**, el que usa WP-B11.

- **La separación vive en el dominio, y la condición es `qty_initial`, no el saldo.** `openLot` recibe `qtyInitial`, `onHand` y el disponible de la variante. Si `qty_initial` > 1, separa la unidad en un lote sellado de una unidad (`parent_lot_id` = el original, costo de UN frasco, misma fecha de […]

**Revisión cruzada de C11 y C12 (2026-09-30, PR #79, sesión limpia).** No encontró ninguna violación de regla no negociable ni de ADR. Reprodujo en un worktree propio: 506 tests de dominio, 40/40 de la API de inventario y 89/89 invariantes; sin `0027` fallan exactamente el 78, 79, 80, 82 y 83, y […]

- **Media · `unit_cost_minor` del granel sin regla escrita.** La apertura copiaba el `unit_cost_minor` del frasco (por frasco) a un lote en ml, y ese campo sale en el DTO administrativo como `unitCost`. **Resuelto (decisión del 2026-09-30):** el campo significa "costo por unidad de medida de este […]

**PRs:** #79

_Texto completo (4 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 873–885, 896–905._

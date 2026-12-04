# WP-C15 — Módulo compras: recepciones con prorrateo y generación…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C14, A05, B11d · [Índice](../../backlog.md)

## Paquete

Módulo compras: recepciones con prorrateo y generación de lotes

## Criterio de aceptación

RF-MKT-04…07; recepción mayor a lo pedido se rechaza. **La recepción de una variante `is_serialized` exige cargar los seriales** (uno por unidad recibida, cuando se desempaca cada reloj): es el flujo real de RF-INV-10, y `inventory.serial.create` de WP-C12 es solo el alta suelta. La carga de los seriales respeta RN-SER-02/03/04, con el lote de la recepción ya creado y bloqueado antes de contar. **El depósito no ve la orden que recibe (hallazgo de WP-B11):** tiene `market.purchase_order:receive` y no `market.purchase_order:read`, así que la política de lectura de `purchase_orders` le oculta la orden (y un UPDATE suyo afecta cero filas, sin error). No se resuelve dándole la lectura, que expone precios de compra. El criterio: el depósito carga la recepción **en borrador** (`goods_receipts` en `draft`, con las cantidades recibidas y sin precios) y la contabiliza (`posted`: crea los lotes y mueve la orden) quien tiene `market.purchase_order:read`. El esquema ya lo permite: `goods_receipts.status` tiene `draft` y `posted`. C15 decide cómo identifica el depósito la orden que recibe sin leerla, y si la excepción registrada en el invariante 94 (depósito × `purchase_orders`) se quita o sigue **Hallazgos de WP-B11d (2026-10-02, decididos por José):** (1) desde `0034` la lectura de `purchase_order_lines` exige `market.purchase_order:read`, así que el depósito (`:receive` sin `:read`) ya no ve las líneas de la orden que recibe: este WP define qué ve al recibir (cantidades pedidas sin precios, por ejemplo con una vista). (2) Decidir si el precio o la cantidad pedida de una línea pueden cambiar después de enviar la orden: la base deja abierto el UPDATE de las líneas en cualquier estado porque la recepción actualiza `qty_received`, y solo exige el borrador para agregarlas o quitarlas. (3) **Requisito (José 2026-10-08):** `goods_receipts` y `goods_receipt_lines` se leen con `:read` o `:receive`; el vendedor no tiene ninguno.

**Nota de WP-B20 (`0047`):** la base rechaza una unidad en una variante con `is_serialized = false` (`trg_serial_unit_variant_flag`, `docs/data-model.md` §4.17). La recepción deja la variante serializada **antes** de insertar la primera unidad, y toma la variante antes que los lotes (RN-RES-07). Una variante que no es serializada y llega con seriales se rechaza con un error en español, no con el de la base.

## Resolución (resumen)

**Resolución (C15, 2026-12-03, `0050_goods_receipts_workflow.sql`; invariantes 248 a 254, `db:test` en 254/254).**

- **Circuito:** el depósito identifica la orden por su código (`app.receivable_order_lines`, sin precios) y carga la recepción en `draft` (`market.receipt.createDraft`); quien tiene `:read` y `:receive` la contabiliza (`market.receipt.post`, `Idempotency-Key`). Un borrador se cancela, no se edita; `posted` y `cancelled` son inmutables (disparadores de invariante).
- **Lectura cerrada:** `goods_receipts` y `goods_receipt_lines` se leen con `:read` o `:receive` (decisión de José, 2026-10-08); el vendedor no lee esas dos tablas, pero el costo de la recepción sigue legible por `unposted_events.payload`, `audit_log.after` e `idempotency_keys.response` (requisito de WP-B11g). Contabilizar exige `:read` también en la base (0050). Precio y cantidad de las líneas de la orden se congelan fuera de `draft` (provisional). El invariante 94 se mantiene como excepción.
- **Costeo (RN-REC-03):** `costReceipt` (dominio, 100% cubierto) reparte flete + despacho + otros con `allocateFreight` (`by_value`, `by_unit`, `manual`) y crea un lote por línea con su costo puesto real, el movimiento `purchase_receipt` y el evento contable `receipt.posted` (sin postear). Moneda extranjera con los cuatro campos.
- **Seriales (RN-REC-04):** uno por unidad recibida, validados antes y después de bloquear; la variante se bloquea antes que los lotes (RN-RES-07).
- **Cantidades (RN-REC-02):** recibir más que lo pendiente es 409; la orden pasa a `partially_received` o `received`.
- **Pruebas:** 33 de dominio, 8 de contrato, 14 de integración con Postgres real (parcial y completar, sobre-recepción, seriales, PYG, ml, manual, idempotencia, concurrencia, otro tenant; `v_balance_drift` en cero) y 7 invariantes.
- **Decisiones provisionales:** nueve filas de C15. **Fuera de alcance:** C15b (reabrir o renegociar una orden enviada), C15c (`by_volume`), C15d (editar el borrador, código generado), C15e (proveedor entrega de menos), C15f (cordura de fx y tope de gastos), E09 (pantalla), H01 (posteo de `receipt.posted`).

**PRs:** #141

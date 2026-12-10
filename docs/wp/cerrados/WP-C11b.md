# WP-C11b — Módulo inventario: alta de lote sellado por ajuste

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C11 · [Índice](../../backlog.md)

## Paquete

Módulo inventario: alta de lote sellado por ajuste (corrige una apertura errónea)

## Criterio de aceptación

Caso borde 22 de `docs/domain-rules.md`: una apertura registrada por error no se revierte reabriendo el lote (RN-LOT-03: es terminal); se corrige con dos ajustes con motivo obligatorio, uno que da de baja el granel y otro que da de alta un lote sellado nuevo. Hoy `inventory.adjustment.create` exige un lote que ya existe, así que ese alta no tiene endpoint. **Sin decidir, a resolver antes de tomarlo:** el permiso (el mapeo de B11 manda "ajuste y saldo de apertura → `inventory.stock:adjust`", que sería el candidato) y de dónde sale el costo del lote nuevo (declarado, o el del granel dado de baja). Con el test del caso 22

## Resolución (resumen)

**Resolución (C11b, 2026-12-04, sin migración).** `inventory.lot.create` da de alta el lote sellado que corrige una apertura errónea (caso borde 22), después de dar de baja el granel con `inventory.adjustment.create`.

- **Decisiones (ver `docs/decisiones/WP-C11b.md`):** permiso `inventory.stock:adjust` más `inventory.stock:read` (la respuesta lleva costos; 403 sin él); el costo se hereda del frasco abierto, no se declara; solo vale con el granel en cero y sin uso.
- **Contrato:** `{ openedLotId, qty, reason }` `.strict()` (sin costo, variante ni uom); responde `{ lot, movement }`. Con `Idempotency-Key` y auditoría `inventory.lot.create`.
- **Dominio:** `planSealedLotRestoration` (pura): estado abierto, variante no serializada, el propio lote en cero (`OPENED_LOT_WITH_STOCK`), al menos un granel hijo (`BULK_MISSING`), granel usado, granel con saldo y tope de frascos abiertos (suma de altas previas).
- **Ledger:** lote nuevo `available`, sin padre, con `received_at` del original (FIFO) y los cuatro campos de moneda copiados; entrada `adjustment` positiva con `total_cost_pyg`, `reference_type = 'lot_restoration'`. Una entrada no registra capas.
- **Bloqueo (RN-RES-07):** variantes (sellada y granel) y después los lotes (abierto y granel hijo) por id ascendente, antes de leer saldo y lo ya repuesto.
- **Pruebas:** integración con Postgres real (caso 22 de punta a punta, USD, rechazos, 404/403, idempotencia, bloqueo del lote abierto y del granel, carrera con 4 altas y pool de 8, `v_balance_drift` en cero), dominio, contrato y 5 mutaciones.
- **Residuo de redondeo:** con un costo que no divide al volumen, la baja del granel valúa el costo por ml redondeado y el alta repone el costo entero del frasco: a lo sumo la mitad de los ml en Gs. por ciclo (1 Gs. con 1.496.501 sobre 100 ml). Fijado por una prueba y **confirmado por José el 2026-12-08** (RN-LOT-06, #148).
- **Fuera de alcance:** E06c (pantalla), C11c (costo declarado), B24 (índice único parcial de `lot_restoration`).

**PRs:** #142

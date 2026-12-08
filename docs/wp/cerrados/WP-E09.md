# WP-E09 — Módulo compras y sourcing en el admin

**Estado:** ☑ hecho · **Bloque:** E · **Depende de:** C14–C16, E04 · [Índice](../../backlog.md)

## Paquete

Módulo compras y sourcing en el admin

## Criterio de aceptación

Costo puesto y margen recalculados **en vivo** al cargar flete, antes de confirmar. **La parte de sourcing ya tiene un cimiento:** `apps/admin/src/routes/Sourcing.tsx` (WP-C16) es una vista previa standalone, sin persistencia, con el mismo cálculo en el cliente que este WP necesita. E09 la integra contra la API real de WP-C16b (habilita Guardar/Convertir) en vez de reescribirla desde cero — no la descarta.

## Resolución (resumen)

**Resolución (E09, 2026-12-08; cierra también C16d).**

- **Rutas nuevas** (lazy, `Guard` y `check-route-chunks`): `/compras` (órdenes, `market.purchase_order:read`), `/compras/:id` (líneas con precio, historial y transiciones de `canTransitionPurchaseOrder` según permisos; aprobar va por `approve`), `/compras/recepciones/:id` (recepción con costos; contabilizar con `:read` + `:receive`) y `/recepcion` (depósito, `:receive`: orden por código, borrador con cantidades, lote, vencimiento y seriales, **sin ningún precio**; cancelar borrador).
- **En vivo (frontend-spec §8.7):** la recepción recalcula costo puesto con `costReceipt` y margen con `projectUnitMargin`, extraída de `projectLine` en `packages/domain/src/sourcing/scenario.ts` sin cambio de comportamiento (la misma fórmula RN-SRC-02, no una copia). Contabilizar lleva `Idempotency-Key`, reusada al reintentar.
- **Sourcing (C16d):** «Guardar» llama a `market.sourcing.create`; «Convertir» abre el diálogo (proveedor, código, alternativa) y llama a `convert` con `Idempotency-Key`, solo sobre el escenario recién guardado y sin cambios, o desde la lista de guardados (proyección del servidor).
- **Errores:** `purchasingErrors.ts` traduce 403/404/409 (incluye `CONFLICT_SCENARIO_SUPPLIER_MISMATCH`, `CONFLICT_RECEIPT_LINE_VARIANT`, `CONFLICT_RECEIPT_NOT_DRAFT`, `CONFLICT_SCENARIO_ALREADY_CONVERTED`) y distingue el resultado incierto.
- **Formato:** `formatMoneyMinor` y `formatDecimal` en `packages/ui/format/money.ts`. Lo que se escribe sigue la convención con que se muestra (coma decimal, punto solo de miles); lo ambiguo («140.50») se rechaza y el importe interpretado se ve al lado del campo.
- **Pruebas:** 78 nuevas del admin (vista, errores, cuatro pantallas, Sourcing y guardas de `App`), 5 de dominio y 5 de formato; humo `e2e/specs/compras.spec.ts` (transiciones, recepción del depósito, vista previa sin contabilizar, guardar escenario), con limpieza en `afterEach`.
- **Fuera de alcance:** E09b (alta de proveedores y órdenes manuales), E09c (selector de variante y borrar escenario en sourcing), C15g (`Idempotency-Key` al crear el borrador; hoy un resultado incierto relee la lista y avisa). E06c sigue abierto: es de inventario.
- **Decisiones provisionales:** tres filas de E09 en `docs/decisiones-provisionales.md`.

**PRs:** #146

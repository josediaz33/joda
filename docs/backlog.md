# Backlog

**WPs** (`WP-<bloque><nn>`): ☐ pendiente · ◐ en curso · ☑ hecho. Detalle, toma y cierre: [`wp/README.md`](wp/README.md).

---

## Bloque A — Fundación

| Estado | WP                              | Título                                    | Depende de |
| ------ | ------------------------------- | ----------------------------------------- | ---------- |
| ☑      | [WP-A01](wp/cerrados/WP-A01.md) | Monorepo base: pnpm, Turborepo, tsconfig… | —          |
| ☑      | [WP-A02](wp/cerrados/WP-A02.md) | Esqueleto de los tres apps y su pipeline  | A01        |
| ☑      | [WP-A03](wp/cerrados/WP-A03.md) | domain: Money, Quantity, Percentage…      | A01        |
| ☑      | [WP-A04](wp/cerrados/WP-A04.md) | domain/tax: IVA sobre precio incluido…    | A03        |
| ☑      | [WP-A05](wp/cerrados/WP-A05.md) | domain: costo puesto y prorrateo          | A03        |
| ☑      | [WP-A06](wp/cerrados/WP-A06.md) | domain/inventory: selección de lotes…     | A03        |
| ☑      | [WP-A07](wp/cerrados/WP-A07.md) | domain/decant: planificación, merma…      | A03, A06   |
| ☑      | [WP-A08](wp/cerrados/WP-A08.md) | domain: máquinas de estado                | A03        |
| ☑      | [WP-A09](wp/cerrados/WP-A09.md) | domain/sales: totales, descuentos, TTL…   | A03, A04   |
| ☑      | [WP-A10](wp/cerrados/WP-A10.md) | Dataset dorado: estructura y runner…      | A04–A09    |
| ☐      | [WP-A10b](wp/WP-A10b.md)        | Casos reales del dataset dorado           | A10, D01   |
| ☑      | [WP-A11](wp/cerrados/WP-A11.md) | contracts: esquemas Zod base…             | A03        |
| ☑      | [WP-A12](wp/cerrados/WP-A12.md) | Endurecer la excepción de lint de pureza… | A01, A06   |
| ☑      | [WP-A13](wp/cerrados/WP-A13.md) | domain: lotOpening.ts, conversión         | A03        |
| ☐      | [WP-A14](wp/WP-A14.md)          | domain/decant/waste.ts: merma evaporación | A07        |
| ☑      | [WP-A15](wp/cerrados/WP-A15.md) | packages/domain/decant,…                  | A07        |

## Bloque B — Esquema

| Estado | WP                                | Título                                 | Depende de |
| ------ | --------------------------------- | -------------------------------------- | ---------- |
| ☑      | [WP-B01](wp/cerrados/WP-B01.md)   | Las 10 migraciones en packages/db      | A01        |
| ☑      | [WP-B02](wp/cerrados/WP-B02.md)   | Seed: permisos, roles, cuentas, posteo | B01        |
| ☑      | [WP-B03](wp/cerrados/WP-B03.md)   | Suite de invariantes en el pipeline    | B01        |
| ☑      | [WP-B04](wp/cerrados/WP-B04.md)   | Prisma por introspección + db:pull…    | B01        |
| ☑      | [WP-B05](wp/cerrados/WP-B05.md)   | Testcontainers: base por corrida…      | B01        |
| ☑      | [WP-B06](wp/cerrados/WP-B06.md)   | Prueba de aislamiento RLS con joda_api | B01, B05   |
| ☑      | [WP-B07](wp/cerrados/WP-B07.md)   | docker-compose.yml: Postgres y Redis…  | B01        |
| ☑      | [WP-B08](wp/cerrados/WP-B08.md)   | Barrido de RLS en las tablas de app.*  | B06        |
| ☑      | [WP-B08b](wp/cerrados/WP-B08b.md) | Pruebas de RLS por tabla               | B08        |
| ☑      | [WP-B08c](wp/cerrados/WP-B08c.md) | FK entre tablas sin verificar tenant   | B08b       |
| ☑      | [WP-B09](wp/cerrados/WP-B09.md)   | Auditar search_path en disparadores    | C10        |
| ☑      | [WP-B09b](wp/cerrados/WP-B09b.md) | Revocar escritura directa de joda_api… | B09        |
| ☑      | [WP-B10](wp/cerrados/WP-B10.md)   | RLS permisivo a políticas restrictivas | B08        |
| ☑      | [WP-B11](wp/cerrados/WP-B11.md)   | Permiso de escritura, tablas sensibles | B10        |
| ☑      | [WP-B11b](wp/cerrados/WP-B11b.md) | Escritura en sourcing_scenarios        | B11        |
| ☑      | [WP-B11c](wp/cerrados/WP-B11c.md) | Permisos de escritura sobre roles y…   | B11        |
| ☑      | [WP-B11d](wp/cerrados/WP-B11d.md) | Permisos en tablas hijas y ledger      | B11        |
| ☑      | [WP-B11e](wp/cerrados/WP-B11e.md) | movement_cost_allocations: permiso…    | B11d       |
| ☑      | [WP-B11f](wp/cerrados/WP-B11f.md) | Lectura de inventory_movements y de…   | B11d       |
| ☑      | [WP-B11g](wp/cerrados/WP-B11g.md) | Costos y snapshots ocultos al vendedor | B11f       |
| ☐      | [WP-B11h](wp/WP-B11h.md)          | journal_lines se lee y se escribe por… | B11        |
| ☐      | [WP-B11i](wp/WP-B11i.md)          | Contract: borrar cogs_pyg de la venta  | B11g       |
| ☐      | [WP-B11j](wp/WP-B11j.md)          | El COGS de venta cuadra con sus capas  | B11g       |
| ☐      | [WP-B11k](wp/WP-B11k.md)          | El depósito sin costos de lote ni del… | B11g       |
| ☐      | [WP-B11l](wp/WP-B11l.md)          | list_sale_allocation_lots sin costo    | B11g       |
| ☑      | [WP-B12](wp/cerrados/WP-B12.md)   | Auditar vistas de app contra RLS       | B10        |
| ☑      | [WP-B12b](wp/cerrados/WP-B12b.md) | v_stock_available, RLS y el catálogo…  | B12        |
| ☑      | [WP-B13](wp/cerrados/WP-B13.md)   | Endurecer has_permission               | B10        |
| ☑      | [WP-B14](wp/cerrados/WP-B14.md)   | Inmutabilidad contable completa        | B10        |
| ☑      | [WP-B14b](wp/cerrados/WP-B14b.md) | Un asiento se revierte una sola vez    | B14        |
| ☑      | [WP-B15](wp/cerrados/WP-B15.md)   | db:reset conserva el uso de public     | B12        |
| ☑      | [WP-B16](wp/cerrados/WP-B16.md)   | Revocar escritura de joda_api: vistas… | B09b       |
| ☑      | [WP-B17](wp/cerrados/WP-B17.md)   | CHECK en product_variants              | E05        |
| ☑      | [WP-B18](wp/cerrados/WP-B18.md)   | Planificar decant sin leer lotes ni…   | B11d       |
| ☑      | [WP-B18b](wp/cerrados/WP-B18b.md) | Atar decant_work_orders a la línea…    | B18        |
| ☑      | [WP-B18c](wp/cerrados/WP-B18c.md) | decant_work_orders exige permiso…      | B18        |
| ☐      | [WP-B18d](wp/WP-B18d.md)          | SELECT de órdenes de decant: audiencia | B18c       |
| ☑      | [WP-B19](wp/cerrados/WP-B19.md)   | categories sin ciclos, con path (base) | E05b       |
| ☑      | [WP-B20](wp/cerrados/WP-B20.md)   | Invariante: unidad serializada…        | C08d       |
| ☐      | [WP-B20b](wp/WP-B20b.md)          | updateVariant, JSDoc y check-serials   | B20        |
| ☐      | [WP-B21](wp/WP-B21.md)            | Escribir tenants/reservas sin permiso  | C18b       |
| ☐      | [WP-B22](wp/WP-B22.md)            | Congelar columnas: decant_work_orders  | B18c       |
| ☐      | [WP-B23](wp/WP-B23.md)            | Deadlock de categories: cargas y API   | B19        |
| ☐      | [WP-B24](wp/WP-B24.md)            | Índice único parcial: lot_restoration  | C11b       |
| ☐      | [WP-B25](wp/WP-B25.md)            | Leer customers por permiso en la base  | E08c       |
| ☐      | [WP-B26](wp/WP-B26.md)            | search_path de app.vat_from_gross      | C22        |

## Bloque C — API

| Est. | WP                                | Título                                      | Depende de     |
| ---- | --------------------------------- | ------------------------------------------- | -------------- |
| ☑    | [WP-C01](wp/cerrados/WP-C01.md)   | Fastify + tRPC y contexto de petición       | A11, B04       |
| ☑    | [WP-C02](wp/cerrados/WP-C02.md)   | withTenantTx: transacción con contexto…     | C01, B06       |
| ☑    | [WP-C03](wp/cerrados/WP-C03.md)   | Autenticación de personal                   | C01            |
| ☐    | [WP-C03b](wp/WP-C03b.md)          | Verificar el adaptador de Supabase Auth…    | C03, F00b      |
| ☐    | [WP-C03c](wp/WP-C03c.md)          | verifyMfaChallenge puede deshacer un logout | C03, C04       |
| ☑    | [WP-C04](wp/cerrados/WP-C04.md)   | Segundo factor obligatorio para personal    | C03            |
| ☐    | [WP-C04b](wp/WP-C04b.md)          | Segundo factor: anti-replay del TOTP        | C04            |
| ☑    | [WP-C05](wp/cerrados/WP-C05.md)   | Permisos con caché en Redis y regla de 404  | C03            |
| ☑    | [WP-C06](wp/cerrados/WP-C06.md)   | Idempotencia con idempotency_keys           | C02            |
| ☑    | [WP-C07](wp/cerrados/WP-C07.md)   | Auditoría: audit_log en la transacción…     | C02            |
| ☑    | [WP-C08](wp/cerrados/WP-C08.md)   | Catálogo: productos, verticales…            | C02            |
| ☑    | [WP-C08b](wp/cerrados/WP-C08b.md) | Tenant de brandId y otras referencias       | C08, B08       |
| ☑    | [WP-C08c](wp/cerrados/WP-C08c.md) | Traducir el unique violado de Prisma        | C08            |
| ☑    | [WP-C08d](wp/cerrados/WP-C08d.md) | variant.update no protege is_serialized     | C08, C12       |
| ☑    | [WP-C08e](wp/cerrados/WP-C08e.md) | Camino para activar un producto             | C08, C05       |
| ☑    | [WP-C08f](wp/cerrados/WP-C08f.md) | variant.update y requires_serial            | C08, E05c      |
| ☑    | [WP-C08g](wp/cerrados/WP-C08g.md) | Publicación y despublicación del catálogo   | C08, E05       |
| ☑    | [WP-C08h](wp/cerrados/WP-C08h.md) | Variantes al cambiar requires_serial (José) | C08f           |
| ☑    | [WP-C08i](wp/cerrados/WP-C08i.md) | variant.update: isSerialized en variante ml | C08f           |
| ☐    | [WP-C08j](wp/WP-C08j.md)          | Formato del slug del catálogo y tags        | C08, E05b      |
| ☑    | [WP-C08k](wp/cerrados/WP-C08k.md) | Mostrar u ocultar una categoría exige…      | C08g, E05b     |
| ☐    | [WP-C08l](wp/WP-C08l.md)          | Alta de producto y reubicar categorías…     | C08, E05b      |
| ☑    | [WP-C08m](wp/cerrados/WP-C08m.md) | De qué variante se sirve una bajo pedido    | C08b           |
| ☑    | [WP-C08n](wp/cerrados/WP-C08n.md) | Publicar: producto activo y con variante…   | C08g           |
| ☑    | [WP-C08o](wp/cerrados/WP-C08o.md) | Unidades registradas traban requiresSerial  | C08h           |
| ☐    | [WP-C08p](wp/WP-C08p.md)          | product.update no deja un producto sin…     | C08, C08g      |
| ☑    | [WP-C08q](wp/cerrados/WP-C08q.md) | Reactivar un producto archivado             | C08e           |
| ☐    | [WP-C08r](wp/WP-C08r.md)          | Ocultar la última variante (decisión José)  | C08n           |
| ☐    | [WP-C08s](wp/WP-C08s.md)          | Pulido de la guarda de «a no» de WP-C08h    | C08h           |
| ☑    | [WP-C08t](wp/cerrados/WP-C08t.md) | Procedencia de reglas en las decisiones     | C08k, C08m–o   |
| ☑    | [WP-C08u](wp/cerrados/WP-C08u.md) | Pulido de C08i: bajas de la revisión        | C08i           |
| ☐    | [WP-C08v](wp/WP-C08v.md)          | CHECK violado vía cliente tipado de Prisma  | C06, C08       |
| ☐    | [WP-C08w](wp/WP-C08w.md)          | Pulido de C08k: bajas de la revisión        | C08k           |
| ☑    | [WP-C08x](wp/cerrados/WP-C08x.md) | Pulido de C08n: bajas de la revisión        | C08n           |
| ☐    | [WP-C08y](wp/WP-C08y.md)          | Pulido de C08q: bajas de la revisión        | C08q           |
| ☐    | [WP-C08z](wp/WP-C08z.md)          | Pulido de C08m: bajas de la revisión        | C08m           |
| ☐    | [WP-C08aa](wp/WP-C08aa.md)        | Pulido de C08y: bajas de la revisión        | C08y           |
| ☐    | [WP-C08ab](wp/WP-C08ab.md)        | El componente de un BOM no se valida        | C08, C13       |
| ☑    | [WP-C09](wp/cerrados/WP-C09.md)   | Catálogo: medios y subida con validación…   | C08            |
| ☑    | [WP-C10](wp/cerrados/WP-C10.md)   | Inventario: saldos, ajustes y movimientos…  | C02, A06       |
| ☑    | [WP-C11](wp/cerrados/WP-C11.md)   | Módulo inventario: apertura de frasco       | C10, A07       |
| ☑    | [WP-C11b](wp/cerrados/WP-C11b.md) | Inventario: alta de lote sellado por ajuste | C11            |
| ☐    | [WP-C11c](wp/WP-C11c.md)          | Alta de lote por ajuste con costo declarado | C11b           |
| ☑    | [WP-C12](wp/cerrados/WP-C12.md)   | Módulo inventario: unidades serializadas    | C10            |
| ☑    | [WP-C13](wp/cerrados/WP-C13.md)   | Fraccionamiento: planificación y órdenes…   | C11, A07, B11d |
| ☐    | [WP-C13b](wp/WP-C13b.md)          | Fraccionamiento para stock                  | C13            |
| ☑    | [WP-C13c](wp/cerrados/WP-C13c.md) | Cancelar una orden de fraccionamiento       | C13            |
| ☑    | [WP-C13d](wp/cerrados/WP-C13d.md) | Disponibilidad bajo pedido por API          | C13, A07       |
| ☑    | [WP-C13e](wp/cerrados/WP-C13e.md) | Residuo no recuperable al agotar un frasco  | C13, A07       |
| ☐    | [WP-C13f](wp/WP-C13f.md)          | Decant: insumo consumido de varios lotes    | C13, A06       |
| ☐    | [WP-C13g](wp/WP-C13g.md)          | Seguimiento de la 3.ª revisión de C13       | C13            |
| ☐    | [WP-C13h](wp/WP-C13h.md)          | decant.list: producto, variante y venta…    | C13            |
| ☑    | [WP-C13i](wp/cerrados/WP-C13i.md) | Venta cobrada con orden de decant cancelada | C13c           |
| ☐    | [WP-C13j](wp/WP-C13j.md)          | Residuo del frasco al ajustar y cancelar    | C13e           |
| ☐    | [WP-C13k](wp/WP-C13k.md)          | Cascada de órdenes: segunda sonda NOWAIT    | C13c           |
| ☐    | [WP-C13l](wp/WP-C13l.md)          | Avanzar venta paid con decants sin cumplir  | C13i           |
| ☑    | [WP-C13m](wp/cerrados/WP-C13m.md) | Bajas de #129: pruebas y notas de C13j      | C13e           |
| ☑    | [WP-C14](wp/cerrados/WP-C14.md)   | Compras: proveedores, órdenes y estados     | C02, A08       |
| ☑    | [WP-C15](wp/cerrados/WP-C15.md)   | Compras: recepciones, prorrateo y lotes     | C14, A05, B11d |
| ☐    | [WP-C15b](wp/WP-C15b.md)          | Reabrir orden enviada (decisión José)       | C15            |
| ☐    | [WP-C15c](wp/WP-C15c.md)          | Recepción: prorrateo por volumen            | C15            |
| ☐    | [WP-C15d](wp/WP-C15d.md)          | Recepción: editar borrador y código         | C15            |
| ☐    | [WP-C15e](wp/WP-C15e.md)          | Recepción: el proveedor entrega de menos    | C15            |
| ☐    | [WP-C15f](wp/WP-C15f.md)          | Recepción: cordura del fx y tope de gastos  | C15            |
| ☐    | [WP-C15g](wp/WP-C15g.md)          | Recepción: Idempotency-Key en el borrador   | C15            |
| ☑    | [WP-C16](wp/cerrados/WP-C16.md)   | Módulo sourcing: escenarios y comparación   | C14, A05       |
| ☑    | [WP-C16b](wp/cerrados/WP-C16b.md) | Sourcing: persistencia y conversión a OC    | C16, C14       |
| ☐    | [WP-C16c](wp/WP-C16c.md)          | Pulido de la vista previa de sourcing       | C16            |
| ☑    | [WP-C16d](wp/cerrados/WP-C16d.md) | Admin: guardar y convertir escenarios       | C16b           |
| ☐    | [WP-C16e](wp/WP-C16e.md)          | Sourcing: IVA por línea y compare servidor  | C16b           |
| ☑    | [WP-C17](wp/cerrados/WP-C17.md)   | Ventas: pedidos, líneas, totales, IVA       | C02, A09       |
| ☑    | [WP-C17b](wp/cerrados/WP-C17b.md) | Canales de venta del tenant                 | C17            |
| ☐    | [WP-C17c](wp/WP-C17c.md)          | Pulido de ventas: bajas de la revisión      | C17            |
| ☐    | [WP-C17d](wp/WP-C17d.md)          | Canales de venta: escritura con permiso     | C17b           |
| ☑    | [WP-C18](wp/cerrados/WP-C18.md)   | Ventas: reservas con TTL y liberación       | C17, A09       |
| ☑    | [WP-C18a](wp/cerrados/WP-C18a.md) | Variante de la reserva = la del lote…       | C12, B08c      |
| ☑    | [WP-C18b](wp/cerrados/WP-C18b.md) | Ventas: reservas, TTL, job de liberación…   | C18a, C13, B18 |
| ☐    | [WP-C18c](wp/WP-C18c.md)          | Inserts multivariante sin el orden de la FK | C18b           |
| ☐    | [WP-C18d](wp/WP-C18d.md)          | v_stock_available cuenta lotes no vendibles | C18b           |
| ☐    | [WP-C18e](wp/WP-C18e.md)          | TTL de reservas por tenant desde la API…    | C18b, B21      |
| ☑    | [WP-C19](wp/cerrados/WP-C19.md)   | Ventas: confirmación, consumo, COGS         | C18b, C13, B18 |
| ☑    | [WP-C19b](wp/cerrados/WP-C19b.md) | El decant completa el costo de su línea     | C19, C13       |
| ☐    | [WP-C19c](wp/WP-C19c.md)          | Venta de una variante con política manual   | C19            |
| ☐    | [WP-C19d](wp/WP-C19d.md)          | Confirmación: modo de bloqueo en un lugar…  | C19            |
| ☐    | [WP-C19e](wp/WP-C19e.md)          | Venta: integridad de línea del movimiento…  | C19            |
| ☐    | [WP-C19f](wp/WP-C19f.md)          | Confirmación: bucles, timeouts y humo…      | C19, E07c      |
| ☑    | [WP-C19g](wp/cerrados/WP-C19g.md) | Decant antes del cobro y pedido trabado     | C19b, C13c     |
| ☐    | [WP-C19h](wp/WP-C19h.md)          | Invariante: COGS del pedido = Σ de líneas   | C19b           |
| ☐    | [WP-C19i](wp/WP-C19i.md)          | Guarda `paid` del decant con preparing      | C19g           |
| ☑    | [WP-C20](wp/cerrados/WP-C20.md)   | Módulo ventas: señas y aplicación           | C17, A09       |
| ☐    | [WP-C20b](wp/WP-C20b.md)          | Seña en moneda extranjera                   | C20            |
| ☐    | [WP-C20c](wp/WP-C20c.md)          | Revertir la aplicación de una seña          | C20, T04, H01  |
| ☐    | [WP-C20d](wp/WP-C20d.md)          | RLS de unposted_events y deposit.refunded   | C20            |
| ☐    | [WP-C20e](wp/WP-C20e.md)          | Retención de stock por seña (deposit_hold)  | C20, C18b      |
| ☐    | [WP-C20f](wp/WP-C20f.md)          | Reporte de señas vencidas (RN-SEN-04)       | C20            |
| ☐    | [WP-C20g](wp/WP-C20g.md)          | Replay de deposit.refund y permiso del rol  | C20            |
| ☐    | [WP-C20h](wp/WP-C20h.md)          | Trigger de tenant con NULL y FK de señas    | C20            |
| ☐    | [WP-C20i](wp/WP-C20i.md)          | Cancelar con señas: 23514 y su código       | C20            |
| ☑    | [WP-C21](wp/cerrados/WP-C21.md)   | Módulo ventas: anulación por reversión      | C19            |
| ☐    | [WP-C21b](wp/WP-C21b.md)          | Anular pedido con decants (caso 13)         | C21, C13c      |
| ☐    | [WP-C21c](wp/WP-C21c.md)          | Anulación: asientos, señas, cobro y fiscal  | T04, H01, C23  |
| ☑    | [WP-C21d](wp/cerrados/WP-C21d.md) | Liberar unidad serializada (inspección)     | C21            |
| ☐    | [WP-C21e](wp/WP-C21e.md)          | Anulación: orden de bloqueo y despliegue    | C21            |
| ☐    | [WP-C21f](wp/WP-C21f.md)          | Baja contable de unidad serializada dañada  | C21d           |
| ☐    | [WP-C21g](wp/WP-C21g.md)          | Salida de quarantine, damaged o refurbished | C21d           |
| ☐    | [WP-C21h](wp/WP-C21h.md)          | Política por comando en serialized_units    | C21d, B11      |
| ☐    | [WP-C21i](wp/WP-C21i.md)          | El disponible excluye lotes no vendibles    | C21d           |
| ☑    | [WP-C22](wp/cerrados/WP-C22.md)   | Contabilidad: plan de cuentas, caja, arqueo | C02            |
| ☑    | [WP-C22b](wp/cerrados/WP-C22b.md) | Absorbido por T04: cobros a la caja         | C22, C19       |
| ☐    | [WP-C22c](wp/WP-C22c.md)          | Administrar el plan de cuentas              | C22            |
| ☐    | [WP-C22d](wp/WP-C22d.md)          | Borrar `cash_movements` (contract)          | T01            |
| ☐    | [WP-C23](wp/WP-C23.md)            | Fiscal: documentos, adaptador, puerto       | C17            |
| ☑    | [WP-C24](wp/cerrados/WP-C24.md)   | Seguridad: administrar usuarios y roles     | C05, B11c, B20 |
| ☐    | [WP-C24b](wp/WP-C24b.md)          | staff_users exige settings.user:write       | C24            |
| ☐    | [WP-C24c](wp/WP-C24c.md)          | Invitar a una persona por correo            | C24            |
| ☐    | [WP-C24d](wp/WP-C24d.md)          | Una sesión revocada no vuelve a vivir       | C24            |
| ☐    | [WP-C24e](wp/WP-C24e.md)          | Unicidad global del correo del personal     | C24            |
| ☐    | [WP-C24f](wp/WP-C24f.md)          | Paridad: pares de permisos y políticas      | C24            |
| ☐    | [WP-C24g](wp/WP-C24g.md)          | Tope de escalada de C24 en la base          | C24            |
| ☑    | [WP-C25](wp/cerrados/WP-C25.md)   | Observabilidad: bitácoras e identificador…  | C01            |
| ☐    | [WP-C25b](wp/WP-C25b.md)          | Alertas de negocio (las seis de RNF-OBS-03) | C25            |
| ☐    | [WP-C25c](wp/WP-C25c.md)          | Errores a un seguimiento externo            | C25            |
| ☐    | [WP-C25d](wp/WP-C25d.md)          | Admin: id de la petición en los errores     | C25            |
| ☐    | [WP-C25e](wp/WP-C25e.md)          | Índice en audit_log.request_id (migración)  | C25            |
| ☑    | [WP-C26](wp/cerrados/WP-C26.md)   | CSRF de doble envío en mutaciones del admin | C03, C04       |
| ☐    | [WP-C26b](wp/WP-C26b.md)          | POST multipart a /trpc responde 500, no 415 | C01            |
| ☐    | [WP-C27](wp/WP-C27.md)            | inventory.lot.list: lotes de una variante…  | C10            |
| ☐    | [WP-C28](wp/WP-C28.md)            | lot.open devuelve costos a quien no debe…   | C11, B11       |
| ☐    | [WP-C29](wp/WP-C29.md)            | Replay de inventory.adjustment.create con…  | C10            |
| ☑    | [WP-M01](wp/cerrados/WP-M01.md)   | Tarea de mantenimiento                      | —              |
| ☐    | [WP-M02](wp/WP-M02.md)            | Login de personal con más de un tenant…     | —              |
| ☐    | [WP-M03](wp/WP-M03.md)            | Límite de tasa general                      | —              |
| ☑    | [WP-M04](wp/cerrados/WP-M04.md)   | Vitest: ERR_PACKAGE_IMPORT_NOT_DEFINED      | —              |
| ☐    | [WP-M05](wp/WP-M05.md)            | Estabilizar bajo carga: test de colores de… | —              |
| ☑    | [WP-M06](wp/cerrados/WP-M06.md)   | Excluir apps/api/dist de Vitest…            | M01            |
| ☐    | [WP-M07](wp/WP-M07.md)            | Excluir dist/ de Vitest en @joda/contracts  | M01            |
| ☐    | [WP-M08](wp/WP-M08.md)            | Regenerar solo el cliente de Prisma…        | —              |
| ☐    | [WP-M09](wp/WP-M09.md)            | Mapa del asiento: base y dominio            | B14            |
| ☐    | [WP-M10](wp/WP-M10.md)            | Tipado tRPC de punta a punta para el admin  | E04            |
| ☑    | [WP-M11](wp/cerrados/WP-M11.md)   | Paridad entre permisos de contratos y seed  | C05, E04       |
| ☐    | [WP-M12](wp/WP-M12.md)            | Chequeo de migraciones consecutivas…        | B03            |
| ☐    | [WP-M13](wp/WP-M13.md)            | Cabos documentales de la revisión cruzada…  | B11f           |
| ☑    | [WP-M14](wp/cerrados/WP-M14.md)   | Mensajes de Zod en español en el admin      | E05, E05b      |
| ☑    | [WP-M15](wp/cerrados/WP-M15.md)   | Módulo común de auxiliares de pruebas…      | C08d, E05b     |
| ☑    | [WP-M16](wp/cerrados/WP-M16.md)   | Prueba de market supera el límite de 5 s…   | M15            |
| ☑    | [WP-M17](wp/cerrados/WP-M17.md)   | Probar el foco de las acciones del admin…   | E05b, C08e     |
| ☑    | [WP-M18](wp/cerrados/WP-M18.md)   | Entorno local probable de punta a punta     | C09, E04       |
| ☐    | [WP-M19](wp/WP-M19.md)            | Que pnpm db:* lea .env.local                | M18            |
| ☐    | [WP-M20](wp/WP-M20.md)            | Separar credenciales privilegiadas del env… | M18            |
| ☐    | [WP-M21](wp/WP-M21.md)            | Endurecer el job E2E smoke del CI           | M18            |
| ☐    | [WP-M22](wp/WP-M22.md)            | E2E smoke no ejercita «datos sin…»          | M18            |
| ☐    | [WP-M23](wp/WP-M23.md)            | assertLocalDiskStorage en producción…       | C09            |
| ☑    | [WP-M24](wp/cerrados/WP-M24.md)   | Fallos intermitentes de Playwright…         | M18, E04b      |
| ☐    | [WP-M25](wp/WP-M25.md)            | Prueba de seedDecantFixtureSale             | E07            |
| ☐    | [WP-M26](wp/WP-M26.md)            | Pruebas de findLotIdByCode y de la siembra… | E06            |
| ☐    | [WP-M27](wp/WP-M27.md)            | formatQuantity pluraliza por valor absoluto | E03            |
| ☑    | [WP-M28](wp/cerrados/WP-M28.md)   | Documentar Claude solo y el modo bloque…    | —              |
| ☑    | [WP-M29](wp/cerrados/WP-M29.md)   | Cabos del cierre del Bloque 2               | M18–M28        |
| ☐    | [WP-M30](wp/WP-M30.md)            | next-env.d.ts versionado se modifica solo…  | —              |
| ☑    | [WP-M31](wp/cerrados/WP-M31.md)   | Dieta de contexto: backlog como índice…     | —              |
| ☑    | [WP-M32](wp/cerrados/WP-M32.md)   | Backlog por debajo de 40 KB (de WP-M31)     | —              |
| ☑    | [WP-M33](wp/cerrados/WP-M33.md)   | Decisiones provisionales < 60 KB            | —              |
| ☐    | [WP-M34](wp/WP-M34.md)            | Foco de botones con forced-colors           | M17            |

## Bloque T — Tesorería

| Estado | WP                                | Título                    | Depende de    |
| ------ | --------------------------------- | ------------------------- | ------------- |
| ☑      | [WP-T01](wp/cerrados/WP-T01.md)   | Cuentas financieras       | C22           |
| ☑      | [WP-T02](wp/cerrados/WP-T02.md)   | Categorías de movimiento  | T01           |
| ☑      | [WP-T03](wp/cerrados/WP-T03.md)   | Transferencias            | T01           |
| ☑      | [WP-T04](wp/cerrados/WP-T04.md)   | Cobros y señas a cuenta   | T02, C19, C20 |
| ☐      | [WP-T04b](wp/WP-T04b.md)          | Paginar la caja           | T04           |
| ☐      | [WP-T04c](wp/WP-T04c.md)          | Cobro repartido y vuelto  | T04           |
| ☐      | [WP-T04d](wp/WP-T04d.md)          | Cobro obligatorio         | T04, T06b     |
| ☑      | [WP-T05](wp/cerrados/WP-T05.md)   | Egresos y pago proveedor  | T02, C14      |
| ☐      | [WP-T05b](wp/WP-T05b.md)          | Adjunto del comprobante   | T05           |
| ☐      | [WP-T05c](wp/WP-T05c.md)          | Cancelar orden con pagos  | T05           |
| ☑      | [WP-T06](wp/cerrados/WP-T06.md)   | Tesorería en el admin     | T01–T05       |
| ☑      | [WP-T06b](wp/cerrados/WP-T06b.md) | Pantallas de cobro y pago | T06           |
| ☐      | [WP-T06c](wp/WP-T06c.md)          | Neto al vendedor          | T06b          |
| ☐      | [WP-T07](wp/WP-T07.md)            | Conciliación del extracto | T06           |
| ☐      | [WP-T08](wp/WP-T08.md)            | Ver y corregir un cobro   | T04, T06b     |
| ☐      | [WP-T09](wp/WP-T09.md)            | Efectivo sin negativo     | T05           |

## Paridad con el v2

[Matriz](paridad-v2.md): compuerta de F02. Dashboard: E15 y E15b.

| Estado | WP                     | Título                   | Depende de |
| ------ | ---------------------- | ------------------------ | ---------- |
| ☐      | [WP-C30](wp/WP-C30.md) | Presupuestos y su PDF    | C17, E08e  |
| ☐      | [WP-C31](wp/WP-C31.md) | Tablero de entregas      | C13l, T04  |
| ☐      | [WP-C32](wp/WP-C32.md) | Marcas e imágenes        | E05        |
| ☐      | [WP-C33](wp/WP-C33.md) | Precio libre/venta parc. | C19        |
| ☐      | [WP-E19](wp/WP-E19.md) | CRM de clientes          | E08e       |
| ☐      | [WP-E20](wp/WP-E20.md) | Facturas y libro Excel   | C23        |
| ☐      | [WP-E21](wp/WP-E21.md) | Utilidades               | T06        |
| ☐      | [WP-E22](wp/WP-E22.md) | Listados y mínimos       | E06, C27   |
| ☐      | [WP-E23](wp/WP-E23.md) | Decants: costo/historial | E07, B11g  |
| ☐      | [WP-E24](wp/WP-E24.md) | Catálogo para compartir  | E05        |
| ☐      | [WP-E25](wp/WP-E25.md) | Datos del negocio        | E04        |
| ☐      | [WP-D09](wp/WP-D09.md) | ETL: clientes y el resto | D03, C30   |

## Bloque D — Migración

| Estado | WP                     | Título                                 | Depende de |
| ------ | ---------------------- | -------------------------------------- | ---------- |
| ☐      | [WP-D01](wp/WP-D01.md) | exportSnapshot.ts en el admin v2       | —          |
| ☐      | [WP-D02](wp/WP-D02.md) | ETL idempotente con legacy_map         | B01, D01   |
| ☐      | [WP-D03](wp/WP-D03.md) | ETL: catálogo, variantes, BOM          | D02        |
| ☐      | [WP-D04](wp/WP-D04.md) | ETL: proveedores, órdenes históricas   | D02        |
| ☐      | [WP-D05](wp/WP-D05.md) | ETL: movimientos de apertura por saldo | D03        |
| ☐      | [WP-D06](wp/WP-D06.md) | ETL: imágenes base64 a almacenamiento… | D03        |
| ☐      | [WP-D07](wp/WP-D07.md) | ETL: ventas históricas y saldo de caja | D04–05,D09 |
| ☐      | [WP-D08](wp/WP-D08.md) | Reporte de reconciliación              | D03–D07    |

## Bloque E — Backoffice

| Estado | WP                                | Título                                 | Depende de    |
| ------ | --------------------------------- | -------------------------------------- | ------------- |
| ☑      | [WP-E01](wp/cerrados/WP-E01.md)   | Tokens de diseño: paleta, tipos…       | A01           |
| ☑      | [WP-E02](wp/cerrados/WP-E02.md)   | ui/primitives: shadcn sobre Radix…     | E01           |
| ☑      | [WP-E03](wp/cerrados/WP-E03.md)   | ui/format: money, quantity, date con…  | A01           |
| ☑      | [WP-E04](wp/cerrados/WP-E04.md)   | Base del admin: rutas, sesión, <Can>…  | C05, E02      |
| ☑      | [WP-E05](wp/cerrados/WP-E05.md)   | Módulo catálogo en el admin            | C08, C09, E04 |
| ☑      | [WP-E05a](wp/cerrados/WP-E05a.md) | Valores de negocio por defecto en…     | C08           |
| ☑      | [WP-E05b](wp/cerrados/WP-E05b.md) | Árbol de categorías en el admin        | E05           |
| ☑      | [WP-E05c](wp/cerrados/WP-E05c.md) | Reloj con requires_serial (decisión…   | E05           |
| ☑      | [WP-E05d](wp/cerrados/WP-E05d.md) | Variante de reloj serializado…         | E05c          |
| ☑      | [WP-E05e](wp/cerrados/WP-E05e.md) | Aviso en el formulario del reloj       | C08h          |
| ☑      | [WP-E05f](wp/cerrados/WP-E05f.md) | Reloj: mostrar los details del 409…    | E05e          |
| ☑      | [WP-E05g](wp/cerrados/WP-E05g.md) | Pulido de E05e: bajas de la revisión   | E05e          |
| ☐      | [WP-E05h](wp/WP-E05h.md)          | Variantes con serie anteriores a E05d  | E05d          |
| ☐      | [WP-E05i](wp/WP-E05i.md)          | Editar producto: mandar solo lo que…   | E05f          |
| ☑      | [WP-E04b](wp/cerrados/WP-E04b.md) | La sesión admin sigue visible tras…    | E04           |
| ☐      | [WP-E04c](wp/WP-E04c.md)          | «Salir» del 2.º factor sin error…      | E04b          |
| ☑      | [WP-E06](wp/cerrados/WP-E06.md)   | Módulo inventario en el admin          | C10–C12, E04  |
| ☐      | [WP-E06b](wp/WP-E06b.md)          | Admin: listado de lotes por variante…  | E06, C27, C15 |
| ☐      | [WP-E06c](wp/WP-E06c.md)          | Admin: corregir una apertura errónea   | E06, C11b     |
| ☑      | [WP-E07](wp/cerrados/WP-E07.md)   | Módulo fraccionamiento en el admin     | C13, E04      |
| ☐      | [WP-E07b](wp/WP-E07b.md)          | Cola de decants: «Cancelar» y filtro…  | E07, C13c     |
| ☑      | [WP-E07c](wp/cerrados/WP-E07c.md) | Humo de decants con el contrato de C19 | C19           |
| ☐      | [WP-E07d](wp/WP-E07d.md)          | Confirmar o topear merma real alta     | E07           |
| ☐      | [WP-E07e](wp/WP-E07e.md)          | Humo de decants repetible: drenaje…    | E07c, C13c    |
| ☐      | [WP-E07f](wp/WP-E07f.md)          | Admin: mostrar que se cerró el frasco  | E07, C13e     |
| ☑      | [WP-E08](wp/cerrados/WP-E08.md)   | Módulo ventas en el admin              | C17–C21, E04  |
| ☑      | [WP-E08b](wp/cerrados/WP-E08b.md) | Inspección de relojes devueltos en el… | C21d, E08     |
| ☑      | [WP-E08c](wp/cerrados/WP-E08c.md) | Pedido: elegir cliente y unidad…       | E08           |
| ☑      | [WP-E08d](wp/cerrados/WP-E08d.md) | Pedido: total estimado antes de crear  | E08           |
| ☐      | [WP-E08e](wp/WP-E08e.md)          | Alta de clientes en el admin           | E08c          |
| ☑      | [WP-E09](wp/cerrados/WP-E09.md)   | Módulo compras y sourcing en el admin  | C14–C16, E04  |
| ☐      | [WP-E09b](wp/WP-E09b.md)          | Admin: alta de proveedores y OC manual | E09           |
| ☐      | [WP-E09c](wp/WP-E09c.md)          | Sourcing: variante por nombre, borrado | E09           |
| ☐      | [WP-E10](wp/WP-E10.md)            | Módulo contabilidad y caja en el admin | C22c,H01,E04  |
| ☐      | [WP-E11](wp/WP-E11.md)            | Reportes con Recharts                  | C25,E04,B11g  |
| ☐      | [WP-E12](wp/WP-E12.md)            | Accesibilidad admin: foco, teclado…    | E04           |
| ☐      | [WP-E13](wp/WP-E13.md)            | El admin envía Idempotency-Key…        | E06, E07      |
| ☑      | [WP-E14](wp/cerrados/WP-E14.md)   | Layout y navegación del admin; humo…   | E04           |
| ☑      | [WP-E15](wp/cerrados/WP-E15.md)   | Dashboard por rol                      | E14           |
| ☐      | [WP-E15b](wp/WP-E15b.md)          | Inicio: saldos, movimientos, entregas  | T06, C31      |
| ☐      | [WP-E15c](wp/WP-E15c.md)          | La API rechaza lotes tRPC largos (414) | —             |
| ☐      | [WP-E15d](wp/WP-E15d.md)          | Lint: prohibir `$queryRawUnsafe`       | —             |
| ☑      | [WP-E16](wp/cerrados/WP-E16.md)   | Venta rápida de mostrador              | E14, E08      |
| ☐      | [WP-E16b](wp/WP-E16b.md)          | Idempotency-Key al crear el pedido     | E16           |
| ☑      | [WP-E17](wp/cerrados/WP-E17.md)   | Responsivo: catálogo e inventario      | E14           |
| ☑      | [WP-E17b](wp/cerrados/WP-E17b.md) | Responsivo: ventas y caja              | E16           |
| ☑      | [WP-E17c](wp/cerrados/WP-E17c.md) | Responsivo: compras, admin e ingreso   | E14           |
| ☑      | [WP-E18](wp/cerrados/WP-E18.md)   | Pulido: estados, formatos, foco        | E15–E17c      |
| ☐      | [WP-E18b](wp/WP-E18b.md)          | Humo a 700 px; anuncio de «Cargando»   | E18           |

## Bloque F — Corte

| Estado | WP                       | Título                               | Depende de           |
| ------ | ------------------------ | ------------------------------------ | -------------------- |
| ☐      | [WP-F01](wp/WP-F01.md)   | Recuperación a un punto y simulacro… | B07                  |
| ☐      | [WP-F02](wp/WP-F02.md)   | Guion de corte y verificaciones…     | D08,T04c,T06c,T09,v2 |
| ☐      | [WP-F00](wp/WP-F00.md)   | Gestión de secretos de producción    | F01                  |
| ☐      | [WP-F00b](wp/WP-F00b.md) | Provisionar el proyecto de Supabase  | decisión de José     |
| ☐      | [WP-F03](wp/WP-F03.md)   | Ejecución del corte                  | F01, F02             |
| ☐      | [WP-F04](wp/WP-F04.md)   | Monitoreo de la primera semana…      | F03                  |

Notas: [notas-bloque-F](wp/notas-bloque-F.md).

## Bloque S — Tienda (ADR-027)

| Estado | WP                              | Título                 | Depende de |
| ------ | ------------------------------- | ---------------------- | ---------- |
| ☑      | [WP-S00](wp/cerrados/WP-S00.md) | Prototipo y ADR-027    | —          |
| ☑      | [WP-S01](wp/cerrados/WP-S01.md) | Script del catálogo    | S00        |
| ☑      | [WP-S02](wp/cerrados/WP-S02.md) | Páginas y filtros      | S01        |
| ☑      | [WP-S03](wp/cerrados/WP-S03.md) | Carrito y WhatsApp     | S02        |
| ☑      | [WP-S04](wp/cerrados/WP-S04.md) | Contenido y textos     | S02        |
| ☑      | [WP-S05](wp/cerrados/WP-S05.md) | SEO, rendimiento y CI  | S02        |
| ☑      | [WP-S06](wp/cerrados/WP-S06.md) | Publicación y runbook  | S03–S05    |
| ☐      | [WP-S07](wp/WP-S07.md)          | Pixel y GA4 (opcional) | S06        |
| ☑      | [WP-S08](wp/cerrados/WP-S08.md) | Sin datos bancarios    | S06        |
| ☑      | [WP-S09](wp/cerrados/WP-S09.md) | Catálogo completo      | S06        |
| ☑      | [WP-S10](wp/cerrados/WP-S10.md) | Portadas de producto   | S09        |
| ☑      | [WP-S11](wp/cerrados/WP-S11.md) | Inicio por maqueta     | S10        |
| ☑      | [WP-S12](wp/cerrados/WP-S12.md) | Ofertas y combos       | S11        |
| ☑      | [WP-S13](wp/cerrados/WP-S13.md) | Buscador y movimiento  | S11        |
| ☑      | [WP-S14](wp/cerrados/WP-S14.md) | Fichas duplicadas      | S09        |
| ☑      | [WP-S15](wp/cerrados/WP-S15.md) | Estabilizar e2e        | S09        |
| ☐      | [WP-S16](wp/WP-S16.md)          | Fotos e Instagram      | S11, S13   |
| ☑      | [WP-S17](wp/cerrados/WP-S17.md) | Ofertas sin destino    | S12        |
| ☐      | [WP-S18](wp/WP-S18.md)          | Pendientes menores     | S10        |
| ☑      | [WP-S21](wp/cerrados/WP-S21.md) | Checkout por pasos     | S03, S13   |
| ☑      | [WP-S19](wp/cerrados/WP-S19.md) | Correcciones de tienda | S13        |
| ☑      | [WP-S20](wp/cerrados/WP-S20.md) | Filtros a un clic      | S19        |
| ☑      | [WP-S22](wp/cerrados/WP-S22.md) | Productos estáticos    | S12        |
| ☑      | [WP-S23](wp/cerrados/WP-S23.md) | Fotos que faltan       | S22        |
| ☑      | [WP-S24](wp/cerrados/WP-S24.md) | Tokens, íconos, avisos | S23        |
| ☑      | [WP-S25](wp/cerrados/WP-S25.md) | Tarjetas y etiquetas   | S24        |
| ☑      | [WP-S26](wp/cerrados/WP-S26.md) | Encabezado e inicio    | S25        |
| ☑      | [WP-S27](wp/cerrados/WP-S27.md) | Ficha y agregar        | S26        |
| ☑      | [WP-S28](wp/cerrados/WP-S28.md) | Buscador               | S27        |
| ☑      | [WP-S29](wp/cerrados/WP-S29.md) | Filtros múltiples      | S28        |
| ☑      | [WP-S30](wp/cerrados/WP-S30.md) | Ofertas y confirmación | S29        |
| ☐      | [WP-S31](wp/WP-S31.md)          | Cabos de campaña       | S30        |

## Bloque G — Storefront

| Estado | WP                     | Título                                     | Depende de |
| ------ | ---------------------- | ------------------------------------------ | ---------- |
| ☐      | [WP-G01](wp/WP-G01.md) | Storefront de la API sobre el de temporada | F03, E03   |
| ☐      | [WP-G02](wp/WP-G02.md) | Presupuesto de rendimiento (Lighthouse CI) | G01        |
| ☐      | [WP-G03](wp/WP-G03.md) | URLs y política de facetas indexables      | G01        |
| ☐      | [WP-G04](wp/WP-G04.md) | Catálogo y filtros por facetas             | G03        |
| ☐      | [WP-G05](wp/WP-G05.md) | Página de producto: selector de variante…  | G04        |
| ☐      | [WP-G06](wp/WP-G06.md) | Datos estructurados: Product, Offer…       | G05        |
| ☐      | [WP-G07](wp/WP-G07.md) | Metadatos y Open Graph por producto        | G05        |
| ☐      | [WP-G08](wp/WP-G08.md) | sitemap.xml desde la base y robots.txt     | G03        |
| ☐      | [WP-G09](wp/WP-G09.md) | Carrito sin reserva                        | G04        |
| ☐      | [WP-G10](wp/WP-G10.md) | Identidad de cliente y compra invitada     | C03, G01   |
| ☐      | [WP-G11](wp/WP-G11.md) | Checkout con reserva y vencimiento visible | G09, C18b  |
| ☐      | [WP-G12](wp/WP-G12.md) | Adaptador de pago con checkout hospedado   | G11        |
| ☐      | [WP-G13](wp/WP-G13.md) | Webhooks idempotentes: firma y monto       | G12, C06   |
| ☐      | [WP-G14](wp/WP-G14.md) | Transferencia con confirmación manual      | G11        |
| ☐      | [WP-G15](wp/WP-G15.md) | Seguimiento de pedido                      | G13        |
| ☐      | [WP-G16](wp/WP-G16.md) | Accesibilidad en CI con axe-core…          | G05        |
| ☐      | [WP-G17](wp/WP-G17.md) | E2E de los cinco flujos críticos           | G15, E08   |

## Bloque H — Contabilidad y fiscal

| Estado | WP                     | Título                               | Depende de |
| ------ | ---------------------- | ------------------------------------ | ---------- |
| ☐      | [WP-H01](wp/WP-H01.md) | Motor de posteo con plantillas       | C22, A03   |
| ☐      | [WP-H02](wp/WP-H02.md) | Eventos sin postear y reproceso      | H01        |
| ☐      | [WP-H03](wp/WP-H03.md) | Encendido progresivo de reglas       | H02        |
| ☐      | [WP-H04](wp/WP-H04.md) | Sumas y saldos, libro diario y mayor | H03        |
| ☐      | [WP-H05](wp/WP-H05.md) | Cierre de período con bloqueo        | H04        |
| ☐      | [WP-H06](wp/WP-H06.md) | Libros de compras y ventas IVA       | H04        |
| ☐      | [WP-H07](wp/WP-H07.md) | Adaptador fiscal homologado          | C23        |

## Bloque G-bis — Contenido (sin código)

| Estado | WP                       | Título                                | Depende de |
| ------ | ------------------------ | ------------------------------------- | ---------- |
| ☐      | [WP-Gc01](wp/WP-Gc01.md) | Descripción propia: 30 más vendidos   | —          |
| ☐      | [WP-Gc02](wp/WP-Gc02.md) | Admin: qué fichas tienen descripción… | —          |

## Bloque I — Posterior

Sin WP ni orden: [notas-bloque-I](wp/notas-bloque-I.md).

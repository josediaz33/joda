# Backlog

Índice de los **paquetes de trabajo** (`WP-<bloque><nn>`), una línea por WP: ☐ pendiente · ◐ en curso · ☑ hecho. El detalle vive en [`wp/`](wp/) (abiertos) y [`wp/cerrados/`](wp/cerrados/) (hechos). Cómo se toma, se crea y se cierra un WP, las metas de cada bloque y el camino crítico: [`wp/README.md`](wp/README.md).

---

## Bloque A — Fundación

| Estado | WP                              | Título                                                   | Depende de |
| ------ | ------------------------------- | -------------------------------------------------------- | ---------- |
| ☑      | [WP-A01](wp/cerrados/WP-A01.md) | Monorepo base: pnpm workspaces, Turborepo, tsconfig…     | —          |
| ☑      | [WP-A02](wp/cerrados/WP-A02.md) | Esqueleto de los tres apps con "hola mundo" y el…        | A01        |
| ☑      | [WP-A03](wp/cerrados/WP-A03.md) | packages/domain: Money, Quantity, Percentage, Result,…   | A01        |
| ☑      | [WP-A04](wp/cerrados/WP-A04.md) | packages/domain/tax: IVA sobre precio incluido,…         | A03        |
| ☑      | [WP-A05](wp/cerrados/WP-A05.md) | packages/domain/procurement: costo puesto y prorrateo…   | A03        |
| ☑      | [WP-A06](wp/cerrados/WP-A06.md) | packages/domain/inventory: selección de lotes por…       | A03        |
| ☑      | [WP-A07](wp/cerrados/WP-A07.md) | packages/domain/decant: planificación, ejecución, merma… | A03, A06   |
| ☑      | [WP-A08](wp/cerrados/WP-A08.md) | packages/domain: máquinas de estado de orden de compra,… | A03        |
| ☑      | [WP-A09](wp/cerrados/WP-A09.md) | packages/domain/sales: totales, descuentos, TTL de…      | A03, A04   |
| ☑      | [WP-A10](wp/cerrados/WP-A10.md) | Dataset dorado: estructura, runner y los casos…          | A04–A09    |
| ☐      | [WP-A10b](wp/WP-A10b.md)        | Casos reales del dataset dorado                          | A10, D01   |
| ☑      | [WP-A11](wp/cerrados/WP-A11.md) | packages/contracts: esquemas Zod base y convención de…   | A03        |
| ☑      | [WP-A12](wp/cerrados/WP-A12.md) | Endurecer la excepción de lint de pureza para archivos…  | A01, A06   |
| ☑      | [WP-A13](wp/cerrados/WP-A13.md) | packages/domain/inventory/lotOpening.ts: conversión…     | A03        |
| ☐      | [WP-A14](wp/WP-A14.md)          | packages/domain/decant/waste.ts: merma por evaporación   | A07        |
| ☑      | [WP-A15](wp/cerrados/WP-A15.md) | packages/domain/decant,…                                 | A07        |

## Bloque B — Esquema

| Estado | WP                                | Título                                                   | Depende de |
| ------ | --------------------------------- | -------------------------------------------------------- | ---------- |
| ☑      | [WP-B01](wp/cerrados/WP-B01.md)   | Incorporar las 10 migraciones a packages/db/migrations/… | A01        |
| ☑      | [WP-B02](wp/cerrados/WP-B02.md)   | Seed: permisos, roles, plan de cuentas, reglas de posteo | B01        |
| ☑      | [WP-B03](wp/cerrados/WP-B03.md)   | Suite de invariantes en el pipeline                      | B01        |
| ☑      | [WP-B04](wp/cerrados/WP-B04.md)   | Prisma por introspección + script db:pull +…             | B01        |
| ☑      | [WP-B05](wp/cerrados/WP-B05.md)   | Testcontainers: base efímera por corrida de tests de…    | B01        |
| ☑      | [WP-B06](wp/cerrados/WP-B06.md)   | Prueba de aislamiento RLS con el rol joda_api            | B01, B05   |
| ☑      | [WP-B07](wp/cerrados/WP-B07.md)   | docker-compose.yml con Postgres y Redis para desarrollo… | B01        |
| ☑      | [WP-B08](wp/cerrados/WP-B08.md)   | Barrido de RLS: toda tabla de app.* sin tenant_id/RLS,…  | B06        |
| ☑      | [WP-B08b](wp/cerrados/WP-B08b.md) | Pruebas de comportamiento de RLS por tabla, no solo de…  | B08        |
| ☑      | [WP-B08c](wp/cerrados/WP-B08c.md) | FK que cruzan tablas con tenant_id sin verificar el…     | B08b       |
| ☑      | [WP-B09](wp/cerrados/WP-B09.md)   | Auditar SET search_path en toda función de disparador…   | C10        |
| ☑      | [WP-B09b](wp/cerrados/WP-B09b.md) | Revocar la escritura directa de joda_api sobre…          | B09        |
| ☑      | [WP-B10](wp/cerrados/WP-B10.md)   | Corregir políticas RLS permisivas a restrictivas         | B08        |
| ☑      | [WP-B11](wp/cerrados/WP-B11.md)   | Exigir permiso de escritura en las tablas sensibles      | B10        |
| ☑      | [WP-B11b](wp/cerrados/WP-B11b.md) | Exigir permiso de escritura en sourcing_scenarios        | B11        |
| ☑      | [WP-B11c](wp/cerrados/WP-B11c.md) | Permisos de escritura sobre roles y permisos             | B11        |
| ☑      | [WP-B11d](wp/cerrados/WP-B11d.md) | Permisos de escritura en las tablas hijas y en el ledger | B11        |
| ☑      | [WP-B11e](wp/cerrados/WP-B11e.md) | movement_cost_allocations exige el permiso del…          | B11d       |
| ☑      | [WP-B11f](wp/cerrados/WP-B11f.md) | La lectura de inventory_movements y de…                  | B11d       |
| ☑      | [WP-B11g](wp/cerrados/WP-B11g.md) | El costo de lo vendido y los snapshots de costo no los…  | B11f       |
| ☐      | [WP-B11h](wp/WP-B11h.md)          | journal_lines se lee y se escribe por tenant             | B11        |
| ☐      | [WP-B11i](wp/WP-B11i.md)          | Contract: borrar cogs_pyg de la venta                    | B11g       |
| ☐      | [WP-B11j](wp/WP-B11j.md)          | El COGS de la venta cuadra con sus capas de costo        | B11g       |
| ☐      | [WP-B11k](wp/WP-B11k.md)          | El depósito sin costos de lote ni del ledger             | B11g       |
| ☐      | [WP-B11l](wp/WP-B11l.md)          | El vendedor sin el costo de list_sale_allocation_lots    | B11g       |
| ☑      | [WP-B12](wp/cerrados/WP-B12.md)   | Auditar vistas del esquema app contra RLS                | B10        |
| ☑      | [WP-B12b](wp/cerrados/WP-B12b.md) | v_stock_available contra RLS sin romper el catálogo…     | B12        |
| ☑      | [WP-B13](wp/cerrados/WP-B13.md)   | Endurecer has_permission                                 | B10        |
| ☑      | [WP-B14](wp/cerrados/WP-B14.md)   | Inmutabilidad contable completa                          | B10        |
| ☑      | [WP-B14b](wp/cerrados/WP-B14b.md) | Un asiento se revierte una sola vez                      | B14        |
| ☑      | [WP-B15](wp/cerrados/WP-B15.md)   | db:reset conserva el permiso de uso de public            | B12        |
| ☑      | [WP-B16](wp/cerrados/WP-B16.md)   | Revocar la escritura de joda_api sobre las vistas de…    | B09b       |
| ☑      | [WP-B17](wp/cerrados/WP-B17.md)   | CHECK en product_variants                                | E05        |
| ☑      | [WP-B18](wp/cerrados/WP-B18.md)   | Planificar un decant sin leer lotes y sin duplicar la…   | B11d       |
| ☑      | [WP-B18b](wp/cerrados/WP-B18b.md) | Atar decant_work_orders.sale_order_line_id al…           | B18        |
| ☑      | [WP-B18c](wp/cerrados/WP-B18c.md) | decant_work_orders exige permiso para crear y para…      | B18        |
| ☐      | [WP-B18d](wp/WP-B18d.md)          | Prueba de decant_work_orders por audiencia y sesión      | B18c       |
| ☑      | [WP-B19](wp/cerrados/WP-B19.md)   | Invariante en la base: categories sin ciclos y con path… | E05b       |
| ☑      | [WP-B20](wp/cerrados/WP-B20.md)   | Invariante en la base: una unidad serializada solo…      | C08d       |
| ☐      | [WP-B20b](wp/WP-B20b.md)          | updateVariant, JSDoc y mensaje de check-serials          | B20        |
| ☐      | [WP-B21](wp/WP-B21.md)            | Escritura de tenants y de las reservas sin permiso       | C18b       |
| ☐      | [WP-B22](wp/WP-B22.md)            | Congelar columnas de decant_work_orders en su UPDATE     | B18c       |
| ☐      | [WP-B23](wp/WP-B23.md)            | Interbloqueo de categories entre cargas y la API         | B19        |
| ☐      | [WP-B24](wp/WP-B24.md)            | Índice único parcial de lot_restoration                  | C11b       |
| ☐      | [WP-B25](wp/WP-B25.md)            | Lectura de customers por permiso en la base              | E08c       |
| ☐      | [WP-B26](wp/WP-B26.md)            | Fijar el search_path de app.vat_from_gross               | C22        |

## Bloque C — API

| Estado | WP                                | Título                                                   | Depende de               |
| ------ | --------------------------------- | -------------------------------------------------------- | ------------------------ |
| ☑      | [WP-C01](wp/cerrados/WP-C01.md)   | Esqueleto Fastify + tRPC, contexto de petición,…         | A11, B04                 |
| ☑      | [WP-C02](wp/cerrados/WP-C02.md)   | withTenantTx: transacción con contexto de sesión y…      | C01, B06                 |
| ☑      | [WP-C03](wp/cerrados/WP-C03.md)   | Autenticación de personal                                | C01                      |
| ☐      | [WP-C03b](wp/WP-C03b.md)          | Verificar el adaptador de Supabase Auth contra un…       | C03, F00b                |
| ☐      | [WP-C03c](wp/WP-C03c.md)          | Auth: verifyMfaChallenge puede deshacer un logout…       | C03, C04                 |
| ☑      | [WP-C04](wp/cerrados/WP-C04.md)   | Segundo factor obligatorio para personal                 | C03                      |
| ☐      | [WP-C04b](wp/WP-C04b.md)          | Segundo factor: anti-replay del TOTP                     | C04                      |
| ☑      | [WP-C05](wp/cerrados/WP-C05.md)   | Middleware de permisos con caché en Redis + regla de 404 | C03                      |
| ☑      | [WP-C06](wp/cerrados/WP-C06.md)   | Middleware de idempotencia con idempotency_keys          | C02                      |
| ☑      | [WP-C07](wp/cerrados/WP-C07.md)   | Auditoría: escritura en audit_log dentro de la…          | C02                      |
| ☑      | [WP-C08](wp/cerrados/WP-C08.md)   | Módulo catálogo: productos, verticales, categorías,…     | C02                      |
| ☑      | [WP-C08b](wp/cerrados/WP-C08b.md) | Verificar pertenencia al tenant de brandId y…            | C08, B08                 |
| ☑      | [WP-C08c](wp/cerrados/WP-C08c.md) | Traducir el unique violado de Prisma                     | C08                      |
| ☑      | [WP-C08d](wp/cerrados/WP-C08d.md) | catalog.variant.update no protege is_serialized si hay…  | C08, C12                 |
| ☑      | [WP-C08e](wp/cerrados/WP-C08e.md) | Camino para activar un producto                          | C08, C05                 |
| ☑      | [WP-C08f](wp/cerrados/WP-C08f.md) | catalog.variant.update: no contradecir requires_serial…  | C08, E05c                |
| ☑      | [WP-C08g](wp/cerrados/WP-C08g.md) | Publicación y despublicación del catálogo                | C08, E05                 |
| ☑      | [WP-C08h](wp/cerrados/WP-C08h.md) | Decidir con José qué pasa con las variantes al cambiar…  | C08f                     |
| ☑      | [WP-C08i](wp/cerrados/WP-C08i.md) | variant.update: isSerialized en una variante en ml de…   | C08f                     |
| ☐      | [WP-C08j](wp/WP-C08j.md)          | Formato del slug de categoría, producto y tag            | C08, E05b                |
| ☑      | [WP-C08k](wp/cerrados/WP-C08k.md) | Mostrar u ocultar una categoría exige…                   | C08g, E05b               |
| ☐      | [WP-C08l](wp/WP-C08l.md)          | Alta de producto y reubicación de categorías sin…        | C08, E05b                |
| ☑      | [WP-C08m](wp/cerrados/WP-C08m.md) | De qué variante se sirve una variante bajo pedido        | C08b                     |
| ☑      | [WP-C08n](wp/cerrados/WP-C08n.md) | Publicar exige un producto no archivado y al menos una…  | C08g                     |
| ☑      | [WP-C08o](wp/cerrados/WP-C08o.md) | Las unidades registradas bloquean pasar requiresSerial…  | C08h                     |
| ☐      | [WP-C08p](wp/WP-C08p.md)          | catalog.product.update no debe dejar un producto sin…    | C08, C08g                |
| ☑      | [WP-C08q](wp/cerrados/WP-C08q.md) | Un producto archivado se puede reactivar, y vuelve sin…  | C08e                     |
| ☐      | [WP-C08r](wp/WP-C08r.md)          | Decidir con José qué pasa al ocultar la última variante… | C08n                     |
| ☐      | [WP-C08s](wp/WP-C08s.md)          | Pulido de la guarda de «a no» de WP-C08h                 | C08h                     |
| ☑      | [WP-C08t](wp/cerrados/WP-C08t.md) | Marcar la procedencia de las reglas de las decisiones…   | C08k, C08n, C08m, C08o   |
| ☑      | [WP-C08u](wp/cerrados/WP-C08u.md) | Pulido de WP-C08i: hallazgos no bloqueantes de la…       | C08i                     |
| ☐      | [WP-C08v](wp/WP-C08v.md)          | Un CHECK violado por el cliente tipado de Prisma sale…   | C06, C08                 |
| ☐      | [WP-C08w](wp/WP-C08w.md)          | Pulido de WP-C08k: hallazgos no bloqueantes de la…       | C08k                     |
| ☑      | [WP-C08x](wp/cerrados/WP-C08x.md) | Pulido de WP-C08n: hallazgos no bloqueantes de la…       | C08n                     |
| ☐      | [WP-C08y](wp/WP-C08y.md)          | Pulido de WP-C08q: hallazgos no bloqueantes de la…       | C08q                     |
| ☐      | [WP-C08z](wp/WP-C08z.md)          | Pulido de WP-C08m: hallazgos no bloqueantes de la…       | C08m                     |
| ☐      | [WP-C08aa](wp/WP-C08aa.md)        | Pulido de WP-C08y: hallazgos no bloqueantes de la…       | C08y                     |
| ☐      | [WP-C08ab](wp/WP-C08ab.md)        | El componente de un BOM no se valida                     | C08, C13                 |
| ☑      | [WP-C09](wp/cerrados/WP-C09.md)   | Módulo catálogo: medios, subida con validación por…      | C08                      |
| ☑      | [WP-C10](wp/cerrados/WP-C10.md)   | Módulo inventario: consulta de saldos, ajustes,…         | C02, A06                 |
| ☑      | [WP-C11](wp/cerrados/WP-C11.md)   | Módulo inventario: apertura de frasco                    | C10, A07                 |
| ☑      | [WP-C11b](wp/cerrados/WP-C11b.md) | Módulo inventario: alta de lote sellado por ajuste       | C11                      |
| ☐      | [WP-C11c](wp/WP-C11c.md)          | Alta de lote por ajuste con costo declarado              | C11b                     |
| ☑      | [WP-C12](wp/cerrados/WP-C12.md)   | Módulo inventario: unidades serializadas                 | C10                      |
| ☑      | [WP-C13](wp/cerrados/WP-C13.md)   | Módulo fraccionamiento: planificación, órdenes,…         | C11, A07, B11d           |
| ☐      | [WP-C13b](wp/WP-C13b.md)          | Fraccionamiento para stock                               | C13                      |
| ☑      | [WP-C13c](wp/cerrados/WP-C13c.md) | Cancelar una orden de fraccionamiento                    | C13                      |
| ☑      | [WP-C13d](wp/cerrados/WP-C13d.md) | Disponibilidad de una variante bajo pedido por API       | C13, A07                 |
| ☑      | [WP-C13e](wp/cerrados/WP-C13e.md) | Residuo no recuperable al agotar un frasco               | C13, A07                 |
| ☐      | [WP-C13f](wp/WP-C13f.md)          | Fraccionamiento: consumir un insumo de varios lotes      | C13, A06                 |
| ☐      | [WP-C13g](wp/WP-C13g.md)          | Seguimiento de la 3.ª revisión cruzada de C13            | C13                      |
| ☐      | [WP-C13h](wp/WP-C13h.md)          | inventory.decant.list: producto, variante y venta de…    | C13                      |
| ☑      | [WP-C13i](wp/cerrados/WP-C13i.md) | Venta cobrada cuya orden de fraccionamiento se cancela   | C13c                     |
| ☐      | [WP-C13j](wp/WP-C13j.md)          | Residuo del frasco: evaluarlo al ajustar y al cancelar   | C13e                     |
| ☐      | [WP-C13k](wp/WP-C13k.md)          | Cascada de órdenes: segunda sonda NOWAIT                 | C13c                     |
| ☐      | [WP-C13l](wp/WP-C13l.md)          | Avanzar una venta de paid con decants sin cumplir        | C13i                     |
| ☑      | [WP-C13m](wp/cerrados/WP-C13m.md) | Bajas de la revisión de #129: pruebas y notas de C13j    | C13e                     |
| ☑      | [WP-C14](wp/cerrados/WP-C14.md)   | Módulo compras: proveedores, órdenes, máquina de estados | C02, A08                 |
| ☑      | [WP-C15](wp/cerrados/WP-C15.md)   | Módulo compras: recepciones con prorrateo y lotes        | C14, A05, B11d           |
| ☐      | [WP-C15b](wp/WP-C15b.md)          | Reabrir o renegociar una orden enviada (decisión José)   | C15                      |
| ☐      | [WP-C15c](wp/WP-C15c.md)          | Recepción: prorrateo por volumen                         | C15                      |
| ☐      | [WP-C15d](wp/WP-C15d.md)          | Recepción: editar el borrador y código generado          | C15                      |
| ☐      | [WP-C15e](wp/WP-C15e.md)          | Recepción: el proveedor entrega de menos                 | C15                      |
| ☐      | [WP-C15f](wp/WP-C15f.md)          | Recepción: cordura del fx y tope de los gastos           | C15                      |
| ☐      | [WP-C15g](wp/WP-C15g.md)          | Recepción: Idempotency-Key al crear el borrador          | C15                      |
| ☑      | [WP-C16](wp/cerrados/WP-C16.md)   | Módulo sourcing: escenarios y comparación                | C14, A05                 |
| ☑      | [WP-C16b](wp/cerrados/WP-C16b.md) | Módulo sourcing: persistencia y conversión a orden de…   | C16, C14                 |
| ☐      | [WP-C16c](wp/WP-C16c.md)          | Pulido de la vista previa de sourcing                    | C16                      |
| ☑      | [WP-C16d](wp/cerrados/WP-C16d.md) | Admin: guardar y convertir escenarios de sourcing        | C16b                     |
| ☐      | [WP-C16e](wp/WP-C16e.md)          | Sourcing: tasa de IVA por línea y compare en servidor    | C16b                     |
| ☑      | [WP-C17](wp/cerrados/WP-C17.md)   | Módulo ventas: pedidos, líneas, totales, IVA             | C02, A09                 |
| ☑      | [WP-C17b](wp/cerrados/WP-C17b.md) | Canales de venta del tenant                              | C17                      |
| ☐      | [WP-C17c](wp/WP-C17c.md)          | Pulido de ventas: bajas no bloqueantes de la revisión…   | C17                      |
| ☐      | [WP-C17d](wp/WP-C17d.md)          | Canales de venta: escritura con permiso (RF-MKT-08)      | C17b                     |
| ☑      | [WP-C18](wp/cerrados/WP-C18.md)   | Módulo ventas: reservas con TTL y job de liberación      | C17, A09                 |
| ☑      | [WP-C18a](wp/cerrados/WP-C18a.md) | Reservas: la variante de una reserva es la de su lote y… | C12, B08c                |
| ☑      | [WP-C18b](wp/cerrados/WP-C18b.md) | Módulo ventas: reservas, TTL, job de liberación,…        | C18a, C17, A09, C13, B18 |
| ☐      | [WP-C18c](wp/WP-C18c.md)          | Inserts de varias variantes sin el orden de la FK        | C18b                     |
| ☐      | [WP-C18d](wp/WP-C18d.md)          | v_stock_available cuenta el saldo de lotes que no se…    | C18b                     |
| ☐      | [WP-C18e](wp/WP-C18e.md)          | Configurar el TTL de reservas por tenant desde la API y… | C18b, B21                |
| ☑      | [WP-C19](wp/cerrados/WP-C19.md)   | Módulo ventas: confirmación con consumo, COGS y bloqueo… | C18b, C13, B11d, B18     |
| ☑      | [WP-C19b](wp/cerrados/WP-C19b.md) | Ejecutar un decant completa el costo de su línea de…     | C19, C13                 |
| ☐      | [WP-C19c](wp/WP-C19c.md)          | Venta de una variante con política manual                | C19                      |
| ☐      | [WP-C19d](wp/WP-C19d.md)          | Confirmación: un solo lugar para el modo de bloqueo y…   | C19                      |
| ☐      | [WP-C19e](wp/WP-C19e.md)          | Venta: integridad de la línea del movimiento y…          | C19                      |
| ☐      | [WP-C19f](wp/WP-C19f.md)          | Confirmación: consultas en bucle, timeouts y humo…       | C19, E07c                |
| ☑      | [WP-C19g](wp/cerrados/WP-C19g.md) | Ejecutar un decant antes del cobro: política y pedido…   | C19b, C13c               |
| ☐      | [WP-C19h](wp/WP-C19h.md)          | Invariante de base: COGS del pedido = Σ de sus líneas    | C19b                     |
| ☐      | [WP-C19i](wp/WP-C19i.md)          | Guarda `paid` del decant cuando exista preparing         | C19g                     |
| ☑      | [WP-C20](wp/cerrados/WP-C20.md)   | Módulo ventas: señas y aplicación                        | C17, A09                 |
| ☐      | [WP-C20b](wp/WP-C20b.md)          | Seña en moneda extranjera                                | C20                      |
| ☐      | [WP-C20c](wp/WP-C20c.md)          | Revertir la aplicación de una seña                       | C20, C22b, H01           |
| ☐      | [WP-C20d](wp/WP-C20d.md)          | RLS de unposted_events y regla deposit.refunded          | C20                      |
| ☐      | [WP-C20e](wp/WP-C20e.md)          | Retención de stock por seña (deposit_hold)               | C20, C18b                |
| ☐      | [WP-C20f](wp/WP-C20f.md)          | Reporte de señas vencidas con saldo (RN-SEN-04)          | C20                      |
| ☐      | [WP-C20g](wp/WP-C20g.md)          | Replay de deposit.refund y permiso del rol               | C20                      |
| ☐      | [WP-C20h](wp/WP-C20h.md)          | Trigger de tenant con NULL y FK de señas                 | C20                      |
| ☐      | [WP-C20i](wp/WP-C20i.md)          | Cancelar con señas: traducción 23514 y código            | C20                      |
| ☑      | [WP-C21](wp/cerrados/WP-C21.md)   | Módulo ventas: anulación por reversión                   | C19                      |
| ☐      | [WP-C21b](wp/WP-C21b.md)          | Anular un pedido con decants (caso borde 13)             | C21, C13c                |
| ☐      | [WP-C21c](wp/WP-C21c.md)          | Anulación: asientos, señas, cobro y fiscal               | C21, C20, C22b, H01, C23 |
| ☑      | [WP-C21d](wp/cerrados/WP-C21d.md) | Liberar una unidad serializada devuelta (inspección)     | C21                      |
| ☐      | [WP-C21e](wp/WP-C21e.md)          | Anulación: prueba del orden de bloqueo y despliegue      | C21                      |
| ☐      | [WP-C21f](wp/WP-C21f.md)          | Dar de baja contable una unidad serializada dañada       | C21d                     |
| ☐      | [WP-C21g](wp/WP-C21g.md)          | Sacar una unidad de quarantine, damaged o refurbished    | C21d                     |
| ☐      | [WP-C21h](wp/WP-C21h.md)          | Política por comando en serialized_units                 | C21d, B11                |
| ☐      | [WP-C21i](wp/WP-C21i.md)          | El disponible excluye los lotes que no se venden         | C21d                     |
| ☑      | [WP-C22](wp/cerrados/WP-C22.md)   | Módulo contabilidad: plan de cuentas, caja, arqueo       | C02                      |
| ☐      | [WP-C22b](wp/WP-C22b.md)          | Cobros y señas en efectivo entran solos a la caja        | C22, C19                 |
| ☐      | [WP-C22c](wp/WP-C22c.md)          | Administrar el plan de cuentas                           | C22                      |
| ☐      | [WP-C23](wp/WP-C23.md)            | Módulo fiscal: documentos, adaptador manual, puerto      | C17                      |
| ☑      | [WP-C24](wp/cerrados/WP-C24.md)   | Módulo seguridad: administración de usuarios y roles     | C05, B11c, B20           |
| ☐      | [WP-C24b](wp/WP-C24b.md)          | La escritura de staff_users exige settings.user:write    | C24                      |
| ☐      | [WP-C24c](wp/WP-C24c.md)          | Invitar a una persona por correo                         | C24                      |
| ☐      | [WP-C24d](wp/WP-C24d.md)          | Una sesión revocada no vuelve a vivir                    | C24                      |
| ☐      | [WP-C24e](wp/WP-C24e.md)          | Unicidad global del correo del personal                  | C24                      |
| ☐      | [WP-C24f](wp/WP-C24f.md)          | Paridad entre pares de permisos y políticas de lectura   | C24                      |
| ☑      | [WP-C25](wp/cerrados/WP-C25.md)   | Observabilidad: bitácoras estructuradas, identificador…  | C01                      |
| ☐      | [WP-C25b](wp/WP-C25b.md)          | Alertas de negocio (las seis de RNF-OBS-03)              | C25                      |
| ☐      | [WP-C25c](wp/WP-C25c.md)          | Reporte de errores a un sistema de seguimiento externo   | C25                      |
| ☐      | [WP-C25d](wp/WP-C25d.md)          | Admin: mostrar el id de la petición en los errores       | C25                      |
| ☐      | [WP-C25e](wp/WP-C25e.md)          | Índice en audit_log.request_id (migración)               | C25                      |
| ☑      | [WP-C26](wp/cerrados/WP-C26.md)   | CSRF de doble envío en mutaciones del admin              | C03, C04                 |
| ☐      | [WP-C26b](wp/WP-C26b.md)          | POST multipart a /trpc responde 500, no 415              | C01                      |
| ☐      | [WP-C27](wp/WP-C27.md)            | inventory.lot.list: lotes de una variante, con estado y… | C10                      |
| ☐      | [WP-C28](wp/WP-C28.md)            | inventory.lot.open devuelve costos a quien no puede…     | C11, B11                 |
| ☐      | [WP-C29](wp/WP-C29.md)            | Replay de inventory.adjustment.create con…               | C10                      |
| ☑      | [WP-M01](wp/cerrados/WP-M01.md)   | Tarea de mantenimiento                                   | —                        |
| ☐      | [WP-M02](wp/WP-M02.md)            | Desambiguar el login de personal cuando haya más de un…  | —                        |
| ☐      | [WP-M03](wp/WP-M03.md)            | Límite de tasa general                                   | —                        |
| ☑      | [WP-M04](wp/cerrados/WP-M04.md)   | Vitest falla con ERR_PACKAGE_IMPORT_NOT_DEFINED en Node… | —                        |
| ☐      | [WP-M05](wp/WP-M05.md)            | Estabilizar bajo carga: test de colores de…              | —                        |
| ☑      | [WP-M06](wp/cerrados/WP-M06.md)   | Excluir apps/api/dist de Vitest y estabilizar…           | M01                      |
| ☐      | [WP-M07](wp/WP-M07.md)            | Excluir dist/ de Vitest en @joda/contracts               | M01                      |
| ☐      | [WP-M08](wp/WP-M08.md)            | Regenerar solo el cliente de Prisma tras un cambio de…   | —                        |
| ☐      | [WP-M09](wp/WP-M09.md)            | Prueba de paridad del mapa del asiento: base y dominio   | B14                      |
| ☐      | [WP-M10](wp/WP-M10.md)            | Tipado tRPC de punta a punta para el admin               | E04                      |
| ☑      | [WP-M11](wp/cerrados/WP-M11.md)   | Paridad entre permisos de contratos y seed               | C05, E04                 |
| ☐      | [WP-M12](wp/WP-M12.md)            | Chequeo mecánico de migraciones consecutivas e…          | B03                      |
| ☐      | [WP-M13](wp/WP-M13.md)            | Cabos documentales de la ronda 2 de la revisión cruzada… | B11f                     |
| ☑      | [WP-M14](wp/cerrados/WP-M14.md)   | Mensajes de validación de Zod en español en el admin     | E05, E05b                |
| ☑      | [WP-M15](wp/cerrados/WP-M15.md)   | Extraer a un módulo común los auxiliares de las pruebas… | C08d, E05b               |
| ☑      | [WP-M16](wp/cerrados/WP-M16.md)   | Una prueba de market supera el tiempo límite de 5 s…     | M15                      |
| ☑      | [WP-M17](wp/cerrados/WP-M17.md)   | Probar el foco de las acciones del admin en un…          | E05b, C08e               |
| ☑      | [WP-M18](wp/cerrados/WP-M18.md)   | Entorno local probable de punta a punta                  | C03, C04, C09, E04       |
| ☐      | [WP-M19](wp/WP-M19.md)            | Que pnpm db:* lea .env.local                             | M18                      |
| ☐      | [WP-M20](wp/WP-M20.md)            | Separar las credenciales privilegiadas del entorno…      | M18                      |
| ☐      | [WP-M21](wp/WP-M21.md)            | Endurecer el job E2E smoke del CI                        | M18                      |
| ☐      | [WP-M22](wp/WP-M22.md)            | El job E2E smoke no ejercita el camino «datos sin…       | M18                      |
| ☐      | [WP-M23](wp/WP-M23.md)            | assertLocalDiskStorageAllowedInProduction compara…       | C09                      |
| ☑      | [WP-M24](wp/cerrados/WP-M24.md)   | Fallos intermitentes del humo de Playwright justo…       | M18, E04b                |
| ☐      | [WP-M25](wp/WP-M25.md)            | Prueba de seedDecantFixtureSale                          | E07                      |
| ☐      | [WP-M26](wp/WP-M26.md)            | Pruebas de findLotIdByCode y de la siembra del lote del… | E06                      |
| ☐      | [WP-M27](wp/WP-M27.md)            | formatQuantity pluraliza por el valor absoluto           | E03                      |
| ☑      | [WP-M28](wp/cerrados/WP-M28.md)   | Documentar el trabajo solo con Claude y el modo bloque…  | —                        |
| ☑      | [WP-M29](wp/cerrados/WP-M29.md)   | Cabos del cierre del Bloque 2                            | M18–M28                  |
| ☐      | [WP-M30](wp/WP-M30.md)            | apps/storefront/next-env.d.ts versionado lo modifica…    | —                        |
| ☑      | [WP-M31](wp/cerrados/WP-M31.md)   | Dieta de contexto: el backlog pasa a índice + un…        | —                        |
| ☑      | [WP-M32](wp/cerrados/WP-M32.md)   | Backlog por debajo de 40 KB (límite de WP-M31)           | —                        |
| ☑      | [WP-M33](wp/cerrados/WP-M33.md)   | Decisiones provisionales por debajo de 60 KB             | —                        |
| ☐      | [WP-M34](wp/WP-M34.md)            | Foco visible de los botones con forced-colors            | M17                      |

## Bloque D — Migración

| Estado | WP                     | Título                                                | Depende de |
| ------ | ---------------------- | ----------------------------------------------------- | ---------- |
| ☐      | [WP-D01](wp/WP-D01.md) | exportSnapshot.ts en el admin v2                      | —          |
| ☐      | [WP-D02](wp/WP-D02.md) | ETL idempotente con legacy_map                        | B01, D01   |
| ☐      | [WP-D03](wp/WP-D03.md) | ETL: catálogo, verticales, variantes, BOM             | D02        |
| ☐      | [WP-D04](wp/WP-D04.md) | ETL: proveedores, órdenes históricas                  | D02        |
| ☐      | [WP-D05](wp/WP-D05.md) | ETL: movimientos de apertura por cada saldo existente | D03        |
| ☐      | [WP-D06](wp/WP-D06.md) | ETL: imágenes de base64 a almacenamiento con…         | D03        |
| ☐      | [WP-D07](wp/WP-D07.md) | ETL: ventas históricas y saldo de caja                | D05        |
| ☐      | [WP-D08](wp/WP-D08.md) | Reporte de reconciliación                             | D03–D07    |

## Bloque E — Backoffice

| Estado | WP                                | Título                                                   | Depende de    |
| ------ | --------------------------------- | -------------------------------------------------------- | ------------- |
| ☑      | [WP-E01](wp/cerrados/WP-E01.md)   | Tokens de diseño: derivar paleta, tipografías y escalas… | A01           |
| ☑      | [WP-E02](wp/cerrados/WP-E02.md)   | packages/ui/primitives: shadcn sobre Radix con…          | E01           |
| ☑      | [WP-E03](wp/cerrados/WP-E03.md)   | packages/ui/format: money, quantity, date con locale…    | A01           |
| ☑      | [WP-E04](wp/cerrados/WP-E04.md)   | Base del admin: enrutado, sesión, <Can>, guardas de…     | C05, E02      |
| ☑      | [WP-E05](wp/cerrados/WP-E05.md)   | Módulo catálogo en el admin                              | C08, C09, E04 |
| ☑      | [WP-E05a](wp/cerrados/WP-E05a.md) | Valores por defecto de negocio en packages/contracts     | C08           |
| ☑      | [WP-E05b](wp/cerrados/WP-E05b.md) | Administración del árbol de categorías en el admin       | E05           |
| ☑      | [WP-E05c](wp/cerrados/WP-E05c.md) | Decidir con José si un reloj con requires_serial…        | E05           |
| ☑      | [WP-E05d](wp/cerrados/WP-E05d.md) | Decidir con José si la variante de un reloj serializado… | E05c          |
| ☑      | [WP-E05e](wp/cerrados/WP-E05e.md) | Aviso en el formulario del reloj                         | C08h          |
| ☑      | [WP-E05f](wp/cerrados/WP-E05f.md) | Formulario del reloj: mostrar los details del 409 de…    | E05e          |
| ☑      | [WP-E05g](wp/cerrados/WP-E05g.md) | Pulido de WP-E05e: hallazgos no bloqueantes de la…       | E05e          |
| ☐      | [WP-E05h](wp/WP-E05h.md)          | Variantes de relojes con serie anteriores a E05d         | E05d          |
| ☐      | [WP-E05i](wp/WP-E05i.md)          | Edición de producto: mandar solo lo que cambió           | E05f          |
| ☑      | [WP-E04b](wp/cerrados/WP-E04b.md) | La sesión del admin a veces sigue visible después de…    | E04           |
| ☐      | [WP-E04c](wp/WP-E04c.md)          | Admin: «Salir» del segundo factor sin error visible y…   | E04b          |
| ☑      | [WP-E06](wp/cerrados/WP-E06.md)   | Módulo inventario en el admin                            | C10–C12, E04  |
| ☐      | [WP-E06b](wp/WP-E06b.md)          | Inventario en el admin: listado de lotes por variante y… | E06, C27, C15 |
| ☐      | [WP-E06c](wp/WP-E06c.md)          | Admin: corregir una apertura errónea (caso 22)           | E06, C11b     |
| ☑      | [WP-E07](wp/cerrados/WP-E07.md)   | Módulo fraccionamiento en el admin                       | C13, E04      |
| ☐      | [WP-E07b](wp/WP-E07b.md)          | Cola de fraccionamiento: acción «Cancelar» y filtro por… | E07, C13c     |
| ☑      | [WP-E07c](wp/cerrados/WP-E07c.md) | Humo de fraccionamiento sobre el contrato de C19         | C19           |
| ☐      | [WP-E07d](wp/WP-E07d.md)          | Confirmación o tope ante merma real alta                 | E07           |
| ☐      | [WP-E07e](wp/WP-E07e.md)          | Humo de fraccionamiento repetible: el drenaje cancela    | E07c, C13c    |
| ☐      | [WP-E07f](wp/WP-E07f.md)          | Mostrar en el admin que la ejecución cerró el frasco     | E07, C13e     |
| ☑      | [WP-E08](wp/cerrados/WP-E08.md)   | Módulo ventas en el admin                                | C17–C21, E04  |
| ☑      | [WP-E08b](wp/cerrados/WP-E08b.md) | Inspección de relojes devueltos en el admin              | C21d, E08     |
| ☑      | [WP-E08c](wp/cerrados/WP-E08c.md) | Pedido: elegir cliente y unidad serializada              | E08           |
| ☑      | [WP-E08d](wp/cerrados/WP-E08d.md) | Pedido: total estimado antes de crear                    | E08           |
| ☐      | [WP-E08e](wp/WP-E08e.md)          | Alta de clientes en el admin                             | E08c          |
| ☑      | [WP-E09](wp/cerrados/WP-E09.md)   | Módulo compras y sourcing en el admin                    | C14–C16, E04  |
| ☐      | [WP-E09b](wp/WP-E09b.md)          | Admin: alta de proveedores y órdenes de compra manuales  | E09           |
| ☐      | [WP-E09c](wp/WP-E09c.md)          | Sourcing: elegir la variante por nombre y borrar         | E09           |
| ☐      | [WP-E10](wp/WP-E10.md)            | Módulo contabilidad y caja en el admin                   | C22c,H01,E04  |
| ☐      | [WP-E11](wp/WP-E11.md)            | Reportes con Recharts                                    | C25,E04,B11g  |
| ☐      | [WP-E12](wp/WP-E12.md)            | Accesibilidad del admin: foco visible, navegación por…   | E04           |
| ☐      | [WP-E13](wp/WP-E13.md)            | El admin envía Idempotency-Key en las mutaciones…        | E06, E07      |

## Bloque F — Corte

| Estado | WP                       | Título                                                   | Depende de       |
| ------ | ------------------------ | -------------------------------------------------------- | ---------------- |
| ☐      | [WP-F01](wp/WP-F01.md)   | Recuperación a un punto en el tiempo activa y simulacro… | B07              |
| ☐      | [WP-F02](wp/WP-F02.md)   | Guion de corte con orden, verificaciones y plan de…      | D08, E09, B11g   |
| ☐      | [WP-F00](wp/WP-F00.md)   | Gestión de secretos de producción                        | F01              |
| ☐      | [WP-F00b](wp/WP-F00b.md) | Provisionar el proyecto de Supabase                      | decisión de José |
| ☐      | [WP-F03](wp/WP-F03.md)   | Ejecución del corte                                      | F01, F02         |
| ☐      | [WP-F04](wp/WP-F04.md)   | Monitoreo post-corte: primera semana con verificación…   | F03              |

Notas sin WP asociado: [notas-bloque-F](wp/notas-bloque-F.md).

## Bloque G — Storefront

| Estado | WP                     | Título                                                   | Depende de |
| ------ | ---------------------- | -------------------------------------------------------- | ---------- |
| ☐      | [WP-G01](wp/WP-G01.md) | Base del storefront: Next.js, tipografías autoalojadas,… | F03, E03   |
| ☐      | [WP-G02](wp/WP-G02.md) | Presupuesto de rendimiento en CI con Lighthouse CI       | G01        |
| ☐      | [WP-G03](wp/WP-G03.md) | Estructura de URLs y política de facetas indexables      | G01        |
| ☐      | [WP-G04](wp/WP-G04.md) | Catálogo y filtros por facetas                           | G03        |
| ☐      | [WP-G05](wp/WP-G05.md) | Página de producto: selector de variante con precio por… | G04        |
| ☐      | [WP-G06](wp/WP-G06.md) | Datos estructurados: Product, Offer, BreadcrumbList,…    | G05        |
| ☐      | [WP-G07](wp/WP-G07.md) | Metadatos y Open Graph por producto                      | G05        |
| ☐      | [WP-G08](wp/WP-G08.md) | sitemap.xml desde la base y robots.txt                   | G03        |
| ☐      | [WP-G09](wp/WP-G09.md) | Carrito sin reserva                                      | G04        |
| ☐      | [WP-G10](wp/WP-G10.md) | Identidad de cliente y compra como invitado              | C03, G01   |
| ☐      | [WP-G11](wp/WP-G11.md) | Checkout con reserva y vencimiento visible               | G09, C18b  |
| ☐      | [WP-G12](wp/WP-G12.md) | Adaptador de pago con checkout hospedado                 | G11        |
| ☐      | [WP-G13](wp/WP-G13.md) | Webhooks idempotentes con verificación de firma y monto  | G12, C06   |
| ☐      | [WP-G14](wp/WP-G14.md) | Transferencia bancaria con confirmación manual           | G11        |
| ☐      | [WP-G15](wp/WP-G15.md) | Seguimiento de pedido                                    | G13        |
| ☐      | [WP-G16](wp/WP-G16.md) | Accesibilidad en CI con @axe-core/playwright sobre…      | G05        |
| ☐      | [WP-G17](wp/WP-G17.md) | Suite de extremo a extremo de los cinco flujos críticos  | G15, E08   |

## Bloque H — Contabilidad y fiscal

| Estado | WP                     | Título                                               | Depende de |
| ------ | ---------------------- | ---------------------------------------------------- | ---------- |
| ☐      | [WP-H01](wp/WP-H01.md) | Motor de posteo con plantillas declarativas          | C22, A03   |
| ☐      | [WP-H02](wp/WP-H02.md) | Bandeja de eventos sin postear con reprocesamiento   | H01        |
| ☐      | [WP-H03](wp/WP-H03.md) | Encendido progresivo de reglas                       | H02        |
| ☐      | [WP-H04](wp/WP-H04.md) | Balance de sumas y saldos, libro diario, libro mayor | H03        |
| ☐      | [WP-H05](wp/WP-H05.md) | Cierre de período con bloqueo                        | H04        |
| ☐      | [WP-H06](wp/WP-H06.md) | Libros de compras y ventas IVA                       | H04        |
| ☐      | [WP-H07](wp/WP-H07.md) | Adaptador fiscal de proveedor homologado             | C23        |

## Bloque G-bis — Contenido (no es trabajo de código)

| Estado | WP                       | Título                                                  | Depende de |
| ------ | ------------------------ | ------------------------------------------------------- | ---------- |
| ☐      | [WP-Gc01](wp/WP-Gc01.md) | Descripción propia para los 30 productos más vendidos   | —          |
| ☐      | [WP-Gc02](wp/WP-Gc02.md) | Indicador en el admin de qué fichas tienen descripción… | —          |

## Bloque I — Posterior

Sin WP ni orden fijo: [notas-bloque-I](wp/notas-bloque-I.md).

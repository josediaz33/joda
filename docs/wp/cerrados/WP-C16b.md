# WP-C16b — Módulo sourcing: persistencia y conversión a orden de…

**Estado:** ☑ hecho · **Bloque:** C · **Depende de:** C16, C14 · [Índice](../../backlog.md)

## Paquete

Módulo sourcing: persistencia y conversión a orden de compra (carril API)

## Criterio de aceptación

RF-SRC-05. Módulo nuevo `apps/api/src/modules/sourcing` (router/service/repository, igual forma que `modules/market`) sobre `sourcing_scenarios`/`sourcing_scenario_lines` (ya migradas y con RLS desde `0005`/`0032` — Bloque B validado, sin migración nueva para esto). Persiste escenarios con `createSourcingScenarioInput` y sirve `sourcingScenarioSchema`/`convertSourcingScenarioInput`/`convertSourcingScenarioOutput` (ya definidos en `packages/contracts`, contract-first, WP-C16). Convertir filtra por `variantLabel` cuando el escenario compara más de una alternativa (`converted_to_po_id` es de la cabeza del escenario, una sola FK) y crea la orden de compra reusando la lógica de `WP-C14` (`createOrder`), dejando registro del origen. Permisos `market.sourcing:read`/`:write` ya sembrados (`0032`). La vista previa de `apps/admin` (WP-C16) queda de referencia para la forma del formulario real, pero sus botones "Guardar"/"Convertir" están deshabilitados hasta este WP. **`docs/api-conventions.md:52` ya lista `market.sourcing.compare`** como ejemplo de convención de nombres (comparar como procedimiento propio, server-side) — este WP decide si lo expone (reusando `compareScenarioLines` server-side) o si la comparación sigue siendo client-side como en la vista previa de WP-C16; hallazgo de la revisión cruzada de WP-C16, sin reconciliar hasta ahora. **Las validaciones que `apps/admin/src/routes/Sourcing.tsx::validateCrossFieldRules` agregó para no exponer la excepción cruda del dominio** (precio proyectado positivo, moneda extranjera, flete en la misma moneda que las líneas, cantidad entera para `unit`) **viven solo en la pantalla — ni `createSourcingScenarioLineInput` ni `projectScenarioLines` las imponen por su cuenta.** Si WP-C16b expone un endpoint real, esas mismas reglas tienen que imponerse ahí también (en el contrato, donde se pueda, o en el servicio), porque un cliente distinto del admin (o un admin que cambie) puede mandar lo mismo que la pantalla hoy evita a mano.

## Resolución (resumen)

**Resolución (C16b, 2026-12-04, `0052_sourcing_conversion_guards.sql`; invariantes 261 a 264, `db:test` en 264/264).**

- **Módulo `apps/api/src/modules/sourcing`** (router/service/repository/mappers) montado en `market.sourcing.{list,byId,create,remove,convert}`. Guardar recalcula siempre la proyección en el servidor (`projectScenarioLines`); las reglas entre campos de la pantalla (precio positivo, moneda extranjera, flete en la misma moneda) están ahora en el contrato y la de cantidad entera para `unit` en el servicio.
- **Convertir** (`Idempotency-Key`): toma la fila del escenario con `FOR NO KEY UPDATE`, deriva la orden con `deriveOrderFromScenario` (dominio, RN-SRC-05, 100% cubierto) y crea el borrador con `createOrderInTx`, la misma validación de C14 más `shareLockVariantsAscending`. El origen queda en `converted_to_po_id` y en la auditoría de las dos filas.
- **Base (`0052`):** origen de escritura única (trigger), una orden es origen de un solo escenario (índice único parcial), `sourcing_scenario_lines.position` (expand).
- **Permisos:** `market.sourcing:write` en el gate y en el servicio `sourcing:read`, `purchase_order:write`/`:read` y `supplier:read` (403). Regla de §9.2: 404 sin ningún permiso de `market.sourcing` ni de `market.purchase_order`, 403 con alguno (`additionalPermissionModules` en `ProcedureMeta`, `decidePermissionAccess`). Una orden es de un solo proveedor (409 si una línea elegida trae otro).
- **Comparación:** sigue en el cliente (`market.sourcing.compare` no se expone); abierto C16e. Pantalla: abierto C16d.
- **Pruebas:** 39 de integración con Postgres real (pool de 8: tres conversiones simultáneas dan una orden y dos 409; convertir contra borrar; guardar y convertir con variantes en orden descendente contra un `FOR UPDATE` ascendente; idempotencia por servicio y por HTTP; permisos, RLS y otro tenant), 13 de dominio de conversión más 3 de permisos, 3 de contrato y 4 invariantes. Mutaciones sobre las guardas (sin `shareLockVariantsAscending` en convertir y en guardar, sin `FOR NO KEY UPDATE`, sin permisos de la orden ni de proveedores, sin el módulo adicional del gate, sin la comprobación de proveedor, de borrado y de idempotencia): las caza una prueba cada una.
- **Decisiones provisionales:** seis filas abiertas de C16b en `docs/decisiones/WP-C16b.md`. El reparto de flete y arancel al convertir y el 409 por proveedor distinto los confirmó José el 2026-12-08 (RN-SRC-05, #148).

**PRs:** #143

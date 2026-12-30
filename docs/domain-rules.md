# Reglas de Negocio

Las reglas que definen el dominio, con ejemplos numéricos y casos borde. **Este documento es la fuente de los tests de `packages/domain`.** Cada regla tiene identificador (`RN-XXX-nn`); cada test debe referenciarlo.

Si necesitás una regla que no está acá, **preguntá antes de inventarla**. Una regla inventada que parece razonable es peor que una pregunta.

---

## RN-DIN — Dinero

### RN-DIN-01 · Representación

El guaraní se representa como entero de 64 bits sin decimales. Nunca punto flotante.

```ts
Money.pyg(2_450_000n); // Gs. 2.450.000
```

Las monedas extranjeras se representan en unidades menores: USD 190,00 → `19000n` con `currency: 'USD'`.

### RN-DIN-02 · Redondeo

Media unidad hacia arriba, siempre, en una sola función.

| Valor      | Resultado                                                                                                |
| ---------- | -------------------------------------------------------------------------------------------------------- |
| 113.636,36 | 113.636                                                                                                  |
| 113.636,50 | 113.637                                                                                                  |
| 113.636,64 | 113.637                                                                                                  |
| −0,5       | 0 (media unidad hacia +infinito — en esta mitad coincide con «hacia el cero», pero no es la misma regla) |

### RN-DIN-03 · Suma entre monedas

Sumar importes de monedas distintas es un error, no una conversión implícita. Debe fallar en tiempo de compilación cuando el tipo lo permite, y lanzar `CurrencyMismatchError` en runtime cuando no.

### RN-DIN-04 · Conversión y congelamiento

Toda operación en moneda extranjera guarda cuatro valores. `amount_pyg` se calcula **una vez** y no se recalcula jamás.

```
amount_pyg = round_pyg(amount_minor / 100 × fx_rate_to_pyg)
```

**Ejemplo.** USD 190,00 con dólar a 7.300 → `round_pyg(19000 / 100 × 7300)` = **1.387.000 Gs.**

---

## RN-IVA — Impuesto al valor agregado

### RN-IVA-01 · Precio con impuesto incluido

En Paraguay el precio se muestra con IVA incluido. Por lo tanto el impuesto se **extrae**, no se agrega:

| Tasa   | Fórmula      | Ejemplo sobre Gs. 245.000 |
| ------ | ------------ | ------------------------- |
| 10%    | `total / 11` | 22.273                    |
| 5%     | `total / 21` | 11.667                    |
| Exenta | 0            | 0                         |

**Prohibido:** `total * 0.10`.

### RN-IVA-02 · Nivel de redondeo

El redondeo se resuelve a **nivel de documento**, no de línea. Es lo que valida el sistema fiscal.

### RN-IVA-03 · Diferencia de redondeo

Cuando la suma de los IVA de línea no coincide con el IVA del documento, la diferencia se imputa **a la última línea de la tasa correspondiente**, y queda registrada.

**Que pueda absorberla** (WP-C17): el IVA de una línea nunca sale de entre 0 y su importe. Una línea de importe cero (un regalo), o una tan chica que la diferencia la sacaría de ese rango, no la recibe: pasa a la anterior que sí puede. Sin esto una línea de Gs. 0 quedaba con IVA de 1 o de −1, y el CHECK `vat_pyg >= 0` rechazaba un pedido legítimo. **Esta ampliación no la confirmó José** (la agregó WP-C17 para que un regalo no rompa el CHECK, y solo cambia casos que antes daban un IVA fuera de rango): queda pendiente de su confirmación antes del posteo (WP-H01) y de la factura electrónica.

**Ejemplo.** Tres líneas de Gs. 100.000 al 10%:

```
IVA por línea:   9.091 × 3 = 27.273
IVA documento:   300.000 / 11 = 27.273
Diferencia:      0  →  sin ajuste
```

**Ejemplo con diferencia.** Tres líneas de Gs. 33.333 al 10%:

```
IVA por línea:   3.030 × 3 = 9.090
IVA documento:   99.999 / 11 = 9.091
Diferencia:      +1  →  la tercera línea pasa a 3.031
```

### RN-IVA-04 · Base gravada

La base gravada de un documento es `total − IVA`, no un cálculo independiente. Esto garantiza que `base + IVA = total` exactamente.

---

## RN-COS — Costeo

### RN-COS-01 · Costo puesto (landed cost)

```
landed_cost_pyg = (precio + flete + despacho + otros) × fx_rate_recepción
```

El tipo de cambio es el **real de la recepción**, no el estimado de la orden de compra.

**Ejemplo completo.** Un frasco de Layton 125 ml:

| Concepto                  | USD        | Gs. (fx 7.300) |
| ------------------------- | ---------- | -------------- |
| Precio proveedor          | 190,00     | 1.387.000      |
| Flete y despacho          | 15,00      | 109.500        |
| **Costo puesto del lote** | **205,00** | **1.496.500**  |

### RN-COS-02 · Prorrateo de flete

Métodos disponibles: `by_value`, `by_unit`, `by_volume`, `manual`. El método usado se persiste en la recepción para que el costo sea reproducible.

Los tres métodos proporcionales (`by_value`, `by_unit`, `by_volume`) reparten con el **mismo algoritmo: el método del mayor resto** (`Money.allocate`, `packages/domain/src/shared/money.ts` — ver `docs/domain-contracts.md` §3.1). Lo único que cambia entre ellos es de dónde sale el peso de cada línea — valor, cantidad o volumen —, nunca el criterio de desempate. Un solo algoritmo de reparto en todo el sistema, ya probado con pruebas de propiedades.

**`by_value`** (predeterminado): cada línea recibe flete en proporción a su valor.

```
flete_línea = round_pyg(flete_total × (valor_línea / valor_total))
```

**Ejemplo.** Flete Gs. 300.000 sobre tres líneas de 1.000.000, 500.000 y 200.000:

```
Línea A: 300.000 × (1.000.000/1.700.000) = 176.471
Línea B: 300.000 × (  500.000/1.700.000) =  88.235
Línea C: 300.000 × (  200.000/1.700.000) =  35.294
Suma = 300.000  →  sin ajuste
```

Este ejemplo **no** distingue el mayor resto de un criterio distinto ("la diferencia va a la línea de mayor valor"): en los dos casos el ajuste termina en la línea A, así que da lo mismo cuál de los dos se use. **Contraejemplo que sí distingue:** dos líneas de peso 60 y 40, flete Gs. 7.

```
Piso:         60 → 4,2 → 4      40 → 2,8 → 2      (suma de pisos = 6, falta 1)
Mayor resto:  resto de A = 0,2  resto de B = 0,8   → el 1 que falta va a B → 4 / 3
Mayor valor:  A es la línea más grande              → el 1 que falta va a A → 5 / 2
```

Este documento usa **mayor resto**: `by_value` sobre 60/40 con flete 7 da `4 / 3`, no `5 / 2`. "Mayor valor" no es otro nombre para el mismo resultado: sesga sistemáticamente el redondeo hacia la línea más cara, recepción tras recepción — quien más paga, más carga. Una versión anterior de esta regla decía "la diferencia de redondeo se imputa a la línea de mayor valor"; fue un atajo al redactar el ejemplo de arriba, donde por casualidad coincidía con el mayor resto, no una decisión meditada. Se corrige acá: no hay caso especial por método, `Money.allocate` decide en los tres, sin sesgo y de forma determinística.

`manual` no prorratea nada: el operador ya fijó el flete de cada línea (`manualAmount`, `docs/domain-contracts.md` §6.4); la función solo valida que la suma coincida con el flete total y falla si no coincide. Ajustar esos montos por detrás volvería poco confiable un costeo que el operador declaró a propósito.

> **¿Por qué RN-IVA-03 sí imputa a una línea fija (la última de la tasa) y esto no es incoherente con lo anterior?** Ahí el redondeo se resuelve a **nivel de documento** (RN-IVA-02) porque es lo que valida el ente fiscal: una regla posicional, trivial de explicar y auditar frente a un contador, importa más que la ausencia de sesgo. El flete no tiene una autoridad externa que exija una posición fija — ahí manda el criterio técnico (mayor resto, sin sesgo), no uno regulatorio. Son dos reglas distintas a propósito, no una inconsistencia entre RN-IVA-03 y RN-COS-02.

### RN-COS-03 · Costo unitario

```
unit_landed_cost_pyg = round_pyg(landed_cost_pyg / qty_initial)
```

**Ejemplo.** El frasco anterior convertido a granel: `1.496.500 / 125 ml` = **11.972 Gs./ml**.

### RN-COS-04 · Consumo FIFO por capas

Una salida consume lotes en orden de recepción hasta cubrir la cantidad. **Cada capa se registra por separado.**

**Ejemplo.** Venta de 3 unidades con dos lotes disponibles:

| Lote                | Disponible | Costo unitario | Consumido | Costo         |
| ------------------- | ---------- | -------------- | --------- | ------------- |
| L-001 (más antiguo) | 2          | 1.400.000      | 2         | 2.800.000     |
| L-002               | 5          | 1.550.000      | 1         | 1.550.000     |
| **Total**           |            |                | **3**     | **4.350.000** |

Se generan dos filas en `movement_cost_allocations`. El COGS de la venta es 4.350.000, no `3 × promedio`.

### RN-COS-05 · Invariante de costo

`SUM(total_cost_pyg)` de las asignaciones de un movimiento debe igualar `ABS(total_cost_pyg)` del movimiento. Verificado por constraint diferida.

---

## RN-SRC — Sourcing (WP-C16)

**Qué decidió José explícitamente, 2026-10-09** (las tres preguntas abiertas de WP-C16, ninguna cubierta hasta ahora en este documento): el margen se calcula neto de IVA, igual que RN-FRA-04 (RN-SRC-02); el arancel se modela ad valorem, cargado como `other` de `LandedCostComponents` (RN-SRC-01); `projected_landed_pyg` y `projected_price_pyg` son por unidad, no el total de la línea (RN-SRC-02).

**Qué decidió José explícitamente, 2026-10-11** (segunda revisión cruzada): el criterio de "mejor opción" de `compareScenarioLines` es la mayor **ganancia absoluta** por unidad, no el mayor margen porcentual — el margen % se muestra como dato auxiliar, pero no decide (RN-SRC-04).

**Qué quedó como decisión técnica propia, no confirmada palabra por palabra con José** (corrección de la revisión cruzada de WP-C16, §7: una versión anterior de este encabezado las presentaba juntas, sin distinguir): que un precio proyectado inválido es excepción y no `Result` (RN-SRC-02, por el mismo precedente que `fxRateToPyg` en RN-COS-01, `procurement/landedCost.ts`); y el redondeo a milésimas del margen (RN-SRC-02).

### RN-SRC-01 · Costo puesto proyectado de una línea

Un escenario (`sourcing_scenarios`) no recibe `customs_minor` separado como una recepción (RN-COS-01): sus tres supuestos son fx, flete y aranceles (RF-SRC-01). El arancel se modela **ad valorem** — un porcentaje sobre el valor de proveedor de la línea, nunca un monto fijo — porque es como en la práctica se cotiza (una tasa, no una cifra en guaraníes que alguien ya calculó):

```
valor_línea      = unit_price × qty                         (moneda extranjera de la línea)
arancel_línea    = valor_línea × tasa_arancel                (misma moneda; Percentage, rango [0, 1])
flete_línea      = allocateFreight(flete_total, método, líneas)[línea]   (RN-COS-02, sin cambios)
costo_puesto_línea   = computeLandedCost({ supplierPrice: valor_línea, freight: flete_línea, other: arancel_línea }, fx_asumido_línea)
costo_puesto_unitario = computeUnitLandedCost(costo_puesto_línea, qty)
```

Reusa `procurement/landedCost.ts` y `procurement/freight.ts` de WP-A05 sin duplicarlos — `other` ya está documentado ahí para "impuestos, aranceles y comisiones". El flete se prorratea entre TODAS las líneas del escenario con el mismo algoritmo de RN-COS-02 (mayor resto, sin caso especial); el arancel no se prorratea porque ya es proporcional al valor de cada línea por construcción.

**Precondición heredada de WP-A05 (limitación conocida, `GLOSARIO.md` "Flete prorrateado"):** `flete_total` tiene que venir ya expresado en la moneda de las líneas. Si no coincide, `computeLandedCost` lanza `CurrencyMismatchError` al sumar — no hay conversión implícita, igual que en una recepción real.

**Ejemplo verificado.** Una línea de un reloj importado, fx asumido 7.300, arancel 10%:

| Concepto                     | USD        | Gs. (fx 7.300) |
| ---------------------------- | ---------- | -------------- |
| Precio proveedor (qty 1)     | 300,00     | —              |
| Flete asignado a la línea    | 20,00      | —              |
| Arancel (10% de 300,00)      | 30,00      | —              |
| **Costo puesto de la línea** | **350,00** | **2.555.000**  |

Con `qty = 1`, el costo puesto unitario es el mismo: **Gs. 2.555.000/unidad**.

### RN-SRC-02 · Margen proyectado, neto de IVA

`sourcing_scenario_lines` no tiene columna `vat_rate` (a diferencia de `product_variants`): la tasa entra como parámetro de la función de dominio, nunca se persiste en la línea. El margen se calcula **neto de IVA**, con el mismo criterio que el margen del decant (RN-FRA-04, "Precio de venta Gs. 245.000, IVA 22.273 → margen 41,1%") — reusa `tax/vat.ts::taxBase(gross, rate)`, no reimplementa la extracción del IVA:

```
precio_neto_unitario = taxBase(projected_price_pyg, vat_rate)     (RN-IVA-01/04)
margen_pct            = round3((precio_neto_unitario − costo_puesto_unitario) / precio_neto_unitario × 100)
```

`projected_landed_pyg` y `projected_price_pyg` (`sourcing_scenario_lines`) son **por unidad**, no el total de la línea — comparables directamente entre sí y con el precio de catálogo, sin que `qty` distorsione la comparación entre escenarios A/B.

El redondeo a 3 decimales (`round3`, nuevo y exclusivo de este módulo) **no es** `round_pyg`: `round_pyg` redondea guaraníes enteros (RN-DIN-02) y un porcentaje no es un importe en guaraníes. `round3` usa el mismo criterio de desempate — media unidad hacia +infinito — por consistencia con el resto del dominio, no porque la regla de Gs. se extienda a esto.

**Precio o costo que no permite calcular un margen (precio proyectado cero o negativo) es un argumento fuera de rango** (§4.2), no un fallo que el negocio contemple: lanza excepción, igual que un `fxRateToPyg` inválido en RN-COS-01.

**Ejemplo verificado (continúa RN-SRC-01).** Costo puesto unitario Gs. 2.555.000, precio de venta proyectado Gs. 3.500.000 con IVA 10%:

```
IVA           = vatFromGross(3.500.000, iva_10) = round_pyg(3.500.000 / 11) = 318.182
precio_neto   = 3.500.000 − 318.182 = 3.181.818
margen        = (3.181.818 − 2.555.000) / 3.181.818 × 100 ≈ 19,700%
```

### RN-SRC-03 · Alerta de margen bajo umbral configurable

El umbral (RF-SRC-03) es un parámetro de la función de comparación, nunca una constante en el código — no hay columna ni tabla que lo persista todavía (sin fila en el esquema de Bloque B para esto). Se modela como `Percentage` (rango `[0, 1]`, igual que `waste_factor`): nadie configura "alertar por debajo de −10%" o "por encima de 100%", así que el rango de `Percentage` es la restricción correcta, no una coincidencia de tipo.

```
bajo_umbral = margen_pct < round3(umbral.value × 100)
```

El `round3` del umbral **no es cosmético**: `0,07 × 100` da `7.000000000000001` en punto flotante (JavaScript), así que un margen que iguala EXACTAMENTE el umbral (7,000%) daba `belowThreshold = true` sin redondearlo a la misma grilla de milésimas que `marginPct`. Bug encontrado en la revisión cruzada de WP-C16, con test de regresión en `scenario.test.ts`.

**Siguiendo el ejemplo de RN-SRC-02:** con un umbral del 25%, un margen de 19,7% dispara la alerta.

### RN-SRC-04 · Criterio de "mejor opción" al comparar: ganancia absoluta

`compareScenarioLines` elige, dentro de cada variante, la línea con mayor **ganancia por unidad** (`profitPyg = precio_neto_unitario − costo_puesto_unitario`, el mismo numerador de RN-SRC-02 antes de dividir por el precio) — no la de mayor margen porcentual. `marginPct` sigue siendo parte de la proyección y se muestra en la comparación, pero como dato **auxiliar**: no decide cuál opción gana.

**Por qué no el margen %:** dos alternativas de precio o cantidad muy distintos pueden tener el margen % y la ganancia absoluta apuntando a líneas diferentes — la plata entra en guaraníes, no en puntos porcentuales, y una línea con margen alto sobre un monto chico puede dejar menos plata que una de margen bajo sobre un monto grande.

**Ejemplo que distingue los dos criterios.** Dos líneas de distinta escala, sin flete ni arancel:

| Línea                        | Costo puesto | Precio neto | Ganancia   | Margen % |
| ---------------------------- | ------------ | ----------- | ---------- | -------- |
| Margen alto, ganancia chica  | 95           | 100         | **5**      | 5%       |
| Margen bajo, ganancia grande | 990.000      | 1.000.000   | **10.000** | 1%       |

Por margen % ganaría la primera (5% > 1%); por ganancia absoluta (RN-SRC-04) gana la segunda — es la que efectivamente deja más plata. `compareScenarioLines` devuelve la segunda.

El desempate entre dos líneas con ganancia EXACTAMENTE igual es determinístico: gana la primera vista, por orden de entrada.

**RF-SRC-04.** Que un escenario no afecte inventario, caja ni cuentas por pagar es una garantía arquitectónica, no una regla con fórmula: `packages/domain` no tiene I/O, así que ninguna función de este módulo puede escribir en el ledger aunque quisiera. Convertir un escenario en orden de compra (RF-SRC-05) es la única escritura, la hace `apps/api` (WP-C16b) y crea una orden en `draft`: no toca inventario, caja ni cuentas por pagar hasta que la orden se reciba (RN-REC-03).

### RN-SRC-05 · De un escenario a una orden de compra

`deriveOrderFromScenario` (`packages/domain/src/sourcing/conversion.ts`, WP-C16b) calcula los términos de la orden de UNA alternativa del escenario; `apps/api` los escribe con la misma validación de C14 (`createOrderInTx`). Es el espejo de RN-SRC-01: nada se promedia ni se redondea para forzar que entre en una orden.

- **Qué líneas pasan.** Con `variantLabel`, las líneas de esa alternativa. Sin él, todas, solo si el escenario no compara más de una (todas con la misma etiqueta o todas sin ella); si compara más de una, se rechaza y se devuelven las etiquetas. Una línea sin etiqueta junto a otras con etiqueta cuenta como otra alternativa.
- **Una sola moneda y un solo fx.** La orden tiene una moneda (la de las líneas elegidas y la del flete) y un `fx_rate_to_pyg` estimado: si las líneas elegidas asumieron fx distintos o monedas distintas, se rechaza.
- **Flete.** La suma de lo que el escenario le asignó a las líneas elegidas: el reparto de RN-COS-02 sobre TODAS las líneas, el mismo de la proyección (con `by_volume` o `manual`, que necesitan datos por línea que el escenario no guarda, falla). La suma de las alternativas vuelve a ser el flete total. **Confirmado por José, 2026-12-08** (C16b).
- **Arancel.** El ad valorem de RN-SRC-01 de las líneas elegidas, redondeado por línea con `Money.times` (la única función de redondeo, RN-DIN-02), va a `customs_minor`. `other_costs_minor` queda en 0. **Confirmado por José, 2026-12-08** (C16b).
- **Un solo proveedor.** La orden es de un proveedor: si una línea elegida trae el suyo (`supplier_id`) y difiere del de la orden, `apps/api` rechaza (409); las líneas sin proveedor sirven para cualquiera. **Confirmado por José, 2026-12-08** (C16b).
- **Una sola conversión.** `converted_to_po_id` es una FK de la cabeza del escenario: se escribe una vez (`0052`, invariantes 261 a 263) y no se reconvierte ni se convierte la otra alternativa. El escenario convertido no se borra y la orden de origen no se borra, se cancela (decisiones provisionales de C16b).

**Ejemplo (continúa RN-SRC-01).** Dos alternativas del mismo reloj, A a USD 300 y B a USD 200, flete USD 20 por valor, arancel 10%, fx 7.300. El flete se reparte 30.000/50.000 y 20.000/50.000 (en centavos): convertir A lleva flete USD 12 y arancel USD 30; convertir B, flete USD 8 y arancel USD 20. Costo puesto de A: (300 + 12 + 30) × 7.300 = Gs. 2.496.600.

---

## RN-CAT — Catálogo

### RN-CAT-01 · El BOM solo se define sobre una variante fraccionada

`bom_components.parent_variant_id` tiene que ser una variante `variant_type = 'decant'`. No es un `CHECK` de `packages/db` (`bom_components` no conoce el `variant_type` de la variante que referencia sin un `JOIN`) — lo hace cumplir la API, en `catalog.bom.create`, antes de insertar.

**Por qué.** Un sellado o un granel no consumen insumos propios: el sellado se vende tal cual viene del proveedor, y el granel es el origen que un decant consume vía `source_variant_id` (RN-FRA-07), no un producto con su propio BOM.

**Procedencia.** No es una regla que esta sesión haya confirmado con el dueño del negocio — viene explícita como trampa de la Sesión 28 de `docs/runbooks/archivo/prompts-playbook-historico.md` ("El BOM (RF-CAT-07) es de una variante FRACCIONADA — no confundir con las variantes sellado/granel sin BOM") al encargar WP-C08, y no estaba escrita en ningún otro documento hasta esta aclaración. Corregido acá tras la revisión cruzada de WP-C08, que señaló que la redacción anterior ("confirmado... al implementar") sugería una confirmación de negocio que no ocurrió.

**Zona gris sin resolver.** La regla de arriba restringe el `variant_type` del PADRE (`parent_variant_id`), no el del `component_variant_id` — hoy nada impide vincular como insumo, por ejemplo, otra variante `sealed`. Ni RF-CAT-07 ni ningún documento existente declaran una restricción sobre el tipo del componente, así que `catalog.bom.create` (WP-C08) no la valida. Señalado en la revisión cruzada de WP-C08 como algo a preguntar, no a asumir.

### RN-CAT-02 · Solo `sealed`, `decant` y `unit` se publican en la tienda

`product_variants.online_visible` puede ser `true` solo si `variant_type` es `sealed`, `decant` o `unit`. Una variante `tester`, `supply` o `bulk` tiene `online_visible = false`, siempre. Impuesto por la base con un `CHECK` (WP-B17, `0038`); el servicio no lo reimplementa ni lo normaliza.

**Contexto en el glosario.** `GLOSARIO.md` define el granel como «no se vende directo» (es el origen de los decants, RN-FRA-07), el insumo como lo que un BOM consume (RN-CAT-01) y el tester como un frasco de exhibición. Es el contexto de la regla, no una explicación que José haya dado.

**Procedencia.** Regla indicada por José y registrada en el backlog como WP-B17; la lista de tres tipos es suya. Hasta WP-B17 la única defensa era la normalización que WP-E05 metió en `updateVariant` para el granel (apagaba `online_visible` al actualizar una variante `bulk`): cubría un tipo de tres y solo cuando alguien actualizaba esa variante.

**Qué no dice.** No decide cuándo ni quién publica una variante: la visibilidad se administra bajo `catalog.product:publish` (RF-CAT-09, WP-C08g, RN-CAT-03), nunca como campo de edición de la variante. Esta regla es el techo de lo que ese procedimiento puede encender.

### RN-CAT-03 · Publicar es independiente del estado interno, salvo el archivado

La tienda ve un producto cuando está `active` **y** publicado (`published_at` no nulo), y de él solo las variantes con `online_visible` (RN-CAT-02 es el techo). `status` y `published_at` no se arrastran uno al otro: publicar no activa, activar no publica, y mostrar una variante no publica el producto. Un borrador publicado no se ve hasta que esté activo.

- **Quién.** En la API, solo tres procedimientos **ponen** `published_at` o tocan `online_visible`, y los tres exigen `catalog.product:publish` (el ETL, las migraciones y el seed escriben esas columnas con otro rol): `catalog.product.publish`, `catalog.product.unpublish` y `catalog.variant.setVisibility`. La única excepción es la reactivación de un archivado (RN-CAT-04, `catalog.product.activate` con `write`), que **deja `published_at` en nulo**: lo contrario de publicar, y no muestra nada. Para que no sirva de atajo, archivar un producto que ya está publicado exige `publish` (RN-CAT-07). Los de edición (`catalog.product:write`) rechazan `publishedAt`, `status` y `onlineVisible`.
- **Publicar** estampa `published_at` con la hora del servidor. Sin categoría primaria se rechaza (caso borde 17: el breadcrumb no se puede resolver), con 409 `CONFLICT_PRODUCT_WITHOUT_PRIMARY_CATEGORY`; vale tanto si no tiene categorías como si tiene y ninguna es primaria. Un producto ya publicado conserva su fecha original: `published_at` es el inicio de la publicación vigente. Dos pedidos simultáneos no se pisan: el segundo no encuentra nada que cambiar.
- **Qué exige publicar** (WP-C08n, decisión de José del 2026-10-12; **implementado**: hasta WP-C08n el código solo pedía la categoría primaria). Además de la categoría primaria: (1) que el producto **no esté archivado** (409 `CONFLICT_PRODUCT_ARCHIVED`, el mismo código de RN-CAT-04: un archivado se reactiva primero, y vuelve sin publicar), y (2) que tenga **al menos una variante `online_visible` con `price_pyg` mayor que cero**, las dos condiciones en la misma variante: una visible y gratis, y otra con precio y oculta, no alcanzan (409 `CONFLICT_PRODUCT_WITHOUT_SELLABLE_VARIANT`). **La imagen no es obligatoria.** Un `draft` y un `active` se pueden publicar. **Por qué:** un producto publicado y activo sin nada que comprar aparece en `v_catalog_products` como una ficha muerta, y uno con precio cero sería comprable gratis; un archivado no se ve de todos modos (la tienda pide `active`) y publicarlo dejaría una publicación que se enciende sola al reactivarlo. La imagen no se exige porque el catálogo se carga antes de tener las fotos. **Cómo se aplica:** lo del archivado se verifica antes que la salida por «ya publicado», así que un archivado que conservó `published_at` tampoco se «republica» en silencio (409, y la fecha no cambia); la escritura de `published_at` es condicional y excluye a los archivados, de modo que si otro pedido archiva el producto mientras la publicación espera la fila, se rechaza como si hubiera pasado antes. Son condiciones del acto de publicar: un producto que ya estaba publicado no se vuelve a verificar (WP-C08r).
- **Despublicar** deja `published_at` en nulo y no toca `status` ni la visibilidad de las variantes: al volver a publicar, se muestran las que estaban visibles. Despublicar uno que no está publicado no hace nada.
- **Mostrar una variante** que no es `sealed`, `decant` ni `unit` se rechaza con 409 `CONFLICT_VARIANT_NOT_PUBLISHABLE`: es el CHECK de RN-CAT-02 traducido a un error en español; la lista no se repite en el servicio.
- **Bitácora.** Cada cambio efectivo deja una entrada (`catalog.product.publish`, `catalog.product.unpublish`, `catalog.variant.setVisibility`) con el antes y el después. Repetir lo que ya está así no deja nada.

**Procedencia.** El criterio de RF-CAT-09 y de WP-C08g (publicar es independiente del estado interno; solo con `catalog.product:publish`) viene del backlog. Lo que exige publicar lo decidió José el 2026-10-12 (WP-C08n): producto no archivado y al menos una variante `online_visible` con precio mayor que cero, sin imagen obligatoria. Las tres derivaciones que el desarrollo había dejado sin confirmar se aceptaron **en tanto son coherentes con esa regla**, y si una la contradice manda la regla: conservar la fecha de un producto ya publicado y que despublicar no toque las variantes quedan como estaban; «publicar con cualquier `status`» queda **acotada** a `draft` y `active` (un `archived` se rechaza). Los códigos de error y la redacción de «por qué» son del desarrollo, no de José. También lo es «las dos condiciones en la misma variante»: es la lectura del desarrollo de «al menos una variante `online_visible` con precio mayor que cero», no algo que José haya dicho aparte (WP-C08t).

**Qué no dice.** (a) Qué pasa si, con el producto **ya publicado**, se oculta su última variante visible o se deja en cero el precio de la última con precio: lo de arriba es una condición del acto de publicar, no un invariante, y nada la vuelve a verificar después. Hoy se permite, y el producto sigue publicado sin nada que comprar. Sin decidir (WP-C08r). (b) La categoría primaria se verifica al publicar, no después: `catalog.product.update` con `categoryIds` y sin `primaryCategoryId` deja las categorías sin primaria, también en un producto ya publicado (WP-C08p). (c) Cómo se pasa un borrador, o un archivado, a activo es RN-CAT-04.

### RN-CAT-04 · Activar un producto

`status` (`draft`, `active`, `archived`) no viaja por la edición: `catalog.product.update` lo rechaza. Pasar un borrador a activo, o reactivar un archivado, tiene su propio procedimiento, `catalog.product.activate`.

- **Permiso.** `catalog.product:write` si el producto no está publicado (`published_at` nulo: nunca se publicó, o se despublicó). Si ya tiene `published_at`, además `catalog.product:publish`: la tienda ve lo que está activo y publicado, así que activarlo lo muestra, y mostrar es de quien publica (RN-CAT-03). Sin ese permiso, 403 `FORBIDDEN_INSUFFICIENT_PERMISSION` y el producto sigue en borrador. El admin no ofrece el botón a quien no lo puede usar. **Esto es para un borrador:** reactivar un archivado pide solo `write`, aunque conserve `published_at`, porque vuelve sin publicar (más abajo).
- **Desde `draft` y desde `archived`.** Uno ya activo no cambia nada y no deja entrada en la bitácora.
- **Reactivar un archivado** (WP-C08q, decisión de José del 2026-10-12; **implementado**: hasta WP-C08q un archivado daba 409 `CONFLICT_PRODUCT_ARCHIVED`). Vale el mismo procedimiento, `catalog.product.activate`. Se puede con `catalog.product:write`, y **vuelve sin publicar**: pasa a `active` y deja `published_at` en nulo en la misma escritura, aunque lo hubiera conservado al archivarse. No pide `publish` aunque tuviera `published_at`: no queda publicado, así que no muestra nada; publicarlo de nuevo es RN-CAT-03 y sí lo exige. La bitácora (`catalog.product.activate`) dice el estado y el `published_at` de antes, que la misma sentencia toma con `FOR UPDATE` para que sea el que se pisó. **Por qué:** archivar por error no tenía vuelta por la API, y reactivar con la fecha vieja habría mostrado en la tienda, con solo `write`, algo que quien lo archivó había sacado.
- **Con otros pedidos a la vez.** La escritura es condicional (`status = 'draft'`, y `published_at IS NULL` si quien activa no puede publicar; para un archivado, `status = 'archived'`). Si mientras la escritura espera otro pedido publica el producto o lo archiva, el resultado es el mismo que si eso hubiera pasado antes (archivado antes, activar es reactivarlo; y si lo activa otro pedido, esta escritura no encuentra nada que cambiar): un producto que se publicó en el medio no queda activado por alguien sin permiso para publicar.
- **Bitácora.** `catalog.product.activate`, con el estado antes y después.

**Procedencia.** El permiso (write si no está publicado, publish si ya tiene `published_at`) y «de borrador a activo» vienen del criterio de WP-C08e. Reactivar un archivado lo decidió José el 2026-10-12 (WP-C08q): «con write, y vuelve sin publicar; publicarlo de nuevo requiere publish». **Interpretación del desarrollo, no dicha por José:** «reactivar» se entendió como volver a `active`, no a `draft`; el motivo de «sin publicar» es que activo y publicado es justo lo que la tienda muestra.

**Qué no dice.** No exige nada para activar (variantes, imágenes, precio, categoría): esas condiciones son de publicar (RN-CAT-03).

### RN-CAT-05 · Mostrar u ocultar una categoría es publicar

Decisión de José del 2026-10-12 (WP-C08k). **Implementado:** hasta WP-C08k, `catalog.category.update` exigía `catalog.product:write` también para `isVisible`.

- **Mostrar u ocultar** una categoría (cambiar `isVisible`) exige `catalog.product:publish` **además de** `catalog.product:write`: el procedimiento declara `write`, así que quien tiene `publish` sin `write` recibe 403 en el middleware, antes del servicio (WP-C08w). **Renombrar o mover** (`name`, `position`, `parentId`, `seo`) exige `catalog.product:write`.
- **Cambiar** quiere decir cambiar el valor: mandar `isVisible` con el que la categoría ya tiene no muestra ni oculta nada y no pide `publish`. Sin el permiso, 403 `FORBIDDEN_INSUFFICIENT_PERMISSION` y no se cambia nada de lo que venía en el pedido: el rechazo ocurre antes de mover o escribir. Quien no puede publicar **nunca escribe `is_visible`**: si mandó el valor que ya tiene, se descarta del UPDATE, así una visibilidad que otro pedido cambió mientras su escritura esperaba no la pisa.
- **Alta.** Crear una categoría sigue siendo de `write`; la visibilidad con la que nace no es un cambio de una categoría existente. José no lo trató (derivación del desarrollo).
- El admin muestra el control de mostrar/ocultar solo a quien tiene `catalog.product:publish` (como el de Publicar de un producto).

**Por qué.** Una categoría oculta o visible decide qué ve el visitante de la tienda, igual que `published_at` en un producto (RN-CAT-03), así que lo decide quien publica; renombrar y mover no cambian qué se ve, cambian cómo se llama y dónde cuelga, y eso es edición. **Qué no dice:** mover una categoría cambia la URL pública de ella y de su subárbol; José lo dejó en `write`.

**Procedencia** (WP-C08t). De José: mostrar u ocultar es de `publish`, renombrar y mover son de `write` (mover incluido). Del desarrollo, no confirmado por José: que «cambiar» sea cambiar el valor (mandar el que ya tiene no pide `publish`), que `position` y `seo` vayan con `write`, el 403 sin cambios parciales, que quien no puede publicar nunca escriba `is_visible`, el alta en `write` y que el admin oculte el control a quien no tiene `publish`.

### RN-CAT-06 · De qué variante se sirve una variante bajo pedido

`sourceVariantId` (obligatorio en `made_to_order`, el CHECK 17 de la base) tiene que ser **el granel del mismo producto**: una variante de tipo `bulk` (en ml), distinta de la propia, de un producto que no esté archivado. Decisión de José del 2026-10-12 (WP-C08m), con el tipo **confirmado el 2026-10-23**. Implementado.

- **Mismo producto.** Un producto es un solo líquido: no se sirve un decant con el granel de otro. `VALIDATION_SOURCE_VARIANT_OTHER_PRODUCT`.
- **Granel (`bulk`, en ml).** Un sellado, un insumo, un tester, una unidad o un decant no valen como origen: `VALIDATION_SOURCE_VARIANT_NOT_BULK`. Un `bulk` se mide en ml porque `createVariantInput` lo fuerza al crear y `uom` no se edita (el CHECK de `product_variants` solo impide `ml` en los tipos que no son decant ni granel; un `INSERT` por SQL podría crear un `bulk` en unidades, y RN-FRA-07 lo rechaza igual al planificar). `0028` impone a lo sumo un granel por producto: el origen es único y determinista.
- **No la propia variante** (autorreferencia): `VALIDATION_SOURCE_VARIANT_SELF`.
- **Producto no archivado:** `VALIDATION_SOURCE_VARIANT_PRODUCT_ARCHIVED`. «Sin archivar» se entendió como el producto de la variante de origen (las variantes no tienen estado de archivo).
- Los rechazos son 400 en español. Se miran solo cuando el pedido fija un origen (alta, o actualización con `sourceVariantId`): editar el resto de una variante de un producto archivado no pasa por ahí. Un origen inexistente o de otro tenant sigue siendo 404, con la misma respuesta para los dos.

**Por qué el granel y no el sellado.** Abrir un frasco es una conversión entre dos lotes (ADR-009): la unidad sellada se convierte en granel en ml, y es **desde ese granel** que se decanta (RN-FRA-07 exige que el lote de origen sea `variantType = 'bulk'`). El sellado es de donde se abre, no de donde se decanta. Antes del control, `assertSourceVariantExists` (C08b) solo comprobaba que la variante fuera del tenant, y el error de configuración se descubría recién al planificar el decant (409 `CONFLICT_SOURCE_LOT_NOT_DECANTABLE`), con la venta ya tomada.

**Procedencia.** José dijo el 2026-10-12 «una variante `sealed` del mismo producto, con `size_ml` no nulo, sin archivar», y el 2026-10-23 lo corrigió: era un lapsus, el origen es el `bulk`. Entre una fecha y otra solo se aplicó lo que no dependía del tipo (mismo producto, no la propia, no archivado; #108). «Distinta de la propia» no es de José: viene del hallazgo de la revisión cruzada de #96 (WP-C08t). Los códigos de error también son del desarrollo. Un dato cargado por otro camino (el ETL, una carga directa) puede seguir teniendo un origen que no es granel: lo frena RN-FRA-07 al planificar, como antes (`decant.integration` lo arma por SQL a propósito).

### RN-CAT-07 · Archivar un producto

`catalog.product.archive` pasa un producto a `archived`. Decisión de José del 2026-10-23 (WP-C08y, ítem 6). Implementado.

- **Permiso.** `catalog.product:write` si el producto no está publicado (`published_at` nulo). Si ya tiene `published_at`, además `catalog.product:publish`. Sin ese permiso, 403 `FORBIDDEN_INSUFFICIENT_PERMISSION` y el producto no cambia. Es el mismo criterio que para activar un producto (RN-CAT-04).
- **Archivar uno ya archivado no hace nada**, tampoco para quien no puede publicar. Archivar **conserva** `published_at`.
- **Con otros pedidos a la vez.** La escritura es condicional (`status` distinto de `archived`, y `published_at IS NULL` si quien archiva no puede publicar). Si mientras la escritura espera otro pedido publica el producto, el resultado es el mismo que si lo hubiera publicado antes: 403, y no queda archivado por alguien sin permiso para publicar.

**Por qué.** La tienda ve lo que está activo **y** publicado (RN-CAT-03): archivar un producto publicado lo saca de la tienda, y sacar de la tienda es de quien publica. Además cierra un atajo: reactivar un archivado lo deja sin publicar (`published_at` en nulo, RN-CAT-04), de modo que con solo `write` se podía archivar y reactivar un producto para despublicarlo sin tener `publish`. Con esta regla, nadie saca de la tienda un producto publicado sin el permiso. Queda un caso que no es de esta regla sino de RN-CAT-04: un publicado que archiva quien tiene `publish` conserva `published_at`, y si lo reactiva alguien con solo `write` queda sin publicación; no saca nada de la tienda (ya estaba archivado), pero borra la publicación sin `publish` (WP-C08aa, ítem 6).

**Procedencia.** Decisión de José («archivar un producto publicado requiere publish; con write alcanza si no está publicado, y hace falta publish si ya tiene published_at»). La concurrencia, el 403 sin cambios y que archivar uno ya archivado sea un no-op son del desarrollo. El admin no tiene un botón de archivar hoy.

### RN-CAT-08 · El «antes» de una oferta de campaña es el precio de la lista

En la tienda de temporada ([ADR-027](adr/027-storefront-temporada.md)), el precio «antes» de una oferta es el de la lista de la campaña (el PDF), no el de catálogo, y el porcentaje de descuento se calcula sobre él, también cuando el precio de catálogo es menor que ese «antes». En los productos en oferta, la lista le gana al v2 como precio de catálogo, y al vencer queda el «antes» (ver [decisiones/WP-S22.md](decisiones/WP-S22.md)).

**Procedencia.** Confirmado por José el 28/12/2026 (WP-S12). Implementado en `resolveOffers` y `withOffer` (`apps/storefront/src/lib/campaign/offers.ts`), con la lista en `config/campaign.ts`.

---

## RN-LOT — Lotes y apertura de frascos

### RN-LOT-01 · Unidad de medida inmutable

Un lote nace con una unidad de medida (`unit` o `ml`) y **no cambia nunca**.

### RN-LOT-02 · Apertura de frasco

Abrir un frasco sellado para fraccionar es una **conversión entre lotes**, ejecutada en una sola transacción. **Se abre una unidad, siempre**: el granel hereda el costo de **UNA unidad** del sellado — su `unit_landed_cost_pyg`, no su `landed_cost_pyg`, que es el del lote entero.

Sobre un lote sellado de una unidad (`qty_initial = 1`):

```
1. transfer_out  −1 unit    sobre el lote sellado          (con su capa de costo)
2. lote sellado → status = 'open_for_decant', opened_at = now()
3. crear lote de granel:
     variant = <la variante de granel del producto>
     parent_lot_id = <lote sellado>
     qty_initial = nominal_volume_ml
     landed_cost_pyg = <unit_landed_cost_pyg del sellado, íntegro>
     unit_landed_cost_pyg = round_pyg(landed_cost_pyg / nominal_volume_ml)
     unit_cost_minor = round(unit_cost_minor del sellado / nominal_volume_ml), misma moneda de compra
4. transfer_in  +125 ml     sobre el lote de granel
```

**`unit_cost_minor` significa "costo por unidad de medida de este lote"**: por frasco en un sellado, por ml en un granel, el mismo criterio que `unit_landed_cost_pyg`. El granel no hereda el costo del frasco tal cual: lo divide por el volumen nominal, con el mismo redondeo del proyecto (`Money.times`, `money.ts`), así que por el volumen nominal vuelve a dar el costo del frasco dentro del redondeo. **El costo de la mercadería vendida sale SIEMPRE de los campos en guaraníes** (`landed_cost_pyg`, `unit_landed_cost_pyg` y las capas de costo). `unit_cost_minor` es informativo y nunca se usa para calcular costos.

**Precondiciones.** Se rechaza la apertura si:

- **El lote no está en `available`.** Uno en `quarantine` o `damaged` no se puede fraccionar: es mercadería que todavía no pasó control de calidad o que ya se descartó. Confirmado como regla de negocio en la revisión cruzada de WP-A13. Uno ya abierto tampoco (caso borde 5).
- **El lote no tiene un frasco en saldo, o la variante no tiene un frasco disponible.** Disponible es el saldo menos las reservas vivas (RN-RES-03): abrir el último frasco reservado se lo saca al cliente que ya pagó.
- **El lote tiene una reserva viva propia** (atada a su `lot_id`, RN-RES-06): esa reserva es una promesa sobre ese frasco concreto. Decidido por José el 2026-10-29 e implementado por WP-C18b (`CONFLICT_LOT_RESERVED`, 409), que además bloquea la variante antes que el lote (RN-RES-07): dos aperturas de lotes distintos de la misma variante con el último frasco reservado se serializan, y pasa una sola.
- **La variante del lote no es sellada.** Un `tester` es el frasco de exhibición y no se fracciona (regla decidida en la toma de WP-C11, 2026-09-29). Si alguna vez se compran frascos sin caja para decantar, se cargan como variante sellada con su propio SKU.
- **El producto no tiene variante de granel.** Hay que crearla en el catálogo. Un producto tiene **una sola**, impuesto por la base: es un solo líquido aunque se venda en varios tamaños.
- **El producto no tiene volumen nominal.** El granel nace con `nominal_volume_ml` ml (RN-LOT-02, paso 3); sin él, por ejemplo en un producto que no es un perfume, no hay cuántos ml calcular.

**Lote de más de una unidad (caso borde 21).** Si el lote nació con más de una unidad (`qty_initial > 1`: una recepción de tres frascos iguales), la apertura **separa primero** la unidad que se abre en su propio lote de una unidad, y recién abre ese:

```
a. transfer_out  −1 unit    sobre el lote original         (con su capa de costo)
b. crear lote sellado de una unidad:
     variant = <la del lote original>
     parent_lot_id = <lote original>
     landed_cost_pyg = unit_landed_cost_pyg = <unit_landed_cost_pyg del original>
     status = 'available', qty_initial = 1
     lote del fabricante, fabricación, vencimiento y recepción: los del original
c. transfer_in  +1 unit     sobre el lote nuevo
```

Después vienen los pasos 1 a 4, sobre el lote nuevo. El original sigue `available`, con `qty_initial` intacto y un frasco menos en saldo.

**La condición es `qty_initial`, no el saldo.** Un lote de tres con dos ya vendidos tiene saldo 1 y se separa igual. Si se abriera directo, el granel heredaría el costo por ml de TRES frascos y cada decant saldría con el margen equivocado, sin que nada falle. La base lo impone: un lote sellado en `open_for_decant` tiene `qty_initial = 1`.

`parent_lot_id` es el linaje general, "el lote del que se derivó". Se distinguen por el tipo de variante: sellado → sellado es una separación; sellado → granel es una apertura.

### RN-LOT-03 · Frasco abierto no se vende sellado

Un lote **sellado** en `open_for_decant` es **terminal**: no admite ningún movimiento (venta, baja, ajuste, devolución) ni cambia de estado. El granel hijo también está en `open_for_decant`, pero no es sellado: se mueve y se agota normalmente (RN-LOT-04).

Impuesto por la base:

- `assert_sealed_lot_not_open` rechaza el movimiento. Mira la variante del lote, no solo la que declara el movimiento. Hasta la revisión de WP-B09, declarar otra variante eludía la regla. Desde WP-B08c, además, las dos no pueden diferir.
- `trg_sealed_lot_terminal` rechaza sacar el lote de `open_for_decant`. Si no, volverlo a `available` eludía lo anterior y permitía abrir dos veces el mismo frasco (caso borde 5). José confirmó el 2026-09-30 que "terminal" incluye el estado, no solo los movimientos (ver `data-model.md` §4.6, «Lote sellado terminal», y ADR-026).

Hasta WP-B08c solo se rechazaba `sale`; un `waste` o un `adjustment` sacaban frascos sellados de un lote abierto. Decidido por José el 2026-09-25.

- `trg_sealed_open_single_unit` (WP-C11) rechaza que un lote de variante sellada esté en `open_for_decant` con `qty_initial <> 1`. Sin esto, marcar abierto un lote de varios dejaba los otros frascos cerrados, con saldo y sin poder venderse.

La apertura (RN-LOT-02) saca la unidad **antes** de cambiar el estado, así que no choca con esto. En un lote de varios frascos, la unidad que se abre ya está separada en su propio lote de una unidad: ver el caso borde 21.

### RN-LOT-04 · Agotamiento de frasco

Cuando el saldo del granel llega o baja del `unusable_residue_ml` del producto, el lote se marca `depleted` y el residuo se da de baja como `waste` con motivo `fondo no recuperable`.

**Ejemplo.** Producto con `unusable_residue_ml = 2,5`. El granel queda en 2,3 ml → se genera `waste −2,3` y el lote pasa a `depleted`.

**Qué cumple hoy el código** (WP-C13e; sin migración, sobre `evaluateBulkLotDepletion` y `evaluateUnusableResidue` de `packages/domain/src/decant`):

- **Cuándo se evalúa: al ejecutar un fraccionamiento** (`inventory.decant.execute`), en la misma transacción, con el saldo que dejan los movimientos de la ejecución y DESPUÉS de soltar las reservas de la orden. Solo ese camino mueve un granel en producción hoy; un ajuste manual, una cancelación o una devolución sobre el granel NO lo evalúan (WP-C13j).
- **Qué escribe.** Un `waste` por el residuo COMPLETO (no una fracción), valuado a `unit_landed_cost_pyg` del lote con el redondeo de `money.ts` (`Money.times`), con su capa en `movement_cost_allocations`; y el lote pasa de `open_for_decant` a `depleted` (condicionado al estado). Un frasco que queda exactamente en cero se cierra sin movimiento (el ledger no admite `qty = 0`). Todo o nada con la ejecución: si el cierre falla, no queda ni el consumo. Un frasco `depleted` ya no se ofrece al planificar. Nada se actualiza: es un asiento nuevo del ledger.
- **No es parte del COGS del decant ni de la venta.** RN-FRA-04 define el COGS como líquido + merma real + insumos; el fondo es una pérdida del frasco. Por eso el movimiento lleva `reference_type = 'lot_depletion'` y `reference_id` = el lote (no la orden: el COGS de una orden es la suma de los movimientos que la referencian) y no suma a `sale_order_lines.cogs_pyg` ni a `sale_orders.cogs_pyg`. La respuesta de `execute` lo informa aparte (`bulkLotDepleted`, `residueWriteOff`; no está en `movements`).
- **Con una reserva viva de otra orden atada al frasco no se cierra** (RN-RES-06): darla de baja le quitaría el granel que se le prometió. Se vuelve a evaluar cuando esa orden se ejecute. Una reserva vencida no cuenta.
- **Permisos y rastro.** Corre con quien ejecuta (`inventory.decant:execute`, que ya permite el `waste`, su capa y el cambio de estado del lote; sin migración). Audita `inventory.decant.execute` (con `bulkLotDepleted` y el movimiento) y `inventory.lot.deplete` sobre el lote. No toma bloqueos nuevos: el lote ya está tomado (RN-RES-07).
- **Contabilidad.** Todavía no hay motor de asientos para mermas (WP-H01): la merma queda en el ledger y en sus capas, que es de donde saldrá el asiento.

### RN-LOT-05 · Selección de lote

Según `allocation_policy` de la variante:

| Política | Criterio                                                    |
| -------- | ----------------------------------------------------------- |
| `fifo`   | Menor `received_at` con saldo disponible                    |
| `fefo`   | Menor `expiry_at` no nulo; los sin vencimiento van al final |
| `serial` | Se elige la unidad serializada explícitamente               |
| `manual` | El operador elige el lote                                   |

Ante empate, desempata el `id` ascendente.

**Quién fija la política de una variante de reloj.** Decisión de José (WP-E05d, 2026-11-01): la variante de un reloj con serie (`requires_serial`) **nace** con `serial`. Se deriva del producto al crear la variante, igual que `is_serialized` (detalle en RN-SER-02). **Todo lo demás es provisional, ver `docs/decisiones/WP-E05d.md`:** que se rechace otra política en ese reloj y `serial` en uno sin serie, que `updateVariant` lo compruebe y que cambiar `requires_serial` mueva también la política de las variantes. Una variante de reloj anterior a E05d puede tener otra política, porque no hay backfill (WP-E05h). El resto de las variantes toman la política que se manda, `fifo` por defecto.

**El orden de bloqueo es una propiedad de la API, no de la política de consumo.** Cuando una línea de venta necesita más de un lote, la API toma el `SELECT ... FOR UPDATE` de esos lotes siempre en `id` ascendente, para evitar interbloqueos entre pedidos multi-línea concurrentes — sin importar qué política decidió cuánto sale de cada uno: `fifo` consume del más antiguo primero y `fefo` del que vence antes, pero eso solo decide las cantidades, nunca el orden de bloqueo. Por la misma razón, la función de dominio que arma las capas de costo (`allocateFromLots`, RN-COS-04) devuelve el resultado ordenado por `id` ascendente, aunque haya consumido los lotes en otro orden — es lo que la API bloquea, en el mismo orden en que lo recibe. **Los lotes se bloquean después de la variante, no antes:** el orden completo, para todo el sistema, es el de RN-RES-07 (WP-C18b llevó a ese orden todos los caminos que bloqueaban lotes, en un solo PR; WP-C19 agregó el suyo ya en el orden: RN-VTA-07).

---

### RN-LOT-06 · Residuo al reponer un frasco sellado desde su granel

**CONFIRMADA por José, 2026-12-08** (WP-C11b). Con un costo que no divide al volumen, la baja del granel (a su costo por ml redondeado) y el alta del sellado (el costo entero del frasco) no coinciden. **No se corrige**: queda un residuo de a lo sumo la mitad de los ml en guaraníes por ciclo (1 Gs. en el granel a 0 ml con 1.496.501 sobre 100 ml), fijado por una prueba. Corregirlo exige que la baja valúe el costo exacto del lote, lo que cambia el ajuste existente.

---

## RN-SER — Unidades serializadas

Un reloj de USD 800 no es "cantidad = 1": lleva número de serie, garantía y su propia trazabilidad de venta. Cada reloj es una fila de `serialized_units`, atada al lote que lo trajo (WP-C12, RF-INV-10).

### RN-SER-01 · El número de serie es único por tenant

`UNIQUE (tenant_id, serial_number)`. Dos tenants pueden tener el mismo número de serie sin chocar entre sí: la unicidad no es global. Impuesto por la base; el servicio no lo reimplementa, solo traduce el rechazo a un error en español.

### RN-SER-02 · Solo una variante serializada lleva unidades

Una unidad se registra contra un lote de una variante con `is_serialized = true`. Registrar una sobre un lote de otra variante (un sellado, un insumo, un granel) se rechaza. Una variante serializada se mide en unidades enteras (`CHECK (NOT is_serialized OR uom = 'unit')`): serializar una variante en ml, de cualquier producto, se rechaza con un 400 antes de llegar a la base (WP-C08i). El código es `VALIDATION_SERIALIZED_REQUIRES_UNIT` al actualizar la variante y al crear una variante en ml de un reloj con serie (el valor heredado); al crear la de otro producto con `isSerialized: true` explícito responde antes la validación del esquema (400 `BAD_REQUEST`), y el chequeo del servicio queda como defensa en profundidad (WP-C08u). Un reloj sin serie sí admite variantes en ml.

**De dónde sale `is_serialized` en un reloj.** No todos los relojes llevan número de serie: `requires_serial` del producto se decide al crear el reloj, sin valor por defecto. Las variantes de un reloj heredan `is_serialized` de él al crearse, no se marcan aparte: `createVariant` lo toma del producto, sea cual sea el tipo de la variante, y rechaza un valor que lo contradiga (WP-E05c). `updateVariant` revalida lo mismo (WP-C08f): un `isSerialized` que contradiga a `requires_serial` del producto se rechaza también al actualizar la variante; mandar el valor que coincide se acepta, y es la forma de reparar una variante anterior a E05c. **Cambiar `requires_serial` del producto se propaga a las variantes que ya existen** (WP-C08h, decisión de José del 2026-10-11): `catalog.product.update` fija `is_serialized` de cada variante del reloj al valor nuevo, en la misma transacción. Solo propaga si el valor de verdad cambia: guardar el reloj con el mismo `requiresSerial` no toca ni revalida variantes (una anterior a E05c que contradice se queda como está, y se repara mandando el valor correcto a `updateVariant`). Hay dos casos que la propagación no puede cumplir, y se rechazan sin cambiar nada, nombrando el motivo: pasar a «sí» con una variante que no se mide en `unit` (409 `CONFLICT_REQUIRES_SERIAL_VARIANT_NOT_UNIT`; no puede serializarse, `CHECK` de 0003) y pasar a «no» con unidades registradas en alguna variante (409 `CONFLICT_REQUIRES_SERIAL_UNITS_REGISTERED`; la unidad quedaría en una variante que ya no las admite). Los dos llevan en `details` lo que el formulario necesita para explicarlos (`skus`, `registeredUnits`).

**La política de asignación de la variante de un reloj** (WP-E05d). **Decisión de José del 2026-11-01:** la variante de un reloj con `requires_serial` nace con `allocation_policy = 'serial'` (RN-LOT-05: la unidad se elige explícitamente). Se deriva en el servicio de catálogo junto a `is_serialized`, no en la base. **Lo demás lo interpretó el desarrollador, no lo confirmó José, y está en `docs/decisiones/WP-E05d.md`:** (a) `createVariant` rechaza otra política en un reloj con serie, y `serial` en uno sin serie (no hay unidad que elegir), con un 400 `VALIDATION_ALLOCATION_POLICY_INHERITED` (provisional); (b) `updateVariant` aplica la misma comprobación **solo cuando el pedido trae `allocationPolicy`**, y nunca escribe una política que el pedido no trae: reparar una variante con `{isSerialized: true}` no le cambia la política (provisional); (c) la propagación de `requires_serial` acompaña la política: a «sí» las variantes pasan a `serial`, también una `fefo` o `manual` fijada a mano; a «no», las que estaban en `serial` vuelven a `fifo` y una `fefo` o `manual` se respeta (provisional; no es reversible por código, ver la fila de la propagación). Un perfume o un accesorio no heredan nada. **No hay backfill:** una variante de reloj con serie anterior a E05d conserva la política que tenía (`fifo`, `fefo` o `manual`) hasta que se la repare mandando `allocationPolicy: "serial"` a `catalog.variant.update` (WP-E05h, bloqueado por el carril DB).

**El formulario del reloj** (admin, WP-E05e) manda `requiresSerial` solo si el operador lo cambió respecto de lo que cargó, y avisa antes de guardar a cuántas variantes llega el cambio. Sin eso, corregir solo el nombre de un reloj revertía lo que otra persona había cambiado en el campo y lo propagaba a todas las variantes.

**Una variante con unidades registradas no deja de ser serializada** (WP-C08d). `updateVariant` rechaza apagar `is_serialized` si hay alguna unidad contra la variante, de cualquier estado (como en RN-SER-03, una unidad vendida sigue siendo una de las que se registraron), con un 409 `CONFLICT_VARIANT_HAS_SERIAL_UNITS`. Encenderlo no tiene este problema. Corre después de la comprobación contra `requires_serial` del reloj, así que también frena una variante de reloj anterior a E05c que ya llevaba unidades. **Tiene límites, porque la garantía es del servicio:** antes de contar bloquea los lotes de la variante, y eso cierra la carrera contra el alta de una unidad sobre un lote que ya existe, pero no cubre (a) un lote que nace después con sus unidades (la recepción, WP-C15), (b) a quien apaga sin permisos de inventario sobre los lotes (el bloqueo corre con su visibilidad: roles a medida, WP-C24) ni (c) una carga directa a la base (ETL, `service_role`). **Lo cierra la base desde `0047` (WP-B20, `docs/data-model.md` §4.17):** un trigger rechaza una unidad en una variante con `is_serialized = false` y otro rechaza apagar el flag si hay unidades, sin importar quién escriba ni con qué permisos; la guarda del servicio se queda porque da el 409 en español. La propagación de `requires_serial` aplica la misma guarda a las variantes que apagaría, con el mismo bloqueo previo de sus lotes; ya no tiene los límites de arriba, porque la base es la última barrera.

**Los dos rechazos son definitivos, y es a propósito** (WP-C08o, decisión de José del 2026-10-12; **cerrado**). Cualquier unidad registrada, **en stock, vendida o devuelta**, impide pasar `requires_serial` a «no»: el conteo no excluye las unidades terminales. Y con una variante en ml no se pasa a «sí». **Por qué** (de José): la garantía de 12 meses de un reloj se rastrea por su número de serie, y una unidad vendida sigue dentro de la garantía. **Cómo se corrige un error de carga** (de José): creando otro producto. **Del desarrollo, no dicho por José** (WP-C08t): que apagar la serie dejaría la unidad en una variante que ya no las admite y se perdería a quién se le vendió; que no hay API para archivar o borrar una variante ni una unidad, y con esta decisión no hace falta; y que un reloj que se cargó como «con serie» por error y nunca registró una unidad sí se puede cambiar.

**Pasar a «sí» no registra unidades.** Las variantes quedan serializadas con el stock que ya habían recibido sin números de serie; se cargan con `inventory.serial.create` (un ajuste), y vender una variante serializada exige elegir la unidad (RN-VTA-04, WP-C19).

### RN-SER-03 · Las unidades registradas de un lote no superan su `qty_initial`

Cuentan **todas** las unidades del lote, incluidas las vendidas, en cuarentena o devueltas: una unidad vendida sigue siendo una de las que el lote trajo. Un lote de tres relojes admite tres unidades en total, no tres "disponibles".

**Tiene una carrera.** Dos altas simultáneas sobre un lote con 2 de 3 ven "2 de 3" y registran la cuarta. Un `CHECK` no lo puede impedir, porque cuenta filas de otra tabla. La API bloquea el lote (`SELECT ... FOR UPDATE`) **antes** de contar, y solo lo cierra si todas las altas del lote pasan por ese bloqueo.

### RN-SER-04 · Una unidad es de la variante de su lote

`serialized_units.variant_id` es el `variant_id` de su `lot_id`. Impuesto por la base con una FK compuesta `(lot_id, variant_id, tenant_id) → inventory_lots (id, variant_id, tenant_id)` (WP-C12, `0029`), el mismo patrón que la variante de un movimiento (WP-B08c). La variante de la unidad la deriva el servidor del lote; nunca se acepta del cliente. Un lote con unidades serializadas no cambia de variante. Una unidad puede existir sin lote (`lot_id` nulo).

Lo mismo vale para `stock_reservations` (WP-C18a, `0040`): el lote y la unidad serializada de una reserva son de la variante de la reserva, con las FK compuestas `(lot_id, variant_id, tenant_id)` y `(serial_unit_id, variant_id, tenant_id)`. Para esta última, `serialized_units` recibe `UNIQUE (id, variant_id, tenant_id)`. Con `lot_id` o `serial_unit_id` nulos no verifica nada: la reserva es por variante por defecto (RN-RES-06).

### RN-SER-05 · Una unidad devuelta no es stock vendible hasta que la inspección la libera

**CONFIRMADA por José, 2026-12-02** (WP-C21d; caso borde 14). Anular una venta deja el reloj en `returned` (RN-VTA-03) y repone el saldo de su lote con la devolución. Mientras no se la inspeccione:

- **No se vende.** Una unidad solo se vende `available` (RN-VTA-04); crear el pedido y confirmarlo rechazan una `returned`.
- **No suma al disponible.** `v_stock_available.available` descuenta las unidades de la variante que están en el saldo de un lote pero no se pueden vender, y `v_catalog_variants.in_stock` usa la misma cuenta (RN-RES-03; `0049`). El saldo físico (`on_hand`, el ledger) no cambia: la columna `held` de la vista dice cuántas se descontaron. Un reloj devuelto no aparece como disponible en el admin, en las reservas ni en el catálogo público.

**La inspección** es `inventory.serial.release` (WP-C21d): pasa la unidad de `returned` a **`available`** (vuelve a la venta) o a **`quarantine`**, **`damaged`** o **`refurbished`** (siguen fuera del disponible), con un **motivo obligatorio** que queda en la auditoría junto al estado anterior y el nuevo. Solo una unidad `returned` se libera (otra, 409 `CONFLICT_SERIAL_UNIT_NOT_RETURNED`); liberar dos veces la misma, o dos inspectores a la vez, deja pasar a uno y el otro recibe ese 409. Liberar a `available` exige que el **lote** de la unidad esté `available` (409 `CONFLICT_SERIAL_LOT_NOT_AVAILABLE`): un lote en cuarentena, dañado o agotado no vende (decisión provisional); los otros tres destinos no dependen del lote.

- **Es un cambio de estado, no un movimiento.** El saldo del lote ya incluye al reloj desde la anulación y la vista decide si cuenta: no se escribe ningún movimiento ni capa de costo, y `v_balance_drift` no cambia. **Dar de baja contable una unidad `damaged`** (la pérdida) **no está hecho**: queda retenida, pero su costo sigue en el saldo del lote hasta WP-C21f, y **no se ajusta a mano** (se descontaría dos veces, del saldo y de `held`).
- **Orden de bloqueo** (RN-RES-07): la variante, el lote y al final la fila de la unidad (`FOR UPDATE`), y recién con todo tomado se relee el estado.
- **Quién:** `inventory.stock:adjust` (dueño, encargado y depósito; el vendedor, 404: no tiene nada del módulo de stock), el mismo permiso que el alta suelta de una unidad. **Decisión provisional** (`docs/decisiones/WP-C21d.md`): el permiso «de quien inspecciona» no está decidido por José.
- **Lo que impone la base** (`0049`, invariantes 243 a 247): el disponible descuenta lo retenido en las dos vistas, `returned` solo se entra desde `sold` y solo se sale a esos cuatro destinos (ni de vuelta a `sold` ni a `reserved`), y una devolución que revierte una salida no entra a un lote en `quarantine`, `damaged` o `depleted` (RN-VTA-03; es el respaldo en la base de una decisión de negocio provisional, y solo cubre devoluciones con `reverses_movement_id`: un `return_in` suelto no lo limita). Los estados `quarantine`, `damaged` y `refurbished` también quedan fuera del disponible aunque la unidad no haya pasado por `returned`: «vendible» es `available`. **Confirmado por José, 2026-12-08** (C21d): descuentan del disponible todos los estados salvo `available`; hoy son `returned`, `quarantine`, `damaged` y `refurbished`. **La exclusión de `reserved`** (ningún código la escribe) **NO está confirmada: es una interpretación pendiente de que José la valide** (`docs/decisiones/WP-C21d.md`). `sold` no se descuenta porque su salida ya bajó el saldo.
- **Por ahora `quarantine`, `damaged` y `refurbished` son destinos sin salida:** ningún procedimiento las vuelve a `available` (WP-C21g).

### Cómo se cargan y cómo se venden

- **Se cargan al recibir.** Los seriales se cargan cuando se desempaca cada reloj, al recibir la compra: la recepción de una variante `is_serialized` exige cargar los seriales (WP-C15). El alta suelta (`inventory.serial.create`) es para corregir o completar, y es un ajuste (`inventory.stock:adjust`).
- **Se venden eligiendo la unidad.** `serial` es una política de selección (RN-LOT-05): la unidad se elige explícitamente, no la elige FIFO ni FEFO. Vender una variante serializada exige elegir la unidad (WP-C19), y una línea con `serial_unit_id` mueve exactamente una unidad (RN-VTA-04).

---

## RN-FRA — Fraccionamiento

### RN-FRA-01 · Los dos momentos

| Momento        | Disparador               | Efecto                                                           |
| -------------- | ------------------------ | ---------------------------------------------------------------- |
| **Compromiso** | Confirmación de la venta | Reserva de granel e insumos + orden de fraccionamiento pendiente |
| **Ejecución**  | Alguien llena el vial    | Movimientos definitivos, con merma real                          |

Entre ambos no hay consumo de inventario, solo reserva.

**Quién reserva y cuándo** (WP-C18b): el compromiso lo toma `inventory.decant.plan` (`createPlannedWorkOrder`), en la misma transacción que crea la orden: reserva el granel atado al lote elegido y cada insumo del BOM por variante (RN-FRA-02, RN-RES-06). Pasar el pedido a `awaiting_payment` NO reserva la línea de un decant bajo pedido (`made_to_order`): no tiene saldo propio, y su promesa es la de este plan. **La reserva de un plan dura hasta que la orden se ejecuta o se cancela**, con el tope de una retención del personal: 30 días (`computeDecantHoldExpiresAt`; provisional, `docs/decisiones/WP-C18b.md`). Planificar mira el DISPONIBLE y no el saldo: lo que otra orden ya reservó no se vuelve a ofrecer, así que dos órdenes no comprometen el mismo granel.

**Qué venta puede planificar** (decisión de José, 2026-10-07; la implementa WP-C19): `inventory.decant.plan` solo acepta ventas en `awaiting_payment` o `paid`; cualquier otro estado se rechaza.

**Una orden por línea de venta** (decisión de José, 2026-10-08; la impone la base desde WP-B18, `0039`: `decant_work_orders.sale_order_line_id` y el índice único parcial `decant_wo_one_active_per_line`): mientras una orden de fraccionamiento no esté cancelada, su línea de venta no admite otra; cancelar permite replanificar. La `Idempotency-Key` de `plan` sigue siendo opcional y solo sirve para reintentos.

### RN-FRA-02 · Cálculo de la reserva

```
ml_expected    = qty_units × ml_per_unit
waste_expected = round(ml_expected × waste_factor, 3)
ml_reservado   = ml_expected + waste_expected
```

**Ejemplo.** 1 decant de 10 ml con `waste_factor = 0,02`:

```
ml_expected    = 10,000
waste_expected =  0,200
ml_reservado   = 10,200
```

Además se reservan los insumos del BOM: 1 vial, 1 atomizador, 1 etiqueta. La reserva del granel va atada al lote de granel elegido; la de los insumos, por variante (RN-RES-06). Lo libre de un lote candidato es su saldo menos lo reservado atado a él, y nunca más que el disponible de la variante (que descuenta además las reservas sin lote); el de un insumo, el menor entre la suma de sus lotes consumibles y el disponible de su variante.

### RN-FRA-03 · Ejecución

En una sola transacción:

```
decant_consumption  −ml_expected      del lote de granel
waste               −waste_actual     del lote de granel
bom_consumption     −qty_per_unit     por cada componente del BOM
liberar la reserva
```

**Qué se libera.** TODO lo que la orden reservó al planificar (el granel y cada insumo), con el reloj de la ejecución, y no solo lo que se consume: la ejecución consume el BOM de hoy (decisión de José, 2026-10-07), así que si el BOM cambió la diferencia —un insumo que ya no se consume, uno nuevo que nadie reservó— no queda colgada. Los movimientos son el consumo de verdad y se validan contra el saldo; la reserva era la promesa que los respaldaba. Una ejecución que se rechaza no libera nada. Cancelar una orden (WP-C13c) llama a `releaseReservationsOf` con el origen `decant_work_order` (RN-EST-03, más abajo).

`waste_actual` es obligatorio. Sin él la orden no puede pasar a `done`.

**Cuándo se ejecuta (CONFIRMADA por José, 2026-12-02; WP-C19g).** Un decant ligado a una línea de venta (`sale_order_line_id`) **solo se ejecuta con el pedido en `paid`**: con cualquier otro estado, 409 `CONFLICT_SALE_ORDER_NOT_PAID` y no se escribe nada (ni movimientos, ni costo, ni se sueltan reservas). Un decant para stock, sin línea de venta, no tiene esta restricción. La guarda va **después** de la visibilidad del lote: quien ejecuta sin `inventory.stock:read` recibe 404 como siempre y el 409 no le revela el estado de la venta. Planificar sigue aceptando `awaiting_payment` y `paid` (RN-FRA-01) y iniciar la orden no mira la venta: lo único que espera al cobro es la ejecución, que es lo que mueve el ledger. **Cómo se cumple:** el estado del pedido se lee con su fila tomada (`FOR UPDATE`, lo primero que toma la ejecución, RN-RES-07), así que confirmar el pago o cancelar el pedido a la vez no abre una carrera: gana uno y el otro ve el estado final. La regla vive en la API y no en un trigger: depende de otra tabla y del momento de la ejecución (una venta cobrada puede anularse después), así que no es un invariante puro de la fila.

### RN-FRA-04 · Costo del decant

```
costo_líquido = round_pyg(ml_expected   × unit_landed_cost_granel)
costo_merma   = round_pyg(waste_actual  × unit_landed_cost_granel)
costo_insumos = Σ round_pyg(qty × unit_landed_cost_insumo)
COGS          = costo_líquido + costo_merma + costo_insumos
```

**Ejemplo verificado.** Decant de 10 ml de Layton, granel a 11.972 Gs./ml, merma real 0,35 ml:

| Concepto   | Cálculo         | Gs.         |
| ---------- | --------------- | ----------- |
| Líquido    | 10,000 × 11.972 | 119.720     |
| Merma      | 0,350 × 11.972  | 4.190       |
| Vial       | 1 × 4.500       | 4.500       |
| Atomizador | 1 × 2.500       | 2.500       |
| Etiqueta   | 1 × 300         | 300         |
| **COGS**   |                 | **131.210** |

Precio de venta Gs. 245.000, IVA 22.273 → **margen 41,1%**. Contando solo el líquido el margen aparente sería 45,3%: cuatro puntos de diferencia.

**Quién recibe el COGS (WP-C19b).** Al ejecutar, en la MISMA transacción que los movimientos, el COGS (la suma de las capas que acaba de escribir, que el dominio ya comprobó igual a `COGS`) se SUMA a la línea de la orden (`decant_work_orders.sale_order_line_id`) con una fila `decant` en `sale_cogs_entries` (WP-B11g, `0053`), y con ella al pedido: la confirmación dejó esa línea sin COGS (RN-VTA-07). Se suma y no se pisa (el pedido ya trae el costo de sus otras líneas). Desde WP-C19g un decant con línea de venta solo se ejecuta con el pedido cobrado (RN-FRA-03), así que la confirmación ya no encuentra un costo previo de decant (y como el COGS son filas que se agregan, un costo previo tampoco se pisaría). Una orden sin línea de venta (la columna admite NULL) ejecuta igual y no toca ninguna venta. Reintentar no lo suma dos veces: sin clave, la orden ya `done` se rechaza (409); con la misma `Idempotency-Key`, vuelve la respuesta guardada. El costo no viaja a quien no lo lee: ejecutar exige `inventory.decant:execute` y leer el lote (`inventory.stock:read`), y el vendedor (que tiene `inventory.decant:plan` pero no `:execute`) recibe 403 del router (`docs/api-conventions.md` §4.3), y 404 por la RLS de los lotes si llegara al servicio, sin escribir nada. Con la venta cerrada y la orden con línea: Σ `sale_cogs_entries.cogs_pyg` del pedido = Σ de TODAS las capas (las de las salidas `sale` y las de las ejecuciones de sus decants); una orden sin línea queda fuera de esa cuenta: su costo no llega a ninguna venta. **Esa suma NO incluye las capas de `waste` con `reference_type = 'lot_depletion'`** (el fondo no recuperable de un frasco que se agota, RN-LOT-04, WP-C13e): son pérdida del frasco, no costo de la venta. La merma real de la ejecución (`waste` con `reference_type = 'decant_work_order'`) sí está dentro del COGS (RN-FRA-04); la del fondo, no.

### RN-FRA-05 · Merma en tres componentes

| Componente           | Naturaleza              | Cuándo se aplica              |
| -------------------- | ----------------------- | ----------------------------- |
| Trasvase             | Proporcional al volumen | En cada fraccionamiento       |
| Fondo no recuperable | Fijo por frasco         | Al agotar el lote (RN-LOT-04) |
| Evaporación          | Por tiempo abierto      | Ajuste periódico programado   |

Modelar solo el primero deja un faltante de 3–5 ml por frasco que se termina tapando con ajustes manuales.

### RN-FRA-06 · Disponibilidad de una variante bajo pedido

```
por_líquido = piso( granel_disponible / (ml_per_unit × (1 + waste_factor)) )
por_insumos = mín( disponible(componente) / qty_per_unit )  para cada componente
disponible  = mín(por_líquido, por_insumos)
```

**Ejemplo.** Granel 114,65 ml, decant de 10 ml al 2%, 99 viales, 99 atomizadores, 199 etiquetas:

```
por_líquido = piso(114,65 / 10,2) = 11
por_insumos = mín(99, 99, 199)    = 99
disponible  = 11
```

**Qué cumple hoy el código** (WP-C13d): `inventory.decant.availability` (`inventory.decant:plan`) calcula el desglose con `decantAvailabilityBreakdown` y devuelve la cuenta al personal: `availableUnits`, `byLiquid`, `bySupplies`, qué limita y el granel contado. Solo lee: no bloquea ni reserva, así que es una estimación; `plan` revalida con todo bloqueado y puede rechazar lo que acá se vio disponible si otra orden se adelantó.

- **«Granel disponible» es el frasco abierto con más libre, no la suma de los abiertos.** `plan` exige que UN frasco alcance solo para la orden completa (RN-FRA-07; nunca abre uno ni reparte la orden), así que dos frascos de 6 ml no dan un decant de 10 ml. Lo libre de un frasco es su saldo menos lo reservado atado a él (RN-RES-06), y nunca más que el disponible de la variante (decisión provisional, `docs/decisiones/WP-C13d.md`).
- **Los insumos cuentan solo los lotes `available`** con saldo, de a uno por componente, y nunca más que el disponible de la variante (que descuenta las reservas sin lote): el mismo criterio que `plan`. Un componente que el BOM define en cero no limita.
- **Hacia el público solo el estado** (`publicDecantAvailabilitySchema`, `availabilityState`): más de 3 es disponible, de 1 a 3 «últimas unidades», 0 agotado (`docs/frontend-spec.md` §8.1). No hay procedimiento público todavía: el storefront lo consumirá (WP-G05; el esquema se mantiene sin cambios, decisión de José 2026-12-02) y el esquema ya prohíbe la cantidad.
- Una variante que no es un decant bajo pedido responde 409, como `plan`.

### RN-FRA-07 · Origen del granel

El lote de origen de un decant debe ser granel real (`variantType = 'bulk'`, `uom = 'ml'`) en estado `open_for_decant`. No alcanza con el `status`: tras la apertura de un frasco (RN-LOT-02, ADR-009), el lote sellado padre comparte ese mismo `open_for_decant` con el granel hijo que recién nace — un `LotSnapshot` del sellado padre se rechaza igual, aunque su `status` sea idéntico al del granel válido.

**Ejemplo.** Sellado padre en `open_for_decant` (`variantType: 'sealed'`, `uom: 'unit'`) → rechazado con `SOURCE_LOT_NOT_DECANTABLE`. Granel hijo en `open_for_decant` (`variantType: 'bulk'`, `uom: 'ml'`) → aceptado.

---

## RN-RES — Reservas

### RN-RES-01 · El carrito no reserva

Agregar al carrito no aparta inventario. La disponibilidad se muestra, no se bloquea.

### RN-RES-02 · Duración por medio de pago

| Momento / medio               | TTL                                      |
| ----------------------------- | ---------------------------------------- |
| Inicio de checkout            | 15 min                                   |
| Tarjeta, pago pendiente       | 30 min                                   |
| Transferencia bancaria        | 48 h                                     |
| Seña recibida                 | Hasta la fecha de vencimiento de la seña |
| Retención manual del personal | Definida por el operador, máximo 30 días |

Los valores de la tabla son los de la especificación y mandan en los medios que cubre (`computeReservationExpiresAt`, `packages/domain/src/sales/reservation.ts`, WP-A09). **Hoy ningún código escribe las filas «Seña recibida» (`deposit_hold`) ni «Retención manual»** (`manual_hold`): WP-C20 registra y aplica señas pero no reserva stock; la retención por seña es WP-C20e.

**Pedido en espera de pago sin medio de pago registrado** (decisión de José, 2026-10-29): la reserva que nace al pasar un pedido a `awaiting_payment` sin que el sistema conozca el medio de pago dura **24 h**, y esa duración es **configurable por tenant**. Es el único caso que la tabla no cubre, y hoy es el único que existe: todavía no hay pagos (el pedido lo carga el personal, WP-C17). En cuanto el medio se registra, manda la tabla (tarjeta 30 min, transferencia 48 h, seña hasta su vencimiento) y ese valor no es configurable. La configuración es `tenants.reservation_ttl_hours` (entero de 1 a 720 horas, 24 por defecto; `0041`) y no tiene todavía un procedimiento que la cambie: se cambia con un `UPDATE` de operaciones hasta que haya una pantalla de ajustes (WP-C18e). Cómo se interpretó la decisión frente a esta tabla, y por qué una columna: `docs/decisiones/WP-C18a.md` y `docs/decisiones/WP-C18b.md`.

### RN-RES-03 · Disponible

```
disponible = saldo_proyectado − Σ reservas con released_at IS NULL y expires_at > now() − unidades serializadas retenidas
```

El disponible se calcula **por variante** (`v_stock_available`): cuenta toda reserva viva de la variante, esté atada a un lote o a una unidad o no (RN-RES-06). El disponible de un lote es su saldo menos las reservas vivas atadas a él.

**Unidades retenidas** (WP-C21d, `0049`, RN-SER-05): una unidad serializada que está en el saldo de un lote pero no se puede vender (`returned`, `quarantine`, `damaged`, `refurbished`) no cuenta como disponible. `on_hand` sigue siendo el saldo físico del ledger.

### RN-RES-04 · Liberación

Un trabajo programado libera las reservas vencidas cada 5 minutos. Una reserva liberada no se reactiva: se crea una nueva. Liberar es marcar `released_at`; la fila no se borra.

**Con qué credencial corre** (decisión de José, 2026-10-29; la implementa WP-C18b). El trabajo corre como `joda_api`, **nunca con `service_role`**: con una credencial que elude RLS el aislamiento por tenant deja de existir. Como `joda_api` ve un solo tenant por transacción, el trabajo recorre los tenants con una función `SECURITY DEFINER` que devuelve **solo los ids de los tenants activos** (ningún otro dato) y, por cada uno, abre una transacción, fija el contexto (`set_config('app.tenant_id' …, true)`, con el `true` final) y libera bajo RLS. Qué es un tenant «activo» (la tabla `tenants` no tiene un estado) y quién ejecuta la función: `docs/decisiones/WP-C18a.md`.

**Cómo corre** (WP-C18b, `apps/api/src/jobs/`): un temporizador del proceso de la API, una vuelta por minuto —así ninguna reserva espera los cinco minutos que fija la regla—, que no se superpone con la corrida anterior y no tumba el proceso si una falla. La función `app.tenants_with_expired_reservations(p_as_of)` rechaza dentro del contexto de un tenant (lista a todos) y solo devuelve ids; por cada uno el trabajo abre una transacción con audiencia `system`, libera con `SKIP LOCKED` (una reserva que otra transacción está tocando se salta y la recoge la corrida siguiente) y deja una fila de auditoría (`sales.reservation.release_expired`, sin actor). Un tenant cuya liberación falla no frena a los demás. Una reserva vencida deja de contar en el disponible apenas pasa su `expires_at` (`v_stock_available` mira la fecha): liberar es contabilidad, y libera la unidad serializada que ocupaba (el índice único de RN-RES-06 cuenta las reservas SIN LIBERAR, vencidas incluidas; el pedido que reserva esa unidad libera antes las vencidas de su variante, sin esperar al job).

### RN-RES-05 · Conflicto en checkout

Si al confirmar el pago la reserva venció y el stock ya no alcanza, la operación se rechaza, el pago se reembolsa y el pedido queda en `cancelled` con motivo `stock_no_disponible`. **Nunca se confirma una venta sin stock.**

### RN-RES-06 · A qué se ata una reserva

La reserva es **por variante por defecto**: `variant_id` es obligatorio. `lot_id` y `serial_unit_id` son opcionales (decisión de José, 2026-10-29):

- **Un reloj serializado reserva su unidad** (`serial_unit_id`): dos pedidos no pueden comprometer el mismo reloj.
- **Un plan de decant reserva el lote de granel elegido** (`lot_id`, RN-FRA-02); sus insumos, por variante.
- **Cualquier otra reserva** (un pedido de un perfume sellado, un accesorio) es por variante, sin lote: qué lote sale lo decide la confirmación de la venta (RN-LOT-05), no la reserva.

Una reserva atada a un lote o a una unidad es **de la variante de ese lote o de esa unidad**, y lo impone la base (FK compuestas, WP-C18a, `0040`; RN-SER-04). Una reserva liberada o vencida conserva su fila, así que el lote o la unidad a la que apuntó no cambia de variante.

**Apertura de frasco** (RN-LOT-02, WP-C11): exige **disponible ≥ 1 en la variante después de las reservas** (RN-RES-03), y **no se abre un lote que tenga una reserva viva propia**.

**Lo que impone la base** (WP-C18b, `0041`): una unidad serializada tiene a lo sumo UNA reserva sin liberar (índice único parcial) y una reserva de unidad es de `qty = 1` (`CHECK`); escribir una reserva exige el permiso de su `reason` (`checkout` y `order_pending_payment`: `sales.order:write`; `decant_hold`: `inventory.decant:plan` o `:execute`; `deposit_hold` y `manual_hold`, que nadie escribe todavía, no tienen permiso), y borrarla no puede nadie. `docs/security-spec.md` §3.1.

**Pasar un pedido a `awaiting_payment`** (RF-VTA-04) reserva en la misma transacción una fila por línea —por variante, o por la unidad elegida de un reloj—, con `reason = order_pending_payment` y el vencimiento de RN-RES-02; si algo no alcanza (`CONFLICT_INSUFFICIENT_STOCK`, con los faltantes de todas las variantes), una unidad se vendió (`CONFLICT_SERIAL_UNIT_UNAVAILABLE`) o la tiene reservada otro pedido (`CONFLICT_SERIAL_UNIT_RESERVED`), no se reserva nada y el pedido sigue en `draft`. Varias líneas de la misma variante se suman contra el disponible. **Cancelar** el pedido (desde `draft` o `awaiting_payment`) marca `released_at` de lo que siga sin liberar.

### RN-RES-07 · Orden de bloqueo único

Toda operación que decide sobre stock —reservar, cancelar un pedido con reservas, abrir un frasco, planificar o ejecutar un decant, confirmar o anular una venta, **contabilizar una recepción de compra** (WP-C15: toma la recepción y la orden y sus líneas, después las variantes, después crea los lotes), ajustar, dar de alta una unidad serializada— toma sus bloqueos **en este orden, el mismo en todo el sistema** (decisión de José, 2026-10-29):

1. La fila de `product_variants` de cada variante involucrada (`SELECT … FOR UPDATE`), por `id` ascendente.
2. Después, los lotes involucrados, en `id` ascendente y en una sola sentencia (`SELECT … FOR UPDATE … ORDER BY id`: RN-LOT-05, ADR-019).

**Por qué la variante primero.** El disponible (RN-RES-03) se lee por variante. Sin bloquearla, dos operaciones sobre lotes distintos de la misma variante leen el mismo disponible y comprometen el último frasco las dos (la apertura de frasco lo tiene anotado desde WP-C11). **Por qué un solo orden.** Dos caminos que bloquean en órdenes distintos se interbloquean aunque cada uno sea correcto por separado.

**Qué cumple hoy el código** (WP-C18b, `apps/api/src/db/stockLocks.ts`): un solo helper, `lockVariantsThenLots`, con el modo de cada bloqueo en una constante (`VARIANT_LOCK_MODE`, `LOT_LOCK_MODE`; **excepción:** los lotes que toma el camino del vendedor al confirmar una venta los bloquea `app.list_sale_allocation_lots` con `FOR UPDATE` escrito en su SQL, 0042, y no siguen a `LOT_LOCK_MODE`: si el modo cambia, cambia también esa función, WP-C19d), y por él pasan **todos** los caminos que deciden sobre stock: reservar al pasar un pedido a `awaiting_payment` y soltar al cancelarlo, la apertura de frasco (la variante del sellado y la del granel que nace, y después el lote), los ajustes, el alta de unidades serializadas, anular una venta (WP-C21: el pedido y después las variantes y los lotes de sus salidas, `refundInTransaction`), planificar y ejecutar un decant (la variante del fraccionamiento, la del granel y las de los insumos, y todos sus lotes; **la ejecución suma, en ese mismo bloqueo, las variantes de lo que la orden reservó al planificar**, porque si el BOM cambió pueden no estar en el de hoy y `releaseReservationsOf` las pediría tarde, con variantes de id mayor ya tomadas), y apagar `is_serialized` en `updateVariant` y en la propagación de `requires_serial`. Quien solo conoce el lote (la apertura, un ajuste, el alta de una unidad, la ejecución de una orden) lee su `variant_id` sin bloquear, bloquea la variante y después el lote, y revalida (`lockLotWithItsVariant`). **Antes que las filas de stock va la fila de la entidad que el caso de uso decide** (el pedido, la orden de fraccionamiento): nunca después de una variante. **Ejecutar un decant (WP-C19b) toma primero el pedido de su línea y después la orden**, porque escribe el costo de la línea y confirmar el mismo pedido arranca por esa fila. **Quien ya bloqueó stock y después llama a `releaseReservationsOf` tiene que haber incluido en su bloqueo las variantes de esas reservas** (`listOpenReservationVariantIds`, leídas antes); soltar las de un pedido al cancelarlo no lo necesita, porque antes solo toma la fila del pedido. WP-C19 agregó el suyo (la confirmación, RN-VTA-07) ya en el orden: el pedido, TODAS las variantes de las líneas —también las de los decants y las de las reservas— en una llamada a `lockVariantsThenLots`, y los lotes que consume por `app.list_sale_allocation_lots` (quien vende no los lee). No se agrega uno nuevo con otro orden: el estado mixto se interbloquea.

**La trampa que justifica auditar todos los caminos.** Un `FOR UPDATE` sobre la variante también espera a cualquier `INSERT` que la referencie: la comprobación de la FK toma `FOR KEY SHARE` sobre la fila de la variante (movimientos, lotes, unidades, líneas de venta, reservas). Un camino que bloquea un lote y después inserta un movimiento, sin haber tomado antes la variante, se interbloquea contra otro que sí la tomó primero. Verificado en PostgreSQL 16 en WP-C18a: con la variante en `FOR UPDATE`, el `INSERT` de una reserva espera; con `FOR NO KEY UPDATE`, no. **Y la misma FK cruza a quien inserta filas de VARIAS variantes en una sentencia**: toma los `KEY SHARE` en el orden de las filas, y contra un `FOR UPDATE` ascendente se interbloquea (dos pedidos de dos variantes en orden contrario). `sales.order.create` los toma antes, por `id` ascendente (`shareLockVariantsAscending`); los demás inserts multi-variante (líneas de órdenes de compra, escenarios de sourcing, BOM) quedan sin esa protección: WP-C18c.

**`FOR UPDATE` o `FOR NO KEY UPDATE`.** La decisión de José es `FOR UPDATE` y es la que está en el código. `FOR NO KEY UPDATE` da la misma exclusión entre quienes deciden sobre stock y no espera a las FK, con lo que la trampa de arriba, entera, deja de existir. Cambiar a la otra es una línea (`VARIANT_LOCK_MODE`); la propone el PR de WP-C18b y la confirma José. **Una excepción, desde WP-B20 (`0047`):** el trigger que exige una variante serializada para insertar una unidad toma `FOR SHARE` sobre la variante, y `FOR SHARE` sí choca con `FOR NO KEY UPDATE` (con `FOR UPDATE` ya chocaba por el `KEY SHARE` de la FK). Con `FOR NO KEY UPDATE`, entonces, la trampa de arriba sigue viva para las unidades: un camino que inserta una unidad sin haber tomado antes la variante puede interbloquearse con otro de orden invertido. Si se cambia el modo, hay que repasar los caminos que insertan unidades.

---

## RN-REC — Recepciones de compra

_Decisiones de WP-C15; las provisionales están en `docs/decisiones/WP-C15.md`._

### RN-REC-01 · Dos pasos: borrador del depósito y contabilización

El depósito (`market.purchase_order:receive`, sin `:read`) no ve precios. Identifica la orden por su **código** y ve, por `app.receivable_order_lines`, solo variante, unidad, cantidad pedida y ya recibida. Carga la recepción en `draft`: cantidades, lote del fabricante, vencimiento y seriales, sin precios ni tipo de cambio. Quien tiene `:read` **y** `:receive` la contabiliza (`posted`): fija tipo de cambio real, flete, despacho y otros gastos; la API crea los lotes, mueve la orden y registra los movimientos. Un borrador no se edita: se cancela y se recrea. Una recepción `posted` o `cancelled` es inmutable.

### RN-REC-02 · Cantidades y estado de la orden

Una línea no puede recibir más que lo pendiente de la línea de la orden (pedido − ya recibido): 409 `CONFLICT_RECEIPT_OVER_ORDERED`, también si dos recepciones compiten. La orden pasa a `partially_received` o `received` según queden pendientes (`orderStatusAfterReceipt`). Solo se recibe una orden `sent` o `partially_received`; al depósito no se le muestra otra. **El precio y la cantidad pedida de una línea de la orden se congelan fuera de `draft`** (`0050`, decisión provisional: ver `docs/decisiones/WP-C15.md`); `qty_received` sí cambia (lo escribe la recepción). Una orden con recepciones parciales se cierra hoy solo recibiendo todo: el proveedor que entrega de menos es WP-C15e.

### RN-REC-03 · Costo real, prorrateo y lote

Aplica RN-COS-01 a RN-COS-03 con el tipo de cambio de la recepción. El pool de gastos (flete + despacho + otros, en moneda de la orden) se reparte con `allocateFreight` (`by_value`, `by_unit` o `manual`). Cada línea crea **un lote** en su unidad (`unit` o `ml`, para siempre) con `unit_cost_pyg = landed / cantidad` y su movimiento `purchase_receipt` en el ledger. Una entrada no escribe `movement_cost_allocations`: la capa de costo es el propio lote. `allocated_freight_pyg` es **el costo puesto menos el precio de proveedor convertido**, para que cierre al guaraní. En PYG el tipo de cambio es 1. El evento contable `receipt.posted` se encola sin postear mientras la regla siga apagada.

### RN-REC-04 · Seriales

Una línea de una variante serializada exige un número de serie por unidad recibida, sin repetidos (ni en la recepción ni contra `serialized_units`); una variante no serializada no admite seriales. Al contabilizar la variante se bloquea antes que los lotes (RN-RES-07) y las unidades nacen `available`.

---

## RN-VTA — Ventas

### RN-VTA-01 · Consistencia del total

```
total_pyg = subtotal_pyg − discount_pyg + shipping_pyg
```

Impuesto por la base.

### RN-VTA-02 · Consumo de inventario

El inventario se consume **al confirmarse el pago**, no al crear el pedido. Un pedido en `draft` o `awaiting_payment` no afecta el libro de inventario, solo las reservas.

### RN-VTA-03 · Anulación

Anular una venta genera movimientos de reversión (`return_in`) hacia los mismos lotes de origen, con el mismo costo. **Nunca se editan los movimientos originales.**

**Qué cumple hoy el código** (WP-C21, `0043_sale_reversal_link.sql`; RF-VTA-09): `sales.order.refund` (`sales.order:refund`, motivo obligatorio, `Idempotency-Key` opcional) lleva un pedido cobrado (`paid` y los estados siguientes) a `refunded` en UNA transacción, y es el único camino a ese estado.

- **Una devolución por salida.** Cada salida `sale` del pedido queda intacta y se le inserta un `return_in` espejo: mismo lote, variante, unidad serializada, pedido y línea, cantidad opuesta, MISMO costo y una copia de sus capas de costo, una por una. Se liga a la salida con `inventory_movements.reverses_movement_id`; la base impone que sea el espejo exacto (incluidas las capas, al cierre de la transacción) y que una salida se revierta una sola vez, solo para las devoluciones que declaran `reverses_movement_id` (invariantes 180 a 201: uno por cada campo del espejo y por cada forma de capa distinta). El saldo del lote lo sube el disparador de siempre y `v_balance_drift` sigue en cero.
- **Orden de bloqueo** (RN-RES-07): el pedido, las variantes de lo que se revierte y sus lotes, ascendentes y en una sentencia. Las reservas del pedido ya se soltaron al confirmar.
- **COGS:** cada línea recibe una fila `refund` en `sale_cogs_entries` por lo que cuestan las capas revertidas, así que su COGS queda en cero: una venta anulada no costó (RN-VTA-07: el COGS del pedido es la suma de sus líneas, y las capas cuadran con su movimiento, RN-COS-05); lo que costó vive en el ledger, donde las capas de una devolución tienen `qty` positiva y los reportes netean por `movement_type`. Desde WP-B11g (`0053`) «el pedido cierra contra sus líneas» es la forma de la tabla y ya no una comprobación.
- **Unidad serializada:** vuelve en estado `returned` y se suelta de la línea (`sold_order_line_id` NULL), porque el caso borde 14 dice que la unidad vuelve con su serial y el destino lo determina la inspección; no queda a la venta ni suma al disponible hasta que la inspección la libere (`inventory.serial.release`, RN-SER-05, WP-C21d). El rastro queda en la salida y la devolución, que llevan `serial_unit_id`. Solo si seguía `sold` y ligada a esa línea.
- **Se rechaza (409) sin escribir nada:** el pedido no está cobrado o ya se anuló (`CONFLICT_INVALID_TRANSITION`); tiene una orden de fraccionamiento no cancelada, pendiente, en curso o ejecutada (`CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS`: el líquido ya fraccionado no vuelve a granel, caso borde 13, que lo hace entrar como lote propio de la variante decant en `quarantine`; implementarlo y validarlo es WP-C21b); tiene asientos, aplicaciones de seña, cobros que no fallaron o documentos fiscales emitidos (`CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS`: esta operación no los revierte; hace falta, entre otras, una nota de crédito, RN-FIS-01; WP-C21c); una salida sin línea (datos viejos o ETL: `CONFLICT_REFUND_MOVEMENT_WITHOUT_LINE`; `CONFLICT_REFUND_COGS_MISMATCH` dejó de existir con WP-B11g); un sellado al que volvería la mercadería ya está abierto para decantar, o un lote en `quarantine`, `damaged` o `depleted` que no se vende y no recibe devoluciones (`CONFLICT_REFUND_LOT_NOT_RETURNABLE`; decisión provisional de WP-C21d: no vuelve a otro lote, `0049`); una unidad serializada ya no figura vendida en esa línea (`CONFLICT_SERIAL_UNIT_NOT_RETURNABLE`).
- **Quién:** `sales.order:refund` (dueño y encargado; el vendedor recibe 403) y, para leer lo que revierte, `inventory.stock:read` y `accounting.journal:read`. El COGS no viaja en la respuesta, la auditoría ni la clave de idempotencia.
- **Qué no hace:** no devuelve dinero ni toca `payments` (el cobro llega por checkout hospedado y webhooks, ADR-020; WP-C21c), no revierte asientos, aplicaciones de seña ni documentos fiscales, y no admite devoluciones parciales: se anula la venta entera.

### RN-VTA-04 · Venta de unidad serializada

Una línea con `serial_unit_id` mueve exactamente 1 unidad. Al confirmarse, la unidad pasa a `sold` y queda vinculada a la línea de venta.

### RN-VTA-05 · Pedido mixto

Un pedido puede combinar decants (bajo pedido), sellados (con lote) y relojes (serializados). Cada línea sigue su propia lógica de consumo; la transacción es una sola.

### RN-VTA-06 · Armado del pedido en la API

Lo que `sales.order.create` (WP-C17) hace con un pedido de mostrador. **Ninguno de estos puntos lo confirmó José**: salen de que el schema y RN-IVA no dicen otra cosa. Cada uno se cambia en `packages/domain/src/sales/orderPricing.ts` o en `apps/api/src/modules/sales/service.ts` y, los que tocan la entrada o el DTO, también en `packages/contracts/src/sales.ts`.

- **El precio de cada línea es el de la variante**, nunca el que manda el cliente. El precio por canal (`channel_listings.price_override_pyg`) no se aplica: no hay regla ni WP que lo defina (ver la nota al tope de `order.ts`). El cliente puede mandar el total que mostró en pantalla: si no coincide con el calculado, se rechaza y no se escribe nada.
- **Un solo descuento, a nivel de pedido.** Se reparte entre las líneas en proporción a su importe, por el mayor resto (`Money.allocate`), porque el IVA depende de la tasa de cada línea, y cada parte se guarda en `sale_order_lines.discount_pyg`. Así: `subtotal_pyg = Σ (qty × precio)`; `line_total_pyg = qty × precio − discount_pyg` (lo que el cliente paga por la línea, y la base del margen `line_total − vat − cogs`); `vat_pyg` es el IVA contenido en `line_total_pyg`; `Σ line_total_pyg = subtotal − descuento` (esa identidad no la impone ningún CHECK, y con un envío pasaría a ser `Σ line_total_pyg = total − shipping`: anotarla en el invariante cuando se decida el envío, WP-G11). `vat_10_pyg` y `vat_5_pyg` del pedido son el IVA contenido ya con el descuento; `exempt_pyg` es el monto exento, bruto y con el descuento.
- **Sin envío.** `shipping_pyg` queda en 0: una venta de mostrador no lo tiene y RN-IVA no dice qué tasa lleva un envío. Pendiente de José antes del checkout (WP-G11).
- **Cantidades enteras.** Para un decant, `qty` es la cantidad de decants y no de ml, y `uom` es la de la variante (`ml`): una línea de `qty 3` de un decant de 10 ml son 3 decants, 30 ml. Quien la lea (C18, C19, E08) toma el volumen de `size_ml` de la variante.
- **Se puede vender cualquier tipo de variante** (también `bulk`, `supply` y `tester`), sin mirar el estado de su producto (borrador o archivado): ninguna regla lo restringe.
- **Una variante serializada se vende de a una unidad y eligiéndola al crear el pedido** (RN-VTA-04). La unidad tiene que existir, ser de esa variante y estar `available`. Al crear no se reserva ni se cambia su estado; al pasar el pedido a `awaiting_payment` se reserva esa unidad (RN-RES-06, WP-C18b: dos borradores pueden elegir la misma, y solo el primero la reserva) y WP-C19 la vuelve a validar al confirmar.
- **El pedido nace en `draft` sin transición `null → draft`** (la creación queda en la bitácora): `sale_order_transitions` es append-only y con esa fila el borrador no se podría borrar. Se puede pasar a `awaiting_payment` (que reserva el stock, RN-RES-06) o cancelar (desde `draft` o `awaiting_payment`; suelta las reservas). **Un pedido con órdenes de fraccionamiento sin cancelar no se cancela** (hoy `inventory.decant.plan` acepta una venta en cualquier estado; las cancela WP-C13c).
- **Código `VTA-AAAA-NNNN`**, consecutivo por tenant y por año de Paraguay. Se calcula como el máximo más uno: borrar el último borrador deja su número libre para el siguiente pedido (WP-C17c).

### RN-VTA-07 · Confirmación del pago (WP-C19)

`sales.order.confirm` pasa el pedido de `awaiting_payment` a `paid` y, **en la misma transacción**, consume el inventario (RN-VTA-02). Si un paso falla no cambia nada. El orden de bloqueo es el de RN-RES-07: la fila del pedido, las variantes de TODAS las líneas (también las de los decants bajo pedido y las de las reservas del pedido) por `id` ascendente en una sola llamada, y los lotes por `id` ascendente.

- **Línea común:** consume por la política de la variante (`fifo` o `fefo`, RN-LOT-05) en una capa por lote tocado, con una salida `sale` y una capa de costo por capa (RN-COS-04). Cada salida nombra su línea en `inventory_movements.sale_order_line_id` (decisión de José, 2026-11-30), con `reference_type = 'sale_order'` y `reference_id` el pedido. Varias líneas de la variante consumen una tras otra, en el orden del pedido. `manual`, o `serial` sin unidad, se rechaza (409): la línea no lleva lote elegido.
- **Línea serializada** (RN-VTA-04): exige la unidad elegida (sin ella, 400), mueve exactamente esa unidad del lote al que pertenece, la pasa a `sold` ligada a la línea (`serialized_units.sold_order_line_id`) y su costo es el de ese lote. Una unidad ya vendida, sin lote o reservada por otro pedido se rechaza (409).
- **Línea de decant bajo pedido:** crea su orden de fraccionamiento en la misma transacción (`createPlannedWorkOrder`; exige además `inventory.decant:plan`: sin él, 403 antes de escribir nada) y **no asienta su costo**: queda con `cogs_pyg` en cero, costo pendiente, hasta ejecutar el fraccionamiento (RN-FRA-03/04), que lo suma a la línea y al pedido (WP-C19b; el COGS del pedido que deja la confirmación se suma al que ya haya, no lo pisa). Una línea que ya tiene su orden activa no se duplica.
- **Decant para stock (`stocked`):** no se vende desde un pedido: 409 `CONFLICT_STOCKED_DECANT_NOT_SUPPORTED`. Esa variante mide en ml y la línea cuenta decants; lo define WP-C13b.
- **Confirmar no cobra:** mueve el pedido a `paid` (`confirmed_at`) y consume; la entrada no lleva monto ni medio. El cobro es del módulo de pagos (ADR-020).
- **Vendedor sin costos:** el COGS no viaja en la respuesta, la auditoría (`sales.order.confirm`) ni la clave de idempotencia; el vendedor no lee lotes, capas ni ledger.
- **COGS:** el de la línea es la suma de sus capas y el del pedido la suma de las líneas (RN-COS-05). Se persiste como filas `confirm` de `sale_cogs_entries` (WP-B11g, `0053`) y **no viaja en ninguna respuesta de las operaciones de venta**; por la API solo sale sumado, en `dashboard.margin` (RN-VTA-13).
- **Qué consume el pedido:** lo que reservó (RN-RES-06) más el disponible de la variante, nunca una reserva de otro origen: si la suya venció y otro reservó el saldo, 409. Al terminar se sueltan las reservas del pedido.
- **Reintentar:** con la misma `Idempotency-Key` devuelve la respuesta guardada; sin clave, un pedido ya cobrado se rechaza (409 `CONFLICT_INVALID_TRANSITION`). No se consume dos veces.

Las decisiones de José sobre esta confirmación, con la alternativa descartada de cada una, son RN-VTA-08 a RN-VTA-15.

### RN-VTA-08 · Con qué sesión se elige el lote y se calcula el costo (WP-C19)

_Confirmado por José, 2026-12-02 (decisión de WP-C19, 2026-11-30)._

El vendedor confirma ventas y no lee lotes (`lots_read`). La confirmación obtiene los lotes con una función `SECURITY DEFINER`, `app.list_sale_allocation_lots(variantes)` (`0042`): chequea `sales.order:write` adentro, **falla cerrado**, devuelve lote, saldo y costo unitario de los lotes `available` y los bloquea (`FOR UPDATE`, `id` ascendente, RN-RES-07). El costo llega a la API y no sale en ninguna respuesta, error, auditoría ni clave de idempotencia. No se le da `inventory.stock:read` al vendedor (abriría todos los costos) ni se elige el lote ni se calcula el costo en SQL (lógica de negocio en la base, ADR-017/026).

### RN-VTA-09 · Política `manual`, o `serial` sin unidad

_Confirmado por José, 2026-12-02 (decisión de WP-C19, 2026-11-30)._

Una línea común cuya variante tiene política `manual` (el operador elige el lote, RN-LOT-05), o `serial` sin unidad, **se rechaza** con 409 `CONFLICT_ALLOCATION_NEEDS_LOT_CHOICE` y no consume nada: la línea no lleva lote elegido, y resolverlo por `id` ascendente vendería un lote que nadie eligió. Tratar `manual` como `fifo` contradiría RN-LOT-05. Una variante serializada consume su unidad (RN-VTA-04) y no mira la política.

### RN-VTA-10 · Un decant para stock no se vende desde un pedido

_Confirmado por José, 2026-12-02 (decisión de WP-C19, 2026-11-30)._

Una línea de una variante decant producida para stock (`stocked`) se rechaza con 409 `CONFLICT_STOCKED_DECANT_NOT_SUPPORTED`. Esa variante mide en ml y la línea cuenta decants, así que consumiría los ml equivocados; multiplicar por `size_ml` y consumir ml decide una regla que define WP-C13b.

### RN-VTA-11 · Si venció la reserva de un pedido, gana el que reservó

_Confirmado por José, 2026-12-02 (decisión de WP-C19, 2026-11-30)._

Si la reserva del pedido venció y otro cliente reservó el saldo, la confirmación del pago **no** le gana: consume lo que el pedido reservó más el disponible de la variante, nunca una reserva ajena (RN-RES-06). Si no alcanza, 409 y no cambia nada; el pago ya ocurrió y se resuelve a mano. Pisar o liberar las reservas ajenas rompería la promesa hecha a otro cliente.

### RN-VTA-12 · Costo de una línea de decant al confirmar

_Confirmado por José, 2026-12-02 (decisión de WP-C19, 2026-11-30)._

Al confirmar no se asienta ningún costo para una línea de decant bajo pedido: la orden se crea con `createPlannedWorkOrder` y la línea queda sin COGS (costo pendiente) hasta ejecutar el fraccionamiento (RN-FRA-03/04). No se estima con la merma esperada: contradiría RN-FRA-03, porque el COGS lleva la merma real. `plan` exige que la variante y la cantidad sean las de la línea (400).

### RN-VTA-13 · Quién lee el COGS de la venta

_Confirmado por José, 2026-12-02 (decisión de WP-C19, 2026-11-30)._

Por la API, solo sumado: `dashboard.margin` (inicio del admin, WP-E15) devuelve el costo y el margen bruto de hoy y del mes, y el margen por día, a quien tiene `sales.cogs:read` y `sales.order:read`; ninguna respuesta lo lleva por venta ni por línea. Decisión de José (2026-12-02), implementada en WP-B11g (`0053`): el COGS vive en `sale_cogs_entries`, filas que solo se agregan (`confirm`, `decant`, `refund`; el de una línea es la suma de sus filas y el del pedido la de sus líneas), y se lee con `sales.cogs:read`, que tienen solo `owner` y `manager`, en audiencia `staff`. Quien lo escribe sin leerlo (el vendedor al confirmar, el depósito al ejecutar un decant) lo registra sin `RETURNING`. `sale_orders.cogs_pyg` y `sale_order_lines.cogs_pyg` quedan fijos en cero hasta su contract (WP-B11i). El DTO de la venta, la auditoría (`sales.order.confirm`) y la clave de idempotencia siguen sin llevar costos; además, desde `0053` la auditoría la lee solo `settings.audit:read`, la clave solo quien la escribió y la bandeja contable `accounting.journal:read`. Un reporte de margen lee `sale_cogs_entries` con `sales.cogs:read`. Excepciones conocidas, con su WP: la ejecución de un decant le devuelve el `cogs` a quien la ejecuta (el depósito, WP-B11k), y `list_sale_allocation_lots` le devuelve al vendedor el costo de los lotes que vende (WP-B11l).

### RN-VTA-14 · Confirmar el pago no registra un cobro

_Confirmado por José, 2026-12-02 (decisión de WP-C19, 2026-11-30)._

`sales.order.confirm` mueve el pedido a `paid` (`confirmed_at`) y consume; no escribe `payments`. El cobro y su medio son del módulo de pagos (ADR-020) y la entrada no lleva monto ni medio: pedirlos acá inventaría un contrato de pagos que no existe.

### RN-VTA-15 · Una salida por capa y la línea en su propia columna

_Confirmado por José, 2026-12-02 (decisión de WP-C19, 2026-11-30; **con cambio**: la línea va en una columna, no en `note`)._

Cada línea común genera una salida `sale` y una capa de costo por lote tocado (el saldo se proyecta por lote). Cada salida lleva `reference_type = 'sale_order'`, `reference_id` el pedido y **la línea en `inventory_movements.sale_order_line_id`** (`0042`, FK compuesta), no en `note`: texto libre sin FK ni consulta.

---

## RN-SEN — Señas

### RN-SEN-01 · Naturaleza

La seña es un **pasivo**. Acredita `2.1.02.001 Señas de clientes`. No es ingreso hasta aplicarse a una venta.

### RN-SEN-02 · Límite

```
applied_pyg + refunded_pyg ≤ amount_pyg
```

Impuesto por la base.

### RN-SEN-03 · Aplicación parcial

Una seña puede aplicarse a varios pedidos, y un pedido puede recibir varias señas. Cada aplicación es una fila propia con su monto.

**Ejemplo.** Seña de Gs. 500.000 aplicada a un pedido de Gs. 800.000:

```
Aplicación:  500.000 → saldo pendiente del pedido: 300.000
Seña:        applied_pyg = 500.000, disponible = 0
```

### RN-SEN-04 · Vencimiento

Una seña con `expires_at` vencida y saldo sin aplicar **no se cancela automáticamente**: aparece en un reporte para decisión humana. El tratamiento (devolución, aplicación forzada, reconocimiento como ingreso) es una decisión de negocio y contable, no del sistema.

---

## RN-EST — Máquinas de estado

Tres entidades tienen ciclo de vida propio con salida lateral (`cancelled`, `refunded`): orden de compra, pedido de venta, orden de fraccionamiento. El criterio de fondo es uno solo y gobierna las tres: **se cancela mientras no haya efectos irreversibles; una vez que hay movimientos de inventario o cobro, se revierte, no se cancela.** Las transiciones válidas viven como datos en `packages/domain` (docs/domain-contracts.md §6.5), nunca como `switch` esparcidos por la API.

### RN-EST-01 · Orden de compra

```
draft → pending_approval → approved → sent → partially_received → received
```

Cancelable desde `draft`, `pending_approval`, `approved` y `sent`. **No** desde `partially_received` ni `received`: ya entró mercadería y hay lotes creados a partir de la recepción. Revertir una OC que ya recibió algo es una devolución a proveedor (fuera de alcance de esta máquina), no una cancelación de la orden.

`pending_approval` puede volver a `draft` — rechazo del aprobador para corrección — sin pasar por `cancelled`.

### RN-EST-02 · Pedido de venta

```
draft → awaiting_payment → paid → preparing → ready → shipped → delivered
```

Cancelable **solo** desde `draft` y `awaiting_payment`: son los dos únicos estados donde RN-VTA-02 garantiza que el inventario todavía no se tocó. Desde `paid` en adelante la salida es `refunded`, no `cancelled` — RN-VTA-02 dice que el inventario se consume "al confirmarse el pago", es decir en el mismo momento en que el pedido entra a `paid`, no después; para cuando el pedido está en `paid` ya hubo cobro y ya hubo movimiento de inventario, así que revertirlo es la anulación de RN-VTA-03 (movimientos `return_in`), no una cancelación sin efecto. `refunded` es alcanzable desde `paid`, `preparing`, `ready`, `shipped` y `delivered`.

`cancelled` y `refunded` no son sinónimos con distinto nombre: `cancelled` es "nunca pasó nada", `refunded` es "pasó algo y se revierte" (RN-VTA-03).

### RN-EST-03 · Orden de fraccionamiento

```
pending → in_progress → done
```

Cancelable desde `pending` e `in_progress`. **No** desde `done`: los movimientos de la ejecución (RN-FRA-03) ya están en el ledger y son inmutables (`inventory_movements` es append-only).

**Qué cumple hoy el código** (WP-C13c, `0045_decant_order_integrity.sql`):

- **`inventory.decant.cancel`** (`inventory.decant:plan`, el permiso que crea la orden; motivo obligatorio de 1 a 500 caracteres; `Idempotency-Key` opcional). Cancela una orden `pending` o `in_progress` y suelta TODO lo que reservó al planificar (el granel y cada insumo, `releaseReservationsOf`), con el reloj del servidor; **no escribe un solo movimiento ni toca un saldo**. Una `done` o una ya cancelada responde 409 `CONFLICT_INVALID_TRANSITION`; sin `inventory.decant:plan`, 403 si tiene otro permiso del módulo y 404 si no tiene ninguno (api-conventions §9.2); la orden de otro tenant, 404. La respuesta es la orden y cuántas reservas soltó, sin costos. Queda en `audit_log` con el motivo.
- **Una orden `in_progress` no tiene consumo parcial.** La ejecución es una sola transacción (RN-FRA-03): o escribe todos los movimientos o ninguno, así que ninguna orden `pending` o `in_progress` los tiene. Por eso cancelar una en curso no devuelve nada a granel: no consumió. Si por otro camino apareciera un movimiento que la referencia, la base rechaza cancelarla (`trg_decant_wo_status_guard`) y la API responde 409 `CONFLICT_DECANT_ORDER_HAS_MOVEMENTS`: no hay regla escrita de qué hacer con un consumo parcial (decisión provisional).
- **Cancelar una VENTA cancela sus órdenes abiertas** (`sales.order.transition` a `cancelled`, desde `draft` o `awaiting_payment`): las cancela con el mismo código y suelta sus reservas. Exige además `inventory.decant:plan` cuando hay órdenes por cancelar (403 sin él, y no cambia nada). Una orden ya ejecutada NO se cancela y traba el pedido (409 `CONFLICT_SALE_ORDER_HAS_DECANT_ORDERS`). Desde WP-C19g una orden con línea de venta solo se ejecuta con el pedido `paid`, que ya no se cancela (RN-EST-02): el 409 solo alcanza a órdenes heredadas de antes de la regla (decisión provisional, `docs/decisiones/WP-C19g.md`). Anular una venta cobrada (`sales.order.refund`) sigue rechazando con ese 409 cualquier orden no cancelada hasta WP-C21b.
- **Orden de bloqueo** (RN-RES-07): el pedido de la línea de la orden, la orden, y después las variantes de lo que se suelta, ascendentes y en UNA llamada (con las reservas del propio pedido cuando se cancela una venta). No toma lotes: cancelar no consume. Es el mismo prefijo que ejecutar, confirmar y anular, así que no se interbloquea con ellos; contra ejecutar la misma orden gana uno y el otro lee `done` o `cancelled` y recibe 409.
- **Cancelar la orden de una venta ya cobrada (`paid`) está permitido (CONFIRMADA por José, 2026-12-02; WP-C13i).** `inventory.decant.cancel` no mira el estado de la venta y lleva el mismo permiso que cancelar cualquier orden (`inventory.decant:plan`): no pide `sales.order:refund`, no anula la venta ni la replanifica sola. La venta queda `paid` con la línea sin cumplir, y esa línea aparece en `inventory.decant.undeliveredSales` (`inventory.decant:plan`, sin costos) y en la vista `app.v_sales_paid_undelivered` (0048), con lo necesario para decidir qué fabricar (código de la venta, línea, variante, cantidad, órdenes canceladas) y SIN cliente, fecha de cobro ni importes, hasta que se **replanifique** (`inventory.decant.plan` sobre la misma línea: otra orden, y la vista la suelta) o se **reembolse** la venta (deja de ser `paid`). Una línea con una orden `pending`, `in_progress` o `done` no aparece. La auditoría de la cancelación anota el estado de la venta (`saleOrderStatus`). Cancelar y ejecutar la misma orden a la vez sigue siendo una carrera de un solo ganador (el pedido, la orden y las variantes se toman en el orden de RN-RES-07), y una orden ejecutada no se cancela con ningún estado de venta. Es consistente con RN-FRA-03: la orden que se replanifica se ejecuta con el pedido `paid`.
- **Replanificar:** cancelada la orden, su línea de venta admite otra (el índice único parcial de `0039` solo cuenta las no canceladas), y lo que se soltó vuelve al disponible.
- **La línea de una orden es del pedido de la orden** y los estados `done` y `cancelled` son terminales: los impone la base (`0045`, `docs/data-model.md` §4.14).

---

## RN-CTB — Contabilidad

### RN-CTB-01 · Los asientos se derivan

El operador confirma un hecho de negocio; el motor de posteo genera el asiento a partir de la plantilla del evento. **No hay carga manual de asientos en la operación diaria.**

### RN-CTB-02 · Cuadre

`SUM(debe) = SUM(haber)` por asiento. Validado al confirmar la transacción, no antes: las líneas se insertan de a una.

### RN-CTB-03 · Asiento de venta confirmada

**Ejemplo.** Venta de Gs. 245.000 con IVA 10% cobrada con tarjeta:

| Cuenta                            | Debe    | Haber   |
| --------------------------------- | ------- | ------- |
| 1.1.01.020 Pasarela por acreditar | 245.000 |         |
| 4.1.01.001 Ventas de perfumería   |         | 222.727 |
| 2.1.03.001 IVA débito fiscal 10%  |         | 22.273  |

Y el asiento de costo, separado:

| Cuenta                                 | Debe    | Haber   |
| -------------------------------------- | ------- | ------- |
| 5.1.01.001 Costo de mercadería vendida | 131.210 |         |
| 1.1.03.001 Mercaderías — perfumería    |         | 131.210 |

### RN-CTB-04 · Asiento de seña

| Cuenta                       | Debe    | Haber   |
| ---------------------------- | ------- | ------- |
| 1.1.01.001 Caja en guaraníes | 500.000 |         |
| 2.1.02.001 Señas de clientes |         | 500.000 |

### RN-CTB-05 · Regla inactiva

Si la regla de posteo del evento está apagada o falla, el evento se registra en `unposted_events` con su motivo. **Nunca se descarta en silencio.**

### RN-CTB-06 · Reversión

Un asiento contabilizado no se modifica. Se genera un asiento inverso que lo referencia por `reverses_id`.

Impuesto por la base desde WP-B14 (`0020_journal_immutability.sql`), con el mismo mapa en `packages/domain/src/accounting/journalEntry.ts`:

- El asiento **nace en `draft`**, recibe sus líneas y pasa a `posted` en la misma transacción. El cuadre se valida al confirmar (RN-CTB-02).
- Transiciones: `draft → draft` (edición del borrador), `draft → posted` y `posted → reversed`. Esta última solo vale si ya existe un asiento de reversión **contabilizado**, del mismo tenant, que lo referencia por `reverses_id`, y no cambia ninguna otra columna. `reversed` es terminal.
- **Un asiento se revierte una sola vez.** Índice único parcial `journal_entries_single_reversal` sobre `reverses_id` para los asientos que no son borrador (WP-B14b). Dos borradores de reversión pueden convivir; el segundo falla al contabilizarse. Sin esto, dos reversiones contabilizadas sobre-revertían el saldo en `v_trial_balance`.
- `posted` y `reversed` son inmutables: ni el asiento ni sus líneas admiten INSERT, UPDATE o DELETE.
- Un borrador con líneas se borra en dos pasos, **primero las líneas y después el asiento**. Es deliberado: el guard de líneas falla cerrado, y en un borrado en cascada no puede distinguir una línea huérfana de una colgada de un asiento de otro tenant.

---

## RN-CAJ — Caja y arqueo

Implementado por WP-C22 (`0054_cash_sessions.sql`, `packages/domain/src/accounting/cashbox.ts`, `apps/api/src/modules/cashbox/`). Lo que José no decidió está marcado como **provisional** y explicado en `docs/decisiones/WP-C22.md`.

### RN-CAJ-01 · Una caja por tenant, una sesión abierta

La caja es una sola por tenant y tiene **a lo sumo una sesión abierta** (índice único parcial `cash_sessions_one_open`). Abrirla cuando ya hay una abierta da 409 `CONFLICT_CASH_SESSION_ALREADY_OPEN`; dos aperturas simultáneas dejan pasar a una sola. **Provisional:** no hay varias cajas (por sucursal o por vendedor), y abre y cierra cualquiera que tenga `accounting.cashbox:write` (dueño y encargado), no solo quien abrió.

### RN-CAJ-02 · El efectivo esperado se deriva

El esperado de cada moneda es **fondo inicial + entradas − salidas** de los movimientos de la sesión (`account_movements` con su `session_id`, append-only: ni UPDATE ni DELETE; ver RN-TES-05). No existe un saldo editable. El fondo inicial se cuenta al abrir y **no se arrastra** del arqueo anterior (provisional). Si difiere de lo que dice la cuenta de la caja, la **nota de apertura es obligatoria** (400 `VALIDATION_CASH_OPENING_NOTE_REQUIRED`) y, si la diferencia es en dólares, también el tipo de cambio (400 `VALIDATION_FX_RATE_REQUIRED`); la base exige ambos (provisional, RN-TES-05). Al cerrar, la base vuelve a sumar los movimientos y rechaza un esperado que no coincida.

### RN-CAJ-03 · Monedas y tipo de cambio

Solo guaraníes y dólares (provisional). Un movimiento en guaraníes lleva `fx_rate_to_pyg = 1`; uno en dólares lleva el tipo de cambio que ingresa quien lo registra (provisional; el contrato lo acota a menos de Gs. 1.000.000 por dólar y el importe a 14 dígitos, 400 si se pasa) y su `amount_pyg` es el snapshot `round_pyg(amount_minor × fx / 100)` (RN-DIN-04, `convertToPygAtRate` en `money.ts`). El esperado y el arqueo se llevan **por moneda**: los dólares se cuentan en dólares. Una salida que deja negativo el efectivo de su moneda se rechaza con 409 `CONFLICT_INSUFFICIENT_CASH`; dos salidas simultáneas se serializan con el bloqueo de la sesión.

### RN-CAJ-04 · El arqueo

Cerrar es contar el efectivo de cada moneda. La diferencia es **contado − esperado** (negativa = faltante, positiva = sobrante), columna generada. Si alguna moneda no cuadra, la **nota es obligatoria** (400 `VALIDATION_CASH_CLOSING_NOTE_REQUIRED`, y la base lo exige). Si la que no cuadra son los dólares, el cierre lleva además el tipo de cambio (400 `VALIDATION_FX_RATE_REQUIRED`). Una sesión cerrada es inmutable y no admite movimientos (409 `CONFLICT_CASH_SESSION_CLOSED`). **Provisional:** la diferencia queda registrada en la sesión y entra al saldo de la cuenta de la caja como movimiento `cash_count` (RN-TES-05), que no cuenta para el esperado; no genera asiento (el de diferencias de arqueo contra `5.3.02.001` es de WP-H01).

### RN-CAJ-05 · Qué entra a la caja

Solo lo que se registra en ella. Los cobros en efectivo de una venta y las señas en efectivo **entran solos a la caja** (WP-T04, RN-COB-02): con la caja cerrada se rechazan; una entrada manual de un cobro que ya entró sería un doble conteo. La caja no genera asientos: RN-CTB-01 se cumple cuando WP-H01 derive el asiento de cada movimiento.

---

## RN-TES — Tesorería: cuentas financieras

Implementado por WP-T01 (`0057_financial_accounts.sql`, `packages/domain/src/accounting/accounts.ts`, `apps/api/src/modules/accounts/`). Lo que José no decidió está marcado en `docs/decisiones/WP-T01.md`.

### RN-TES-01 · La cuenta

Una cuenta financiera es dónde está la plata o qué se debe: efectivo, banco, billetera, tarjeta de crédito, deuda u otra; en guaraníes o dólares, **una sola moneda**. Su nombre es único por tenant y se liga a una cuenta imputable y activa del plan contable: de pasivo para tarjetas y deudas, de activo para las demás. El saldo inicial, si lo hay, es su primer movimiento (`opening_balance`), a lo sumo uno; fuera de la caja puede ser negativo (RN-TES-04).

### RN-TES-02 · Un solo ledger

Todo el dinero se mueve en `account_movements`, **append-only**. El saldo (`account_balances`) lo proyecta la base y la API no lo escribe: **saldo = Σ movimientos** (`v_account_balance_drift` vacía). Un error se corrige con el movimiento inverso (mismo importe, mismo cambio, sentido contrario, una sola vez, nombrando al original) o con un ajuste con motivo. No se anula un inverso ni una diferencia de caja; un movimiento de caja se anula solo con su sesión abierta (cerrada, el arqueo ya absorbió el error). En moneda extranjera cada movimiento lleva `amount_minor`, `currency`, `fx_rate_to_pyg` y `amount_pyg`.

### RN-TES-03 · El signo

En efectivo, banco, billetera y otra, una entrada sube el saldo. En **tarjeta y deuda el saldo es lo que se debe**: una salida (gastar, endeudarse) lo sube y una entrada (pagar) lo baja. La convención vive en un solo lugar de cada capa: `balanceDelta` (dominio) y `app.account_balance_delta` (base), con prueba de paridad.

### RN-TES-04 · Saldos negativos y bloqueo

**Las cuentas de efectivo no quedan negativas** (la caja: RN-CAJ-03). Las que no son de efectivo sí pueden: sobregiro en un banco, saldo a favor en una tarjeta o deuda, o un saldo de corte negativo (confirmado por José, 2026-12-23). **Pendiente ([WP-T09](wp/WP-T09.md)):** hoy la base y el dominio solo lo impiden en las dos cuentas de la caja, no en otras cuentas de tipo efectivo. Una cuenta archivada no admite movimientos. Las escrituras sobre una cuenta se serializan; el orden de bloqueo es sesión de caja, cuenta y saldo, y varias cuentas en una transacción van en orden ascendente de `account_id`.

### RN-TES-05 · La caja son dos cuentas

La caja de RN-CAJ son dos cuentas de efectivo del sistema (guaraníes y dólares) y no hay un segundo ledger. Solo se mueven con una sesión abierta; no se ajustan, archivan ni cambian de tipo a mano. Al abrir, la base registra la diferencia entre el saldo y el fondo contado (`cash_opening`); al cerrar, entre el esperado y lo contado (`cash_count`). Así el saldo es siempre el fondo más los movimientos de la sesión abierta y, cerrada, lo contado. Esas diferencias no cuentan para el esperado. Una diferencia en dólares lleva el tipo de cambio que declara quien abre o cierra: sin él, la operación se rechaza (nunca se inventa uno). Anular un movimiento de caja pide además `accounting.cashbox:write`.

### RN-TES-06 · Quién ve la plata

Cuentas, saldos y extractos: dueño y encargado (`accounting.account:read`). Crear, editar, archivar, ajustar y anular un movimiento: solo el dueño (`accounting.account:write`; provisional). Transferir y **anular una transferencia**: dueño y encargado (`accounting.transfer:write`, RN-TES-09). Registrar un **egreso, un ingreso manual o un pago a proveedor**: dueño y encargado (`accounting.entry:write`, RN-TES-10 y RN-TES-11); anularlos, solo el dueño. El vendedor no los lee: tiene la lista de cuentas para cobrar, **sin saldos** (`app.list_collection_accounts()`: activas y sin tarjetas ni deudas). Lo garantiza RLS, no solo la API.

### RN-TES-07 · Editar y archivar

Se edita el nombre, la cuenta contable y el tipo, este último solo sin cambiar de naturaleza (de activo a deuda invertiría el sentido del historial). La moneda no cambia. Una cuenta no se borra: se archiva con saldo cero (provisional) y se puede reactivar.

### RN-TES-08 · Categorías de movimiento

Implementado por WP-T02 (`0058_movement_categories.sql`, `packages/domain/src/accounting/categories.ts`, `apps/api/src/modules/categories/`). Lo que José no decidió está en `docs/decisiones/WP-T02.md`.

Todo movimiento de dinero lleva una **categoría**, salvo los de una transferencia (WP-T03). Cada una tiene un **sentido** fijo, ingreso (`in`) o egreso (`out`), y las que el sistema conoce, un **código** estable que no cambia aunque se renombre: `sale`, `restock`, `supplies`, `packaging`, `shipping`, `services`, `fees` (comisiones), `personal_withdrawal` (retiro personal), `personal_return` (devolución personal), `other_income`, `other_expense` y `balance` («Saldos y ajustes»). Utilidades y los reportes identifican retiro y devolución por el código, no por el nombre. Se crean, renombran y desactivan (solo el dueño, `accounting.account:write`; provisional); nunca se borran ni cambian de sentido, y las que escribe el sistema (venta, reposición, envíos, comisiones, retiro, devolución, los dos «otro» y «Saldos y ajustes») no se desactivan. El nombre es único por tenant. Una categoría desactivada no se elige para un movimiento nuevo.

Elegir una categoría para un movimiento exige que sea del tenant, del **mismo sentido** que el movimiento y activa; «Saldos y ajustes» no se elige, ni las que escribe el cobro (devolución de venta, seña recibida y su devolución; WP-T05). Si no se elige (provisional): el saldo inicial, el ajuste y las diferencias de apertura y arqueo van a «Saldos y ajustes»; un movimiento de caja, a «Otro ingreso» u «Otro egreso» según su sentido; el **inverso lleva siempre la categoría de su original**, para que un reporte por categoría netee. Cualquier otro movimiento tiene que traerla. Lo repite la base (disparador `trg_account_movement_set_category`, `FOR SHARE` sobre la categoría para no cruzarse con una desactivación). El extracto se filtra por categoría.

### RN-TES-09 · Transferencias entre cuentas propias

Implementado por WP-T03 (`0059_account_transfers.sql`, `packages/domain/src/accounting/transfers.ts`, `apps/api/src/modules/transfers/`). Lo que José no decidió está en `docs/decisiones/WP-T03.md`.

Una transferencia son **dos movimientos del ledger** (`kind = transfer`), la salida del origen y la entrada al destino, ligados por `transfer_id` y escritos en **una sola transacción**: no hay tabla de cabecera. La base impide que quede una pata sola (disparador de restricción diferido al `COMMIT`: exactamente dos patas, una de salida y otra de entrada, en cuentas distintas del mismo tenant, con la misma fecha y el mismo `amount_pyg`). Las patas no llevan categoría (RN-TES-08). **Pagar una tarjeta o una deuda es transferir hacia ella**: el signo lo pone RN-TES-03 (una entrada en un pasivo baja lo que se debe).

- **Reglas.** Origen distinto de destino, importe mayor que cero, cuentas activas y del tenant. Si las monedas difieren, el importe es el de la cuenta en dólares, el tipo de cambio es obligatorio y las dos patas llevan los cuatro campos con el mismo `amount_pyg` (redondeo solo de `money.ts` y su espejo `app.round_pyg()`). Con las dos cuentas en guaraníes no hay tipo de cambio.
- **Fecha (provisional).** Puede ser anterior (como en el v2), sin tope; nunca futura. La regla de la fecha la pone la API (`resolveTransferDate`); la base solo exige `occurred_at <= created_at`. Fecha y descripción no se editan: se corrige anulando y volviendo a cargar. El inverso ocurre **ahora** (su fecha es la de la anulación, no la de la transferencia original).
- **Saldo.** Una cuenta que no es de efectivo puede quedar en rojo; las de efectivo, no (RN-TES-04; confirmado por José, 2026-12-23). El valor en guaraníes de una transferencia tiene tope de 10^15 (400 `VALIDATION_TRANSFER_AMOUNT_TOO_LARGE`); un saldo que desbordaría un `bigint` también es 400, no 500.
- **Concepto.** Sin elegir, la pata de una cuenta dice «Transferencia a/desde <cuenta>»; la de la caja, «Transferencia enviada/recibida», sin nombrar la cuenta de enfrente: quien lee la caja (`cashbox:read`) no necesariamente lee las cuentas.
- **Caja.** Desde o hacia la caja exige sesión abierta (RN-TES-05): la pata lleva su `session_id`, ocurre en el momento y entra en el arqueo; pide además `accounting.cashbox:write`.
- **Anular.** Con la transferencia inversa: dos patas `reversal` juntas, una sola vez, con motivo. Una pata no se anula sola (ni desde `accounts.reverseMovement`: 409 `CONFLICT_TRANSFER_LEG`, ni en la base). Con la caja, solo con su sesión abierta.
- **Bloqueo.** Primero la sesión de caja, después las cuentas por `account_id` ascendente. La base solo impone lo segundo (insertar las patas en orden ascendente de cuenta, así que dos transferencias cruzadas no se interbloquean); **que la sesión de caja se tome antes que las cuentas lo hace el servicio, no la base**, y T04, T05 y el ETL tienen que respetarlo. La API no hace `SELECT … FOR UPDATE` de las cuentas: el encargado no tiene la política de UPDATE de `financial_accounts` (solo el dueño), y el guarda de la base toma `FOR SHARE` y el saldo proyectado se actualiza por disparador.
- **Quién (provisional).** Dueño y encargado, con `accounting.transfer:write`; el vendedor no. `Idempotency-Key` y auditoría (`accounting.transfers.create` y `accounting.transfers.reverse`) en la misma transacción.

### RN-TES-10 · Egresos e ingresos manuales

Implementado por WP-T05 (`0061_expenses_supplier_payments.sql`, `packages/domain/src/accounting/entries.ts`, `apps/api/src/modules/entries/`). Lo que José no decidió está en `docs/decisiones/WP-T05.md`. No genera asientos: contabilizar el gasto es del motor de posteo (WP-H01).

Un **gasto**, un **retiro personal**, una **devolución personal** y «**otro ingreso**» son UN movimiento del ledger (`kind = regular`) con **categoría obligatoria** de su sentido, cuenta, importe, fecha, concepto y un **comprobante opcional** que es una referencia de texto (número de factura o enlace, hasta 200 caracteres; texto por ahora, confirmado por José, 2026-12-23: adjuntar el archivo es WP-T05b, después del corte). No es de un cobro, de una transferencia ni de un pago a proveedor (`payment_id`, `transfer_id` y `supplier_payment_id` nulos).

- **Reglas.** Cuenta del tenant y activa; el importe es en la moneda de la cuenta (con tipo de cambio si es en dólares, que fija los cuatro campos). La **fecha** puede ser anterior y nunca futura; el valor en guaraníes tiene tope de 10^15 (400 `VALIDATION_ENTRY_AMOUNT_TOO_LARGE`). Una cuenta que no es de efectivo puede quedar en rojo; las de efectivo, no (RN-TES-04; confirmado por José, 2026-12-23).
- **Categorías.** Sentido del movimiento, activa y que no sea una que escribe el sistema: «Saldos y ajustes» ni las del cobro (`sale_refund`, `deposit`, `deposit_refund`) se eligen a mano (400 `VALIDATION_CATEGORY_RESERVED`).
- **Caja.** Un egreso de la cuenta de caja exige sesión abierta y `accounting.cashbox:write`: con la caja cerrada se rechaza (409 `CONFLICT_CASH_SESSION_CLOSED`, como el cobro), el movimiento lleva su `session_id`, entra en el arqueo y ocurre en el momento.
- **Quién.** `accounting.entry:write` (dueño y encargado); el INSERT exige además `accounting.account:read`. El vendedor no registra egresos ni ve saldos. La base lo repite (política `account_movements_insert_entry` y el guarda, que comprueba el permiso antes de leer nada).
- **Corregir.** Con el movimiento inverso, solo del dueño (`accounting.accounts.reverseMovement`, RN-TES-02); el inverso lleva la categoría de su original. Nunca se edita.
- **Bloqueo.** Primero la sesión de caja (si la cuenta es la caja), después la cuenta y su saldo, que toma la guarda. `Idempotency-Key` y auditoría (`accounting.entries.create`) en la misma transacción.

### RN-TES-11 · Pagos a proveedor ligados a la orden de compra

Implementado por WP-T05 (`0061`, `packages/domain/src/accounting/entries.ts`, `apps/api/src/modules/supplierPayments/`). Decisiones provisionales en `docs/decisiones/WP-T05.md`.

Un pago es de **una orden de compra** (`supplier_payments`: una fila **en la moneda de la orden con los cuatro campos**, RN-DIN-04) más **un movimiento de la cuenta** de la que sale la plata (categoría «Reposición», que pone la base y no se elige). Desde la orden se ve **cuánto se debe, cuánto se pagó y cuánto falta** (`accounting.supplierPayments.byOrder`: sin pagar, parcial o pagada).

- **Qué se debe.** La suma de las líneas (`cantidad × precio`, redondeada con `app.round_pyg`) más el mayor entre el flete cargado en la orden y el costo real de las recepciones posteadas (`app.po_due_minor`).
- **Cuándo se paga.** Orden **aprobada o posterior** (confirmado por José, 2026-12-23; no borrador, en aprobación ni cancelada; 409 `CONFLICT_ORDER_NOT_PAYABLE`). **Desvío del v2:** el v2 registraba el anticipo «al crear la orden», todavía en borrador; acá primero se aprueba (la pantalla ofrece «Aprobar y pagar» en un paso). **Varios pagos y anticipos parciales: sí**, hasta saldar; **más que lo que falta, no** (409 `CONFLICT_PAYMENT_EXCEEDS_REMAINING`; la base lo repite). El anticipo del v2 (`prepaidAmount`) es un pago más. Un pago a proveedor sin orden es un gasto común de categoría «Reposición» (RN-TES-10).
- **Monedas.** Una orden en dólares pagada desde una cuenta en guaraníes guarda el pago en dólares con su cambio y su valor en guaraníes, y la cuenta baja ese valor en guaraníes; desde una cuenta en dólares, los mismos dólares. Una orden en guaraníes no se paga desde una cuenta en dólares. El tipo de cambio de un pago en dólares está **entre 1.000 y 1.000.000** guaraníes por dólar (400 `VALIDATION_FX_RATE_OUT_OF_RANGE`; la base lo repite): fuera de eso es un error de tipeo.
- **Caja.** Pagar desde la caja exige sesión abierta (409 si está cerrada) y `accounting.cashbox:write`, y ocurre en el momento.
- **Anular.** Con la fila inversa y el movimiento inverso, **una sola vez y solo el dueño** (`accounting.account:write`); lo pagado vuelve a deberse. El movimiento de un pago **no se anula a mano** (409 `CONFLICT_SUPPLIER_PAYMENT_MOVEMENT`): se anula con su pago. Un inverso no se anula (409 `CONFLICT_MOVEMENT_NOT_REVERSIBLE`) y un pago ya anulado tampoco (409 `CONFLICT_MOVEMENT_ALREADY_REVERSED`, también si dos anulaciones llegan a la vez). **Un pago en efectivo se anula con la plata que vuelve a la caja de AHORA:** el inverso entra en la sesión **abierta** aunque la del pago ya cerró (el arqueo de la cerrada no se toca) y sin caja abierta se rechaza (409 `CONFLICT_CASH_SESSION_CLOSED`); pide además `accounting.cashbox:write` (403). Una cuenta archivada no recibe el inverso (409 `CONFLICT_ACCOUNT_ARCHIVED`: se la reactiva primero). Un **gasto** en efectivo de una sesión cerrada, en cambio, no se anula (RN-TES-02): se corrige con un «Otro ingreso» en la caja abierta.
- **Quién.** Pagar: `accounting.entry:write`, `accounting.account:read` y `market.purchase_order:read` (dueño y encargado); ver lo pagado de una orden, `accounting.account:read` y leer la orden. El vendedor no ve ni paga. El concepto del movimiento nombra la orden y no al proveedor.
- **Bloqueo.** La sesión de caja, la orden de compra (`FOR UPDATE`: dos pagos de la misma orden se serializan y el segundo ve lo que pagó el primero) y por último la cuenta. Que cada pago tenga su movimiento lo garantiza la base (disparador diferido al `COMMIT`).
- **Pendiente.** Cancelar una orden con pagos vigentes no los mira (WP-T05c). `Idempotency-Key` y auditoría (`accounting.supplierPayments.create` y `.reverse`) en la misma transacción.

---

## RN-COB — Cobros y señas a una cuenta

Implementado por WP-T04, que absorbe WP-C22b (`0060_collections_to_accounts.sql`, `packages/domain/src/accounting/collections.ts`, `apps/api/src/modules/collections/`). Lo que José no decidió está en `docs/decisiones/WP-T04.md`. No genera asientos: contabilizar el cobro, la comisión y la devolución es del motor de posteo (WP-H01).

### RN-COB-01 · El cobro deja la plata en una cuenta

Al confirmar el pago de un pedido (`sales.order.confirm` con `payment`) y al registrar una seña (`sales.deposit.create` con `payment`) se elige la **cuenta destino**, el medio y, opcionalmente, el proveedor (QR) y una fecha. El **importe lo calcula el servidor** (el total del pedido menos las señas aplicadas; la seña, su monto): quien cobra no manda importe ni comisión. Nace una fila de `payments` con su `account_id` y, **en la misma transacción**, su movimiento de entrada (`account_movements.payment_id`, `payment_component = collection`, categoría `sale`, o `deposit` si es una seña). Es siempre en guaraníes y un solo cobro por pedido. La base impide que exista un cobro a una cuenta sin su entrada (disparador diferido al `COMMIT`) y que el movimiento no sea el del cobro (cuenta, fecha e importe). **El movimiento nace solo cuando llega `payment`:** un `payment` ausente confirma como antes y no mueve dinero (un pedido pagado sin `payment` no tiene entrada en ninguna cuenta; decisión provisional, WP-T04d lo vuelve obligatorio).

### RN-COB-02 · El efectivo va a la caja, y con la caja cerrada se rechaza

El efectivo se cobra y se devuelve **solo en la caja** y la caja solo mueve efectivo (400 `VALIDATION_COLLECTION_ACCOUNT_METHOD`). Sin sesión abierta el cobro en efectivo se rechaza (409 `CONFLICT_CASH_SESSION_CLOSED`; **decisión de José**) y no se escribe nada; con la sesión abierta el movimiento lleva su `session_id`, entra en el arqueo y ocurre en el momento (sin otra fecha). El servicio toma la sesión `FOR UPDATE` antes que el cobro y las cuentas: un cierre concurrente espera al cobro (que el arqueo incluye) o lo rechaza.

### RN-COB-03 · Dónde se cobra y cuándo

Una cuenta del tenant, activa, en guaraníes y que no sea una tarjeta de crédito ni una deuda (400 `VALIDATION_ACCOUNT_NOT_FOUND` si no); el vendedor la elige de `accounting.accounts.options`, que no trae saldos. **Fecha (provisional):** puede ser anterior (como el v2), sin tope, en cuentas que no son la caja; nunca futura (400); el efectivo no admite fecha.

**Qué es un cobro, verificado en la base al `COMMIT`:** de UN pedido que se cobra (ni borrador, cancelado ni devuelto) por exactamente su total menos las señas aplicadas, o de UNA seña por su monto; nunca de las dos cosas ni de ninguna, y nace cobrado. Así quien cobra no acuña plata con un cobro suelto, de un borrador o por otro monto. **Fechas:** el registro (`created_at`) es de ahora, con 5 minutos de holgura contra el reloj de la base; la fecha del cobro (`captured_at`) puede ser anterior y no pasa del registro. Un reloj de la API desfasado más de 5 minutos es un error propio (500 `INTERNAL_CLOCK_SKEW`, SQLSTATE `JT001`: reintentar no sirve), distinto de la carrera de la comisión o la cuenta (409 `CONFLICT_COLLECTION_CHANGED`). **Una seña no se aplica a un pedido que ya tiene su cobro a una cuenta** (lo dejaría cobrado de más; la guarda de la aplicación lo rechaza y, si llegan a la vez, una espera a la otra por los bloqueos del pedido).

### RN-COB-04 · La comisión del medio

El medio de cobro puede llevar comisión, en puntos básicos sobre el cobro: **tarjeta 330 (3,3 % = 3 % + IVA, el valor del v2)** y los demás medios 0 si nadie la configuró. Es **por medio y por tenant**, la fija solo el dueño (`accounting.account:write`; 0 a 1000, el 10 %) y la leen dueño y encargado (3,3 % inicial y cambio solo del dueño: confirmado por José, 2026-12-23; por medio y por tenant, tope del 10 % y redondeo por cobro: confirmado por José, 2026-12-28). Se redondea sobre cada cobro, media unidad hacia arriba (`app.round_pyg`; en el dominio, aritmética de `bigint`). El cobro guarda un snapshot (`fee_rate_bp`, `fee_pyg`): la base exige que sea la tasa configurada y que `fee_pyg` sea el redondeo exacto. La comisión es un **egreso** de la misma cuenta (`payment_component = fee`, categoría `fees`): **la cuenta recibe el neto**. El QR es una tarjeta con `provider = 'qr'`: misma comisión.

### RN-COB-05 · El vendedor cobra sin leer

El vendedor no lee saldos, extractos ni categorías. Su único camino de escritura es el movimiento que nace de su cobro: política `account_movements_insert_payment` (sin lectura: el INSERT va sin `RETURNING`; en guaraníes y a su nombre) más el guarda, que comprueba **contra el cobro existente de su tenant** la cuenta, la fecha y el importe. La categoría la pone la base por componente (`sale`, `fees`, `sale_refund`; las de una seña, `deposit` y `deposit_refund`, porque una seña no es ingreso de venta hasta aplicarse, RN-SEN-01); una elegida por el cliente se rechaza. Tampoco lee los cobros: `payments` se lee con `accounting.account:read` (la cuenta y la comisión de todos darían el extracto), quien cobra inserta sin `RETURNING`, y quien devuelve lee el cobro de ese pedido o seña con `app.payment_for_refund()`; `joda_api` no actualiza ni borra cobros. Lo que decide sin leer (la sesión de caja abierta, la comisión) lo da `app.lock_open_cash_session()` y `app.collection_fee_rate_bp()`, que no devuelven saldos. No se agrega ningún permiso: el cobro de un **pedido** lo escribe quien tiene `sales.order:write` y el de una **seña**, quien tiene `accounting.deposit:write` (política, guarda y la entrada y la comisión del movimiento; el vendedor tiene los dos, un rol de un solo lado no escribe el cobro del otro).

### RN-COB-06 · Idempotencia

`Idempotency-Key` en confirmar y en la seña: la misma clave con el mismo cuerpo devuelve lo mismo y deja un solo cobro; con otro cuerpo, 409 `CONFLICT_IDEMPOTENCY_KEY_REUSE`.

### RN-COB-07 · Devolver dinero es un egreso

Devolver (anular una venta cobrada a una cuenta, devolver una seña) es un **egreso nuevo** (`payment_component = refund`, categoría `sale_refund`; `deposit_refund` para una seña), no el inverso del cobro: ocurre en otro momento, puede ser de otra sesión de caja y salir de otra cuenta (`accountId`, solo con `sales.order:refund`). No supera lo cobrado menos lo ya devuelto (409 `CONFLICT_REFUND_EXCEEDS_COLLECTED`). **La comisión no se devuelve** (provisional). En efectivo sale de la caja abierta (409 si está cerrada). Con todo devuelto el cobro pasa a `refunded`. **La entrada de un cobro no se anula a mano** (se devuelve). Un pedido cobrado en efectivo con la caja cerrada no se puede anular hasta abrirla (409): la pantalla lo avisa. `sales.order.refund` deja de rechazar un pedido con cobro a una cuenta (antes, 409 `CONFLICT_REFUND_HAS_ACCOUNTING_EFFECTS`); un cobro sin cuenta (anterior a WP-T04) o una seña aplicada siguen bloqueándola (WP-C21c).

### RN-COB-08 · Concurrencia

Orden de bloqueo: el pedido o la seña, la sesión de caja, el cobro, la cuenta y su saldo. El cobro y el cierre de la caja se serializan sobre la sesión (pruebas con compuerta en ambos órdenes).

### RN-COB-09 · La seña con su cobro

Una seña recibida en una cuenta lleva `customer_deposits.payment_id`; al `COMMIT` su monto es el del cobro y lo devuelto (`refunded_pyg`) es la suma de sus devoluciones. Una vez ligada, la seña no cambia de cobro ni de monto y un cobro sirve a una sola seña. Aplicarla a un pedido no mueve dinero (ya está en la cuenta). Una seña anterior, sin cobro, se devuelve como antes: solo mueve el pasivo.

---

## RN-FIS — Documentos fiscales

### RN-FIS-01 · Cardinalidad

Una venta genera 0, 1 o N documentos fiscales. Una nota de crédito referencia obligatoriamente el documento que rectifica.

### RN-FIS-02 · Consistencia del documento

```
total_pyg = taxed_10_pyg + taxed_5_pyg + exempt_pyg
```

Donde cada `taxed_*` es la base gravada, y los `vat_*` se derivan por RN-IVA-01.

### RN-FIS-03 · Documento aprobado

Un documento en estado `approved` tiene siempre código de control. Impuesto por la base.

---

## Catálogo de casos borde

Comportamiento esperado ante situaciones que no son el camino feliz. **Cada uno debe tener un test.**

| #   | Situación                                                                                                                                                 | Comportamiento esperado                                                                                                                                                                                                                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | El granel no alcanza para el decant completo                                                                                                              | Rechazar la venta antes de reservar. No fraccionar parcialmente.                                                                                                                                                                                                                                                                                                                                   |
| 2   | La merma real supera lo reservado                                                                                                                         | Permitir y consumir lo real. Si el granel no alcanza, la orden falla y queda en `in_progress` para resolución manual.                                                                                                                                                                                                                                                                              |
| 3   | Falta un insumo del BOM                                                                                                                                   | Rechazar la ejecución. La orden sigue en curso (`in_progress`: ya se inició, y la máquina de estados no vuelve a `pending`) y se alerta el faltante.                                                                                                                                                                                                                                               |
| 4   | Un insumo del BOM está marcado `is_optional` y falta                                                                                                      | Ejecutar sin él, registrándolo en el movimiento `decant_consumption` (la orden no tiene columna de nota).                                                                                                                                                                                                                                                                                          |
| 5   | Se abre un frasco que ya estaba abierto                                                                                                                   | Rechazar. Un lote solo se abre una vez.                                                                                                                                                                                                                                                                                                                                                            |
| 6   | Dos ventas simultáneas sobre el último frasco                                                                                                             | La segunda falla al bloquear el lote. Se muestra "ya no disponible", no un error técnico.                                                                                                                                                                                                                                                                                                          |
| 7   | La reserva vence entre el pago y la confirmación                                                                                                          | RN-RES-05: rechazar, reembolsar, cancelar con motivo.                                                                                                                                                                                                                                                                                                                                              |
| 8   | Notificación de pago duplicada                                                                                                                            | Ignorar silenciosamente y devolver el resultado original.                                                                                                                                                                                                                                                                                                                                          |
| 9   | El monto de la notificación no coincide con el pedido                                                                                                     | No confirmar. Registrar y alertar para revisión manual.                                                                                                                                                                                                                                                                                                                                            |
| 10  | Recepción parcial de una orden de compra                                                                                                                  | Generar lote por lo recibido, la orden pasa a `partially_received`.                                                                                                                                                                                                                                                                                                                                |
| 11  | Recepción mayor a lo pedido                                                                                                                               | Rechazar. `qty_received ≤ qty_ordered` es invariante.                                                                                                                                                                                                                                                                                                                                              |
| 12  | El tipo de cambio de la recepción difiere del estimado                                                                                                    | Usar el real. La diferencia se registra como diferencia de cambio.                                                                                                                                                                                                                                                                                                                                 |
| 13  | Devolución de un decant ya fraccionado                                                                                                                    | El líquido no vuelve al granel. Ingresa como lote propio de la variante decant en estado `quarantine`.                                                                                                                                                                                                                                                                                             |
| 14  | Devolución de un reloj serializado                                                                                                                        | La unidad vuelve con su serial y el destino que determine la inspección.                                                                                                                                                                                                                                                                                                                           |
| 15  | Seña aplicada a un pedido que luego se anula                                                                                                              | La aplicación se revierte y la seña vuelve a estar disponible.                                                                                                                                                                                                                                                                                                                                     |
| 16  | Ajuste de inventario que dejaría saldo negativo                                                                                                           | Rechazar. El saldo nunca es negativo.                                                                                                                                                                                                                                                                                                                                                              |
| 17  | Producto sin categoría primaria                                                                                                                           | Rechazar la publicación. El breadcrumb no puede resolverse.                                                                                                                                                                                                                                                                                                                                        |
| 18  | Variante `made_to_order` sin granel de origen                                                                                                             | Rechazar la creación. Impuesto por la base.                                                                                                                                                                                                                                                                                                                                                        |
| 19  | Descuento mayor a `subtotal_pyg + shipping_pyg` (el envío puede compensar un descuento grande; lo que no se compensa es que `total_pyg` termine negativo) | Rechazar. `total_pyg ≥ 0` es invariante.                                                                                                                                                                                                                                                                                                                                                           |
| 20  | Cierre de período con eventos sin postear                                                                                                                 | Advertir y bloquear el cierre hasta resolverlos.                                                                                                                                                                                                                                                                                                                                                   |
| 21  | Se abre un frasco de un lote sellado con `qty_initial` > 1 (una recepción de tres frascos iguales), aunque el saldo sea menor                             | Separar primero la unidad que se abre en su propio lote de una unidad, y abrir ese. El lote original sigue `available` y sus frascos cerrados se siguen vendiendo como sellados. Marcar el lote entero `open_for_decant` los dejaría invendibles (RN-LOT-03).                                                                                                                                      |
| 22  | Se registró una apertura por error (el frasco no se abrió, o se abrió otro)                                                                               | **No se revierte reabriendo el lote**: un sellado abierto es terminal (RN-LOT-03) y los movimientos del ledger no se editan. Se corrige con **dos ajustes**, ambos con motivo obligatorio: uno que da de baja el granel (`adjustment` negativo por su saldo) y otro que da de alta un lote sellado nuevo. El alta es `inventory.lot.create` (WP-C11b, con sus tests) y hereda el costo del frasco. |

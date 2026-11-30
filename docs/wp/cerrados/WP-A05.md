# WP-A05 — packages/domain/procurement: costo puesto y prorrateo…

**Estado:** ☑ hecho · **Bloque:** A · **Depende de:** A03 · [Índice](../../backlog.md)

## Paquete

`packages/domain/procurement`: costo puesto y prorrateo de flete por los cuatro métodos

## Criterio de aceptación

RN-COS-01…03; la suma de partes iguala el total en todos los métodos

## Resolución (resumen)

**Nota sobre A05 (encontrada al revisar A04).** `breakdownDocument` (WP-A04, `tax/vat.ts`) reconcilia un agregado por grupo contra la suma de sus partes e imputa la diferencia — misma _forma_ que le va a hacer falta al prorrateo de flete. Pero **no es la misma regla**: RN-IVA-03 imputa la […]

**Resolución (A05).** El "criterio de desempate distinto" resultó ser un error de redacción, no una regla real: RN-COS-02 se corrigió para usar el mismo mayor resto que `Money.allocate` (sin caso especial), y RN-IVA-03 sigue imputando a la última línea de la tasa porque ahí el redondeo lo valida […]

**Excluido a propósito de A05 — registro contable de la diferencia de cambio (caso borde #12).** El caso #12 del catálogo de `docs/domain-rules.md` ("el tipo de cambio de la recepción difiere del estimado") tiene dos mitades: "usar el real" (implementado en `computeLandedCost`, RN-COS-01 — el fx es siempre el de la recepción, nunca el de la orden) y "la diferencia se registra como diferencia de cambio" (contable, […]

**Limitación conocida de A05 — moneda única por recepción en `computeLandedCost`.** `computeLandedCost` (`packages/domain/src/procurement/landedCost.ts`) exige que `freight`/`customsClearance`/`other` compartan moneda con `supplierPrice`; si no, lanza `CurrencyMismatchError`. Esto **no es un caso hipotético**: en cualquier importación real a Paraguay el despacho aduanero, los aranceles y los honorarios del […]

**PRs:** #12

_Texto completo (4 nota(s)): `git show 0eb6316:docs/backlog.md`, líneas 40–46._

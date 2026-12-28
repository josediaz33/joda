/**
 * Guaraníes por ml: entero, mitad hacia arriba, sin flotantes ni `Math.round`.
 * Es un valor de comparación para mostrar («Gs. X / ml»), no un importe contable:
 * no se suma ni se factura, por eso el redondeo vive acá y no en `money.ts`
 * (que gobierna importes del ledger). BigInt evita flotantes. Lo usan el generador del catálogo y
 * las ofertas (WP-S12).
 */
export function pricePerMl(pricePyg: number, volumeMl: number): bigint {
  const p = BigInt(pricePyg);
  const v = BigInt(volumeMl);
  return (2n * p + v) / (2n * v);
}

// Barrel de packages/domain/src/accounting/ — la máquina de estados del asiento contable (WP-B14,
// RN-CTB-06) y la caja con su arqueo (WP-C22, RN-CAJ). El motor de posteo (qué asiento generar para
// cada evento) es del Bloque H.
export * from "./journalEntry.js";
export * from "./cashbox.js";

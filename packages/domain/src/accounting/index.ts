// Barrel de packages/domain/src/accounting/ — la máquina de estados del asiento contable (WP-B14,
// RN-CTB-06), la caja con su arqueo (WP-C22, RN-CAJ) y las cuentas de dinero (WP-T01, RN-TES). El motor de posteo (qué asiento generar para
// cada evento) es del Bloque H.
export * from "./journalEntry.js";
export * from "./cashbox.js";
export * from "./accounts.js";
export * from "./categories.js";
export * from "./transfers.js";
export * from "./collections.js";
export * from "./entries.js";

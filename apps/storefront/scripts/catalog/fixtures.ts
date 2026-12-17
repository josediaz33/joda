// Filas sintéticas con la forma del v2 (nunca datos reales). Los valores
// «canario» de costos, stock, notas e ids son únicos y reconocibles: si uno
// aparece en la salida, la lista blanca falló.
export const CANARY = {
  costPYG: 123456781,
  costUSD: 123456782,
  exchangeRateUsed: 123456783,
  minStock: 123456784,
  note: "NOTA-INTERNA-CANARIO",
  v2Id: 91919191,
  supplierId: 81818181,
  stockSealed: 7771,
  stockOpenML: 8882.5,
} as const;

export type Row = Record<string, unknown>;

export function perfumeRow(overrides: Row = {}): Row {
  return {
    id: 1,
    name: "Aventus",
    brand: "Creed",
    category: "fragrance",
    type: "decant_source",
    concentration: "EDP",
    olfactiveFamily: "woody",
    sizeML: 100,
    costUSD: CANARY.costUSD,
    exchangeRateUsed: CANARY.exchangeRateUsed,
    costPYG: CANARY.costPYG,
    sellingPricePYG: 0,
    price3ML: 30000,
    price5ML: 45000,
    price10ML: 80000,
    stockSealed: 0,
    stockOpenML: 40,
    minStock: CANARY.minStock,
    notes: CANARY.note,
    supplierId: CANARY.supplierId,
    categoryIds: ["masculino"],
    imageIds: [],
    catalogVisible: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

export function sealedRow(overrides: Row = {}): Row {
  return perfumeRow({
    id: 2,
    type: "sealed",
    sellingPricePYG: 1200000,
    price3ML: undefined,
    price5ML: undefined,
    price10ML: undefined,
    stockSealed: 3,
    stockOpenML: 0,
    ...overrides,
  });
}

export function watchRow(overrides: Row = {}): Row {
  return perfumeRow({
    id: 3,
    name: "W-218H",
    brand: "Casio",
    category: "watch",
    type: "sealed",
    concentration: undefined,
    olfactiveFamily: undefined,
    sizeML: undefined,
    price3ML: undefined,
    price5ML: undefined,
    price10ML: undefined,
    sellingPricePYG: 250000,
    stockSealed: 2,
    stockOpenML: 0,
    categoryIds: [],
    ...overrides,
  });
}

export const CATEGORIES: Row[] = [
  { id: "masculino", name: "Masculino", type: "gender", sortOrder: 1, createdAt: "x", emoji: "♂" },
  { id: "femenino", name: "Femenino", type: "gender", sortOrder: 2, createdAt: "x" },
  { id: "ninos", name: "Niños", type: "gender", sortOrder: 4, createdAt: "x" },
];

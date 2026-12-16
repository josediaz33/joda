import { apiAs } from "./api";

interface CurrentSession {
  session: { id: string; expectedPyg: string; expectedUsdMinor: string } | null;
  bookCash: { pyg: string; usdMinor: string };
}

/**
 * Deja la caja cerrada y con los libros en cero: así el fondo que abre el humo difiere siempre y la
 * pantalla pide la nota de apertura en cada corrida.
 */
export async function resetCashBox(): Promise<void> {
  await closeOpenCashSession();
  const owner = await apiAs("owner");
  const { bookCash }: CurrentSession = await owner.query("accounting.cashbox.current", undefined);
  if (bookCash.pyg === "0" && bookCash.usdMinor === "0") return;
  await owner.mutation("accounting.cashbox.open", {
    openingPyg: "0",
    openingUsdMinor: "0",
    note: "Humo e2e: reinicio de la caja",
    ...(bookCash.usdMinor !== "0" && { fxRateToPyg: "7300" }),
  });
  await closeOpenCashSession();
}

/**
 * Cierra por la API la caja que haya quedado abierta (de una corrida cortada o del uso a mano),
 * contando exactamente lo esperado para que cuadre sin nota. La caja es una por tenant (RN-CAJ-01):
 * sin esto, el humo no podría abrir la suya. El ledger de caja es append-only: lo que cierra queda
 * en el historial, no se borra.
 */
export async function closeOpenCashSession(): Promise<void> {
  const owner = await apiAs("owner");
  const current: CurrentSession = await owner.query("accounting.cashbox.current", undefined);
  if (!current.session) return;
  await owner.mutation("accounting.cashbox.close", {
    sessionId: current.session.id,
    countedPyg: current.session.expectedPyg,
    countedUsdMinor: current.session.expectedUsdMinor,
  });
}

/**
 * Deja al menos un arqueo cerrado en el historial (la pantalla no muestra la tabla de arqueos sin
 * ninguno): si no hay, abre una caja con un movimiento y la cierra con un faltante y su nota. Solo
 * la primera vez; después el historial ya tiene filas (es append-only). Deja la caja cerrada.
 */
export async function ensureCashHistory(): Promise<void> {
  await closeOpenCashSession();
  const owner = await apiAs("owner");
  const history: { items: unknown[] } = await owner.query("accounting.cashbox.list", { limit: 1 });
  if (history.items.length > 0) return;
  const session = await openCashSession();
  await owner.mutation("accounting.cashbox.recordMovement", {
    sessionId: session.id,
    direction: "out",
    currency: "PYG",
    amountMinor: "30000",
    concept: "Humo e2e: compra de bolsas",
  });
  await owner.mutation("accounting.cashbox.close", {
    sessionId: session.id,
    countedPyg: "65000",
    countedUsdMinor: "0",
    note: "Humo e2e: faltante de prueba",
  });
}

/** Abre la caja por la API con un fondo de Gs. 100.000 y devuelve la sesión (para el humo responsivo). */
export async function openCashSession(): Promise<{ id: string }> {
  const owner = await apiAs("owner");
  await owner.mutation("accounting.cashbox.open", {
    openingPyg: "100000",
    openingUsdMinor: "0",
    note: "Humo e2e: fondo de prueba",
  });
  const current: CurrentSession = await owner.query("accounting.cashbox.current", undefined);
  if (!current.session) throw new Error("La caja no quedó abierta.");
  return { id: current.session.id };
}

/** Registra por la API una salida de Gs. 30.000 en la sesión abierta. */
export async function recordCashOut(sessionId: string): Promise<void> {
  const owner = await apiAs("owner");
  await owner.mutation("accounting.cashbox.recordMovement", {
    sessionId,
    direction: "out",
    currency: "PYG",
    amountMinor: "30000",
    concept: "Humo e2e: compra de bolsas",
  });
}

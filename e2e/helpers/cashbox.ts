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

import { apiAs } from "./api";

interface CurrentSession {
  session: { id: string; expectedPyg: string; expectedUsdMinor: string } | null;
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

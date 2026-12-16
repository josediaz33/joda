import { appError, hasSqlState, toTRPCError } from "./errorMapper.js";

// Traducción de un SQLSTATE de la base a un error de API con código propio, para los servicios que
// escriben dinero. Un saldo que desborda un bigint (22003) es una entrada inválida, no un 500; cada
// servicio agrega las suyas (por ejemplo, una guarda que perdió una carrera). Nada del mensaje de
// Postgres llega al cliente.

export interface SqlRejection {
  readonly sqlState: string;
  readonly code: string;
  readonly status: number;
  readonly message: string;
}

/** Un saldo o un snapshot que desborda un bigint (22003): 400 con el código del servicio. */
export const bigintOverflow = (code: string): SqlRejection => ({
  sqlState: "22003",
  code,
  status: 400,
  message: "El importe pasa el máximo que admite el saldo de una cuenta.",
});

/** Ejecuta `write` y, si falla con alguno de los SQLSTATE de `rules`, lo traduce a su error de API. */
export async function rejectingSqlStates<T>(
  write: () => Promise<T>,
  rules: readonly SqlRejection[],
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    const rule = rules.find((candidate) => hasSqlState(error, candidate.sqlState));
    if (rule === undefined) throw error;
    throw toTRPCError(appError(rule.code, rule.status, rule.message));
  }
}

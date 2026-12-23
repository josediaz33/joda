import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MAX_PAGE_SIZE,
  type AccountDto,
  type AccountMovementDto,
  type ListAccountMovementsInput,
} from "@joda/contracts";
import { api } from "../../api";
import { appCodeOf } from "../decants/decantErrors";
import { newIdempotencyKey } from "../inventory/idempotency";
import { TooManyMovementsError, treasuryErrorMessage } from "./treasuryView";

// Lecturas y operaciones de tesorería (WP-T06). Todo cuelga de `["treasury"]`: después de una
// operación se relee lo que la pantalla muestra y la caja (una transferencia o un gasto en efectivo
// la mueven).

export const TREASURY_KEY = ["treasury"] as const;

export function useRefreshTreasury() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: TREASURY_KEY });
    void queryClient.invalidateQueries({ queryKey: ["cashbox"] });
  };
}

/** Todas las cuentas, con su saldo, incluidas las archivadas. */
export function useAccounts() {
  return useQuery({
    queryKey: [...TREASURY_KEY, "accounts"],
    queryFn: async () => (await api.listAccounts(true)).items,
    retry: false,
  });
}

export function useCategories(enabled = true) {
  return useQuery({
    queryKey: [...TREASURY_KEY, "categories"],
    queryFn: async () => (await api.listMovementCategories(true)).items,
    retry: false,
    enabled,
  });
}

/** Tope de páginas por cuenta: 5.000 movimientos en el período. Más que eso no se suma a medias. */
const MAX_PAGES = 25;

/** De qué pedido, seña u orden de compra se quiere ver el dinero. */
export type MovementOrigin = Pick<
  ListAccountMovementsInput,
  "saleOrderId" | "depositId" | "purchaseOrderId"
>;

async function allMovementsOf(
  accountId: string,
  range: { from?: string; to?: string } & MovementOrigin,
): Promise<AccountMovementDto[]> {
  const items: AccountMovementDto[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await api.listAccountMovements({
      accountId,
      ...range,
      limit: MAX_PAGE_SIZE,
      ...(cursor !== undefined && { cursor }),
    });
    items.push(...result.items);
    if (result.nextCursor === null) return items;
    cursor = result.nextCursor;
  }
  throw new TooManyMovementsError();
}

/**
 * Los movimientos del período de todas las cuentas. La API lista por cuenta: se piden todas las
 * páginas de cada una, así los totales son completos y una pata de transferencia sabe cuál es la otra.
 */
export function useMovements(
  accounts: readonly AccountDto[] | undefined,
  range: { from?: string; to?: string },
  origin: MovementOrigin = {},
) {
  const ids = accounts?.map((account) => account.id) ?? [];
  return useQuery({
    queryKey: [...TREASURY_KEY, "movements", ids, range.from ?? "", range.to ?? "", origin],
    queryFn: async () =>
      (await Promise.all(ids.map((id) => allMovementsOf(id, { ...range, ...origin })))).flat(),
    enabled: accounts !== undefined,
    retry: false,
  });
}

/**
 * Una operación con su `Idempotency-Key`: la clave se REUTILIZA mientras el cuerpo no cambie, así
 * reintentar tras un corte no repite el efecto (docs/api-conventions.md §5). `settled` corre al
 * terminar, haya salido bien o mal (un conflicto dice que lo que se ve quedó viejo).
 */
export function useKeyedAction(
  messageOf: (cause: unknown, fallback: string) => string,
  settled: (cause: unknown) => void | Promise<void>,
) {
  const keyRef = useRef<{ key: string; body: string } | null>(null);
  const [failure, setFailure] = useState<{ message: string; code: string | null } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function run(
    body: unknown,
    call: (key: string) => Promise<unknown>,
    fallback: string,
  ): Promise<boolean> {
    if (submitting) return false;
    setFailure(null);
    const text = JSON.stringify(body);
    if (!keyRef.current || keyRef.current.body !== text) {
      keyRef.current = { key: newIdempotencyKey(), body: text };
    }
    setSubmitting(true);
    try {
      await call(keyRef.current.key);
      keyRef.current = null;
      await settled(null);
      return true;
    } catch (cause) {
      setFailure({ message: messageOf(cause, fallback), code: appCodeOf(cause) });
      await settled(cause);
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  return { run, error: failure?.message ?? "", errorCode: failure?.code ?? null, submitting };
}

/** Una operación de tesorería: al terminar se releen las cuentas, los movimientos y la caja. */
export function useMoneyAction() {
  return useKeyedAction(treasuryErrorMessage, useRefreshTreasury());
}

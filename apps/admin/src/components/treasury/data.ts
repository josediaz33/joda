import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MAX_PAGE_SIZE, type AccountDto, type AccountMovementDto } from "@joda/contracts";
import { api } from "../../api";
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

async function allMovementsOf(
  accountId: string,
  range: { from?: string; to?: string },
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
) {
  const ids = accounts?.map((account) => account.id) ?? [];
  return useQuery({
    queryKey: [...TREASURY_KEY, "movements", ids, range.from ?? "", range.to ?? ""],
    queryFn: async () => (await Promise.all(ids.map((id) => allMovementsOf(id, range)))).flat(),
    enabled: accounts !== undefined,
    retry: false,
  });
}

/**
 * Una operación con su `Idempotency-Key`: la clave se REUTILIZA mientras el cuerpo no cambie, así
 * reintentar tras un corte no repite el efecto (docs/api-conventions.md §5).
 */
export function useMoneyAction() {
  const keyRef = useRef<{ key: string; body: string } | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const refresh = useRefreshTreasury();

  async function run(
    body: unknown,
    call: (key: string) => Promise<unknown>,
    fallback: string,
  ): Promise<boolean> {
    if (submitting) return false;
    setError("");
    const text = JSON.stringify(body);
    if (!keyRef.current || keyRef.current.body !== text) {
      keyRef.current = { key: newIdempotencyKey(), body: text };
    }
    setSubmitting(true);
    try {
      await call(keyRef.current.key);
      keyRef.current = null;
      refresh();
      return true;
    } catch (cause) {
      setError(treasuryErrorMessage(cause, fallback));
      // Un conflicto dice que lo que se ve quedó viejo: se relee.
      refresh();
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  return { run, error, submitting };
}

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  MAX_COLLECTION_FEE_BP,
  setCollectionFeeRateInput,
  type CollectionFeeRateDto,
  type CollectionMethodDto,
} from "@joda/contracts";
import { formatPercent } from "@joda/ui/format/percent";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../../api";
import { QueryStatus } from "../feedback/QueryStatus";
import { TREASURY_KEY, useMoneyAction } from "./data";
import { FormDialog, TextField } from "./forms";
import { parseFeePercent, treasuryReadErrorMessage } from "./treasuryView";

// Comisiones por medio de cobro (WP-T06b; RN-COB-04). Las leen dueño y encargado
// (`accounting.account:read`); las fija solo el dueño (`accounting.account:write`), hasta el 10 %.

const METHOD_LABEL: Record<CollectionMethodDto, string> = {
  card: "Tarjeta y QR",
  transfer_sipap: "Transferencia",
  cash: "Efectivo",
  wallet: "Billetera",
  other: "Otro",
};

function FeeRateDialog({ rate, onClose }: { rate: CollectionFeeRateDto; onClose: () => void }) {
  const [text, setText] = useState(() => String(rate.rateBp / 100).replace(".", ","));
  const [error, setError] = useState("");
  const action = useMoneyAction();

  async function submit() {
    const rateBp = parseFeePercent(text);
    const parsed = setCollectionFeeRateInput.safeParse({ method: rate.method, rateBp });
    setError(
      parsed.success
        ? ""
        : `Escribí un porcentaje entre 0 y ${MAX_COLLECTION_FEE_BP / 100}, con hasta dos decimales.`,
    );
    if (!parsed.success) return false;
    return action.run(
      parsed.data,
      (key) => api.setCollectionFeeRate(parsed.data, key),
      "No se pudo cambiar la comisión.",
    );
  }

  return (
    <FormDialog
      title={`Comisión de ${METHOD_LABEL[rate.method]}`}
      description="Se descuenta de la cuenta en cada cobro nuevo. Los cobros ya hechos no cambian."
      submitLabel="Guardar"
      pendingLabel="Guardando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        id="fee-rate"
        label="Comisión (%)"
        value={text}
        onChange={setText}
        error={error || undefined}
        inputMode="decimal"
      />
    </FormDialog>
  );
}

export function FeeRates({ canManage }: { canManage: boolean }) {
  const rates = useQuery({
    queryKey: [...TREASURY_KEY, "fee-rates"],
    queryFn: async () => (await api.collectionFeeRates()).items,
    retry: false,
  });
  const [editing, setEditing] = useState<CollectionFeeRateDto | null>(null);
  return (
    <section aria-labelledby="fee-rates-title" className="mt-10">
      <h2 id="fee-rates-title" className="font-display text-heading-sm">
        Comisiones por medio de cobro
      </h2>
      <QueryStatus
        className="mt-3"
        query={rates}
        loading="las comisiones"
        message={(error) => treasuryReadErrorMessage(error, "las comisiones")}
      />
      {rates.data && (
        <ul className="mt-3 max-w-md space-y-2">
          {rates.data.map((rate) => (
            <li key={rate.method} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {METHOD_LABEL[rate.method]}:{" "}
                <strong className="tabular-nums">{formatPercent(rate.rateBp / 100)}</strong>
                {rate.isDefault && <span className="text-text-secondary"> (por defecto)</span>}
              </span>
              {canManage && (
                <Button type="button" variant="outline" size="sm" onClick={() => setEditing(rate)}>
                  Cambiar
                  <span className="sr-only"> la comisión de {METHOD_LABEL[rate.method]}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <FeeRateDialog rate={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

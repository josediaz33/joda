import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatMoneyMinor } from "@joda/ui/format/money";
import { formatPercent } from "@joda/ui/format/percent";
import { api } from "../../api";
import { useSession } from "../../session";
import { QueryStatus } from "../feedback/QueryStatus";
import { TREASURY_KEY } from "../treasury/data";
import { SelectField, TextField } from "../treasury/forms";
import { todayInAsuncion } from "../treasury/treasuryView";
import {
  buildCollectionPayment,
  COLLECTION_CHOICES,
  methodOf,
  netOfFee,
  type CollectionChoice,
} from "./collection";
import { accountsForMethod } from "./quickSale";

// Dónde y cómo entra un cobro (WP-T06b): medio, cuenta y fecha, con el neto de la comisión a la vista.
// Quien cobra elige la cuenta SIN ver saldos (`accounting.accounts.options`). La tasa configurada solo
// la lee quien lee las cuentas (`accounting.account:read`): a los demás se les dice que se descuenta.

interface Errors {
  method?: string;
  account?: string;
  day?: string;
}

export function useAccountOptions(enabled = true) {
  return useQuery({
    queryKey: ["account-options"],
    queryFn: async () => (await api.listAccountOptions()).items,
    retry: false,
    enabled,
  });
}

export function usePaymentFields(enabled = true) {
  const [today] = useState(() => todayInAsuncion());
  const [choice, setChoice] = useState<CollectionChoice | "">("");
  const [picked, setAccountId] = useState("");
  const [day, setDay] = useState(today);
  const [errors, setErrors] = useState<Errors>({});
  const options = useAccountOptions(enabled);
  const compatible = choice ? accountsForMethod(options.data ?? [], methodOf(choice)) : [];
  // La elegida si sirve para el medio; si no, la primera que sirve.
  const accountId = compatible.some((account) => account.id === picked)
    ? picked
    : (compatible[0]?.id ?? "");

  function build() {
    const found: Errors = {};
    if (!choice) found.method = "Elegí el medio de cobro.";
    else if (accountId === "") {
      found.account = options.isError
        ? "No se pudieron consultar las cuentas: reintentá."
        : "No hay una cuenta para este medio: pedile al dueño que la cree en «Cuentas».";
    }
    if (choice && methodOf(choice) !== "cash" && day > today) {
      found.day = "La fecha no puede ser futura.";
    }
    setErrors(found);
    if (!choice || Object.keys(found).length > 0) return null;
    return buildCollectionPayment({ choice, accountId, day, today });
  }

  return {
    choice,
    setChoice: (value: CollectionChoice | "") => {
      setChoice(value);
      setErrors({});
    },
    accountId,
    setAccountId,
    compatible,
    day,
    setDay,
    today,
    errors,
    options,
    build,
  };
}

function FeeNote({ choice, amountPyg }: { choice: CollectionChoice; amountPyg: string | null }) {
  const session = useSession();
  const canSeeRates =
    session.data?.permissions.includes("accounting.account:read" as const) ?? false;
  const rates = useQuery({
    queryKey: [...TREASURY_KEY, "fee-rates"],
    queryFn: async () => (await api.collectionFeeRates()).items,
    retry: false,
    enabled: canSeeRates,
  });
  const method = methodOf(choice);
  const rate = rates.data?.find((item) => item.method === method)?.rateBp;
  const card = method === "card";

  // Sin la tasa a la vista (no la lee, o no llegó) cualquier medio puede tener comisión.
  if (rate === undefined) {
    return (
      <p className="text-sm text-text-secondary">
        Si este medio tiene comisión, el sistema la descuenta de la cuenta: entra el importe menos
        la comisión.
      </p>
    );
  }
  if (rate === 0) {
    return card ? <p className="text-sm text-text-secondary">Sin comisión.</p> : null;
  }
  const result = amountPyg === null ? null : netOfFee(amountPyg, rate);
  const percent = formatPercent(rate / 100);
  return (
    <p className="text-sm" aria-live="polite">
      {result ? (
        <>
          Comisión {percent}: {formatMoneyMinor(result.fee, "PYG")}. A la cuenta entra el neto:{" "}
          <strong>{formatMoneyMinor(result.net, "PYG")}</strong>.
        </>
      ) : (
        `Comisión ${percent}: a la cuenta entra el neto.`
      )}
    </p>
  );
}

export function PaymentFields({
  fields,
  amountPyg,
}: {
  fields: ReturnType<typeof usePaymentFields>;
  /** Lo que se cobra, para mostrar el neto; `null` si todavía no se sabe. */
  amountPyg: string | null;
}) {
  const { choice } = fields;
  const cash = choice === "cash";
  return (
    <>
      <QueryStatus
        query={fields.options}
        loading="las cuentas"
        message={() => "No se pudieron consultar las cuentas donde cobrar."}
      />
      <SelectField
        id="payment-method"
        label="Medio de cobro"
        value={choice}
        onChange={(value) => fields.setChoice(value as CollectionChoice | "")}
        options={[{ value: "", label: "Elegí el medio" }, ...COLLECTION_CHOICES]}
        error={fields.errors.method}
      />
      {choice && (
        <SelectField
          id="payment-account"
          label="Cuenta donde entra"
          value={fields.accountId}
          onChange={fields.setAccountId}
          options={
            fields.compatible.length === 0
              ? [{ value: "", label: "No hay cuentas para este medio" }]
              : fields.compatible.map((account) => ({ value: account.id, label: account.name }))
          }
          error={fields.errors.account}
        />
      )}
      {cash && (
        <p className="text-sm text-text-secondary">
          El efectivo entra solo a la caja, en el momento: pide la caja abierta. No lo cargues
          también a mano.
        </p>
      )}
      {choice && !cash && (
        <TextField
          id="payment-date"
          label="Fecha del cobro"
          type="date"
          value={fields.day}
          max={fields.today}
          onChange={fields.setDay}
          error={fields.errors.day}
        />
      )}
      {choice && <FeeNote choice={choice} amountPyg={amountPyg} />}
    </>
  );
}

/** La cuenta de la que sale una devolución; vacío es la cuenta donde entró el cobro. */
export function RefundAccountField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const options = useAccountOptions();
  return (
    <>
      <QueryStatus
        query={options}
        loading="las cuentas"
        message={() => "No se pudieron consultar las cuentas: se usa la del cobro."}
      />
      <SelectField
        id="refund-account"
        label="Devolver desde"
        value={value}
        onChange={onChange}
        hint="El efectivo sale de la caja abierta. Si el cobro no entró a una cuenta, no se mueve dinero."
        options={[
          { value: "", label: "La cuenta donde entró el cobro" },
          ...(options.data ?? [])
            .filter((account) => account.currency === "PYG")
            .map((account) => ({ value: account.id, label: account.name })),
        ]}
      />
    </>
  );
}

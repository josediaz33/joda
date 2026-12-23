import { useState } from "react";
import {
  adjustAccountInput,
  createAccountInput,
  updateAccountInput,
  type AccountDto,
  type AccountTypeDto,
} from "@joda/contracts";
import { formatMoneyMinor } from "@joda/ui/format/money";
import { api } from "../../api";
import { parseCashAmount, parseCashFxRate } from "../cashbox/cashboxView";
import { useMoneyAction } from "./data";
import { AMOUNT_HINT, FormDialog, RadioGroup, SelectField, TextField } from "./forms";
import { ACCOUNT_TYPE_LABELS, isDebtType, sameNatureTypes, type Currency } from "./treasuryView";

// Alta (con saldo inicial), edición, archivo y ajuste de una cuenta (WP-T06, RN-TES-01, 02 y 07).
// Todo lo administra el dueño (`accounting.account:write`); la pantalla solo ofrece estos diálogos a
// quien lo tiene.

const FX_MISSING = "Escribí el tipo de cambio del día (por ejemplo, 7.300).";
const AMOUNT_INVALID = "Escribí un importe mayor a cero, por ejemplo 150.000.";

const typeOptions = (types: readonly AccountTypeDto[]) =>
  types.map((type) => ({ value: type, label: ACCOUNT_TYPE_LABELS[type] }));

export function NewAccountDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountTypeDto>("bank");
  const [currency, setCurrency] = useState<Currency>("PYG");
  const [amount, setAmount] = useState("");
  const [negative, setNegative] = useState(false);
  const [fx, setFx] = useState("");
  const [errors, setErrors] = useState<{ name?: string; amount?: string; fx?: string }>({});
  const action = useMoneyAction();
  const debt = isDebtType(type);
  // «0» o vacío: la cuenta nace sin movimientos.
  const hasOpening = !/^0*(,0*)?$/.test(amount.trim());

  async function submit() {
    const found: typeof errors = {};
    const amountMinor = hasOpening ? parseCashAmount(amount, currency) : null;
    const fxRate = hasOpening && currency === "USD" ? parseCashFxRate(fx) : null;
    if (name.trim() === "") found.name = "Escribí el nombre de la cuenta.";
    if (hasOpening && currency === "USD" && fxRate === null) found.fx = FX_MISSING;
    const parsed = createAccountInput.safeParse({
      name,
      type,
      currency,
      ...(hasOpening && {
        openingBalance: {
          amountMinor: amountMinor ?? "",
          ...(negative && { change: "decrease" }),
          ...(fxRate !== null && { fxRateToPyg: fxRate }),
        },
      }),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "name") found.name ??= "El nombre va hasta 80 caracteres.";
        if (issue.path.includes("amountMinor")) found.amount = AMOUNT_INVALID;
        if (issue.path.includes("fxRateToPyg")) found.fx = "Revisá el tipo de cambio.";
      }
    }
    setErrors(found);
    if (!parsed.success || Object.keys(found).length > 0) return false;
    return action.run(
      parsed.data,
      (key) => api.createAccount(parsed.data, key),
      "No se pudo crear la cuenta.",
    );
  }

  return (
    <FormDialog
      title="Nueva cuenta"
      description="Una cuenta donde está la plata, o una tarjeta o deuda (lo que se debe)."
      submitLabel="Crear cuenta"
      pendingLabel="Creando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        id="account-name"
        label="Nombre"
        value={name}
        onChange={setName}
        error={errors.name}
        maxLength={80}
      />
      <SelectField
        id="account-type"
        label="Tipo"
        value={type}
        onChange={(value) => setType(value as AccountTypeDto)}
        options={typeOptions(Object.keys(ACCOUNT_TYPE_LABELS) as AccountTypeDto[])}
      />
      <RadioGroup
        legend="Moneda"
        name="account-currency"
        value={currency}
        onChange={setCurrency}
        options={[
          { value: "PYG", label: "Guaraníes" },
          { value: "USD", label: "Dólares" },
        ]}
      />
      <TextField
        id="account-opening"
        label={`${debt ? "Deuda inicial" : "Saldo inicial"} en ${currency === "PYG" ? "guaraníes" : "dólares"} (opcional)`}
        value={amount}
        onChange={setAmount}
        error={errors.amount}
        hint={currency === "USD" ? AMOUNT_HINT : undefined}
        inputMode="decimal"
      />
      <label className="flex items-center gap-2 max-md:min-h-11">
        <input
          type="checkbox"
          checked={negative}
          onChange={(event) => setNegative(event.target.checked)}
        />
        {debt ? "Es saldo a favor (nos deben)" : "Es negativo (sobregiro)"}
      </label>
      {currency === "USD" && hasOpening && (
        <TextField
          id="account-fx"
          label="Tipo de cambio (Gs. por dólar)"
          value={fx}
          onChange={setFx}
          error={errors.fx}
          inputMode="decimal"
        />
      )}
    </FormDialog>
  );
}

export function EditAccountDialog({
  account,
  onClose,
}: {
  account: AccountDto;
  onClose: () => void;
}) {
  const [name, setName] = useState(account.name);
  const [type, setType] = useState<AccountTypeDto>(account.type);
  const [error, setError] = useState("");
  const action = useMoneyAction();

  async function submit() {
    const parsed = updateAccountInput.safeParse({
      id: account.id,
      name,
      ...(type !== account.type && { type }),
    });
    setError(parsed.success ? "" : "Escribí el nombre (hasta 80 caracteres).");
    if (!parsed.success) return false;
    return action.run(
      parsed.data,
      (key) => api.updateAccount(parsed.data, key),
      "No se pudo guardar la cuenta.",
    );
  }

  return (
    <FormDialog
      title={`Editar ${account.name}`}
      description={
        account.isCashbox
          ? "Las cuentas de la caja solo cambian de nombre."
          : "La moneda no cambia, y una cuenta no pasa de tarjeta o deuda a otro tipo."
      }
      submitLabel="Guardar"
      pendingLabel="Guardando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        id="account-name"
        label="Nombre"
        value={name}
        onChange={setName}
        error={error || undefined}
        maxLength={80}
      />
      {!account.isCashbox && (
        <SelectField
          id="account-type"
          label="Tipo"
          value={type}
          onChange={(value) => setType(value as AccountTypeDto)}
          options={typeOptions(sameNatureTypes(account.type))}
        />
      )}
    </FormDialog>
  );
}

export function ArchiveAccountDialog({
  account,
  onClose,
}: {
  account: AccountDto;
  onClose: () => void;
}) {
  const archive = account.archivedAt === null;
  const action = useMoneyAction();

  return (
    <FormDialog
      title={`${archive ? "Archivar" : "Reactivar"} ${account.name}`}
      description={
        archive
          ? "Deja de ofrecerse, sin perder su historial. Solo se archiva una cuenta sin saldo."
          : "La cuenta vuelve a ofrecerse para cobrar, pagar y transferir."
      }
      submitLabel={archive ? "Archivar" : "Reactivar"}
      pendingLabel="Guardando…"
      action={action}
      onSubmit={() =>
        action.run(
          { id: account.id, archive },
          (key) => api.setAccountArchived(account.id, archive, key),
          "No se pudo cambiar la cuenta.",
        )
      }
      onClose={onClose}
    />
  );
}

export function AdjustAccountDialog({
  account,
  onClose,
}: {
  account: AccountDto;
  onClose: () => void;
}) {
  const [change, setChange] = useState<"increase" | "decrease">("increase");
  const [amount, setAmount] = useState("");
  const [fx, setFx] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; fx?: string; reason?: string }>({});
  const action = useMoneyAction();
  const debt = isDebtType(account.type);
  const amountMinor = parseCashAmount(amount, account.currency);
  const after =
    amountMinor === null
      ? null
      : (
          BigInt(account.balanceMinor) +
          (change === "increase" ? BigInt(amountMinor) : -BigInt(amountMinor))
        ).toString();

  async function submit() {
    const found: typeof errors = {};
    const fxRate = account.currency === "USD" ? parseCashFxRate(fx) : null;
    if (account.currency === "USD" && fxRate === null) found.fx = FX_MISSING;
    const parsed = adjustAccountInput.safeParse({
      accountId: account.id,
      change,
      amountMinor: amountMinor ?? "",
      ...(fxRate !== null && { fxRateToPyg: fxRate }),
      reason,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "amountMinor") found.amount = AMOUNT_INVALID;
        if (issue.path[0] === "reason") found.reason = "Escribí el motivo: queda registrado.";
        if (issue.path[0] === "fxRateToPyg") found.fx = "Revisá el tipo de cambio.";
      }
    }
    setErrors(found);
    if (!parsed.success || Object.keys(found).length > 0) return false;
    return action.run(
      parsed.data,
      (key) => api.adjustAccount(parsed.data, key),
      "No se pudo ajustar la cuenta.",
    );
  }

  return (
    <FormDialog
      title={`Ajustar ${account.name}`}
      description="Corrige el saldo con un movimiento de ajuste y su motivo. El historial no se toca."
      submitLabel="Registrar el ajuste"
      pendingLabel="Registrando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <RadioGroup
        legend={debt ? "Lo que se debe" : "El saldo"}
        name="adjust-change"
        value={change}
        onChange={setChange}
        options={[
          { value: "increase", label: "Sube" },
          { value: "decrease", label: "Baja" },
        ]}
      />
      <TextField
        id="adjust-amount"
        label={account.currency === "PYG" ? "Diferencia (Gs.)" : "Diferencia (USD)"}
        value={amount}
        onChange={setAmount}
        error={errors.amount}
        hint={account.currency === "USD" ? AMOUNT_HINT : undefined}
        inputMode="decimal"
      />
      <p aria-live="polite" className="text-sm">
        {debt ? "Deuda actual" : "Saldo actual"}:{" "}
        {formatMoneyMinor(account.balanceMinor, account.currency)}
        {after !== null && `. Quedará en ${formatMoneyMinor(after, account.currency)}.`}
      </p>
      {account.currency === "USD" && (
        <TextField
          id="adjust-fx"
          label="Tipo de cambio (Gs. por dólar)"
          value={fx}
          onChange={setFx}
          error={errors.fx}
          inputMode="decimal"
        />
      )}
      <TextField
        id="adjust-reason"
        label="Motivo"
        value={reason}
        onChange={setReason}
        error={errors.reason}
        maxLength={200}
      />
    </FormDialog>
  );
}

import { useState } from "react";
import {
  createEntryInput,
  createTransferInput,
  reverseAccountMovementInput,
  reverseTransferInput,
  type AccountDto,
} from "@joda/contracts";
import { formatMoneyMinor } from "@joda/ui/format/money";
import { api } from "../../api";
import { parseCashAmount, parseCashFxRate } from "../cashbox/cashboxView";
import { useCategories, useMoneyAction } from "./data";
import { AMOUNT_HINT, FormDialog, RadioGroup, SelectField, TextField } from "./forms";
import {
  ENTRY_KINDS,
  entryCategories,
  occurredAtFor,
  todayInAsuncion,
  type EntryKind,
} from "./treasuryView";

// Transferir, registrar un egreso o ingreso manual y anular (WP-T06, RN-TES-02, 09 y 10). Los saldos
// se ven en las opciones: estos diálogos solo los abre quien lee las cuentas.

const FX_MISSING = "Escribí el tipo de cambio del día (por ejemplo, 7.300).";
const AMOUNT_INVALID = "Escribí un importe mayor a cero, por ejemplo 150.000.";
const FUTURE_DATE = "La fecha no puede ser futura.";

const accountOptions = (accounts: readonly AccountDto[]) => [
  { value: "", label: "Elegí una cuenta" },
  ...accounts.map((account) => ({
    value: account.id,
    label: `${account.name} (${formatMoneyMinor(account.balanceMinor, account.currency)})`,
  })),
];

export function TransferDialog({
  accounts,
  onClose,
}: {
  accounts: readonly AccountDto[];
  onClose: () => void;
}) {
  const today = todayInAsuncion();
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [amount, setAmount] = useState("");
  const [fx, setFx] = useState("");
  const [concept, setConcept] = useState("");
  const [day, setDay] = useState(today);
  const [errors, setErrors] = useState<{
    from?: string;
    to?: string;
    amount?: string;
    fx?: string;
    day?: string;
  }>({});
  const action = useMoneyAction();
  const active = accounts.filter((account) => account.archivedAt === null);
  const from = active.find((account) => account.id === fromId);
  const to = active.find((account) => account.id === toId);
  const needsFx = from?.currency === "USD" || to?.currency === "USD";
  // Entre monedas, el importe es el de la cuenta en dólares (RN-TES-09).
  const amountCurrency = needsFx ? "USD" : "PYG";
  const mixed = from !== undefined && to !== undefined && from.currency !== to.currency;
  const cash = from?.isCashbox === true || to?.isCashbox === true;

  async function submit() {
    const found: typeof errors = {};
    const amountMinor = parseCashAmount(amount, amountCurrency);
    const fxRate = needsFx ? parseCashFxRate(fx) : null;
    if (!from) found.from = "Elegí la cuenta de origen.";
    if (!to) found.to = "Elegí la cuenta de destino.";
    if (needsFx && fxRate === null) found.fx = FX_MISSING;
    if (!cash && day > today) found.day = FUTURE_DATE;
    const occurredAt = cash || found.day ? undefined : occurredAtFor(day, today);
    const parsed = createTransferInput.safeParse({
      fromAccountId: fromId,
      toAccountId: toId,
      amountMinor: amountMinor ?? "",
      ...(fxRate !== null && { fxRateToPyg: fxRate }),
      ...(concept.trim() !== "" && { concept }),
      ...(occurredAt !== undefined && { occurredAt }),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "amountMinor") found.amount = AMOUNT_INVALID;
        if (issue.path[0] === "fxRateToPyg") found.fx = "Revisá el tipo de cambio.";
      }
    }
    setErrors(found);
    if (!parsed.success || Object.keys(found).length > 0) return false;
    return action.run(
      parsed.data,
      (key) => api.createTransfer(parsed.data, key),
      "No se pudo transferir.",
    );
  }

  return (
    <FormDialog
      title="Transferir entre cuentas"
      description="Sale de una cuenta y entra en otra. Para pagar una tarjeta o una deuda, transferí hacia ella."
      submitLabel="Transferir"
      pendingLabel="Transfiriendo…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <SelectField
        id="transfer-from"
        label="Desde"
        value={fromId}
        onChange={(value) => {
          setFromId(value);
          if (value === toId) setToId("");
        }}
        options={accountOptions(active)}
        error={errors.from}
      />
      <SelectField
        id="transfer-to"
        label="Hacia"
        value={toId}
        onChange={setToId}
        options={accountOptions(active.filter((account) => account.id !== fromId))}
        error={errors.to}
      />
      <TextField
        id="transfer-amount"
        label={amountCurrency === "PYG" ? "Importe (Gs.)" : "Importe de la cuenta en dólares (USD)"}
        value={amount}
        onChange={setAmount}
        error={errors.amount}
        hint={
          mixed
            ? "La otra cuenta se mueve por su valor en guaraníes a este cambio."
            : needsFx
              ? AMOUNT_HINT
              : undefined
        }
        inputMode="decimal"
      />
      {needsFx && (
        <TextField
          id="transfer-fx"
          label="Tipo de cambio (Gs. por dólar)"
          value={fx}
          onChange={setFx}
          error={errors.fx}
          inputMode="decimal"
        />
      )}
      <TextField
        id="transfer-concept"
        label="Descripción (opcional)"
        value={concept}
        onChange={setConcept}
        maxLength={200}
      />
      {cash ? (
        <p className="text-sm text-text-secondary">
          Con una cuenta de la caja la transferencia es de ahora y pide la caja abierta.
        </p>
      ) : (
        <TextField
          id="transfer-date"
          label="Fecha"
          type="date"
          value={day}
          max={today}
          onChange={setDay}
          error={errors.day}
        />
      )}
    </FormDialog>
  );
}

export function EntryDialog({
  accounts,
  defaultAccountId,
  onClose,
}: {
  accounts: readonly AccountDto[];
  defaultAccountId?: string;
  onClose: () => void;
}) {
  const today = todayInAsuncion();
  const [kind, setKind] = useState<EntryKind>("expense");
  const [accountId, setAccountId] = useState(defaultAccountId ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [fx, setFx] = useState("");
  const [concept, setConcept] = useState("");
  const [reference, setReference] = useState("");
  const [day, setDay] = useState(today);
  const [errors, setErrors] = useState<{
    account?: string;
    category?: string;
    amount?: string;
    fx?: string;
    concept?: string;
    day?: string;
  }>({});
  const action = useMoneyAction();
  const categories = useCategories();
  const active = accounts.filter((account) => account.archivedAt === null);
  const account = active.find((candidate) => candidate.id === accountId);
  const currency = account?.currency ?? "PYG";
  const options = entryCategories(categories.data ?? [], kind);
  // El retiro y la devolución tienen una sola categoría: no se elige.
  const fixed = ENTRY_KINDS[kind].code !== null;
  const chosenCategory = fixed ? (options[0]?.id ?? "") : categoryId;

  async function submit() {
    const found: typeof errors = {};
    const amountMinor = parseCashAmount(amount, currency);
    const fxRate = currency === "USD" ? parseCashFxRate(fx) : null;
    if (!account) found.account = "Elegí la cuenta.";
    if (chosenCategory === "") {
      found.category = categories.isError
        ? "No se pudieron consultar las categorías: cerrá y probá de nuevo."
        : "Elegí la categoría.";
    }
    if (currency === "USD" && fxRate === null) found.fx = FX_MISSING;
    if (concept.trim() === "") found.concept = "Escribí la descripción: queda registrada.";
    if (!account?.isCashbox && day > today) found.day = FUTURE_DATE;
    const occurredAt = account?.isCashbox || found.day ? undefined : occurredAtFor(day, today);
    const parsed = createEntryInput.safeParse({
      accountId,
      direction: ENTRY_KINDS[kind].direction,
      categoryId: chosenCategory,
      amountMinor: amountMinor ?? "",
      ...(fxRate !== null && { fxRateToPyg: fxRate }),
      concept,
      ...(reference.trim() !== "" && { reference }),
      ...(occurredAt !== undefined && { occurredAt }),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "amountMinor") found.amount = AMOUNT_INVALID;
        if (issue.path[0] === "fxRateToPyg") found.fx = "Revisá el tipo de cambio.";
      }
    }
    setErrors(found);
    if (!parsed.success || Object.keys(found).length > 0) return false;
    return action.run(
      parsed.data,
      (key) => api.createEntry(parsed.data, key),
      "No se pudo registrar el movimiento.",
    );
  }

  return (
    <FormDialog
      title="Registrar un egreso o ingreso"
      description="Un gasto, un retiro o devolución personal u otro ingreso que no viene de una venta."
      submitLabel="Registrar"
      pendingLabel="Registrando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <RadioGroup
        legend="Qué es"
        name="entry-kind"
        value={kind}
        onChange={(value) => {
          setKind(value);
          setCategoryId("");
        }}
        options={(Object.keys(ENTRY_KINDS) as EntryKind[]).map((value) => ({
          value,
          label: ENTRY_KINDS[value].label,
        }))}
      />
      <SelectField
        id="entry-account"
        label="Cuenta"
        value={accountId}
        onChange={setAccountId}
        options={accountOptions(active)}
        error={errors.account}
      />
      {!fixed && (
        <SelectField
          id="entry-category"
          label="Categoría"
          value={categoryId}
          onChange={setCategoryId}
          options={[
            { value: "", label: categories.isPending ? "Cargando…" : "Elegí una categoría" },
            ...options.map((category) => ({ value: category.id, label: category.name })),
          ]}
          error={errors.category}
        />
      )}
      {fixed && errors.category && (
        <p role="alert" className="text-sm text-error">
          {errors.category}
        </p>
      )}
      <TextField
        id="entry-amount"
        label={currency === "PYG" ? "Importe (Gs.)" : "Importe (USD)"}
        value={amount}
        onChange={setAmount}
        error={errors.amount}
        hint={currency === "USD" ? AMOUNT_HINT : undefined}
        inputMode="decimal"
      />
      {currency === "USD" && (
        <TextField
          id="entry-fx"
          label="Tipo de cambio (Gs. por dólar)"
          value={fx}
          onChange={setFx}
          error={errors.fx}
          inputMode="decimal"
        />
      )}
      <TextField
        id="entry-concept"
        label="Descripción"
        value={concept}
        onChange={setConcept}
        error={errors.concept}
        maxLength={200}
      />
      <TextField
        id="entry-reference"
        label="Comprobante (opcional)"
        value={reference}
        onChange={setReference}
        hint="Número de factura o ticket, o un enlace."
        maxLength={200}
      />
      {account?.isCashbox ? (
        <p className="text-sm text-text-secondary">
          En una cuenta de la caja el movimiento es de ahora y pide la caja abierta.
        </p>
      ) : (
        <TextField
          id="entry-date"
          label="Fecha"
          type="date"
          value={day}
          max={today}
          onChange={setDay}
          error={errors.day}
        />
      )}
    </FormDialog>
  );
}

export type ReverseTarget =
  { kind: "movement"; movementId: string } | { kind: "transfer"; transferId: string };

export function ReverseDialog({
  target,
  what,
  onClose,
}: {
  target: ReverseTarget;
  /** Qué se anula, para que se lea en el diálogo. */
  what: string;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const action = useMoneyAction();
  const transfer = target.kind === "transfer";

  async function submit() {
    const missing = "Escribí el motivo: queda registrado.";
    if (target.kind === "transfer") {
      const parsed = reverseTransferInput.safeParse({ transferId: target.transferId, reason });
      setError(parsed.success ? "" : missing);
      if (!parsed.success) return false;
      return action.run(
        parsed.data,
        (key) => api.reverseTransfer(parsed.data, key),
        "No se pudo anular la transferencia.",
      );
    }
    const parsed = reverseAccountMovementInput.safeParse({ movementId: target.movementId, reason });
    setError(parsed.success ? "" : missing);
    if (!parsed.success) return false;
    return action.run(
      parsed.data,
      (key) => api.reverseAccountMovement(parsed.data, key),
      "No se pudo anular el movimiento.",
    );
  }

  return (
    <FormDialog
      title={transfer ? "Anular transferencia" : "Anular movimiento"}
      description={
        transfer
          ? `${what}. Se registra la transferencia inversa, en las dos cuentas.`
          : `${what}. Se registra un movimiento inverso: el original no se borra.`
      }
      submitLabel={transfer ? "Anular transferencia" : "Anular movimiento"}
      pendingLabel="Anulando…"
      action={action}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        id="reverse-reason"
        label="Motivo"
        value={reason}
        onChange={setReason}
        error={error || undefined}
        maxLength={200}
      />
    </FormDialog>
  );
}

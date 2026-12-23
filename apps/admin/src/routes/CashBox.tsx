import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  closeCashSessionInput,
  openCashSessionInput,
  recordCashMovementInput,
  type CashSessionDto,
} from "@joda/contracts";
import { formatDecimal } from "@joda/ui/format/money";
import { formatInstantDateTime } from "@joda/ui/format/date";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { useCategories } from "../components/treasury/data";
import { selectableCategories } from "../components/treasury/treasuryView";
import { newIdempotencyKey } from "../components/inventory/idempotency";
import {
  cashErrorMessage,
  cashReadErrorMessage,
  differenceText,
  isStaleCashError,
  money,
  parseCashAmount,
  parseCashFxRate,
  previewDifference,
  type CashCurrency,
} from "../components/cashbox/cashboxView";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { TOUCH_FIELD } from "../components/layout/touch";
import { useSession } from "../session";
import { EmptyNotice, QueryStatus } from "../components/feedback/QueryStatus";

const CURRENT_KEY = ["cashbox", "current"] as const;
const HISTORY_KEY = ["cashbox", "history"] as const;

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

const AMOUNT_HINT = "Usá coma para los centavos (190,50) y punto solo para los miles (150.000).";

/**
 * Una acción de caja con su `Idempotency-Key`: la clave se REUTILIZA mientras el cuerpo no cambie,
 * así reintentar tras un corte no repite el efecto (docs/api-conventions.md §5).
 */
function useCashAction(onStale: () => void) {
  const keyRef = useRef<{ key: string; body: string } | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function run(body: unknown, call: (key: string) => Promise<unknown>, fallback: string) {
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
      return true;
    } catch (cause) {
      setError(cashErrorMessage(cause, fallback));
      if (isStaleCashError(cause)) onStale();
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  return { run, error, submitting };
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      {children}
      {hint && !error && <p className="mt-1 text-sm text-text-secondary">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}

function AmountInput({
  id,
  value,
  error,
  onChange,
}: {
  id: string;
  value: string;
  error?: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
      className={inputClass}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

const FX_MISSING = "Escribí el tipo de cambio del día (por ejemplo, 7.300).";
const FX_TOO_BIG = "El tipo de cambio tiene que ser menor que Gs. 1.000.000 por dólar.";
const AMOUNT_TOO_BIG = "El importe es demasiado grande: revisá las cifras.";

interface CountErrors {
  pyg?: string;
  usd?: string;
  note?: string;
  fx?: string;
}

/** La nota de una apertura o un arqueo, y el tipo de cambio si la diferencia es en dólares. */
function DifferenceFields({
  id,
  noteLabel,
  note,
  onNote,
  fx,
  onFx,
  askFx,
  errors,
}: {
  id: string;
  noteLabel: string;
  note: string;
  onNote: (value: string) => void;
  fx: string;
  onFx: (value: string) => void;
  askFx: boolean;
  errors: CountErrors;
}) {
  return (
    <>
      {askFx && (
        <Field
          id={`${id}-fx`}
          label="Tipo de cambio de la diferencia (Gs. por dólar)"
          error={errors.fx}
        >
          <AmountInput id={`${id}-fx`} value={fx} error={errors.fx} onChange={onFx} />
        </Field>
      )}
      <div className="sm:col-span-2">
        <Field id={`${id}-note`} label={noteLabel} error={errors.note}>
          <textarea
            id={`${id}-note`}
            rows={2}
            maxLength={500}
            value={note}
            aria-invalid={errors.note ? true : undefined}
            aria-describedby={errors.note ? `${id}-note-error` : undefined}
            className={inputClass}
            onChange={(event) => onNote(event.target.value)}
          />
        </Field>
      </div>
    </>
  );
}

function OpenForm({
  bookCash,
  onDone,
  onStale,
}: {
  bookCash: { pyg: string; usdMinor: string };
  onDone: () => void;
  onStale: () => void;
}) {
  const [pyg, setPyg] = useState("");
  // El «0» ya escrito solo si la caja no tiene dólares: si tiene, hay que contarlos.
  const [usd, setUsd] = useState(bookCash.usdMinor === "0" ? "0" : "");
  const [note, setNote] = useState("");
  const [fx, setFx] = useState("");
  const [errors, setErrors] = useState<CountErrors>({});
  const action = useCashAction(onStale);
  const openingPyg = parseCashAmount(pyg, "PYG");
  const openingUsd = parseCashAmount(usd, "USD");
  const diffPyg = previewDifference(openingPyg, bookCash.pyg);
  const diffUsd = previewDifference(openingUsd, bookCash.usdMinor);
  // Sin los dos importes no hay diferencia que anunciar ni que explicar.
  const difference =
    diffPyg !== null && diffUsd !== null && (diffPyg !== "0" || diffUsd !== "0")
      ? { pyg: diffPyg, usd: diffUsd }
      : null;
  const differs = difference !== null;
  const usdDiffers = difference !== null && difference.usd !== "0";

  async function submit(event: FormEvent) {
    event.preventDefault();
    const fxRate = usdDiffers ? parseCashFxRate(fx) : null;
    const parsed = openCashSessionInput.safeParse({
      openingPyg: openingPyg ?? "",
      openingUsdMinor: openingUsd ?? "",
      ...(differs && note.trim() !== "" && { note }),
      ...(fxRate !== null && { fxRateToPyg: fxRate }),
    });
    const found: CountErrors = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "openingPyg") found.pyg = "Escribí el fondo en guaraníes (0 o más).";
        if (issue.path[0] === "openingUsdMinor")
          found.usd =
            openingUsd === null ? "Escribí el fondo en dólares (0 o más)." : AMOUNT_TOO_BIG;
        if (issue.path[0] === "note") found.note = "La nota no puede pasar de 500 caracteres.";
        if (issue.path[0] === "fxRateToPyg") found.fx = FX_TOO_BIG;
      }
    }
    if (differs && note.trim() === "") {
      found.note = "El fondo no coincide con lo que dejó la caja: explicá la diferencia.";
    }
    if (usdDiffers && fxRate === null) found.fx = FX_MISSING;
    setErrors(found);
    if (!parsed.success || Object.keys(found).length > 0) return;
    const done = await action.run(
      parsed.data,
      (key) => api.openCashSession(parsed.data, key),
      "No se pudo abrir la caja.",
    );
    if (done) onDone();
  }

  return (
    <form
      aria-label="Abrir la caja"
      className="mt-4 grid max-w-xl gap-4 sm:grid-cols-2"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <Field id="open-pyg" label="Fondo inicial en guaraníes" error={errors.pyg}>
        <AmountInput id="open-pyg" value={pyg} error={errors.pyg} onChange={setPyg} />
      </Field>
      <Field id="open-usd" label="Fondo inicial en dólares" error={errors.usd} hint={AMOUNT_HINT}>
        <AmountInput id="open-usd" value={usd} error={errors.usd} onChange={setUsd} />
      </Field>
      <p aria-live="polite" className="text-sm sm:col-span-2">
        La caja debería tener {money(bookCash.pyg, "PYG")} y {money(bookCash.usdMinor, "USD")}.
        {difference &&
          ` Diferencia: ${differenceText(difference.pyg, "PYG")} en guaraníes; ${differenceText(difference.usd, "USD")} en dólares.`}
      </p>
      {differs && (
        <DifferenceFields
          id="open"
          noteLabel="Nota de apertura (obligatoria si no coincide)"
          note={note}
          onNote={setNote}
          fx={fx}
          onFx={setFx}
          askFx={usdDiffers}
          errors={errors}
        />
      )}
      {action.error && (
        <p role="alert" className="text-sm text-error sm:col-span-2">
          {action.error}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={action.submitting}>
          {action.submitting ? "Abriendo…" : "Abrir la caja"}
        </Button>
      </div>
    </form>
  );
}

function MovementForm({
  session,
  onDone,
  onStale,
}: {
  session: CashSessionDto;
  onDone: () => void;
  onStale: () => void;
}) {
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [currency, setCurrency] = useState<CashCurrency>("PYG");
  const [amount, setAmount] = useState("");
  const [fx, setFx] = useState("");
  const [concept, setConcept] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; fx?: string; concept?: string }>({});
  const action = useCashAction(onStale);
  // Las categorías se leen con las cuentas (WP-T02): sin ese permiso la base pone «Otro ingreso/egreso».
  const current = useSession();
  const categories = useCategories(
    current.data?.permissions.includes("accounting.account:read") ?? false,
  );
  const options = selectableCategories(categories.data ?? [], direction);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: { amount?: string; fx?: string; concept?: string } = {};
    const fxRate = currency === "USD" ? parseCashFxRate(fx) : null;
    if (currency === "USD" && fxRate === null) {
      found.fx = "Escribí el tipo de cambio del día (por ejemplo, 7.300).";
    }
    const amountMinor = parseCashAmount(amount, currency);
    const parsed = recordCashMovementInput.safeParse({
      sessionId: session.id,
      direction,
      currency,
      amountMinor: amountMinor ?? "",
      fxRateToPyg: fxRate,
      concept,
      ...(categoryId !== "" && { categoryId }),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        // El contrato acota el importe y el tipo de cambio: sin su mensaje, el botón queda mudo.
        if (issue.path[0] === "amountMinor") {
          found.amount =
            amountMinor !== null && BigInt(amountMinor) > 0n
              ? AMOUNT_TOO_BIG
              : "Escribí un importe mayor a cero.";
        }
        if (issue.path[0] === "fxRateToPyg") {
          found.fx = "El tipo de cambio tiene que ser menor que Gs. 1.000.000 por dólar.";
        }
        if (issue.path[0] === "concept") {
          found.concept = "Escribí el concepto: es obligatorio y queda registrado.";
        }
      }
    }
    setErrors(found);
    if (!parsed.success || Object.keys(found).length > 0) return;
    const done = await action.run(
      parsed.data,
      (key) => api.recordCashMovement(parsed.data, key),
      "No se pudo registrar el movimiento.",
    );
    if (done) {
      setAmount("");
      setConcept("");
      setCategoryId("");
      onDone();
    }
  }

  return (
    <form
      aria-label="Registrar un movimiento"
      className="mt-4 grid gap-4 sm:grid-cols-2"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <fieldset>
        <legend className="mb-1 font-semibold">Tipo</legend>
        <div className="flex gap-4">
          {(
            [
              ["in", "Entrada"],
              ["out", "Salida"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 max-md:min-h-11">
              <input
                type="radio"
                name="cash-direction"
                checked={direction === value}
                onChange={() => {
                  setDirection(value);
                  setCategoryId("");
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 font-semibold">Moneda</legend>
        <div className="flex gap-4">
          {(
            [
              ["PYG", "Guaraníes"],
              ["USD", "Dólares"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 max-md:min-h-11">
              <input
                type="radio"
                name="cash-currency"
                checked={currency === value}
                onChange={() => setCurrency(value)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <Field
        id="movement-amount"
        label={currency === "PYG" ? "Importe (Gs.)" : "Importe (USD)"}
        error={errors.amount}
        {...(currency === "USD" && { hint: AMOUNT_HINT })}
      >
        <AmountInput
          id="movement-amount"
          value={amount}
          error={errors.amount}
          onChange={setAmount}
        />
      </Field>
      {currency === "USD" && (
        <Field id="movement-fx" label="Tipo de cambio (Gs. por dólar)" error={errors.fx}>
          <AmountInput id="movement-fx" value={fx} error={errors.fx} onChange={setFx} />
        </Field>
      )}
      {options.length > 0 && (
        <Field id="movement-category" label="Categoría">
          <select
            id="movement-category"
            value={categoryId}
            className={inputClass}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">
              {direction === "in" ? "Otro ingreso (por defecto)" : "Otro egreso (por defecto)"}
            </option>
            {options
              .filter(
                (category) =>
                  category.code !== `other_${direction === "in" ? "income" : "expense"}`,
              )
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </select>
        </Field>
      )}
      <div className="sm:col-span-2">
        <Field id="movement-concept" label="Concepto" error={errors.concept}>
          <input
            id="movement-concept"
            type="text"
            autoComplete="off"
            value={concept}
            maxLength={200}
            aria-invalid={errors.concept ? true : undefined}
            aria-describedby={errors.concept ? "movement-concept-error" : undefined}
            className={inputClass}
            onChange={(event) => setConcept(event.target.value)}
          />
        </Field>
      </div>
      {action.error && (
        <p role="alert" className="text-sm text-error sm:col-span-2">
          {action.error}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={action.submitting}>
          {action.submitting ? "Registrando…" : "Registrar el movimiento"}
        </Button>
      </div>
    </form>
  );
}

function CloseForm({
  session,
  onDone,
  onStale,
}: {
  session: CashSessionDto;
  onDone: () => void;
  onStale: () => void;
}) {
  const [pyg, setPyg] = useState("");
  const [usd, setUsd] = useState("");
  const [note, setNote] = useState("");
  const [fx, setFx] = useState("");
  const [errors, setErrors] = useState<CountErrors>({});
  const action = useCashAction(onStale);
  const countedPyg = parseCashAmount(pyg, "PYG");
  const countedUsd = parseCashAmount(usd, "USD");
  const diffPyg = previewDifference(countedPyg, session.expectedPyg);
  const diffUsd = previewDifference(countedUsd, session.expectedUsdMinor);
  const balanced = diffPyg === "0" && diffUsd === "0";
  const usdDiffers = diffUsd !== null && diffUsd !== "0";

  async function submit(event: FormEvent) {
    event.preventDefault();
    const fxRate = usdDiffers ? parseCashFxRate(fx) : null;
    const parsed = closeCashSessionInput.safeParse({
      sessionId: session.id,
      countedPyg: countedPyg ?? "",
      countedUsdMinor: countedUsd ?? "",
      note: note.trim() === "" ? null : note,
      ...(fxRate !== null && { fxRateToPyg: fxRate }),
    });
    const found: CountErrors = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "countedPyg") found.pyg = "Escribí lo contado en guaraníes.";
        if (issue.path[0] === "countedUsdMinor")
          found.usd = countedUsd === null ? "Escribí lo contado en dólares." : AMOUNT_TOO_BIG;
        if (issue.path[0] === "note") found.note = "La nota no puede pasar de 500 caracteres.";
        if (issue.path[0] === "fxRateToPyg") found.fx = FX_TOO_BIG;
      }
    } else if (!balanced && parsed.data.note == null) {
      found.note = "El arqueo no cuadra: explicá la diferencia para cerrar la caja.";
    }
    if (usdDiffers && fxRate === null) found.fx = FX_MISSING;
    setErrors(found);
    if (!parsed.success || Object.keys(found).length > 0) return;
    const done = await action.run(
      parsed.data,
      (key) => api.closeCashSession(parsed.data, key),
      "No se pudo cerrar la caja.",
    );
    if (done) onDone();
  }

  return (
    <form
      aria-label="Cerrar la caja con el arqueo"
      className="mt-4 grid gap-4 sm:grid-cols-2"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <Field id="count-pyg" label="Contado en guaraníes" error={errors.pyg}>
        <AmountInput id="count-pyg" value={pyg} error={errors.pyg} onChange={setPyg} />
      </Field>
      <Field id="count-usd" label="Contado en dólares" error={errors.usd} hint={AMOUNT_HINT}>
        <AmountInput id="count-usd" value={usd} error={errors.usd} onChange={setUsd} />
      </Field>
      <p aria-live="polite" className="text-sm sm:col-span-2">
        {diffPyg !== null && diffUsd !== null
          ? `Diferencia: ${differenceText(diffPyg, "PYG")} en guaraníes; ${differenceText(diffUsd, "USD")} en dólares.`
          : "Escribí lo contado en las dos monedas para ver la diferencia."}
      </p>
      <DifferenceFields
        id="count"
        noteLabel="Nota del arqueo (obligatoria si no cuadra)"
        note={note}
        onNote={setNote}
        fx={fx}
        onFx={setFx}
        askFx={usdDiffers}
        errors={errors}
      />
      {action.error && (
        <p role="alert" className="text-sm text-error sm:col-span-2">
          {action.error}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" variant="outline" disabled={action.submitting}>
          {action.submitting ? "Cerrando…" : "Cerrar la caja"}
        </Button>
      </div>
    </form>
  );
}

function OpenSession({
  session,
  canWrite,
  onChanged,
}: {
  session: CashSessionDto;
  canWrite: boolean;
  onChanged: () => void;
}) {
  return (
    <>
      <p className="mt-2 text-text-secondary">
        Abierta el {formatInstantDateTime(session.openedAt)}.
      </p>
      {session.openingNote && (
        <p className="text-text-secondary">Nota de apertura: {session.openingNote}</p>
      )}
      <dl className="mt-4 grid max-w-2xl grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
        <div>
          <dt className="text-sm text-text-secondary">Fondo en guaraníes</dt>
          <dd>{money(session.openingPyg, "PYG")}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Fondo en dólares</dt>
          <dd>{money(session.openingUsdMinor, "USD")}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Esperado en guaraníes</dt>
          <dd className="font-semibold">{money(session.expectedPyg, "PYG")}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-secondary">Esperado en dólares</dt>
          <dd className="font-semibold">{money(session.expectedUsdMinor, "USD")}</dd>
        </div>
      </dl>

      <section aria-labelledby="movements-title" className="mt-8">
        <h2 id="movements-title" className="font-display text-heading-md">
          Movimientos
        </h2>
        {session.movements.length === 0 ? (
          <EmptyNotice className="mt-2">Todavía no hay movimientos en esta caja.</EmptyNotice>
        ) : (
          <div className="mt-2 md:overflow-x-auto">
            <CardTable>
              <caption className="sr-only">Movimientos de la caja abierta</caption>
              <CardTableHead>
                <CardTableColumn>Hora</CardTableColumn>
                <CardTableColumn>Tipo</CardTableColumn>
                <CardTableColumn>Importe</CardTableColumn>
                <CardTableColumn>Tipo de cambio</CardTableColumn>
                <CardTableColumn>En guaraníes</CardTableColumn>
                <CardTableColumn>Categoría</CardTableColumn>
                <CardTableColumn>Concepto</CardTableColumn>
              </CardTableHead>
              <CardTableBody>
                {session.movements.map((movement) => (
                  <CardTableRow key={movement.id}>
                    <CardTableCell label="Hora">
                      {formatInstantDateTime(movement.createdAt)}
                    </CardTableCell>
                    <CardTableCell label="Tipo">
                      {movement.direction === "in" ? "Entrada" : "Salida"}
                    </CardTableCell>
                    <CardTableCell label="Importe">
                      {money(movement.amountMinor, movement.currency)}
                    </CardTableCell>
                    <CardTableCell label="Tipo de cambio">
                      {movement.currency === "PYG" ? "—" : formatDecimal(movement.fxRateToPyg)}
                    </CardTableCell>
                    <CardTableCell label="En guaraníes">
                      {money(movement.amountPyg, "PYG")}
                    </CardTableCell>
                    <CardTableCell label="Categoría">
                      {movement.category?.name ?? "Transferencia"}
                    </CardTableCell>
                    <CardTableCell rowHeader label="Concepto" className="font-normal!">
                      {movement.concept}
                    </CardTableCell>
                  </CardTableRow>
                ))}
              </CardTableBody>
            </CardTable>
          </div>
        )}
      </section>

      {canWrite && (
        <>
          <section aria-labelledby="record-title" className="mt-8">
            <h2 id="record-title" className="font-display text-heading-md">
              Registrar un movimiento
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-text-secondary">
              Los cobros de ventas y señas en efectivo entran solos a la caja: no los cargues acá,
              se contarían dos veces. Acá van los demás pagos y retiros de efectivo; el esperado se
              calcula con todos. Un error se corrige con otro movimiento en sentido contrario.
            </p>
            <MovementForm session={session} onDone={onChanged} onStale={onChanged} />
          </section>
          <section aria-labelledby="close-title" className="mt-8">
            <h2 id="close-title" className="font-display text-heading-md">
              Arqueo y cierre
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-text-secondary">
              Contá el efectivo de cada moneda. Si no coincide con el esperado, la nota es
              obligatoria y la diferencia queda registrada.
            </p>
            <CloseForm session={session} onDone={onChanged} onStale={onChanged} />
          </section>
        </>
      )}
    </>
  );
}

function History() {
  const history = useInfiniteQuery({
    queryKey: HISTORY_KEY,
    queryFn: ({ pageParam }) => api.listCashSessions(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
  });
  const closed = (history.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (item) => item.status === "closed",
  );

  return (
    <section aria-labelledby="history-title" className="mt-12">
      <h2 id="history-title" className="font-display text-heading-md">
        Arqueos anteriores
      </h2>
      <QueryStatus
        className="mt-2"
        query={history}
        loading="arqueos"
        message={(error) => cashReadErrorMessage(error)}
      />
      {history.data && closed.length === 0 && (
        <EmptyNotice className="mt-2">Todavía no se cerró ninguna caja.</EmptyNotice>
      )}
      {closed.length > 0 && (
        <div className="mt-2 md:overflow-x-auto">
          <CardTable className="text-sm">
            <caption className="sr-only">Arqueos anteriores</caption>
            <CardTableHead>
              <CardTableColumn>Cierre</CardTableColumn>
              <CardTableColumn>Esperado</CardTableColumn>
              <CardTableColumn>Contado</CardTableColumn>
              <CardTableColumn>Diferencia</CardTableColumn>
              <CardTableColumn>Nota</CardTableColumn>
            </CardTableHead>
            <CardTableBody>
              {closed.map((item) => (
                <CardTableRow key={item.id} className="align-top">
                  <CardTableCell rowHeader className="font-normal!">
                    {item.closedAt ? formatInstantDateTime(item.closedAt) : "—"}
                  </CardTableCell>
                  <CardTableCell label="Esperado">
                    {money(item.expectedPyg, "PYG")}
                    <br />
                    {money(item.expectedUsdMinor, "USD")}
                  </CardTableCell>
                  <CardTableCell label="Contado">
                    {money(item.countedPyg ?? "0", "PYG")}
                    <br />
                    {money(item.countedUsdMinor ?? "0", "USD")}
                  </CardTableCell>
                  <CardTableCell label="Diferencia">
                    {differenceText(item.differencePyg ?? "0", "PYG")}
                    <br />
                    {differenceText(item.differenceUsdMinor ?? "0", "USD")}
                  </CardTableCell>
                  <CardTableCell label="Nota">
                    {item.closingNote ?? "—"}
                    {item.openingNote && (
                      <p className="text-text-secondary">Apertura: {item.openingNote}</p>
                    )}
                  </CardTableCell>
                </CardTableRow>
              ))}
            </CardTableBody>
          </CardTable>
        </div>
      )}
      {history.hasNextPage && (
        <Button
          className="mt-4"
          variant="outline"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? "Cargando…" : "Cargar más arqueos"}
        </Button>
      )}
    </section>
  );
}

// Caja y arqueo diario (WP-E10, parte de caja; WP-C22, RN-CAJ-01…04). La ve quien tiene
// `accounting.cashbox:read` (dueño y encargado); abrir, registrar y cerrar piden además
// `accounting.cashbox:write`. Sin costos ni asientos: contabilizar la caja es de WP-H01.
export default function CashBox() {
  const queryClient = useQueryClient();
  const session = useSession();
  const canWrite = session.data?.permissions.includes("accounting.cashbox:write") ?? false;
  const current = useQuery({
    queryKey: CURRENT_KEY,
    queryFn: () => api.currentCashSession(),
    retry: false,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: CURRENT_KEY });
    void queryClient.invalidateQueries({ queryKey: HISTORY_KEY });
  };
  const open = current.data?.session ?? null;

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="font-display text-heading-lg">Caja</h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        El efectivo de la caja en guaraníes y en dólares: se abre con el fondo contado, se registra
        cada entrada y salida, y se cierra con el arqueo.
      </p>

      <section aria-labelledby="current-title" className="mt-6">
        <h2 id="current-title" className="font-display text-heading-md">
          {open ? "Caja abierta" : "Caja cerrada"}
        </h2>
        <QueryStatus
          className="mt-2"
          query={current}
          loading="la caja"
          message={(error) => cashReadErrorMessage(error)}
        />
        {current.data && open === null && (
          <>
            <p className="mt-2 text-text-secondary">
              No hay una caja abierta.{" "}
              {canWrite
                ? "Contá el fondo inicial para abrirla."
                : "Tu rol puede verla, no abrirla."}
            </p>
            {canWrite && (
              <OpenForm bookCash={current.data.bookCash} onDone={refresh} onStale={refresh} />
            )}
          </>
        )}
        {open && (
          <OpenSession key={open.id} session={open} canWrite={canWrite} onChanged={refresh} />
        )}
      </section>

      <History />
    </main>
  );
}

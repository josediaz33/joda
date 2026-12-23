import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button } from "@joda/ui/primitives/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@joda/ui/primitives/dialog";
import { Can } from "../../Can";
import { DIALOG_HEADER, TOUCH_FIELD, TOUCH_LINK } from "../layout/touch";

export const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

export const AMOUNT_HINT =
  "Usá coma para los centavos (190,50) y punto solo para los miles (150.000).";

function describedBy(id: string, error: string | undefined, hint: string | undefined) {
  return error ? `${id}-error` : hint ? `${id}-hint` : undefined;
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
  error: string | undefined;
  hint: string | undefined;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-semibold">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-text-secondary">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  type = "text",
  inputMode,
  maxLength,
  max,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  hint?: string | undefined;
  type?: "text" | "date";
  inputMode?: "decimal";
  maxLength?: number;
  max?: string;
}) {
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      <input
        id={id}
        type={type}
        inputMode={inputMode}
        maxLength={maxLength}
        max={max}
        autoComplete="off"
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={inputClass}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

export function SelectField({
  id,
  label,
  value,
  onChange,
  options,
  error,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  error?: string | undefined;
  hint?: string | undefined;
}) {
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      <select
        id={id}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={inputClass}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function RadioGroup<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-x-4">
        {options.map((option) => (
          <label key={option.value} className="flex items-center gap-2 max-md:min-h-11">
            <input
              type="radio"
              name={name}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Con la caja cerrada, el mensaje de la API se acompaña del camino para abrirla. */
export function CashClosedLink({ code }: { code: string | null }) {
  if (code !== "CONFLICT_CASH_SESSION_CLOSED") return null;
  return (
    <p className="text-sm">
      <Can
        perform="accounting.cashbox:read"
        fallback={<span>Pedile a quien maneja la caja que la abra.</span>}
      >
        <Link className={TOUCH_LINK} to="/caja">
          Ir a Caja para abrirla
        </Link>
      </Can>
    </p>
  );
}

/**
 * Un diálogo con formulario. El envío, el error y el foco al cerrar viven acá: al cerrarse, el foco
 * vuelve a lo que lo abrió (o al título de la pantalla si ya no está). Mientras envía no se cierra.
 * `onSubmit` devuelve `false` si el formulario no pasó la validación.
 */
export function FormDialog({
  title,
  description,
  submitLabel,
  pendingLabel,
  action,
  onSubmit,
  onClose,
  onCloseFocus,
  blocked = false,
  children,
}: {
  title: string;
  description: string;
  submitLabel: string;
  pendingLabel: string;
  action: { error: string; errorCode?: string | null; submitting: boolean };
  onSubmit: () => Promise<boolean>;
  onClose: () => void;
  /** A dónde vuelve el foco al cerrar; sin él, a lo que abrió el diálogo. */
  onCloseFocus?: () => void;
  /** No se puede enviar todavía (falta una lectura). */
  blocked?: boolean;
  children?: ReactNode;
}) {
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const done = useRef(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (action.submitting || blocked || done.current) return;
    if (await onSubmit()) {
      done.current = true;
      onClose();
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !action.submitting) onClose();
      }}
    >
      <DialogContent
        className="max-h-[min(88vh,44rem)] overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (onCloseFocus) onCloseFocus();
          else if (opener?.isConnected) opener.focus();
          else document.querySelector<HTMLElement>("h1")?.focus();
        }}
      >
        <DialogHeader className={DIALOG_HEADER}>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
          {children}
          {action.error && (
            <p role="alert" className="text-sm text-error">
              {action.error}
            </p>
          )}
          <CashClosedLink code={action.errorCode ?? null} />
          <div className="flex justify-end gap-2 max-sm:flex-col">
            <Button type="button" variant="outline" disabled={action.submitting} onClick={onClose}>
              Volver
            </Button>
            <Button type="submit" disabled={action.submitting || blocked}>
              {action.submitting ? pendingLabel : submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

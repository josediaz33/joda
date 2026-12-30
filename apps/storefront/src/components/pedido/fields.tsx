import type { ReactNode } from "react";
import { CircleAlert, type LucideIcon } from "lucide-react";
import type { OrderField } from "@/lib/cart/order";

export function FieldError({ name, error }: { name: OrderField; error?: string }) {
  if (!error) return null;
  return (
    <p id={`error-${name}`} className="field-error">
      <CircleAlert size={16} aria-hidden="true" /> {error}
    </p>
  );
}

export function Field({
  name,
  label,
  error,
  hint,
  children,
}: {
  name: OrderField;
  label: string;
  error?: string;
  hint?: string;
  children: (props: {
    id: string;
    "aria-invalid": boolean;
    "aria-describedby"?: string;
  }) => ReactNode;
}) {
  const describedBy = [hint && `hint-${name}`, error && `error-${name}`].filter(Boolean).join(" ");
  return (
    <div className="field">
      <label htmlFor={`field-${name}`}>{label}</label>
      {children({
        id: `field-${name}`,
        "aria-invalid": Boolean(error),
        "aria-describedby": describedBy || undefined,
      })}
      {hint && (
        <p id={`hint-${name}`} className="field-hint">
          {hint}
        </p>
      )}
      <FieldError name={name} error={error} />
    </div>
  );
}

export type Option = {
  value: string;
  title: string;
  /** Una línea de explicación, sacada de `config/business.ts`. */
  description?: string;
  icon?: LucideIcon;
};

/** Opciones de un clic como tarjetas; el radio nativo conserva el teclado. */
export function OptionCards({
  name,
  legend,
  options,
  value,
  error,
  compact = false,
  onChange,
  children,
}: {
  name: OrderField;
  legend: string;
  options: readonly Option[];
  value: string;
  error?: string;
  /** Sin ícono ni explicación (las zonas). */
  compact?: boolean;
  onChange: (value: string) => void;
  children?: ReactNode;
}) {
  return (
    <fieldset aria-describedby={error ? `error-${name}` : undefined}>
      <legend>{legend}</legend>
      <div className={compact ? "choices choices-compact" : "choices"}>
        {options.map((option, index) => {
          const Icon = option.icon;
          const titleId = `option-${name}-${option.value}`;
          const describedBy = [
            option.description && `${titleId}-description`,
            error && `error-${name}`,
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <label className="choice" key={option.value}>
              {Icon && <Icon className="choice-icon" size={24} aria-hidden="true" />}
              <span className="choice-text">
                <span className="choice-title" id={titleId}>
                  {option.title}
                </span>
                {option.description && (
                  <span className="choice-description" id={`${titleId}-description`}>
                    {option.description}
                  </span>
                )}
              </span>
              <input
                id={index === 0 ? `field-${name}` : undefined}
                type="radio"
                name={name}
                value={option.value}
                checked={value === option.value}
                onChange={() => onChange(option.value)}
                aria-labelledby={titleId}
                aria-describedby={describedBy || undefined}
                aria-invalid={Boolean(error)}
              />
            </label>
          );
        })}
      </div>
      <FieldError name={name} error={error} />
      {children}
    </fieldset>
  );
}

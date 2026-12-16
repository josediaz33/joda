import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import {
  createRoleInput,
  type CreateRoleInput,
  type PermissionCatalogDto,
  type PermissionCode,
} from "@joda/contracts";
import { findMissingReadPermissions } from "@joda/domain";
import { Button } from "@joda/ui/primitives/button";
import { TOUCH_FIELD } from "../layout/touch";

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;

const MODULE_LABEL: Readonly<Record<string, string>> = {
  catalog: "Catálogo",
  inventory: "Inventario y fraccionamiento",
  sales: "Ventas",
  accounting: "Caja y contabilidad",
  market: "Compras y proveedores",
  fiscal: "Documentos fiscales",
  settings: "Usuarios y auditoría",
};

function moduleOf(code: string): string {
  return code.slice(0, code.indexOf("."));
}

function FieldMessage({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-sm text-error">
      {message}
    </p>
  );
}

/**
 * Alta (`initial` nulo) o edición de un rol personalizado. Valida con el esquema de
 * `packages/contracts` y avisa antes de enviar si falta el permiso de lectura de un par
 * (docs/security-spec.md §3.1, la misma tabla que usa la API desde `packages/domain`); la API
 * vuelve a validarlo. En la edición el código no cambia.
 */
export function RoleForm({
  catalog,
  initial,
  submitLabel,
  submittingLabel,
  onSubmit,
  onCancel,
}: {
  catalog: PermissionCatalogDto["items"];
  initial: { code: string; name: string; permissions: readonly PermissionCode[] } | null;
  submitLabel: string;
  submittingLabel: string;
  onSubmit: (values: CreateRoleInput) => Promise<string | null>;
  onCancel?: () => void;
}) {
  const [error, setError] = useState("");
  const idPrefix = initial ? `edit-${initial.code}` : "new-role";
  const form = useForm<CreateRoleInput>({
    resolver: zodResolver(createRoleInput),
    mode: "onBlur",
    reValidateMode: "onChange",
    defaultValues: {
      code: initial?.code ?? "",
      name: initial?.name ?? "",
      permissions: [...(initial?.permissions ?? [])],
    },
  });
  const { errors, isSubmitting } = form.formState;
  const selected = form.watch("permissions");
  const missing = findMissingReadPermissions(selected);
  const grantsUserAdmin = selected.includes("settings.user:write");
  const descriptionOf = new Map(catalog.map((item) => [item.code, item.description]));
  const modules = [...new Set(catalog.map((item) => moduleOf(item.code)))];

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={form.handleSubmit(async (values) => {
        setError("");
        const failure = await onSubmit(createRoleInput.parse(values));
        if (failure) setError(failure);
        else if (!initial) form.reset();
      })}
    >
      {!initial && (
        <div>
          <label htmlFor={`${idPrefix}-code`} className="mb-1 block text-sm font-semibold">
            Código *
          </label>
          <input
            id={`${idPrefix}-code`}
            className={inputClass}
            aria-invalid={!!errors.code}
            aria-describedby={
              errors.code ? `${idPrefix}-code-error ${idPrefix}-code-hint` : `${idPrefix}-code-hint`
            }
            {...form.register("code")}
          />
          <p id={`${idPrefix}-code-hint`} className="mt-1 text-sm text-text-secondary">
            En minúsculas y sin espacios, por ejemplo «cajero_noche». No se puede cambiar después.
          </p>
          <FieldMessage id={`${idPrefix}-code-error`} message={errors.code?.message} />
        </div>
      )}
      <div>
        <label htmlFor={`${idPrefix}-name`} className="mb-1 block text-sm font-semibold">
          Nombre *
        </label>
        <input
          id={`${idPrefix}-name`}
          className={inputClass}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? `${idPrefix}-name-error` : undefined}
          {...form.register("name")}
        />
        <FieldMessage id={`${idPrefix}-name-error`} message={errors.name?.message} />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Permisos</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {modules.map((module) => (
            <fieldset key={module} className="rounded-control border border-border-subtle p-3">
              <legend className="px-1 text-sm font-semibold">
                {MODULE_LABEL[module] ?? module}
              </legend>
              {catalog
                .filter((item) => moduleOf(item.code) === module)
                .map((item) => (
                  <label
                    key={item.code}
                    className="flex items-start gap-2 py-1 text-sm max-md:min-h-11 max-sm:items-center"
                  >
                    <input
                      type="checkbox"
                      value={item.code}
                      className="mt-1 focus-visible:outline-2 focus-visible:outline-focus"
                      {...form.register("permissions")}
                    />
                    <span>
                      {item.description} <span className="text-text-secondary">({item.code})</span>
                    </span>
                  </label>
                ))}
            </fieldset>
          ))}
        </div>
      </fieldset>
      {grantsUserAdmin && (
        <p role="note" className="text-sm text-text-secondary">
          Atención: «Gestionar usuarios y roles» equivale a ser dueño. Quien lo tenga puede armarse
          roles y asignarlos, dentro de los permisos que ya tiene. Dalo solo a personas de plena
          confianza.
        </p>
      )}
      {missing.length > 0 && (
        <div role="alert" className="text-sm text-error">
          <p>Cada permiso de escritura necesita el de lectura de su par. Falta:</p>
          <ul className="list-disc pl-5">
            {missing.map((pair) => (
              <li key={`${pair.write}-${pair.read}`}>
                {descriptionOf.get(pair.read as PermissionCode) ?? pair.read} (lo exige «
                {descriptionOf.get(pair.write as PermissionCode) ?? pair.write}»)
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
      <div className="flex gap-2 max-sm:flex-col">
        <Button type="submit" disabled={isSubmitting || missing.length > 0}>
          {isSubmitting ? submittingLabel : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}

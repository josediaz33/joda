import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { updateRoleInput, type CreateRoleInput, type RoleDto } from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { api } from "../api";
import { useSession } from "../session";
import { RoleForm } from "../components/settings/RoleForm";
import {
  settingsErrorMessage,
  settingsReadErrorMessage,
} from "../components/settings/settingsErrors";

const ROLES_KEY = ["roles"] as const;
const CATALOG_KEY = ["permission-catalog"] as const;

// RF-SEG-03 · WP-C24. Los roles y sus permisos. Los cuatro de sistema (dueño, encargado, vendedor y
// depósito) son la matriz de docs/security-spec.md §2.1: se ven pero no se editan. Los
// personalizados se crean, se editan y se borran con `settings.user:write`; un permiso de escritura
// exige el de lectura de su par (§3.1). Sacarle un permiso a un rol se nota en la petición siguiente
// de quien lo tiene (RF-SEG-06).
export default function Roles() {
  const session = useSession();
  const canWrite = session.data?.permissions.includes("settings.user:write") === true;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const roles = useQuery({ queryKey: ROLES_KEY, queryFn: () => api.listRoles(), retry: false });
  const catalog = useQuery({
    queryKey: CATALOG_KEY,
    queryFn: () => api.listPermissionCatalog(),
    retry: false,
  });
  const descriptionOf = new Map(catalog.data?.items.map((item) => [item.code, item.description]));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ROLES_KEY });

  async function createRole(values: CreateRoleInput): Promise<string | null> {
    try {
      const role = await api.createRole(values);
      setStatus({ kind: "ok", text: `Se creó el rol ${role.name}.` });
      await refresh();
      return null;
    } catch (cause) {
      return settingsErrorMessage(cause, "No se pudo crear el rol.");
    }
  }

  async function updateRole(role: RoleDto, values: CreateRoleInput): Promise<string | null> {
    try {
      await api.updateRole(
        updateRoleInput.parse({ id: role.id, name: values.name, permissions: values.permissions }),
      );
      setEditing(null);
      setStatus({ kind: "ok", text: `Se guardó el rol ${values.name}.` });
      await refresh();
      return null;
    } catch (cause) {
      return settingsErrorMessage(cause, "No se pudo guardar el rol.");
    }
  }

  async function removeRole(role: RoleDto) {
    const consequence =
      role.userCount > 0
        ? ` Lo tienen ${role.userCount} persona(s): lo pierden en su petición siguiente.`
        : "";
    if (!window.confirm(`¿Borrar el rol ${role.name}?${consequence}`)) return;
    try {
      await api.removeRole(role.id);
      setStatus({ kind: "ok", text: `Se borró el rol ${role.name}.` });
    } catch (cause) {
      setStatus({ kind: "error", text: settingsErrorMessage(cause, "No se pudo borrar el rol.") });
    }
    await refresh();
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="font-display text-heading-lg">Roles</h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        Qué puede hacer cada rol. Los cuatro de sistema son fijos; para otra combinación, creá un
        rol personalizado.
      </p>

      <p role="status" aria-live="polite" className="mt-6 min-h-6">
        {status && (
          <span className={status.kind === "error" ? "text-error" : "text-text"}>
            {status.text}
          </span>
        )}
      </p>

      {(roles.isPending || catalog.isPending) && (
        <p className="text-text-secondary">Cargando roles…</p>
      )}
      {(roles.isError || catalog.isError) && (
        <div>
          <p role="alert" className="text-error">
            {settingsReadErrorMessage(roles.error ?? catalog.error, "los roles")}
          </p>
          <Button
            className="mt-3"
            variant="outline"
            onClick={() => {
              void roles.refetch();
              void catalog.refetch();
            }}
          >
            Reintentar
          </Button>
        </div>
      )}

      {roles.data && catalog.data && (
        <>
          <section aria-labelledby="roles-title">
            <h2 id="roles-title" className="sr-only">
              Roles
            </h2>
            <ul className="space-y-4">
              {roles.data.items.map((role) => (
                <li key={role.id} className="rounded-control border border-border-subtle p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h3 className="font-display text-heading-sm">{role.name}</h3>
                    <span className="text-sm text-text-secondary">
                      {role.isSystem ? "Rol de sistema" : "Rol personalizado"} · {role.code} ·{" "}
                      {role.userCount} persona(s)
                    </span>
                  </div>
                  {editing === role.id ? (
                    <div className="mt-4">
                      <RoleForm
                        catalog={catalog.data.items}
                        initial={role}
                        submitLabel="Guardar rol"
                        submittingLabel="Guardando…"
                        onSubmit={(values) => updateRole(role, values)}
                        onCancel={() => setEditing(null)}
                      />
                    </div>
                  ) : (
                    <>
                      <details className="mt-2">
                        <summary className="cursor-pointer text-sm max-sm:py-3">
                          {role.permissions.length} permiso(s)
                        </summary>
                        <ul className="mt-2 list-disc pl-5 text-sm">
                          {role.permissions.map((code) => (
                            <li key={code}>{descriptionOf.get(code) ?? code}</li>
                          ))}
                        </ul>
                      </details>
                      {canWrite && !role.isSystem && (
                        <div className="mt-3 flex gap-2 max-sm:flex-col">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Editar el rol ${role.name}`}
                            onClick={() => setEditing(role.id)}
                          >
                            Editar
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Borrar el rol ${role.name}`}
                            onClick={() => void removeRole(role)}
                          >
                            Borrar
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>

          {canWrite && (
            <section aria-labelledby="new-role-title" className="mt-10 max-w-3xl">
              <h2 id="new-role-title" className="font-display text-heading-sm">
                Nuevo rol personalizado
              </h2>
              <div className="mt-4">
                <RoleForm
                  catalog={catalog.data.items}
                  initial={null}
                  submitLabel="Crear rol"
                  submittingLabel="Creando…"
                  onSubmit={createRole}
                />
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}

import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createStaffUserInput,
  type CreateStaffUserInput,
  type RoleDto,
  type StaffUserDto,
} from "@joda/contracts";
import { Button } from "@joda/ui/primitives/button";
import { dateOrDash } from "../components/sales/salesView";
import { api } from "../api";
import { useSession } from "../session";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "../components/layout/CardTable";
import { TOUCH_FIELD } from "../components/layout/touch";
import {
  settingsErrorMessage,
  settingsReadErrorMessage,
} from "../components/settings/settingsErrors";

const inputClass = `w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus aria-invalid:border-error ${TOUCH_FIELD}`;
const selectClass = `rounded-control border border-border-strong bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-focus max-sm:w-full ${TOUCH_FIELD}`;

const USERS_KEY = ["staff-users"] as const;
const ROLES_KEY = ["roles"] as const;

// RF-SEG-03 · WP-C24. Las personas del personal: alta, roles, baja y reactivación. Leer exige
// `settings.user:read`; cambiar, `settings.user:write` (por seed, solo el dueño). Quitar un rol o
// desactivar a alguien le corta el acceso en su petición siguiente (RF-SEG-06). Nadie se desactiva
// a sí mismo, y al último dueño activo no se le quita el rol ni se lo desactiva: lo rechaza la API.
export default function Users() {
  const session = useSession();
  const canWrite = session.data?.permissions.includes("settings.user:write") === true;
  const selfId = session.data?.profile.id;
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const users = useQuery({
    queryKey: USERS_KEY,
    queryFn: () => api.listStaffUsers(),
    retry: false,
  });
  const roles = useQuery({ queryKey: ROLES_KEY, queryFn: () => api.listRoles(), retry: false });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: USERS_KEY });
    await queryClient.invalidateQueries({ queryKey: ROLES_KEY });
  };

  const action = useMutation({
    mutationFn: async (run: { perform: () => Promise<unknown>; done: string; failed: string }) => {
      try {
        await run.perform();
        return run.done;
      } catch (cause) {
        throw new Error(settingsErrorMessage(cause, run.failed), { cause });
      }
    },
    onSuccess: async (text) => {
      setStatus({ kind: "ok", text });
      await refresh();
    },
    onError: async (error) => {
      setStatus({ kind: "error", text: error.message });
      await refresh();
    },
  });

  const items = users.data?.items ?? [];

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <h1 className="font-display text-heading-lg">Usuarios</h1>
      <p className="mt-2 max-w-2xl text-text-secondary">
        Las personas que entran al sistema y los roles que tienen. Un cambio de roles o una baja
        corta el acceso en la petición siguiente de esa persona.
      </p>

      {canWrite && <CreateUserForm onCreated={refresh} />}

      <p role="status" aria-live="polite" className="mt-6 min-h-6">
        {status && (
          <span className={status.kind === "error" ? "text-error" : "text-text"}>
            {status.text}
          </span>
        )}
      </p>

      <section aria-labelledby="users-title" className="mt-2">
        <h2 id="users-title" className="font-display text-heading-sm">
          Personal
        </h2>
        {users.isPending && <p className="text-text-secondary">Cargando usuarios…</p>}
        {users.isError && (
          <div>
            <p role="alert" className="text-error">
              {settingsReadErrorMessage(users.error, "la lista de usuarios")}
            </p>
            <Button className="mt-3" variant="outline" onClick={() => void users.refetch()}>
              Reintentar
            </Button>
          </div>
        )}
        {users.data?.nextCursor && (
          <p role="note" className="mt-2 text-sm text-text-secondary">
            Se muestran los primeros {items.length} usuarios; hay más que esta pantalla todavía no
            pagina.
          </p>
        )}
        {items.length > 0 && (
          <div className="mt-4">
            <CardTable>
              <caption className="sr-only">Usuarios del personal</caption>
              <CardTableHead>
                <CardTableColumn>Persona</CardTableColumn>
                <CardTableColumn>Estado</CardTableColumn>
                <CardTableColumn>Roles</CardTableColumn>
                {canWrite && <CardTableColumn>Acciones</CardTableColumn>}
              </CardTableHead>
              <CardTableBody>
                {items.map((user) => (
                  <UserRow
                    key={user.id}
                    user={user}
                    roles={roles.data?.items ?? []}
                    canWrite={canWrite}
                    isSelf={user.id === selfId}
                    busy={action.isPending}
                    onAction={(run) => action.mutate(run)}
                  />
                ))}
              </CardTableBody>
            </CardTable>
          </div>
        )}
      </section>
    </main>
  );
}

type RunAction = (run: { perform: () => Promise<unknown>; done: string; failed: string }) => void;

function UserRow({
  user,
  roles,
  canWrite,
  isSelf,
  busy,
  onAction,
}: {
  user: StaffUserDto;
  roles: readonly RoleDto[];
  canWrite: boolean;
  isSelf: boolean;
  busy: boolean;
  onAction: RunAction;
}) {
  const [roleToAssign, setRoleToAssign] = useState("");
  const assignable = roles.filter((role) => !user.roles.some((owned) => owned.id === role.id));
  const selectId = `assign-${user.id}`;

  return (
    <CardTableRow className="align-top">
      <CardTableCell rowHeader className="py-3">
        <span className="block font-semibold">{user.fullName}</span>
        <span className="block text-sm font-normal text-text-secondary">{user.email}</span>
        <span className="block text-sm font-normal text-text-secondary">
          {user.mfaEnrolled ? "Segundo factor inscripto" : "Segundo factor pendiente"} · alta{" "}
          {dateOrDash(user.createdAt)}
        </span>
      </CardTableCell>
      <CardTableCell label="Estado" className="py-3">
        {user.isActive ? "Activo" : "Desactivado"}
      </CardTableCell>
      <CardTableCell label="Roles" className="py-3">
        {user.roles.length === 0 && <span className="text-text-secondary">Sin roles</span>}
        <ul className="space-y-1">
          {user.roles.map((role) => (
            <li key={role.id} className="flex flex-wrap items-center gap-2">
              <span>{role.name}</span>
              {canWrite && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  aria-label={`Quitar el rol ${role.name} a ${user.fullName}`}
                  onClick={() =>
                    onAction({
                      perform: () => api.removeStaffRole({ userId: user.id, roleId: role.id }),
                      done: `Se quitó el rol ${role.name} a ${user.fullName}.`,
                      failed: "No se pudo quitar el rol.",
                    })
                  }
                >
                  Quitar
                </Button>
              )}
            </li>
          ))}
        </ul>
      </CardTableCell>
      {canWrite && (
        <CardTableCell className="py-3">
          <div className="flex flex-wrap items-end gap-2 max-sm:flex-col max-sm:items-stretch">
            <div>
              <label htmlFor={selectId} className="mb-1 block text-sm font-semibold">
                Asignar rol
              </label>
              <select
                id={selectId}
                className={selectClass}
                value={roleToAssign}
                onChange={(event) => setRoleToAssign(event.target.value)}
              >
                <option value="">Elegí un rol</option>
                {assignable.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={busy || roleToAssign === ""}
              onClick={() => {
                const role = roles.find((candidate) => candidate.id === roleToAssign);
                setRoleToAssign("");
                onAction({
                  perform: () => api.assignStaffRole({ userId: user.id, roleId: roleToAssign }),
                  done: `Se asignó el rol ${role?.name ?? ""} a ${user.fullName}.`,
                  failed: "No se pudo asignar el rol.",
                });
              }}
            >
              Asignar
            </Button>
            {!isSelf && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  onAction({
                    perform: () =>
                      api.setStaffUserActive({ userId: user.id, isActive: !user.isActive }),
                    done: user.isActive
                      ? `${user.fullName} quedó desactivado y se cerraron sus sesiones.`
                      : `${user.fullName} quedó activo de nuevo.`,
                    failed: user.isActive
                      ? "No se pudo desactivar a la persona."
                      : "No se pudo reactivar a la persona.",
                  })
                }
              >
                {user.isActive ? "Desactivar" : "Reactivar"}
              </Button>
            )}
          </div>
        </CardTableCell>
      )}
    </CardTableRow>
  );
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
 * Alta de una persona. La API no crea la identidad en el proveedor de acceso: se vincula a una que
 * ya existe por su identificador. Nace activa y sin roles; el segundo factor lo inscribe en su
 * primer ingreso.
 */
function CreateUserForm({ onCreated }: { onCreated: () => Promise<void> }) {
  const [error, setError] = useState("");
  const [created, setCreated] = useState("");
  const form = useForm<CreateStaffUserInput>({
    resolver: zodResolver(createStaffUserInput),
    mode: "onBlur",
    reValidateMode: "onChange",
    defaultValues: { email: "", fullName: "", authSubject: "" },
  });
  const { errors, isSubmitting } = form.formState;

  return (
    <section aria-labelledby="create-user-title" className="mt-8 max-w-xl">
      <h2 id="create-user-title" className="font-display text-heading-sm">
        Dar de alta a una persona
      </h2>
      <form
        className="mt-4 space-y-4"
        noValidate
        onSubmit={form.handleSubmit(async (values) => {
          setError("");
          setCreated("");
          try {
            const user = await api.createStaffUser(createStaffUserInput.parse(values));
            form.reset();
            setCreated(`${user.fullName} quedó dada de alta, sin roles. Asignale uno en la lista.`);
            await onCreated();
          } catch (cause) {
            setError(settingsErrorMessage(cause, "No se pudo dar de alta a la persona."));
          }
        })}
      >
        <div>
          <label htmlFor="user-full-name" className="mb-1 block text-sm font-semibold">
            Nombre completo *
          </label>
          <input
            id="user-full-name"
            className={inputClass}
            aria-invalid={!!errors.fullName}
            aria-describedby={errors.fullName ? "user-full-name-error" : undefined}
            {...form.register("fullName")}
          />
          <FieldMessage id="user-full-name-error" message={errors.fullName?.message} />
        </div>
        <div>
          <label htmlFor="user-email" className="mb-1 block text-sm font-semibold">
            Correo *
          </label>
          <input
            id="user-email"
            type="email"
            className={inputClass}
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "user-email-error" : undefined}
            {...form.register("email")}
          />
          <FieldMessage id="user-email-error" message={errors.email?.message} />
        </div>
        <div>
          <label htmlFor="user-auth-subject" className="mb-1 block text-sm font-semibold">
            Identificador en el proveedor de acceso *
          </label>
          <input
            id="user-auth-subject"
            className={inputClass}
            aria-invalid={!!errors.authSubject}
            aria-describedby={
              errors.authSubject
                ? "user-auth-subject-error user-auth-subject-hint"
                : "user-auth-subject-hint"
            }
            {...form.register("authSubject")}
          />
          <p id="user-auth-subject-hint" className="mt-1 text-sm text-text-secondary">
            La identidad (con su contraseña) se crea antes en el proveedor de acceso; acá se pega su
            identificador.
          </p>
          <FieldMessage id="user-auth-subject-error" message={errors.authSubject?.message} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        )}
        {created && (
          <p role="status" className="text-sm">
            {created}
          </p>
        )}
        <Button type="submit" className="max-sm:w-full" disabled={isSubmitting}>
          {isSubmitting ? "Dando de alta…" : "Dar de alta"}
        </Button>
      </form>
    </section>
  );
}

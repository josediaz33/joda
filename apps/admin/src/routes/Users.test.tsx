// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { RoleDto, StaffUserDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import Users from "./Users";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listStaffUsers: vi.fn(),
    listRoles: vi.fn(),
    createStaffUser: vi.fn(),
    assignStaffRole: vi.fn(),
    removeStaffRole: vi.fn(),
    setStaffUserActive: vi.fn(),
  },
}));

// WP-C24 · RF-SEG-03 (administrar roles y su asignación) y RF-SEG-06 (revocar corta el acceso).

const SELF_ID = "11111111-1111-4111-a111-111111111111";
const OTHER_ID = "22222222-2222-4222-a222-222222222222";
const OWNER_ROLE: RoleDto = {
  id: "33333333-3333-4333-a333-333333333331",
  code: "owner",
  name: "Dueño",
  isSystem: true,
  permissions: ["settings.user:read", "settings.user:write"],
  userCount: 1,
};
const SELLER_ROLE: RoleDto = {
  id: "33333333-3333-4333-a333-333333333332",
  code: "vendedor",
  name: "Vendedor",
  isSystem: true,
  permissions: ["sales.order:write"],
  userCount: 1,
};

const USER = (id: string, fullName: string, roles: readonly RoleDto[]): StaffUserDto => ({
  id,
  email: `${fullName.toLowerCase()}@joda.test`,
  fullName,
  isActive: true,
  mfaEnrolled: true,
  lastLoginAt: null,
  createdAt: "2026-12-01T12:00:00.000Z",
  roles: roles.map((role) => ({
    id: role.id,
    code: role.code,
    name: role.name,
    isSystem: role.isSystem,
  })),
});

function apiError(appCode: string, message: string) {
  return Object.assign(new Error(message), { data: { appCode } });
}

function renderScreen(permissions: readonly string[]) {
  vi.mocked(api.current).mockResolvedValue({
    profile: { id: SELF_ID, email: "duena@joda.test", fullName: "Duena", mfaStatus: "satisfied" },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <Users />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.listStaffUsers).mockResolvedValue({
    items: [USER(SELF_ID, "Duena", [OWNER_ROLE]), USER(OTHER_ID, "Vende", [SELLER_ROLE])],
    nextCursor: null,
  });
  vi.mocked(api.listRoles).mockResolvedValue({ items: [OWNER_ROLE, SELLER_ROLE] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RF-SEG-03 · la lista del personal (WP-C24)", () => {
  it("con solo lectura muestra personas y roles, sin acciones ni alta", async () => {
    renderScreen(["settings.user:read"]);

    const table = await screen.findByRole("table", { name: "Usuarios del personal" });
    expect(within(table).getByText("Duena")).toBeTruthy();
    expect(within(table).getByText("Vendedor")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Quitar el rol/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Dar de alta a una persona" })).toBeNull();
  });

  it("si hay más usuarios de los que trae la pantalla, lo avisa en vez de callar", async () => {
    vi.mocked(api.listStaffUsers).mockResolvedValue({
      items: [USER(SELF_ID, "Duena", [OWNER_ROLE])],
      nextCursor: "cursor-siguiente",
    });
    renderScreen(["settings.user:read"]);

    expect(await screen.findByText(/Se muestran los primeros 1 usuarios; hay más/)).toBeTruthy();
  });

  it("nadie ve el botón para desactivarse a sí mismo", async () => {
    renderScreen(["settings.user:read", "settings.user:write"]);

    const table = await screen.findByRole("table", { name: "Usuarios del personal" });
    const rows = within(table).getAllByRole("row");
    expect(within(rows[1]!).queryByRole("button", { name: "Desactivar" })).toBeNull();
    expect(within(rows[2]!).getByRole("button", { name: "Desactivar" })).toBeTruthy();
  });

  it("quitarle el rol de dueño al último dueño muestra el motivo que da la API", async () => {
    vi.mocked(api.removeStaffRole).mockRejectedValue(
      apiError("CONFLICT_LAST_OWNER", "No se puede: es el último dueño activo del negocio."),
    );
    renderScreen(["settings.user:read", "settings.user:write"]);

    await userEvent.click(
      await screen.findByRole("button", { name: "Quitar el rol Dueño a Duena" }),
    );

    expect(
      await screen.findByText("No se puede: es el último dueño activo del negocio."),
    ).toBeTruthy();
    expect(api.removeStaffRole).toHaveBeenCalledWith({ userId: SELF_ID, roleId: OWNER_ROLE.id });
  });

  it("desactivar a otra persona avisa que se cerraron sus sesiones", async () => {
    vi.mocked(api.setStaffUserActive).mockResolvedValue({
      ...USER(OTHER_ID, "Vende", [SELLER_ROLE]),
      isActive: false,
    });
    renderScreen(["settings.user:read", "settings.user:write"]);

    await userEvent.click(await screen.findByRole("button", { name: "Desactivar" }));

    expect(
      await screen.findByText("Vende quedó desactivado y se cerraron sus sesiones."),
    ).toBeTruthy();
    expect(api.setStaffUserActive).toHaveBeenCalledWith({ userId: OTHER_ID, isActive: false });
  });

  it("el alta valida el correo con el esquema de contracts antes de llamar a la API", async () => {
    renderScreen(["settings.user:read", "settings.user:write"]);

    await userEvent.type(await screen.findByLabelText("Nombre completo *"), "Nueva");
    await userEvent.type(screen.getByLabelText("Correo *"), "no-es-correo");
    await userEvent.type(
      screen.getByLabelText("Identificador en el proveedor de acceso *"),
      "auth|nueva",
    );
    await userEvent.click(screen.getByRole("button", { name: "Dar de alta" }));

    expect(await screen.findByText("Ingresá un correo válido.")).toBeTruthy();
    expect(api.createStaffUser).not.toHaveBeenCalled();
  });
});

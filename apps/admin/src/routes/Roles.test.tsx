// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { RoleDto } from "@joda/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import Roles from "./Roles";

vi.mock("../api", () => ({
  api: {
    current: vi.fn(),
    listRoles: vi.fn(),
    listPermissionCatalog: vi.fn(),
    createRole: vi.fn(),
    updateRole: vi.fn(),
    removeRole: vi.fn(),
  },
}));

// WP-C24 · RF-SEG-03 y docs/security-spec.md §3.1 (un permiso de escritura exige el de lectura de su par).

const SYSTEM_ROLE: RoleDto = {
  id: "33333333-3333-4333-a333-333333333331",
  code: "vendedor",
  name: "Vendedor",
  isSystem: true,
  permissions: ["sales.order:write"],
  userCount: 2,
};
const CUSTOM_ROLE: RoleDto = {
  id: "33333333-3333-4333-a333-333333333332",
  code: "compras",
  name: "Compras",
  isSystem: false,
  permissions: ["market.supplier:read"],
  userCount: 0,
};

function renderScreen(permissions: readonly string[]) {
  vi.mocked(api.current).mockResolvedValue({
    profile: {
      id: "11111111-1111-4111-a111-111111111111",
      email: "duena@joda.test",
      fullName: "Duena",
      mfaStatus: "satisfied",
    },
    permissions: [...permissions],
  } as Awaited<ReturnType<typeof api.current>>);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <Roles />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.listRoles).mockResolvedValue({ items: [SYSTEM_ROLE, CUSTOM_ROLE] });
  vi.mocked(api.listPermissionCatalog).mockResolvedValue({
    items: [
      { code: "market.supplier:read", description: "Ver proveedores" },
      { code: "market.supplier:write", description: "Crear y editar proveedores" },
      { code: "sales.order:write", description: "Crear y confirmar pedidos" },
    ],
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RF-SEG-03 · roles de sistema y personalizados (WP-C24)", () => {
  it("un rol de sistema se ve pero no se edita ni se borra; uno personalizado sí", async () => {
    renderScreen(["settings.user:read", "settings.user:write"]);

    await screen.findByRole("heading", { name: "Vendedor" });
    expect(screen.queryByRole("button", { name: "Editar el rol Vendedor" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Borrar el rol Vendedor" })).toBeNull();
    expect(screen.getByRole("button", { name: "Editar el rol Compras" })).toBeTruthy();
  });

  it("con solo lectura no hay formulario de alta", async () => {
    renderScreen(["settings.user:read"]);

    await screen.findByRole("heading", { name: "Vendedor" });
    expect(screen.queryByRole("heading", { name: "Nuevo rol personalizado" })).toBeNull();
  });
});

describe("docs/security-spec.md §3.1 · el formulario avisa el par de lectura que falta", () => {
  it("marcar la escritura de proveedores sin su lectura bloquea el alta y dice qué falta", async () => {
    renderScreen(["settings.user:read", "settings.user:write"]);

    await userEvent.type(await screen.findByLabelText("Código *"), "compras_nuevo");
    await userEvent.type(screen.getAllByLabelText("Nombre *")[0]!, "Compras nuevo");
    await userEvent.click(screen.getByRole("checkbox", { name: /Crear y editar proveedores/ }));

    expect(await screen.findByText(/Ver proveedores \(lo exige/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Crear rol" }).hasAttribute("disabled")).toBe(true);
  });

  it("marcar «Gestionar usuarios y roles» advierte que equivale a ser dueño", async () => {
    vi.mocked(api.listPermissionCatalog).mockResolvedValue({
      items: [
        { code: "settings.user:read", description: "Ver usuarios y roles" },
        { code: "settings.user:write", description: "Gestionar usuarios y roles" },
      ],
    });
    renderScreen(["settings.user:read", "settings.user:write"]);

    await userEvent.click(
      await screen.findByRole("checkbox", { name: /Gestionar usuarios y roles/ }),
    );

    expect(await screen.findByText(/equivale a ser dueño/)).toBeTruthy();
  });

  it("con el par completo envía el rol con el esquema de contracts", async () => {
    vi.mocked(api.createRole).mockResolvedValue({
      ...CUSTOM_ROLE,
      id: "33333333-3333-4333-a333-333333333333",
      code: "compras_nuevo",
      name: "Compras nuevo",
      permissions: ["market.supplier:read", "market.supplier:write"],
    });
    renderScreen(["settings.user:read", "settings.user:write"]);

    await userEvent.type(await screen.findByLabelText("Código *"), "compras_nuevo");
    await userEvent.type(screen.getAllByLabelText("Nombre *")[0]!, "Compras nuevo");
    await userEvent.click(screen.getByRole("checkbox", { name: /Crear y editar proveedores/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /^Ver proveedores/ }));
    await userEvent.click(screen.getByRole("button", { name: "Crear rol" }));

    expect(await screen.findByText("Se creó el rol Compras nuevo.")).toBeTruthy();
    expect(api.createRole).toHaveBeenCalledWith({
      code: "compras_nuevo",
      name: "Compras nuevo",
      // En el orden del catálogo, que es el de las casillas: no el orden en que se marcaron.
      permissions: ["market.supplier:read", "market.supplier:write"],
    });
  });
});

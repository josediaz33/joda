// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, configure, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PermissionCode } from "@joda/contracts";
import { App } from "./App";
import { api } from "./api";
import { activeEntry, NAVIGATION, visibleNavigation } from "./navigation";

// Solo interesa la sesión: el resto de los pedidos queda pendiente para siempre.
vi.mock("./api", () => {
  const pending = () => new Promise(() => {});
  const current = vi.fn();
  return {
    api: new Proxy(
      { current },
      {
        get: (target, key) => (key === "current" ? target.current : pending),
        has: () => true,
      },
    ),
  };
});

configure({ asyncUtilTimeout: 8_000 });

const ENTRIES = NAVIGATION.flatMap((group) => group.entries);
const PERMISSIONS = [
  ...new Set(
    ENTRIES.flatMap((entry) => [
      ...(entry.permission ? [entry.permission] : []),
      ...(entry.also ?? []),
    ]),
  ),
];
const ALSO = ENTRIES.flatMap((entry) =>
  (entry.also ?? []).map((code) => [entry.to, code] as const),
);
const alsoOf = (to: string) => ENTRIES.find((entry) => entry.to === to)?.also ?? [];
const GUARDED = ENTRIES.flatMap((entry) =>
  entry.permission ? [[entry.to, entry.permission] as const] : [],
);

function renderApp(path: string, permissions: PermissionCode[]) {
  vi.mocked(api.current).mockResolvedValue({
    profile: {
      id: "22222222-2222-4222-a222-222222222222",
      email: "prueba@joda.test",
      fullName: "Prueba",
      mfaStatus: "satisfied",
    },
    permissions,
  });
  window.history.pushState({}, "", path);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <App />
    </QueryClientProvider>,
  );
}

const mainNav = () => screen.findByRole("navigation", { name: "Principal" });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("docs/security-spec.md §3.4 · el menú muestra solo lo que el rol puede ver (WP-E14)", () => {
  it("sin permisos queda solo «Inicio», sin encabezados de grupo", async () => {
    renderApp("/", []);
    const nav = await mainNav();

    expect(within(nav).getAllByRole("link")).toHaveLength(1);
    expect(within(nav).getByRole("link", { name: "Inicio" })).toBeTruthy();
    expect(within(nav).queryByRole("group")).toBeNull();
  });

  it("fija los grupos, su orden y las entradas de cada uno", () => {
    expect(
      NAVIGATION.map((group) => [group.label ?? null, group.entries.map((entry) => entry.label)]),
    ).toEqual([
      [null, ["Inicio"]],
      ["Ventas", ["Venta rápida", "Ventas", "Sin entrega", "Devueltos", "Caja"]],
      ["Tesorería", ["Cuentas", "Movimientos"]],
      ["Inventario", ["Inventario", "Fraccionamiento", "Recepción"]],
      ["Compras", ["Compras", "Sourcing"]],
      ["Catálogo", ["Catálogo", "Categorías"]],
      ["Administración", ["Usuarios", "Roles", "Contabilidad"]],
    ]);
  });

  it("un grupo sin entradas visibles no aparece", () => {
    expect(visibleNavigation(["inventory.decant:plan"]).map((group) => group.id)).toEqual([
      "inicio",
      "ventas",
    ]);
  });

  it("con todos los permisos agrupa las entradas en Ventas, Tesorería, Inventario, Compras, Catálogo y Administración", async () => {
    renderApp("/", PERMISSIONS);
    const nav = await mainNav();

    const groups = ["Ventas", "Tesorería", "Inventario", "Compras", "Catálogo", "Administración"];
    for (const name of groups) expect(within(nav).getByRole("group", { name })).toBeTruthy();
    expect(within(nav).getAllByRole("link")).toHaveLength(ENTRIES.length);
  });
});

describe("docs/security-spec.md §3.4 · el menú y la guarda de la ruta piden el mismo permiso (WP-E14)", () => {
  it.each(GUARDED)("%s se abre con %s", async (to, permission) => {
    renderApp(to, [permission, ...alsoOf(to)]);
    const nav = await mainNav();

    await waitFor(() => expect(within(nav).getByRole("link", { current: "page" })).toBeTruthy());
    expect(window.location.pathname).toBe(to);
  });

  it.each([...GUARDED, ...ALSO])("%s vuelve al inicio sin %s", async (to, permission) => {
    renderApp(
      to,
      PERMISSIONS.filter((candidate) => candidate !== permission),
    );
    const nav = await mainNav();

    await waitFor(() => expect(window.location.pathname).toBe("/"));
    const hrefs = within(nav)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).not.toContain(to);
  });
});

describe("docs/frontend-spec.md §7 · ruta activa marcada y menú usable con teclado (WP-E14)", () => {
  it.each([
    ["/", "/"],
    ["/ventas", "/ventas"],
    ["/ventas/nueva", "/ventas"],
    ["/ventas/rapida", "/ventas/rapida"],
    ["/ventas/sin-entrega", "/ventas/sin-entrega"],
    ["/inventario/lotes/abc", "/inventario"],
    ["/inventario/devueltos", "/inventario/devueltos"],
    ["/compras/recepciones/abc", "/compras"],
    ["/compras/", "/compras"],
  ])("en %s marca la entrada %s", (pathname, expected) => {
    expect(activeEntry(NAVIGATION, pathname)?.to).toBe(expected);
  });

  it("marca una sola entrada como página actual", async () => {
    renderApp("/ventas/sin-entrega", PERMISSIONS);
    const nav = await mainNav();

    const current = within(nav).getAllByRole("link", { current: "page" });
    expect(current.map((link) => link.textContent)).toEqual(["Sin entrega"]);
  });

  it("el panel del celular atrapa el foco, cierra con Escape y devuelve el foco al botón", async () => {
    const user = userEvent.setup();
    renderApp("/", PERMISSIONS);
    const trigger = await screen.findByRole("button", { name: "Abrir menú" });

    await user.click(trigger);
    const panel = await screen.findByRole("dialog", { name: "Menú" });
    expect(panel.contains(document.activeElement)).toBe(true);
    for (let step = 0; step < ENTRIES.length + 3; step++) await user.tab();
    expect(panel.contains(document.activeElement)).toBe(true);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("el panel del celular se cierra al navegar", async () => {
    const user = userEvent.setup();
    renderApp("/", PERMISSIONS);

    await user.click(await screen.findByRole("button", { name: "Abrir menú" }));
    const panel = await screen.findByRole("dialog", { name: "Menú" });
    await user.click(within(panel).getByRole("link", { name: "Roles" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.pathname).toBe("/roles");
  });

  it("el panel del celular se cierra si la ventana pasa a 1024 px o más", async () => {
    const listeners = new Set<(event: { matches: boolean }) => void>();
    const matchMedia = vi.fn(() => ({
      addEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
        listeners.add(listener),
      removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener),
    }));
    vi.stubGlobal("matchMedia", matchMedia);
    const user = userEvent.setup();
    renderApp("/", PERMISSIONS);

    await user.click(await screen.findByRole("button", { name: "Abrir menú" }));
    await screen.findByRole("dialog", { name: "Menú" });
    expect(matchMedia).toHaveBeenCalledWith("(min-width: 1024px)");
    act(() => listeners.forEach((listener) => listener({ matches: true })));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("contraer el menú conserva los nombres de los enlaces y se recuerda", async () => {
    const user = userEvent.setup();
    const first = renderApp("/", PERMISSIONS);

    await user.click(await screen.findByRole("button", { name: "Contraer menú" }));
    expect(screen.getByRole("button", { name: "Expandir menú" })).toBeTruthy();
    expect(within(await mainNav()).getByRole("link", { name: "Roles" })).toBeTruthy();
    first.unmount();

    renderApp("/", PERMISSIONS);
    expect(await screen.findByRole("button", { name: "Expandir menú" })).toBeTruthy();
  });

  it("con el menú contraído, quien navega con teclado ve la etiqueta del enlace enfocado (WP-E18)", async () => {
    const user = userEvent.setup();
    renderApp("/", PERMISSIONS);

    await user.click(await screen.findByRole("button", { name: "Contraer menú" }));
    expect(screen.queryByRole("tooltip")).toBeNull();
    (await within(await mainNav()).findByRole("link", { name: "Ventas" })).focus();

    expect((await screen.findByRole("tooltip")).textContent).toBe("Ventas");
  });
});

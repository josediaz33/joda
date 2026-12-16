// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "./dialog";
import { Sheet, SheetContent, SheetTitle } from "./sheet";

describe("frontend-spec.md §7 · foco y teclado de Dialog y Sheet (WP-E18)", () => {
  test("«Cerrar» va último en el DOM (el foco inicial cae en el contenido) y fijo arriba en pantalla", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Descripción</DialogDescription>
          <input aria-label="Motivo" />
        </DialogContent>
      </Dialog>,
    );

    const dialog = screen.getByRole("dialog", { name: "Título" });
    const anchor = dialog.querySelector('[data-slot="dialog-close-anchor"]');
    expect(anchor).not.toBeNull();
    expect(dialog.lastElementChild).toBe(anchor);
    expect(anchor!.className).toContain("sticky");
    expect(anchor!.className).toContain("order-first");
    expect(anchor!.querySelector("button")?.textContent).toBe("Cerrar");
  });

  test("las animaciones usan data-state, que es lo que emite Radix (no data-open/data-closed)", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Descripción</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "Título" });

    expect(dialog.getAttribute("data-state")).toBe("open");
    expect(dialog.className).toContain("data-[state=open]:animate-in");
    expect(dialog.className).toContain("data-[state=closed]:animate-out");
    expect(dialog.className).not.toMatch(/(^|\s)data-(open|closed):/);
  });

  test("el pie apila en el celular en el orden del DOM: el orden de Tab es el visual", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Descripción</DialogDescription>
          <DialogFooter>
            <button type="button">Cancelar</button>
            <button type="submit">Guardar</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );

    const footer = screen.getByRole("dialog").querySelector('[data-slot="dialog-footer"]');
    expect(footer!.className).not.toContain("flex-col-reverse");
    expect(footer!.className).toContain("flex-col");
  });

  test("el panel lateral anima con data-state", () => {
    render(
      <Sheet open>
        <SheetContent aria-describedby={undefined}>
          <SheetTitle>Menú</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    const panel = screen.getByRole("dialog", { name: "Menú" });

    expect(panel.className).toContain("data-[state=open]:slide-in-from-left");
    expect(panel.className).toContain("data-[state=closed]:slide-out-to-left");
  });
});

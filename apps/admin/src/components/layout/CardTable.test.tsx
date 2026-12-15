// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  CardTable,
  CardTableBody,
  CardTableCell,
  CardTableColumn,
  CardTableHead,
  CardTableRow,
} from "./CardTable";

afterEach(cleanup);

function renderTable() {
  render(
    <CardTable>
      <caption>Relojes</caption>
      <CardTableHead>
        <CardTableColumn>Serie</CardTableColumn>
        <CardTableColumn>Estado</CardTableColumn>
      </CardTableHead>
      <CardTableBody>
        <CardTableRow>
          <CardTableCell rowHeader>F91W-0001</CardTableCell>
          <CardTableCell label="Estado">Disponible</CardTableCell>
        </CardTableRow>
      </CardTableBody>
    </CardTable>,
  );
}

describe("docs/frontend-spec.md §3.4 y §7 · tabla que pasa a tarjetas (WP-E17)", () => {
  it("conserva la semántica de tabla aunque el CSS cambie el display", () => {
    renderTable();
    const table = screen.getByRole("table", { name: "Relojes" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Serie", "Estado"]);
    const row = within(table).getAllByRole("row")[1]!;
    expect(within(row).getByRole("rowheader").textContent).toBe("F91W-0001");
    expect(within(row).getByRole("cell").textContent).toBe("Disponible");
  });

  it("rotula cada celda con su columna para la tarjeta, y deja sin rótulo el título de la fila", () => {
    renderTable();
    expect(screen.getByRole("cell").getAttribute("data-label")).toBe("Estado");
    expect(screen.getByRole("rowheader").hasAttribute("data-label")).toBe(false);
  });
});
